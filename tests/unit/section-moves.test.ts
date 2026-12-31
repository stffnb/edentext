// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whatever moves across a section break, every block keeps the page setup it had, and one
// undo and one redo give back the exact document and setups.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { insertAutoTextEntry } from '../../src/lib/editor/autoTextContent';
import { fitPastedSlice } from '../../src/lib/editor/paste';
import { insertAtCursor } from '../../src/lib/ai/commands';
import { outline } from '../../src/lib/editor/extensions/outline';
import { SectionMerge } from '../../src/lib/editor/extensions/sectionMerge';
import { StateStep, flushPending, watchState } from '../../src/lib/editor/extensions/stateHistory';
import { isUndoRedo } from '../../src/lib/editor/undo';
import { Y, attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { sectionEntries, sectionsIn, zoneWrites, zonesFrom } from '../../src/lib/editor/yjsSections';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { arrangeSections, insertSectionBreak, mergeSection, setSectionStart, type FirstSection, type SectionStart } from '../../src/lib/components/sectionSetup';
import { EMPTY_HF_SET, HF_ZONE_KEYS, linkZones, type HfSet } from '../../src/lib/storage/headerFooter';
import { documentLook } from '../../src/lib/storage/pageLayout.svelte';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { sectionAtPos } from '../../src/lib/utils/sectionOpener';

type N = any;
const zone = (text: string): N => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const first = (): FirstSection => ({
  margins: { top: 2, bottom: 2, left: 2, right: 2 }, distances: { header: 1.25, footer: 1.25 },
  differentFirstPage: false, differentOddEven: false, vAlign: null, frames: null, framesFirst: null, docxSect: null,
  format: 'A4', orientation: 'portrait', numbering: { start: 1, format: '1' }, look: documentLook(),
  zones: { header: zone('Garden'), footer: zone('Foot'), headerFirst: null, footerFirst: null, headerEven: null, footerEven: null },
});
const linked: HfSet = { ...EMPTY_HF_SET, headerLinked: true, footerLinked: true };
const bed: HfSet = { ...linked, header: zone('Beds'), headerLinked: false, orientation: 'landscape', margins: { top: 1, bottom: 1, left: 1, right: 1 } };
const back: HfSet = { ...EMPTY_HF_SET, header: zone('Garden'), footerLinked: true };

const S = { sectionBreak: true, breakBefore: 'page' };
const chapter = (title: string, attrs: N = {}): N[] => [
  { type: 'heading', attrs: { level: 1, ...attrs }, content: [{ type: 'text', text: title }] },
  { type: 'paragraph', content: [{ type: 'text', text: `${title} text` }] },
];
const garden = () => [...chapter('Soil'), ...chapter('Water'), ...chapter('Bed', S), ...chapter('Harvest', S), ...chapter('Storage')];

type Store = { first: FirstSection; sections: HfSet[] };
let editor: Editor;
let store: Store;
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function open(content: N[], sections: HfSet[], head: Partial<FirstSection> = {}) {
  store = { first: { ...first(), ...head }, sections };
  store.sections = linkZones([{ ...EMPTY_HF_SET, ...store.first.zones }, ...sections]).slice(1);
  const strip = (s: HfSet) => Object.fromEntries(Object.entries(s).filter(([k]) => !(HF_ZONE_KEYS as readonly string[]).includes(k)));
  const land = (out: Store) => {
    const was = [store.first.zones, ...store.sections], now = [out.first.zones, ...out.sections];
    store = { first: out.first, sections: out.sections };
    return Array.from({ length: Math.max(was.length, now.length) }, (_, i) => HF_ZONE_KEYS.map((k) => new StateStep(`hf:${i}:${k}`, was[i]?.[k] ?? null, now[i]?.[k] ?? null))).flat();
  };
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [...extensions, SectionMerge.configure({
      onOpened: (sections) => land({ first: store.first, sections }),
      onRemoved: (gone) => land(gone.slice().reverse().reduce((s: Store, k) => mergeSection(s.sections, s.first, k), store)),
      onMoved: (parts, count, join) => {
        const out = arrangeSections(store.sections, store.first, count, parts, join);
        return { steps: land(out), joined: out.joined };
      },
    })],
    editorProps: { transformPasted: (raw, view) => fitPastedSlice(raw, view.state) },
    content: { type: 'doc', content },
  });
  // The page setup as the app holds it: the zones apart, in steps of their own.
  watchState('layout', () => editor, () => ({ first: store.first, sections: store.sections }), (to) => {
    const next = to as Store;
    store = { first: { ...next.first, zones: store.first.zones }, sections: next.sections.map((s, i) => ({ ...s, ...Object.fromEntries(HF_ZONE_KEYS.map((k) => [k, store.sections[i]?.[k] ?? null])) }) as HfSet) };
  }, (v) => ({ first: { ...(v as Store).first, zones: null }, sections: (v as Store).sections.map(strip) }));
  editor.on('transaction', ({ transaction }) => {
    if (!isUndoRedo(transaction)) return;
    for (const step of transaction.steps) {
      if (!(step instanceof StateStep) || !step.id.startsWith('hf:')) continue;
      const [, i, key] = step.id.split(':');
      if (i === '0') store.first = { ...store.first, zones: { ...store.first.zones, [key]: step.to } };
      else store.sections = store.sections.map((s, at) => (at === Number(i) - 1 ? { ...s, [key]: step.to } : s));
    }
  });
}

/** What the pages of a section show; the app keeps linked zones equal to their source. */
function shown(section: number) {
  const { first: f, sections } = store;
  const sets = linkZones([{ ...EMPTY_HF_SET, ...f.zones }, ...sections]);
  const s = section ? sets[Math.min(section, sections.length)] : null;
  return plain({
    orientation: s?.orientation ?? f.orientation, margins: s?.margins ?? f.margins, numbers: s?.pageNumberFormat ?? f.numbering.format,
    header: sets[section ? Math.min(section, sections.length) : 0].header, footer: sets[section ? Math.min(section, sections.length) : 0].footer,
  });
}
function setups(): Record<string, N> {
  const out: Record<string, N> = {};
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) out[node.textContent] = shown(sectionAtPos(editor.state.doc, pos + 1));
    return !node.isTextblock;
  });
  return out;
}
const order = () => outline(editor.state.doc).map((e) => e.text).join(' ');
const sectionTotal = () => sectionAtPos(editor.state.doc, editor.state.doc.content.size) + 1;
const at = (title: string) => outline(editor.state.doc).find((e) => e.text === title)!.pos;
const step = (title: string, dir: -1 | 1) => editor.commands.moveChapter(at(title), dir);
const drag = (title: string, before: string | null) => editor.commands.moveChapterTo(at(title), before ? at(before) : outline(editor.state.doc).at(-1)!.end);
const caretIn = (text: string) => editor.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === text) editor.commands.setTextSelection(pos + 1); });

afterEach(() => { setRecordChanges(false); editor.destroy(); document.body.innerHTML = ''; });

const cols = (...content: N[]) => ({ type: 'columns', attrs: { count: 2, gapCm: 0.5 }, content });
const MOVES: [string, () => unknown, string, number, N[]?][] = [
  ['the landscape chapter down', () => step('Bed', 1), 'Soil Water Harvest Bed Storage', 3],
  ['the landscape chapter up', () => step('Bed', -1), 'Soil Bed Water Harvest Storage', 3],
  ['the chapter after it up', () => step('Harvest', -1), 'Soil Water Harvest Bed Storage', 3],
  ['the chapter before it down', () => step('Water', 1), 'Soil Bed Water Harvest Storage', 3],
  ['the landscape chapter to the front', () => drag('Bed', 'Soil'), 'Bed Soil Water Harvest Storage', 2],
  ['the landscape chapter to the end', () => drag('Bed', null), 'Soil Water Harvest Storage Bed', 2],
  ['a plain chapter past it to the end', () => drag('Soil', null), 'Water Bed Harvest Storage Soil', 3],
  ['a plain chapter past it to the front', () => drag('Storage', 'Soil'), 'Storage Soil Water Bed Harvest', 3],
  ['a chapter into the landscape section', () => drag('Soil', 'Plots'), 'Water Bed Soil Plots Harvest', 5,
    [...chapter('Soil'), ...chapter('Water'), ...chapter('Bed', S), ...chapter('Plots'), ...chapter('Harvest', S)]],
  ['the first chapter of a columns block that opens a section', () => step('Bed', 1), 'Soil Plots Bed Seeds Harvest', 3,
    [...chapter('Soil'), cols(...chapter('Bed', S), ...chapter('Plots'), ...chapter('Seeds')), ...chapter('Harvest', S)]],
];

describe('blocks moved across section breaks', () => {
  it.each(MOVES)('%s: each block keeps its page setup', (_name, move, result, sections, content) => {
    open(content ?? garden(), [bed, back]);
    const was = { doc: editor.getJSON(), store: plain(store), setups: setups() };
    expect(move()).toBe(true);
    expect(order()).toBe(result);
    expect(setups()).toEqual(was.setups);
    expect(sectionTotal()).toBe(sections);
    expect(store.sections).toHaveLength(sections - 1);
    const now = { doc: editor.getJSON(), store: plain(store) };
    editor.commands.undo();
    expect({ doc: editor.getJSON(), store: plain(store) }).toEqual({ doc: was.doc, store: was.store });
    editor.commands.redo();
    expect({ doc: editor.getJSON(), store: plain(store) }).toEqual(now);
  });

  it.each(['Soil', 'Bed', 'Storage'])('%s moved there and back leaves the sections as they were', (title) => {
    open(garden(), [bed, back]);
    const was = setups(), doc = editor.getJSON();
    const before = title === 'Soil' ? 'Water' : title === 'Bed' ? 'Harvest' : null;
    drag(title, title === 'Storage' ? 'Bed' : 'Storage');
    drag(title, before);
    expect(order()).toBe('Soil Water Bed Harvest Storage');
    expect(setups()).toEqual(was);
    expect(editor.getJSON()).toEqual(doc);
  });

  it('a part cut off counts on, the section that stays keeps its start and first page', () => {
    open(garden(), [bed, { ...back, pageNumberStart: 1, differentFirstPage: true }], { numbering: { start: 1, format: 'i' } });
    drag('Harvest', 'Soil');
    expect(store.first).toMatchObject({ differentFirstPage: false, orientation: 'portrait' });
    expect(store.sections.at(-1)).toMatchObject({ pageNumberStart: 1, differentFirstPage: true });
  });

  it('a paragraph joins the section it is moved into, the others keep theirs', () => {
    for (const [text, dir, joins] of [['Bed', -1, 'Water text'], ['Water text', 1, 'Bed'], ['Harvest', -1, 'Bed text']] as const) {
      open(garden(), [bed, back]);
      const was = setups();
      caretIn(text);
      expect(editor.commands.moveBlock(dir)).toBe(true);
      expect(setups()).toEqual({ ...was, [text]: was[joins] });
      expect(sectionTotal()).toBe(3);
      if (joins !== 'Bed text') editor.destroy();
    }
  });

  it.each([true, false])('a recorded move shows the right pages, settled too (accept %s)', async (accept) => {
    open(garden(), [bed, back]);
    const was = setups(), doc = editor.getJSON();
    setRecordChanges(true);
    step('Bed', 1);
    await Promise.resolve();
    expect(setups()).toEqual(was);
    expect(order()).toBe('Soil Water Bed Harvest Bed Storage');
    setRecordChanges(false);
    if (accept) editor.commands.acceptRevisions(true); else editor.commands.rejectRevisions(true);
    expect(setups()).toEqual(was);
    expect(order()).toBe(accept ? 'Soil Water Harvest Bed Storage' : 'Soil Water Bed Harvest Storage');
    if (!accept) expect(editor.getJSON()).toEqual(doc);
  });

  it.each(['Soil', 'Bed', 'Storage'])('%s deleted leaves every other chapter its page setup', (title) => {
    const content = [...chapter('Soil'), ...chapter('Bed', S), ...chapter('Storage', S)];
    open(content, [bed, back]);
    const was = setups(), store0 = plain(store), doc = editor.getJSON();
    editor.commands.deleteChapter(at(title));
    for (const [text, setup] of Object.entries(setups())) expect(setup, text).toEqual(was[text]);
    editor.commands.undo();
    expect([editor.getJSON(), plain(store)]).toEqual([doc, store0]);
  });
});

/** Selects from `a` characters into the block `from` to `b` into the block `to` (its end without). */
function select(from: string, to: string, a = 0, b = to.length) {
  const pos = (text: string) => { let p = -1; editor.state.doc.descendants((n, o) => { if (p < 0 && n.isTextblock && n.textContent === text) p = o + 1; }); return p; };
  editor.commands.setTextSelection({ from: pos(from) + a, to: pos(to) + b });
}
const copied = () => editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML;
const paste = (html: string) => editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
const cut = () => { const html = copied(); editor.commands.deleteSelection(); return html; };
const pasteAfter = (text: string, html: string) => { select(text, text, text.length); editor.commands.splitBlock(); paste(html); };
const foreign = '<h1 data-section-break="true" data-break-before="page">Other</h1><p>Other text</p><h1 data-section-break="true">More</h1><p>More text</p>';

// What is done, the blocks that take the page setup of another one, and the sections left.
const EDITS: [string, () => unknown, Record<string, string>, number][] = [
  ['the landscape chapter cut and pasted further down', () => { select('Bed', 'Bed text'); pasteAfter('Storage text', cut()); }, { Bed: 'Storage', 'Bed text': 'Storage' }, 3],
  ['the landscape chapter cut and pasted further up', () => { select('Bed', 'Bed text'); pasteAfter('Soil text', cut()); }, { Bed: 'Soil', 'Bed text': 'Soil' }, 3],
  ['the landscape chapter cut and pasted in place', () => { select('Bed', 'Bed text'); paste(cut()); }, {}, 3],
  ['a chapter with a page break put in an emptied section', () => { select('Bed', 'Bed text'); cut(); paste('<h1 data-break-before="page">Bed</h1><p>Bed text</p>'); }, {}, 3],
  ['a portrait chapter cut and pasted into the landscape one', () => { select('Water', 'Water text'); pasteAfter('Bed text', cut()); }, { Water: 'Bed', 'Water text': 'Bed' }, 3],
  ['two sections copied to the end', () => { select('Bed', 'Harvest text'); const html = copied(); pasteAfter('Storage text', html); }, { Bed: 'Storage', 'Bed text': 'Storage' }, 3],
  ['chapters with sections from another document', () => pasteAfter('Water text', foreign), { Other: 'Water', 'Other text': 'Water', More: 'Water', 'More text': 'Water' }, 3],
  ['a saved text with a section', () => { select('Water text', 'Water text', 10); editor.commands.splitBlock(); insertAutoTextEntry(editor, { content: chapter('Kept', S) }); }, { Kept: 'Water', 'Kept text': 'Water' }, 3],
  ['text deleted across a section break', () => { select('Water', 'Bed', 2, 1); cut(); }, { Waed: 'Water' }, 3],
  ['text deleted across a whole section', () => { select('Water', 'Harvest', 2, 1); cut(); }, { Waarvest: 'Water' }, 2],
  ['text typed over a section break', () => { select('Water', 'Bed', 2, 1); editor.view.dispatch(editor.state.tr.insertText('X')); }, { WaXed: 'Water' }, 3],
  ['chapters pasted over a section break', () => { select('Water', 'Bed', 2, 1); paste('<p>one</p><p>two</p><p>three</p>'); }, { Waone: 'Water', two: 'Water', threeed: 'Water' }, 3],
  ['a recorded deletion across a section break, accepted', async () => { setRecordChanges(true); select('Water', 'Bed', 2, 1); cut(); await Promise.resolve(); setRecordChanges(false); editor.commands.acceptRevisions(true); }, { Waed: 'Water' }, 3],
  ['a section written by the assistant', () => { select('Soil text', 'Soil text', 9); editor.commands.splitBlock(); insertAtCursor(editor, foreign); }, { Other: 'Soil', 'Other text': 'Soil', More: 'Soil', 'More text': 'Soil' }, 5],
  ['a section break set on a paragraph', () => { select('Bed text', 'Bed text'); editor.commands.updateAttributes('paragraph', { sectionBreak: true }); }, {}, 4],
  ['everything deleted', () => { editor.commands.selectAll(); editor.commands.deleteSelection(); }, { '': 'Soil' }, 1],
];

describe('text cut, pasted or deleted across section breaks', () => {
  it.each(EDITS)('%s: every other block keeps its page setup', async (_name, edit, takes, sections) => {
    open(garden(), [bed, back]);
    const was = { doc: editor.getJSON(), store: plain(store), setups: setups() };
    await edit();
    for (const [text, setup] of Object.entries(setups())) if (text || takes['']) expect(setup, text).toEqual(was.setups[takes[text] ?? text]);
    expect(Object.keys(setups())).toEqual(expect.arrayContaining(Object.keys(takes)));
    expect([sectionTotal(), store.sections.length]).toEqual([sections, sections - 1]);
    const now = { doc: editor.getJSON(), store: plain(store) };
    let steps = 0;
    while (steps < 9 && JSON.stringify(editor.getJSON()) !== JSON.stringify(was.doc)) { editor.commands.undo(); steps++; }
    expect({ doc: editor.getJSON(), store: plain(store) }).toEqual({ doc: was.doc, store: was.store });
    while (steps--) editor.commands.redo();
    expect({ doc: editor.getJSON(), store: plain(store) }).toEqual(now);
  });
});

describe('a section break put in', () => {
  const breakAt = (text: string, start: SectionStart = 'nextPage') => { caretIn(text); return insertSectionBreak(editor, store.sections, start); };

  it.each([['history', 'nextPage'], ['history', 'odd'], ['session', 'nextPage'], ['session', 'odd']] as const)('leaves the later sections their setups through undo and redo (%s, %s)', (undo, start) => {
    open(garden(), [bed, back]);
    const session = undo === 'session' ? attachYjsUndo(editor) : null;
    const doc = editor.getJSON(), before = setups();
    breakAt('Water', start);
    const opened = setups();
    expect(opened).toEqual(before);
    expect(store.sections).toHaveLength(3);
    editor.commands.undo();
    expect([editor.getJSON(), setups(), store.sections.length]).toEqual([doc, before, 2]);
    editor.commands.redo();
    expect([sectionTotal(), setups(), store.sections.length]).toEqual([4, opened, 3]);
    session?.detach();
  });

  // The app's control writes the returned sets, which the next change would land on their own.
  it.each([['history', 'odd'], ['history', 'continuous'], ['session', 'odd'], ['session', 'continuous']] as const)('begins another way in one undo step (%s, %s)', (undo, start) => {
    open(start === 'odd' ? garden().map((b) => (b.attrs?.sectionBreak ? { ...b, attrs: { ...b.attrs, breakBefore: null } } : b)) : garden(),
      [bed, start === 'odd' ? back : { ...back, startsOn: 'odd' }]);
    const session = undo === 'session' ? attachYjsUndo(editor) : null;
    const state = () => plain([editor.getJSON(), setups(), store.sections.map((s) => s.startsOn ?? null)]);
    const before = state();
    store = { ...store, sections: setSectionStart(editor, store.sections, 2, start)! };
    flushPending();
    const after = state();
    expect(after[2]).toEqual([null, start === 'odd' ? 'odd' : null]);
    editor.commands.undo();
    expect(state()).toEqual(before);
    editor.commands.redo();
    expect(state()).toEqual(after);
    session?.detach();
  });

  // Two clients (yjsSections.ts): the entries of the sections keep to their sections.
  it('beside another client’s header edit, break and page setup keeps each header at its section', () => {
    const uid = (s: HfSet, id: string): HfSet => ({ ...s, uid: id });
    const [one, two, three] = ['one', 'two', 'three'].map((id) => uid({ ...EMPTY_HF_SET, header: zone(id) }, id));
    const doc = new Y.Doc(), a = doc.getMap<unknown>('state');
    const put = (m: Y.Map<unknown>, now: HfSet[], was: HfSet[], steps: StateStep[]) => {
      for (const [k, v] of zoneWrites(m, was, now, steps, (v) => v)) m.set(k, v);
      for (const [k, v] of sectionEntries(now, m)) if (JSON.stringify(m.get(k)) !== JSON.stringify(v)) m.set(k, v);
    };
    put(a, [one, two], [], []);
    for (const s of [one, two]) a.set(`hf:${s.uid}:header`, s.header);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const b = other.getMap<unknown>('state');
    put(a, [one, three, two], [one, two], [new StateStep('hf:2:header', two.header, three.header), new StateStep('hf:3:header', null, two.header)]);
    put(b, [one, two], [one, two], [new StateStep('hf:2:header', two.header, zone('typed'))]);
    put(b, [uid(linked, 'zero'), one, two], [one, two], [
      new StateStep('hf:2:header', zone('typed'), one.header), new StateStep('hf:3:header', null, zone('typed'))]);
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    for (const m of [a, b]) {
      const zones = zonesFrom(m, [], { sets: [], zone: () => null }, (v) => v);
      expect(sectionsIn(m).map((s) => s.uid)).toEqual(['zero', 'one', 'three', 'two']);
      expect([2, 3, 4].map((i) => zones.get(`hf:${i}:header`))).toEqual([one.header, three.header, zone('typed')]);
    }
  });

  it('drops a set the text has no section for', () => {
    open(chapter('Soil').concat(chapter('Water')), [bed]);
    breakAt('Water');
    expect(plain(setups().Water)).toEqual(setups().Soil);
    expect(JSON.stringify(store.sections)).not.toContain('Beds');
  });

  it.each([['docx', buildDocx, importDocx], ['odt', buildOdt, importOdt]] as const)('a set without a section stays out of the %s', async (_ext, build, read) => {
    const stale = { ...bed, differentOddEven: true, headerEven: zone('Even') };
    const own = { ...EMPTY_HF_SET, header: zone('Garden') };
    const res = await read(await build({ type: 'doc', content: chapter('Soil') } as N, undefined, 'portrait', { ...own, sections: [own, stale] } as N)) as N;
    expect(res.hfSections).toHaveLength(1);
    expect(res.hfSections[0].differentOddEven).toBe(false);
    expect(JSON.stringify(res.hfSections)).not.toMatch(/Beds/);
  });
});
