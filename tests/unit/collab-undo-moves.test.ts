// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import * as Y from 'yjs';
import { extensions } from '../../src/lib/editor/extensions';
import { applyRemote, attachYjsUndo, type YjsUndo } from '../../src/lib/editor/undoYjs';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

// Two clients split, join and type in one paragraph, then undo and redo in turn. Expected is
// plain text whose letters and paragraph ends each show or not by the step that put them there.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

type Step = { on: boolean };
type Client = { ed: Editor; undo: YjsUndo; ydoc: Y.Doc; out: Uint8Array[]; done: Step[]; undone: Step[] };
const cs: Client[] = [];
afterEach(() => { for (const c of cs.splice(0)) { c.undo.detach(); c.ed.destroy(); } });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const TEXT = ['mno.', 'abcdefgh', 'tuv.'];

async function relay() {
  for (let n = 0; n < 30; n++) {
    await Promise.resolve(); await Promise.resolve();
    const [a, b] = cs.map((c) => c.out.splice(0));
    if (!a.length && !b.length) return;
    for (const u of a) applyRemote(cs[1].ydoc, u, 'relay');
    for (const u of b) applyRemote(cs[0].ydoc, u, 'relay');
  }
  throw new Error('the clients kept sending');
}
const shown = (ed: Editor) => { const out: string[] = []; ed.state.doc.forEach((n) => { if (n.isTextblock) out.push(n.textBetween(0, n.content.size, '', (l) => (l.type.name === 'image' ? '#' : '^'))); }); return out.join('¶'); };

function open(texts: string[], content: object = { type: 'doc', content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }) {
  for (let i = 0; i < 2; i++) {
    const ed = new Editor({ extensions, content });
    const ydoc = new Y.Doc();
    ydoc.clientID = 100 + i;
    if (i) Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(cs[0].ydoc), 'relay');
    const undo = attachYjsUndo(ed, ydoc);
    undo.setRepairer(() => i === 0);
    const c: Client = { ed, undo, ydoc, out: [], done: [], undone: [] };
    ydoc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'relay') c.out.push(u); });
    cs.push(c);
  }
}

// `A¶d` splits behind d, `BXYd` types XY behind d, `B>XYa` before a, `A<a` joins a's paragraph to the one before,
// `B-de` deletes, `A=g` makes g's paragraph a heading, `A#b` and `A^b` put a picture and a footnote behind b; `uA`, `rA` undo and redo; between brackets nothing is relayed.
async function run(steps: string, ends = true) {
  open(TEXT);
  const chars: { ch: string; by?: Step; gone: Step[] }[] = [...TEXT.join('¶')].map((ch) => ({ ch, gone: [] }));
  const live = (c: (typeof chars)[number]) => (!c.by || c.by.on) && !c.gone.some((s) => s.on);
  let held = false;
  for (const tok of steps.split(' ')) {
    if (tok === '(') { held = true; continue; }
    if (tok === ')') held = false;
    else if (/^[ur]/.test(tok)) {
      const c = cs[tok[1] === 'A' ? 0 : 1], back = tok[0] === 'u';
      const s = (back ? c.done : c.undone).pop()!;
      s.on = !back;
      (back ? c.undone : c.done).push(s);
      c.undo.undoManager[back ? 'undo' : 'redo']();
    } else {
      const c = cs[tok[0] === 'A' ? 0 : 1], s: Step = { on: true };
      const what = tok[1] === '-' ? tok.slice(2) : tok.at(-1)!, i = chars.findIndex((x) => x.ch === what[0]);
      let pos = 0;
      c.ed.state.doc.descendants((n, p) => { if (n.isText && n.text!.includes(what[0])) pos = p + n.text!.indexOf(what[0]) + 1; });
      c.ed.commands.setTextSelection(pos);
      c.undo.undoManager.lastChange = 0;
      if (tok[1] === '-') {
        for (const x of chars) if (what.includes(x.ch)) x.gone.push(s);
        c.ed.view.dispatch(c.ed.state.tr.delete(pos - 1, pos - 1 + what.length));
      } else if (tok[1] === '=') {
        c.ed.commands.setHeading({ level: 1 });
      } else if (tok[1] === '<') {
        chars.slice(0, i).findLast((x) => x.ch === '¶' && live(x))!.gone.push(s);
        c.ed.view.dispatch(c.ed.state.tr.join(pos - 2));
      } else {
        const ahead = tok[1] === '>', text = tok.slice(ahead ? 2 : 1, -1);
        if (ahead) c.ed.commands.setTextSelection(pos - 1);
        chars.splice(ahead ? i : i + 1, 0, ...[...text].map((ch) => ({ ch, by: s, gone: [] })));
        if (text === '#') c.ed.commands.setImage({ src: PNG, width: 8, height: 6 } as never);
        else if (text === '^') c.ed.commands.insertNote('footnote');
        else if (text === '¶') c.ed.commands.splitBlock();
        else for (const ch of text) { c.ed.view.dispatch(c.ed.state.tr.insertText(ch)); if (!held) await relay(); }
      }
      c.done.push(s);
      c.undone = [];
    }
    if (held) continue;
    await relay();
    const want = chars.filter(live).map((x) => x.ch).join('');
    const read = (text: string) => (ends ? text : text.replaceAll('¶', ''));
    for (const c of cs) expect(read(shown(c.ed)), `${steps}, after ${tok}`).toBe(read(want));
  }
}

describe('undo and redo around a split or join another client worked in', () => {
  for (const steps of [
    'BXYd A¶b uB uA rA rB', 'BXYd A¶b uA rA uB rB uA uB', '( BXYd A¶b ) uB uA rA rB',
    'BXYd A¶X uA uB rB', 'A¶b BXYb uA uB', 'BXYd A¶d uA uB', 'A¶d BXYf uA rA uB uA',
    'BXYd A<a uA rA uB uA', 'A<a BXYd uB uA rB rA', 'BXYh A<a uB rB uA rA',
    'B-de A¶b uB uA rA rB', 'B-de A¶f uB rB', 'A¶d B-ef uB uA rA rB',
    'B¶f A¶b uB uA rB rA', 'A¶d B¶b uA uB rB rA', 'B<a A¶d uB rB uA uB', 'BXYd A-dXYe uA rA',
    'BXYd A#b uB uA rA rB', 'BXYd A#b uA rA uB uA', 'A#d BXYf uB uA rB rA', 'BXYd A^b uB uA rA rB', 'A^d BXYf uA rA uB uA', 'BXYd A#b B¶f uA uB',
    'B-cde uB rB uB rB', 'A^d B-cd^e uB rB uB rB', 'B>XYa A¶Y uA rA', 'A¶d uA ( rA uA ) B-de uB',
    'A-abcd B-mn uA A¶b B<c uB A<c rB', 'A-abcd uA A¶b A¶a uA B<c uB A<c rB',
    // What came back behind text that was copied and then cut up stands behind all of it.
    'A-g A=a uA AXYb uA uA rA rA', 'AXYb A=a uA A-c uA uA rA', 'A-g A=a uA rA uA AXYb uA uA rA',
  ]) it(steps, () => run(steps));
  // A paragraph's end may stay: the other took the emptied one away, or moved its text on.
  for (const steps of ['B-abcdefgh A<t uB rB uB', 'B<a A<t uB A=a rB uA rA']) it(steps, () => run(steps, false));
});

// A keeps the end of B's split copy where it is in the new document and drops its start.
it("a new document's text stays where it was put, also around text the other's Enter copied", async () => {
  const words = 'Lorem ipsum dolor sit amet, consectetur elit. ';
  open(Array.from({ length: 12 }, (_, i) => `P${i} ${words.repeat(3)}`));
  const [a, b] = cs;
  let at = 0;
  b.ed.state.doc.descendants((n, p) => { if (n.isText && n.text!.startsWith('P7 ')) at = p + 10; });
  b.ed.chain().setTextSelection(at).splitBlock().run();
  await relay();
  const want = Array.from({ length: 16 }, (_, i) => `C${i} ${words.repeat(2)}`);
  a.ed.commands.setContent({ type: 'doc', content: want.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
  await relay();
  for (const c of cs) expect(shown(c.ed)).toBe(want.join('¶'));
});

it('undoing a deletion over two paragraphs gives each its own indent back', async () => {
  open(TEXT);
  const { ed, undo } = cs[0];
  ed.chain().setTextSelection(7).updateAttributes('paragraph', { indent: 2 }).run();
  await relay();
  const was = ed.state.doc.toJSON();
  undo.undoManager.clear();
  ed.view.dispatch(ed.state.tr.delete(1, 10));
  await relay();
  undo.undoManager.undo();
  await relay();
  for (const c of cs) expect(c.ed.state.doc.toJSON()).toEqual(was);
});

// One client alone, in its own text or the other's; the other types in a paragraph the first
// never enters and takes that back. Undoing everything gives the start, redoing it the end.
async function alone(seed: number, who: number) {
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  open([...TEXT, 'fence.']);
  const { ed, undo, ydoc } = cs[who], um = undo.undoManager, other = cs[1 - who];
  const state = () => JSON.stringify(ed.state.doc.toJSON());
  ed.chain().setTextSelection(7).updateAttributes('paragraph', { indent: 2 }).run();
  await relay();
  um.clear();
  const start = state();
  for (let i = 0; i < 8; i++) {
    um.lastChange = 0;
    const end = ed.state.doc.content.size - ed.state.doc.lastChild!.nodeSize - 1, from = 1 + Math.floor(random() * end), to = Math.min(end, from + Math.floor(random() * 8));
    const k = Math.floor(random() * 8);
    ed.commands.setTextSelection(k > 3 && k < 7 ? { from, to } : from);
    if (k < 2) ed.commands.splitBlock();
    else if (k === 2 || k === 4) ed.view.dispatch(ed.state.tr.insertText('XY'));
    else if (k === 3) ed.commands.joinBackward();
    else if (k < 7) ed.commands.deleteSelection();
    else if (random() < 0.5) um.undo();
    else um.redo();
    if (i === 3) other.ed.view.dispatch(other.ed.state.tr.insertText('Z', other.ed.state.doc.content.size - 1));
    if (i === 5) other.undo.undoManager.undo();
    // A line back up sends all of it again.
    if (i === 4) applyRemote(ydoc, Y.encodeStateAsUpdate(other.ydoc), 'relay');
    await relay();
  }
  const steps = um.undoStack.length, done = state();
  while (um.undoStack.length) um.undo();
  await relay();
  if (state() !== start) return 'undo';
  while (um.undoStack.length < steps && um.redoStack.length) um.redo();
  await relay();
  return state() !== done ? 'redo' : cs.some((c) => shown(c.ed) !== shown(ed)) ? 'apart' : '';
}

it('one client alone undoes everything to the start and redoes it to the end', async () => {
  const wrong: string[] = [];
  // After the range: the other took the text of a deletion over two paragraphs for its own, left
  // behind; then letters restored beside each other changed places, or beside deleted ones.
  for (const seed of [...Array.from({ length: 28 }, (_, i) => i + 23), 5, 75, 78, 133, 220, 64, 65, 408, 752, 18, 579, 866, 1132, 1499, 1702, 1708].map((n) => n * 7919).concat(169)) for (const who of [0, 1]) {
    const how = await alone(seed, who);
    if (how) wrong.push(`${seed}/${who} ${how}`);
    for (const c of cs.splice(0)) { c.undo.detach(); c.ed.destroy(); }
  }
  expect(wrong).toEqual([]);
});

// Typing into a word and then over both its halves deletes it in parts, which an undo puts back
// side by side as one item: a redo takes all of it out, also once the steps around it wrote it anew.
it('redoes typing over a word typed into', async () => {
  open(['abcdefgh', 'ijklmnop']);
  const [{ ed, undo: { undoManager: um } }] = cs, states = [shown(ed)];
  const step = async (...edits: (() => unknown)[]) => { um.lastChange = 0; for (const f of edits) f(); await relay(); states.push(shown(ed)); };
  const over = (text: string, from: number, to: number) => () => ed.view.dispatch(ed.state.tr.insertText(text, from, to));
  const split = (at: number) => () => ed.chain().setTextSelection(at).splitBlock().run();
  await step(split(2));
  await step(over('XYZW', 9, 9), over('UV', 7, 18));
  await step(split(4));
  await step(over('', 4, 17));
  expect(um.undoStack.length).toBe(4);
  for (const was of states.slice(0, -1).reverse()) { um.undo(); await relay(); expect(shown(ed)).toBe(was); }
  for (const was of states.slice(1)) { um.redo(); await relay(); expect(cs.map((c) => shown(c.ed))).toEqual([was, was]); }
});

it('opens a step of its own for an edit right after an undo or redo', async () => {
  for (const redo of [false, true]) {
    open(['abcdefgh', 'ijklmnop']);
    const [{ ed, undo: { undoManager: um } }] = cs, states = [shown(ed)];
    const list = () => ed.chain().setTextSelection({ from: 2, to: 10 }).toggleBulletList().run();
    ed.chain().setTextSelection(11).joinBackward().run();
    states.push(shown(ed));
    list();
    um.undo();
    if (redo) { um.undo(); um.redo(); }
    list();
    await relay();
    for (const was of states.reverse()) { um.undo(); await relay(); expect(cs.map((c) => shown(c.ed))).toEqual([was, was]); }
    expect(um.undoStack.length).toBe(0);
    for (const c of cs.splice(0)) { c.undo.detach(); c.ed.destroy(); }
  }
});

// A paragraph another client rewrites lives on as a copy; once that is deleted, Yjs may collect
// it, and an undo follows the trail there. `d` deletes the word, `t` types before it, `b` bolds
// it, `l` toggles a list, `h` makes a heading, `s` splits before it, `j` joins, `x` deletes its block.
describe('an undo whose paragraph, or the one beside it, was copied, deleted and collected', () => {
  const act = (c: Client, op: string, w: string) => {
    let pos = -1;
    c.ed.state.doc.descendants((n, p) => { if (pos < 0 && n.isText && n.text!.includes(w)) pos = p + n.text!.indexOf(w); });
    c.undo.undoManager.lastChange = 0;
    const { tr } = c.ed.state, $p = c.ed.state.doc.resolve(pos), to = c.ed.chain().setTextSelection(pos);
    if (op === 'd') c.ed.view.dispatch(tr.delete(pos, pos + w.length));
    else if (op === 'x') c.ed.view.dispatch(tr.delete($p.before(1), $p.after(1)));
    else if (op === 't') to.insertContent('zz ').run();
    else if (op === 'b') to.setTextSelection({ from: pos, to: pos + w.length }).toggleBold().run();
    else if (op === 'l') to.toggleBulletList().run();
    else if (op === 'h') to.setHeading({ level: 1 }).run();
    else if (op === 's') to.splitBlock().run();
    else to.joinBackward().run();
  };
  // `+` holds the relay back.
  for (const [name, steps, left] of [
    ['its paragraph', 'At:alpha Ad:enough Bl:delta At:foxtrot uA At:golf Bx:delta', 'alpha bravo charlie.'],
    ['the text beside it', 'Aj:delta+ Aj:hotel Bs:charlie Ah:bravo+ At:foxtrot+ Bl:foxtrot uA Ab:foxtrot Bx:foxtrot', ''],
  ]) it(name, async () => {
    open(['alpha bravo charlie.', 'delta enough foxtrot.', 'golf hotel india.']);
    const [{ ed, undo: { undoManager: um } }, b] = cs;
    for (const s of steps.split(' ')) {
      if (s === 'uA') um.undo();
      else act(cs[s[0] === 'A' ? 0 : 1], s[1], s.slice(3).replace('+', ''));
      if (!s.endsWith('+')) await relay();
    }
    const before = JSON.stringify(ed.getJSON()), same = () => expect(JSON.stringify(b.ed.getJSON())).toBe(JSON.stringify(ed.getJSON()));
    while (um.undoStack.length) { um.undo(); await relay(); same(); }
    expect(shown(ed)).toContain(left);
    expect(shown(ed)).not.toContain('zz');
    while (um.redoStack.length) { um.redo(); await relay(); same(); }
    expect(JSON.stringify(ed.getJSON())).toBe(before);
  });
});

// A recount appended to an edit goes off the history on its own, not the edit with it.
describe('an edit that makes the editor recount something', () => {
  const caption = (c: Client, text: string, at: number) => {
    c.ed.commands.setTextSelection(at);
    c.undo.undoManager.lastChange = 0;
    c.ed.commands.insertCaption({ category: 'figure', label: 'Figure', separator: ': ', text, above: false });
  };
  const numbers = (ed: Editor) => { const out: string[] = []; ed.state.doc.descendants((n, _p, parent) => { if (n.type.name === 'sequenceField') out.push(`${n.attrs.number}${parent!.textContent.slice(-1)}`); }); return out.join(' '); };
  const all = async (want: string) => { await relay(); expect(cs.map((c) => numbers(c.ed))).toEqual([want, want]); };
  it('is undone and redone: a caption before the other\'s and before an own one', async () => {
    open(TEXT);
    await relay();
    caption(cs[1], 'x', 16); await all('1x');
    caption(cs[0], 'y', 8); await all('1y 2x');
    caption(cs[0], 'z', 1); await all('1z 2y 3x');
    const um = cs[0].undo.undoManager;
    um.undo(); await all('1y 2x');
    um.undo(); await all('1x');
    expect(um.undoStack).toHaveLength(0);
    um.redo(); await all('1y 2x');
    um.redo(); await all('1z 2y 3x');
  });
  it('is undone and redone: a number typed into a cell a formula adds up', async () => {
    open(TEXT);
    const row = (text: string, formula: string | null = null) => ({ type: 'tableRow', content: [{ type: 'tableCell', attrs: { formula }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }] });
    cs[0].ed.commands.insertContentAt(0, { type: 'table', content: [row('1'), row('2'), row('3', '=SUM(A1:A2)')] });
    cs[0].undo.undoManager.clear();
    const both = async (want: string) => { await relay(); expect(cs.map((c) => c.ed.state.doc.firstChild!.textContent)).toEqual([want, want]); };
    await both('123');
    cs[0].ed.view.dispatch(cs[0].ed.state.tr.insertText('4', 5));
    await both('14216');
    cs[0].undo.undoManager.undo(); await both('123');
    cs[0].undo.undoManager.redo(); await both('14216');
  });
});

// Two leaves side by side are two elements, whoever put them there; a note keeps its anchor's
// kind and place as long as another's text is in it. `|` ends the body, notes as anchor:text.
describe('undo beside another client\'s note or picture', () => {
  const inline = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.descendants((n) => {
      if (n.type.name === 'noteSection') out.push('|');
      else if (n.isText) out.push(n.text!);
      else if (n.type.name === 'noteRef' || n.type.name === 'note') out.push(n.attrs.kind[0] + n.attrs.text);
      else if (n.type.name === 'image') out.push(`#${n.attrs.width}`);
    });
    return out.join(' ');
  };
  const put = async (i: number, what: 'note' | 'picture', text: string, at = 4) => {
    const { ed, undo } = cs[i];
    undo.undoManager.lastChange = 0;
    ed.commands.setTextSelection(at);
    if (what === 'note') { ed.commands.insertNote('endnote'); ed.commands.insertContent(text); }
    else ed.commands.insertContent({ type: 'image', attrs: { src: PNG, width: +text } });
    await relay();
  };
  const all = async (want: string) => { await relay(); expect(cs.map((c) => inline(c.ed))).toEqual([want, want]); };
  for (const [what, x, y, both, first, second] of [
    ['note', 'xx', 'yy', 'mno ei eii . | ei yy eii xx', 'mno ei . | ei xx', 'mno ei . | ei yy'],
    ['picture', '11', '22', 'mno #22 #11 .', 'mno #11 .', 'mno #22 .'],
  ] as const) it(`takes back one's own ${what}, before or behind the other's`, async () => {
    open(['mno.']);
    await put(1, what, x);
    await put(0, what, y);
    await all(both);
    cs[1].undo.undoManager.undo(); await all(second);
    cs[1].undo.undoManager.redo(); await all(both);
    cs[0].undo.undoManager.undo(); await all(first);
    cs[0].undo.undoManager.redo(); await all(both);
  });
  it('leaves an own note the other wrote in as it is, without one\'s own text', async () => {
    open(['mnopq.']);
    await put(1, 'note', 'xx');
    const { ed } = cs[0];
    ed.view.dispatch(ed.state.tr.insertText('yy', ed.state.doc.content.size - 2));
    await all('mno ei pq. | ei xxyy');
    cs[1].undo.undoManager.undo(); await all('mno ei pq. | ei yy');
    cs[1].undo.undoManager.redo(); await all('mno ei pq. | ei xxyy');
  });
  // The note came in with blocks of its own: undoing them takes the anchor along, and the note after it.
  const ref = { type: 'noteRef', attrs: { id: 'n1', kind: 'endnote' } }, own = { type: 'paragraph', content: [{ type: 'text', text: 'own' }, ref] };
  for (const [name, block] of [['a list', { type: 'bulletList', content: [{ type: 'listItem', content: [own] }] }],
    ['a table', { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [own] }] }] }]] as const) it(`leaves a note the other wrote in that came with ${name}`, async () => {
    open(['mno.', 'tuv.']);
    const [a, b] = cs, at = 5;
    a.ed.view.dispatch(a.ed.state.tr.insert(a.ed.state.doc.content.size, a.ed.schema.nodeFromJSON({ type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'endnote' }, content: [{ type: 'text', text: 'xx' }] }] }))
      .insert(at, a.ed.schema.nodeFromJSON(block)));
    await all('mno. own ei tuv. | ei xx');
    b.ed.view.dispatch(b.ed.state.tr.insertText('yy', b.ed.state.doc.content.size - 2));
    await all('mno. own ei tuv. | ei xxyy');
    a.undo.undoManager.undo(); await all('mno. ei tuv. | ei yy');
    a.undo.undoManager.redo(); await all('mno. own ei tuv. | ei xxyy');
  });
});

// A deletes text, B what held it; both undo, in either order.
describe('undoing a deletion in what the other deleted since', () => {
  const p = (...content: object[]) => ({ type: 'paragraph', content }), text = (t: string, ...marks: string[]) => ({ type: 'text', text: t, marks: marks.map((type) => ({ type })) });
  const cell = (...content: object[]) => ({ type: 'tableCell', content }), row = (...content: object[]) => ({ type: 'tableRow', content });
  const item = (...content: object[]) => ({ type: 'listItem', content: [p(...content)] });
  const WORD = [text('de'), text('fg', 'bold'), text('hi')], END = p(text('end'));
  const table = (...cells: object[]) => ({ type: 'table', content: [row(cell(p(text('a'))), cell(p(text('b')))), row(...cells)] });
  for (const [name, block, box] of [
    ['a row', table(cell(p(text('c'))), cell(p(...WORD))), 'tableRow'], ['a row with nothing else in it', table(cell(p()), cell(p(...WORD))), 'tableRow'],
    ['a table', table(cell(p(text('c'))), cell(p(...WORD))), 'table'], ['a list', { type: 'bulletList', content: [item(text('x')), item(...WORD), item(text('y'))] }, 'bulletList'],
    ['a list item', { type: 'bulletList', content: [item(text('x')), item(...WORD), item(text('y'))] }, 'listItem'],
  ] as const) for (const part of ['defghi', 'efgh']) for (const first of [0, 1]) it(`${name}, ${part}, ${'AB'[first]} undoes first`, async () => {
    open([], { type: 'doc', content: [p(text('start')), block, END] });
    const [a, b] = cs, start = a.ed.getJSON();
    let at = 0;
    a.ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'defghi') at = pos + 1 + 'defghi'.indexOf(part); });
    a.ed.view.dispatch(a.ed.state.tr.delete(at, at + part.length)); await relay();
    const cut = b.ed.getJSON(), $at = b.ed.state.doc.resolve(at);
    let d = $at.depth;
    while ($at.node(d).type.name !== box) d--;
    b.ed.view.dispatch(b.ed.state.tr.delete($at.before(d), $at.after(d))); await relay();
    cs[first].undo.undoManager.undo(); await relay();
    cs[1 - first].undo.undoManager.undo(); await relay();
    expect(cs.map((c) => c.ed.getJSON())).toEqual([start, start]);
    a.undo.undoManager.redo(); await relay();
    expect([start, cut]).toContainEqual(b.ed.getJSON());
    expect(a.ed.getJSON()).toEqual(b.ed.getJSON());
  });
  const drop = (c: Client, word: string, name: string) => {
    let $at = c.ed.state.doc.resolve(0);
    c.ed.state.doc.descendants((n, pos) => { if (n.isText && n.text!.includes(word)) $at = c.ed.state.doc.resolve(pos); });
    let d = $at.depth;
    while ($at.node(d).type.name !== name) d--;
    c.ed.view.dispatch(c.ed.state.tr.delete($at.before(d), $at.after(d)));
  };
  // Such a cut writes the rest of the cell again: what comes back must not stand beside it.
  it('a cut over a note and a formula comes back once, the note with its text', async () => {
    const word = p(text('de'), { type: 'noteRef', attrs: { id: 'n1', kind: 'endnote' } }, text('f'), { type: 'formula', attrs: { latex: 'x' } }, text('gh'));
    open([], { type: 'doc', content: [table(cell(p(text('c'))), cell(word)), END, { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'endnote' }, content: [text('body')] }] }] });
    const [a, b] = cs, start = a.ed.getJSON();
    let at = 0;
    a.ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'de') at = pos + 1; });
    a.ed.view.dispatch(a.ed.state.tr.delete(at, at + 5)); await relay();
    drop(b, 'c', 'tableRow'); await relay();
    a.undo.undoManager.undo(); await relay();
    b.undo.undoManager.undo(); await relay();
    expect(cs.map((c) => c.ed.getJSON())).toEqual([start, start]);
  });
  it('text made a list item stays when the table around it went and came back', async () => {
    open([], { type: 'doc', content: [table(cell(p(text('c'))), cell(p(...WORD))), END] });
    const [a, b] = cs;
    let at = 0;
    a.ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'de') at = pos; });
    a.ed.commands.setTextSelection(at); a.ed.commands.toggleBulletList(); await relay();
    drop(b, 'c', 'table'); await relay();
    a.undo.undoManager.undo(); await relay();
    b.undo.undoManager.undo(); await relay();
    for (const c of cs) expect(c.ed.getText().match(/defghi/g)).toHaveLength(1);
  });
  it('a row comes back with a table that had come back and gone once more', async () => {
    open([], { type: 'doc', content: [p(text('start')), table(cell(p(text('c'))), cell(p(...WORD))), END] });
    const [a, b] = cs, start = a.ed.getJSON();
    drop(a, 'c', 'tableRow'); await relay();
    drop(b, 'b', 'table'); await relay();
    for (const c of [b, null, a, b]) { if (c) c.undo.undoManager.undo(); else b.undo.undoManager.redo(); await relay(); }
    expect(cs.map((c) => c.ed.getJSON())).toEqual([start, start]);
  });
});

// Rows sorted, a paragraph dragged: each goes and comes as a whole, so the undo finds what the
// other did in it. Rows as `text^note`, joined by `/`, a paragraph that moved before the table.
describe('undoing a sort or a drag the other edited in', () => {
  const p = (text: string) => ({ type: 'paragraph', content: text.split(/(\^\w)/).filter(Boolean).map((t) => (t[0] === '^' ? { type: 'noteRef', attrs: { id: t[1], kind: 'endnote' } } : { type: 'text', text: t })) });
  const START = { type: 'doc', content: [p('one'), p('two'),
    { type: 'table', content: ['delta^x', 'cargo^y'].map((t) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t)] }] })) }, p('end'),
    { type: 'noteSection', content: ['x', 'y'].map((id) => ({ type: 'note', attrs: { id, kind: 'endnote' }, content: [{ type: 'text', text: `at ${id}` }] })) }] };
  const all = (ed: Editor) => { const out: string[] = [], notes: string[] = []; ed.state.doc.descendants((n) => {
    if (n.type.name === 'note') notes.push(n.textContent); else if (n.isTextblock) out.push(n.textBetween(0, n.content.size, '', (l) => `^${l.attrs.id}`));
  }); return `${out.join('/')} | ${notes.join()}`; };
  const at = (ed: Editor, text: string) => { let pos = -1; ed.state.doc.descendants((n, q) => { if (pos < 0 && n.text?.includes(text)) pos = q + n.text.indexOf(text); }); return pos; };
  const act = async (i: number, f: (ed: Editor) => void) => { cs[i].undo.undoManager.lastChange = 0; f(cs[i].ed); await relay(); };
  const sort = (ed: Editor) => { ed.commands.setTextSelection(at(ed, 'delta')); ed.commands.sortTable({ keys: [{ column: 0, descending: false, type: 'auto' }], headerRow: false }); };
  const drag = (ed: Editor) => { const first = ed.state.doc.firstChild!; ed.view.dispatch(ed.state.tr.delete(0, first.nodeSize).insert(first.nodeSize, first)); };
  const restyle = (ed: Editor) => { const [a, b] = [0, 1].map((i) => ed.state.doc.child(i)); ed.view.dispatch(ed.state.tr.replaceWith(0, a.nodeSize + b.nodeSize, [b, a].map((n) => n.type.create({ ...n.attrs, textAlign: 'right' }, n.content)))); };
  const type = (text: string) => (ed: Editor) => { ed.commands.setTextSelection(at(ed, text)); ed.commands.insertContent('Z'); };
  const clear = (text: string) => (ed: Editor) => { const $p = ed.state.doc.resolve(at(ed, text)); ed.view.dispatch(ed.state.tr.delete($p.start(), $p.end())); };
  const drop = (ed: Editor) => { ed.commands.setTextSelection(at(ed, 'cargo')); ed.commands.deleteRow(); };
  for (const [name, move, other, after, undone] of [
    ['typing in a sorted row', sort, type('delta'), 'one/two/cargo^y/Zdelta^x/end | at y,at x', 'one/two/Zdelta^x/cargo^y/end | at x,at y'],
    ['a sorted cell emptied with its note', sort, clear('delta'), 'one/two/cargo^y//end | at y', 'one/two//cargo^y/end | at y'],
    ['a sorted row deleted', sort, drop, 'one/two/delta^x/end | at x', 'one/two/delta^x/end | at x'],
    ['typing in a paragraph moved with other attributes', restyle, type('one'), 'two/Zone/delta^x/cargo^y/end | at x,at y', 'Zone/two/delta^x/cargo^y/end | at x,at y'],
    ['typing in a dragged paragraph', drag, type('one'), 'two/Zone/delta^x/cargo^y/end | at x,at y', 'Zone/two/delta^x/cargo^y/end | at x,at y'],
  ] as const) it(name, async () => {
    open(TEXT, START);
    await relay();
    await act(0, move); await act(1, other);
    for (const [run, want] of [['', after], ['undo', undone], ['redo', after]] as const) {
      if (run) cs[0].undo.undoManager[run]();
      await relay();
      expect(cs.map((c) => all(c.ed))).toEqual([want, want]);
    }
  });
});

// Paragraphs with notes (`^a`) and formulas (`#`) between their letters: an undo puts back every
// part or none. `s` sorts, `Z>word` types before it, `¶` splits, `#` puts in a formula, `m` moves
// a paragraph up, `u` undoes; the person is the number before.
describe('undoing a sort of paragraphs with notes and formulas in them', () => {
  const p = (text: string) => ({ type: 'paragraph', content: text.split(/(\^\w|#)/).filter(Boolean).map((t) => (t === '#' ? { type: 'formula', attrs: { latex: 'x' } } : t[0] === '^' ? { type: 'noteRef', attrs: { id: t[1], kind: 'endnote' } } : { type: 'text', text: t })) });
  const LINES = ['delta golf^a bravo^b charlie.', '#echo foxtrot^c hotel.', 'alpha lima.', 'cargo india#^d kilo.', 'bingo.'];
  const START = { type: 'doc', content: [...LINES.map(p), { type: 'noteSection', content: [...'abcd'].map((id) => ({ type: 'note', attrs: { id, kind: 'endnote' }, content: [{ type: 'text', text: 'body' }] })) }] };
  const lines = (ed: Editor) => { const out: string[] = []; ed.state.doc.forEach((n) => { if (n.isTextblock) out.push(n.textBetween(0, n.content.size, '', (l) => (l.type.name === 'formula' ? '#' : `^${l.attrs.id}`))); }); return out.join('/'); };
  const run = async (step: string) => {
    const { ed, undo } = cs[+step[0]], [what, word = ''] = step.slice(1).split('>');
    let at = 1;
    ed.state.doc.descendants((n, pos) => { if (word && n.text?.includes(word)) at = pos + n.text.indexOf(word); });
    undo.undoManager.lastChange = 0;
    ed.commands.setTextSelection(at);
    if (what === 'u') undo.undoManager.undo();
    else if (what === '¶') ed.commands.splitBlock();
    else if (what === '#') ed.commands.insertContent({ type: 'formula', attrs: { latex: 'y' } });
    else if (what === 'm') { const $p = ed.state.doc.resolve(at), up = $p.before(1), n = $p.parent; ed.view.dispatch(ed.state.tr.delete(up, up + n.nodeSize).insert(up - ed.state.doc.resolve(up).nodeBefore!.nodeSize, n)); }
    else if (what[0] === 's') { ed.commands.setTextSelection({ from: 1, to: ed.state.doc.content.size - ed.state.doc.lastChild!.nodeSize - 1 }); ed.commands.sortParagraphs({ descending: what === 's-', type: 'auto' }); }
    else ed.commands.insertContent(what);
    await relay();
  };
  it.each([
    ['the other types in one that stayed', '0s 1Z>alpha 0u', LINES.with(2, 'Zalpha lima.').join('/')],
    ['the other types in a sorted one', '0s 1Z>bravo 0u', LINES.with(0, 'delta golf^a Zbravo^b charlie.').join('/')],
    ['sorted twice', '0s 1Z>bravo 0s- 0u 0u', LINES.with(0, 'delta golf^a Zbravo^b charlie.').join('/')],
    ['sorted by both', '0s 1s- 1#>charlie 0Z>kilo 1u 1u 0u 0u', LINES.join('/')],
    ['the other splits a sorted one', '0s 1¶>foxtrot 1Z>foxtrot 0u', LINES.with(1, '#echo /Zfoxtrot^c hotel.').join('/')],
    ['and undoes that', '0s 1¶>foxtrot 1Z>foxtrot 0u 1u 1u', LINES.join('/')],
    ['a formula parted the text before', '0#>golf 0#>olf 1s 0u 0u 1u', LINES.join('/')],
    ['a part another split off twice', '1s 0¶>hotel 0m>echo 0s 1¶>foxtrot 0u 0u 0u 1u 1u', LINES.join('/')],
  ])('%s', async (_name, steps, want) => {
    open(TEXT, START);
    await relay();
    for (const s of steps.split(' ')) await run(s);
    expect(cs.map((c) => lines(c.ed))).toEqual([want, want]);
  });
});

// Both change the blocks themselves; once both have undone all, each block is back as it was.
describe('undoing block changes of both to the start', () => {
  const p = (text: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  const row = (...cells: string[]) => ({ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [p(c)] })) });
  const START = { type: 'doc', content: [...['delta alpha bravo.', 'echo foxtrot.', 'apple', 'cargo hotel.', 'bingo juliet'].map(p),
    { type: 'table', content: [row('mango kilo', 'lima'), row('oscar', 'nova'), row('papa', '')] }, p('end.')] };
  const lines = (ed: Editor) => { const out: string[] = []; ed.state.doc.descendants((n) => { if (n.isTextblock) out.push(n.type.name[0] + n.textContent); }); return out.join('/'); };
  const run = async (step: string) => {
    const { ed, undo } = cs[+step[0]], [what, word] = step.slice(1).split('>');
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (at < 0 && n.text?.includes(word)) at = pos + n.text.indexOf(word); });
    undo.undoManager.lastChange = 0;
    ed.commands.setTextSelection(at);
    if (what === 'cut') ed.view.dispatch(ed.state.tr.delete(at, at + word.length));
    else if (what === 'enter') ed.commands.splitBlock();
    else if (what === 'formula') ed.commands.insertContent({ type: 'formula', attrs: { latex: 'y' } });
    else if (what === 'heading') ed.commands.setHeading({ level: 1 });
    else if (what === 'list') ed.commands.toggleBulletList();
    else if (what === 'type') ed.view.dispatch(ed.state.tr.insertText('typed ', at));
    else if (what === 'delrow') ed.commands.deleteRow();
    else if (what === 'deltable') ed.commands.deleteTable();
    else if (what === 'del') { const $p = ed.state.doc.resolve(at); ed.view.dispatch(ed.state.tr.delete($p.before(1), $p.after(1))); }
    else if (what === 'join') ed.view.dispatch(ed.state.tr.join(ed.state.doc.resolve(at).before(1)));
    else if (what === 'up') { const $p = ed.state.doc.resolve(at), up = $p.before(1), n = $p.parent; ed.view.dispatch(ed.state.tr.delete(up, up + n.nodeSize).insert(up - ed.state.doc.resolve(up).nodeBefore!.nodeSize, n)); }
    else if (what[0] === 'r') ed.commands.sortTable({ keys: [{ column: 0, descending: what === 'r-', type: 'auto' }], headerRow: false });
    else { ed.commands.setTextSelection({ from: 1, to: ed.state.doc.child(0).nodeSize + ed.state.doc.child(1).nodeSize + ed.state.doc.child(2).nodeSize + ed.state.doc.child(3).nodeSize + 2 }); ed.commands.sortParagraphs({ descending: what === 's-', type: 'auto' }); }
    await relay();
  };
  it.each([
    // Undone by the first, then the other; each once lost, doubled or misplaced a word.
    ['01', '1cut>lima 0r->papa'], ['10', '1cut>lima 0r->papa'], ['01', '1cut>papa 0r>nova'],
    ['01', '1cut>lima 0delrow>kilo'], ['10', '0r->lima 1cut>oscar'], ['10', '1r->lima 0heading>mango'], ['10', '1r->lima 0heading>oscar'], ['01', '0list>oscar 1r->lima'],
    ['10', '0enter>delta 0up>echo 1heading>delta'], ['10', '0s>delta 0s->delta 1heading>bravo'],
    ['10', '1list>delta 1list>echo'], ['01', '0s>delta 1list>alpha'], ['01', '0heading>cargo 1s>delta'], ['01', '0heading>delta 1s->delta'], ['10', '1heading>cargo 0s>delta'], ['01', '1up>echo 0heading>alpha'],
    ['01', '0s>delta 1up>bravo'], ['01', '0s>delta 1up>delta'], ['01', '0s>delta 1up>echo'], ['01', '0s->delta 1up>cargo'],
    ['10', '1s>delta 0up>bravo'], ['10', '1s>delta 0up>delta'], ['10', '1s>delta 0up>echo'], ['10', '1s->delta 0up>cargo'],
    ['01', '1s->delta 0heading>echo'], ['01', '1up>cargo 0heading>cargo'], ['01', '1up>echo 0heading>echo'],
    ['01', '0heading>alpha 1list>echo'], ['01', '0heading>delta 1list>echo'], ['01', '0heading>alpha 1heading>echo'],
    ['01', '0del>delta 1heading>echo'], ['01', '0del>delta 1list>echo'], ['01', '0del>alpha 1heading>echo'], ['01', '0del>alpha 1list>echo'], ['10', '1s->delta 0list>echo'],
    ['01', '0join>apple 1list>hotel'], ['01', '0join>echo 1list>apple'], ['01', '0join>apple 1heading>hotel'],
    ['01', '0delrow>papa 1cut>mango 1deltable>nova'], ['10', '1s->delta 0enter>apple'], ['10', '1up>bingo 0enter>cargo'], ['01', '1s->delta 0enter>apple'], ['01', '1up>bingo 0enter>cargo'],
  ])('%s after %s', async (who, steps) => {
    open(TEXT, START);
    await relay();
    const was = lines(cs[0].ed);
    for (const s of steps.split(' ')) await run(s);
    for (const i of who) for (let n = 0; cs[+i].undo.undoManager.undoStack.length && n < 20; n++) { cs[+i].undo.undoManager.undo(); await relay(); }
    expect(cs.map((c) => lines(c.ed))).toEqual([was, was]);
  });
  it.each(['echo', 'lima', 'delta'])('typing the other deleted and brought back goes with its author\'s undo: before %s', async (word) => {
    open(TEXT, START);
    await relay();
    const was = lines(cs[0].ed);
    await run(`1type>${word}`);
    const typed = lines(cs[0].ed);
    await run('0cut>typed ');
    cs[0].undo.undoManager.undo(); await relay();
    expect(cs.map((c) => lines(c.ed))).toEqual([typed, typed]);
    cs[1].undo.undoManager.undo(); await relay();
    expect(cs.map((c) => lines(c.ed))).toEqual([was, was]);
    cs[1].undo.undoManager.redo(); await relay();
    expect(cs.map((c) => lines(c.ed))).toEqual([typed, typed]);
  });
  it('a word whose paragraph both have written again stays', async () => {
    open(TEXT, START);
    await relay();
    for (const s of '1formula>juliet 0heading>juliet 1enter>juliet 1up>juliet'.split(' ')) await run(s);
    for (const i of [0, 1]) for (let n = 0; cs[i].undo.undoManager.undoStack.length && n < 20; n++) { cs[i].undo.undoManager.undo(); await relay(); }
    for (const c of cs) expect(lines(c.ed).match(/juliet|bingo/g)?.sort()).toEqual(['bingo', 'juliet']);
  });
});

// One changes the block, the other edits in it: the undo leaves the other's edit as if it had
// been made alone, and the redo brings back both.
describe('undoing a block change the other edited in', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const START = { type: 'doc', content: [p('before.'), p('alpha bravo charlie golf.'), p('behind.')] };
  const at = (ed: Editor, text: string) => { let pos = -1; ed.state.doc.descendants((n, q) => { if (pos < 0 && n.text?.includes(text)) pos = q + n.text.indexOf(text); }); return pos; };
  const on = (from: string, to: string, f: (c: Editor['commands'], ed: Editor) => unknown) => (ed: Editor) => { ed.commands.setTextSelection({ from: at(ed, from), to: at(ed, to) }); f(ed.commands, ed); };
  const MINE = {
    heading: on('alpha', 'alpha', (c) => c.setHeading({ level: 1 })), list: on('alpha', 'alpha', (c) => c.toggleBulletList()),
    Enter: on('bravo', 'bravo', (c) => c.splitBlock()), join: on('alpha', 'alpha', (c) => c.joinBackward()),
  };
  const THEIRS = {
    letters: on('bravo', 'bravo', (c) => c.insertContent('new')), footnote: on(' charlie', ' charlie', (c, ed) => { c.insertNote('footnote'); ed.commands.insertContent('text'); }),
    picture: on('bravo', 'bravo', (c) => c.insertContent({ type: 'image', attrs: { src: PNG, width: 30 } })), Enter: on('charlie', 'charlie', (c) => c.splitBlock()),
    comment: on('bravo', ' charlie', (c) => c.addComment({ author: 'B', text: 'remark' })), bookmark: on('bravo', ' charlie', (c) => c.setBookmark('mark')),
    'recorded deletion': (ed: Editor) => { setRecordChanges(true); try { ed.view.dispatch(ed.state.tr.delete(at(ed, 'bravo'), at(ed, 'charlie'))); } finally { setRecordChanges(false); } },
    alignment: on('bravo', 'bravo', (c) => c.setTextAlign('center')),
  };
  // A paragraph cut in two while it was a heading leaves its second half one.
  const shown = (ed: Editor, bare: boolean) => JSON.stringify(ed.getJSON(), (k, v) => (v === null || /^(id|date|createdAt)$/.test(k) || (bare && k === 'attrs') ? undefined : v)).replaceAll(bare ? 'heading' : '\0', 'paragraph');
  for (const [mine, change] of Object.entries(MINE)) for (const [theirs, edit] of Object.entries(THEIRS)) if (theirs !== (mine === 'list' ? 'Enter' : 'alignment') || mine === 'heading') it(`${mine}, ${theirs}`, async () => {
        const bare = theirs === 'Enter';
    open(TEXT, START);
    edit(cs[0].ed);
    await relay();
    const alone = shown(cs[0].ed, bare);
    for (const c of cs.splice(0)) { c.undo.detach(); c.ed.destroy(); }
    open(TEXT, START);
    const [a, b] = cs;
    await relay();
    change(a.ed); await relay(); edit(b.ed); await relay();
    const both = shown(a.ed, bare);
    for (const [run, want] of [['undo', alone], ['redo', both], ['undo', alone]] as const) {
      a.undo.undoManager[run](); await relay();
      expect(cs.map((c) => shown(c.ed, bare))).toEqual([want, want]);
    }
    b.undo.undoManager.undo(); await relay();
    expect(a.ed.state.doc.textContent).toBe('before.alpha bravo charlie golf.behind.');
  });
});

// `heading0:bravo`: client 0 makes the paragraph with bravo a heading; one undoes all it did, then the other.
describe('several changes, all undone by one and then by the other, end at the start', () => {
  const formula = { type: 'formula', attrs: { latex: 'x' } }, note = (id: string) => ({ type: 'noteRef', attrs: { id, kind: 'endnote' } });
  const p = (...parts: (string | object)[]) => ({ type: 'paragraph', content: parts.filter(Boolean).map((t) => (typeof t === 'string' ? { type: 'text', text: t } : t)) });
  const row = (...cells: object[]) => ({ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [c] })) });
  const START = { type: 'doc', content: [
    p('delta alpha', note('n1'), ' bravo charlie.'), p('echo ', formula, 'foxtrot gulf.'), p('apple'), p('cargo hotel.'), p('bingo juliet'),
    { type: 'table', content: [row(p('mango kilo', note('n2')), p('lima')), row(p('oscar'), p('nova')), row(p('papa'), p(''))] }, p('end.'),
    { type: 'noteSection', content: ['n1', 'n2'].map((id) => ({ type: 'note', attrs: { id, kind: 'endnote' }, content: [{ type: 'text', text: 'body' }] })) }] };
  const at = (ed: Editor, word: string) => { let pos = -1; ed.state.doc.descendants((n, q) => { if (pos < 0 && n.text?.includes(word)) pos = q + n.text.indexOf(word); }); return pos; };
  const DO: Record<string, (ed: Editor, word: string, to: string) => unknown> = {
    heading: (ed) => ed.commands.setHeading({ level: 1 }), list: (ed) => ed.commands.toggleBulletList(),
    split: (ed) => ed.commands.splitBlock(), join: (ed) => ed.commands.joinBackward(),
    formula: (ed) => ed.commands.insertContent(formula), image: (ed) => ed.commands.insertContent({ type: 'image', attrs: { src: PNG, width: 33 } }),
    note: (ed, word) => { ed.commands.setTextSelection(at(ed, word) + word.length); ed.commands.insertNote('endnote'); },
    cut: (ed, word) => ed.view.dispatch(ed.state.tr.delete(at(ed, word), at(ed, word) + word.length)),
    rows: (ed) => ed.commands.sortTable({ keys: [{ column: 1, descending: true, type: 'auto' }], headerRow: false }),
    up: (ed, word, to) => { ed.commands.setTextSelection({ from: at(ed, word), to: at(ed, to) }); ed.commands.sortParagraphs({ descending: false, type: 'auto' }); },
    down: (ed, word, to) => { ed.commands.setTextSelection({ from: at(ed, word), to: at(ed, to) }); ed.commands.sortParagraphs({ descending: true, type: 'auto' }); },
  };
  it.each([
    [0, 'heading0:bravo note0:charlie image1:charlie cut1:charlie'],
    [0, 'list1:lima rows0:lima join1:lima cut1:lima'],
    [0, 'rows0:lima list1:lima cut1:lima'],
    [1, 'down0:delta-juliet up0:delta-juliet heading1:bravo formula0:charlie'],
  ])('%i first: %s', async (first, script) => {
    open([], START);
    await relay();
    const text = (ed: Editor) => ed.state.doc.textContent, start = text(cs[0].ed);
    for (const step of script.split(' ')) {
      const [, op, who, word, to] = /^(\w+)(\d):(\w+)(?:-(\w+))?$/.exec(step)!, { ed, undo } = cs[+who];
      undo.undoManager.lastChange = 0;
      ed.commands.setTextSelection(at(ed, word));
      DO[op](ed, word, to);
      await relay();
    }
    for (const c of [cs[first], cs[1 - first]]) while (c.undo.undoManager.undoStack.length) { c.undo.undoManager.undo(); await relay(); }
    expect(cs.map((c) => text(c.ed))).toEqual([start, start]);
  });
});

// One formats a word, the other parts it: every letter that stands apart loses the mark with the rest.
describe('undoing a mark on text the other parted', () => {
  const text = (t: string, ...marks: object[]) => ({ type: 'text', text: t, marks });
  const BOLD = { type: 'bold' };
  // `[` and `]` stand around the letters that carry a mark.
  const lines = (ed: Editor) => { const out: string[] = []; ed.state.doc.forEach((n) => {
    if (!n.isTextblock) return;
    let s = '';
    n.forEach((c) => { s += c.isText ? (c.marks.length ? `[${c.text}]` : c.text) : '#'; });
    out.push(s.replaceAll('][', ''));
  }); return out.join('/'); };
  const PARTS: Record<string, (ed: Editor) => unknown> = {
    'a note': (ed) => ed.commands.insertNote('endnote'), 'a picture': (ed) => ed.commands.setImage({ src: PNG, width: 8, height: 6 } as never),
    Enter: (ed) => ed.commands.splitBlock(), 'a formula': (ed) => ed.commands.insertContent({ type: 'formula', attrs: { latex: 'x' } }),
  };
  const MARKS: [string, object[], (ed: Editor) => void, string, string][] = [
    ['bold', [text('abcdefgh')], (ed) => { ed.commands.setTextSelection({ from: 3, to: 8 }); ed.commands.toggleBold(); }, 'abcdefgh', 'ab[cdefg]h'],
    ['a colour', [text('abcdefgh')], (ed) => { ed.commands.setTextSelection({ from: 3, to: 8 }); ed.commands.setColor('#ff0000'); }, 'abcdefgh', 'ab[cdefg]h'],
    ['a comment', [text('abcdefgh')], (ed) => { ed.view.dispatch(ed.state.tr.addMark(3, 8, ed.schema.marks.comment.create({ id: 'k', text: 'hm' }))); }, 'abcdefgh', 'ab[cdefg]h'],
    ['bold taken off', [text('ab'), text('cdefg', BOLD), text('h')], (ed) => { ed.commands.setTextSelection({ from: 3, to: 8 }); ed.commands.unsetBold(); }, 'ab[cdefg]h', 'abcdefgh'],
    ['bold beside bold', [text('ab'), text('cde', BOLD), text('fgh')], (ed) => { ed.commands.setTextSelection({ from: 6, to: 8 }); ed.commands.setBold(); }, 'ab[cde]fgh', 'ab[cdefg]h'],
  ];
  const at = (s: string, i: number, part: string) => { let n = 0; for (let k = 0; k < s.length; k++) if (/\w/.test(s[k]) && n++ === i) return `${s.slice(0, k)}${part}${s.slice(k)}`; return s; };
  const cut = (s: string, sep: string) => { const t = at(s, 4, '|'), [l, r] = t.split('|'); return l.lastIndexOf('[') > l.lastIndexOf(']') ? `${l}]${sep}[${r}` : l + sep + r; };
  for (const [mark, content, format, plain, marked] of MARKS) for (const [part, insert] of Object.entries(PARTS)) for (const first of [0, 1]) it(`${mark}, parted by ${part}, ${'AB'[first]} undoes first`, async () => {
    open([], { type: 'doc', content: [{ type: 'paragraph', content }, { type: 'paragraph', content: [text('end')] }] });
    const [a, b] = cs, sep = part === 'Enter' ? '/' : '#';
    const want = async (s: string) => { await relay(); expect(cs.map((c) => lines(c.ed).replace('/end', ''))).toEqual([s, s]); };
    format(a.ed); await want(marked);
    b.ed.commands.setTextSelection(5); insert(b.ed); await want(cut(marked, sep));
    if (first) { b.undo.undoManager.undo(); await want(marked); b.undo.undoManager.redo(); await want(cut(marked, sep)); }
    for (let n = 0; n < 2; n++) {
      a.undo.undoManager.undo(); await want(cut(plain, sep));
      a.undo.undoManager.redo(); await want(cut(marked, sep));
    }
    a.undo.undoManager.undo(); await want(cut(plain, sep));
    b.undo.undoManager.undo(); await want(plain);
  });
  it.each([
    ['the other joins a bold paragraph on', (ed: Editor) => ed.view.dispatch(ed.state.tr.join(10)), 'abcdefgh[end]', '[abcdefghend]', 'abcdefgh/[end]'],
    ['the other types at its start', (ed: Editor) => { ed.commands.setTextSelection(1); ed.commands.insertContent('X'); }, 'Xabcdefgh/[end]', '[Xabcdefgh]/[end]', 'abcdefgh/[end]'],
    ['the other makes more bold', (ed: Editor) => { ed.commands.setTextSelection({ from: 1, to: 14 }); ed.commands.setBold(); }, 'abcdefgh/[end]', '[abcdefgh]/[end]', 'abcdefgh/[end]'],
    ['the other deletes it and undoes that', (ed: Editor, um: Y.UndoManager) => { ed.view.dispatch(ed.state.tr.delete(1, 9)); um.undo(); }, 'abcdefgh/[end]', '[abcdefgh]/[end]', 'abcdefgh/[end]'],
  ] as const)('%s', async (_name, change, undone, redone, all) => {
    open([], { type: 'doc', content: [{ type: 'paragraph', content: [text('abcdefgh')] }, { type: 'paragraph', content: [text('end', BOLD)] }] });
    const [a, b] = cs;
    a.ed.commands.setTextSelection({ from: 1, to: 9 }); a.ed.commands.toggleBold(); await relay();
    change(b.ed, b.undo.undoManager); await relay();
    for (const [c, what, want] of [[a, 'undo', undone], [a, 'redo', redone], [a, 'undo', undone], [b, 'undo', all]] as const) {
      c.undo.undoManager[what](); await relay();
      expect(cs.map((x) => lines(x.ed))).toEqual([want, want]);
    }
  });
  it('an Enter undone gives the part behind a mark no more of it', async () => {
    open([], { type: 'doc', content: [{ type: 'paragraph', content: [text('abcdefgh')] }] });
    const [a, b] = cs;
    a.ed.commands.setTextSelection({ from: 1, to: 6 }); a.ed.commands.toggleBold(); await relay();
    b.ed.commands.setTextSelection(3); b.ed.commands.splitBlock(); await relay();
    b.undo.undoManager.undo(); await relay();
    for (const c of cs) expect(lines(c.ed)).toBe('[abcde]fgh');
  });
  it('typing behind the cut follows, a mark of the other stays', async () => {
    open([], { type: 'doc', content: [{ type: 'paragraph', content: [text('abcdefgh')] }] });
    const [a, b] = cs;
    a.ed.commands.setTextSelection({ from: 1, to: 9 }); a.ed.commands.toggleBold(); await relay();
    b.ed.commands.setTextSelection(5); b.ed.commands.splitBlock(); await relay();
    b.undo.undoManager.lastChange = 0;
    b.ed.commands.setTextSelection(9); b.ed.commands.insertContent('X'); await relay();
    b.undo.undoManager.lastChange = 0;
    b.ed.commands.setTextSelection({ from: 7, to: 8 }); b.ed.commands.toggleItalic(); await relay();
    a.undo.undoManager.undo(); await relay();
    for (const c of cs) expect(lines(c.ed)).toBe('abcd/[e]fXgh');
  });
});

// Text put back stands in front of the deleted letters it comes from, so a later undo has to
// find the place between the copies, not between those letters.
describe('undone after its text was put back', () => {
  const sel = (ed: Editor, from: number, to = from) => ed.chain().setTextSelection({ from, to });
  const undo = 'undo';
  const heading = (ed: Editor) => sel(ed, 3).setHeading({ level: 1 }).run();
  const SCRIPTS: Record<string, (typeof undo | ((ed: Editor) => void))[]> = {
    'a deleted letter': [(ed) => ed.view.dispatch(ed.state.tr.delete(4, 5)), heading, undo, (ed) => sel(ed, 2).splitBlock().run()],
    'bold made longer': [(ed) => sel(ed, 1, 3).setBold().run(), (ed) => sel(ed, 1, 9).setBold().run(), heading, undo, (ed) => ed.view.dispatch(ed.state.tr.delete(1, 9))],
    'a word dragged, then typing and Enter': [
      (ed) => ed.view.dispatch(ed.state.tr.delete(2, 4).insert(1, ed.schema.text('bc'))), undo,
      (ed) => { ed.view.dispatch(ed.state.tr.insertText('XYZW', 2)); sel(ed, 5).splitBlock().run(); }, (ed) => ed.view.dispatch(ed.state.tr.delete(0, 6)),
    ],
  };
  it.each(Object.entries(SCRIPTS))('%s', async (_name, script) => {
    open(['abcdefgh', 'ijklmnop']);
    const [a] = cs, um = a.undo.undoManager, states: string[] = [JSON.stringify(a.ed.getJSON())];
    for (const act of script) {
      um.lastChange = 0;
      if (act === undo) { um.undo(); states.pop(); } else { act(a.ed); states.push(JSON.stringify(a.ed.getJSON())); }
      await relay();
    }
    const same = (k: number) => { for (const c of cs) expect(JSON.stringify(c.ed.getJSON())).toBe(states[k]); };
    for (let k = states.length - 2; k >= 0; k--) { um.undo(); await relay(); same(k); }
    for (let k = 1; k < states.length; k++) { um.redo(); await relay(); same(k); }
  });
});

// The other types between the steps and is idle while all of them are undone and redone: the
// redos give back the document as it was, an undo shows what each step had made.
describe('undone and redone after the other typed between', () => {
  const sel = (ed: Editor, from: number, to = from) => ed.chain().setTextSelection({ from, to });
  const table = (at: number) => (ed: Editor) => sel(ed, at).insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run();
  const type = (text: string, at: string) => (ed: Editor) => {
    let pos = 0;
    ed.state.doc.descendants((n, p) => { if (!pos && (at === 'cell' ? n.type.name === 'paragraph' && ed.state.doc.resolve(p).parent.type.name === 'tableCell' : n.isText && n.text!.includes(at))) pos = p + (at === 'cell' ? 1 : n.text!.indexOf(at)); });
    ed.view.dispatch(ed.state.tr.insertText(text, pos));
  };
  const SCRIPTS: Record<string, { steps: ['A' | 'B', (ed: Editor) => void][]; undone: string[] }> = {
    'a table put into a paragraph': { steps: [['A', table(4)], ['B', type('0', 'cell')]], undone: ['abcdefgh¶ijklmnop'] },
    'a table put into the last paragraph': { steps: [['A', table(14)], ['B', type('0', 'cell')]], undone: ['abcdefgh¶ijklmnop¶'] },
    'text made a heading and deleted in one step': {
      steps: [['B', type('0', 'c')], ['A', (ed) => sel(ed, 3).splitBlock().run()], ['A', (ed) => {
        sel(ed, 18).setHeading({ level: 1 }).run();
        ed.view.dispatch(ed.state.tr.delete(12, 18));
      }]], undone: ['ab¶0cdefgh¶ijklmnop', 'ab0cdefgh¶ijklmnop'],
    },
  };
  // Whichever client writes the repairs: the paragraph under the table is one.
  const CASES = Object.entries(SCRIPTS).flatMap(([name, s]) => [0, 1].map((repairer) => ({ name, repairer, ...s })));
  it.each(CASES)('$name, client $repairer repairing', async ({ steps, undone, repairer }) => {
    open(['abcdefgh', 'ijklmnop']);
    cs.forEach((c, i) => c.undo.setRepairer(() => i === repairer));
    const [a] = cs, um = a.undo.undoManager;
    for (const [who, act] of steps) { um.lastChange = 0; act(cs[who === 'A' ? 0 : 1].ed); await relay(); }
    const last = JSON.stringify(a.ed.getJSON());
    for (let n = 0; n < 2; n++) {
      for (const text of undone) { um.undo(); await relay(); for (const c of cs) expect(shown(c.ed)).toBe(text); }
      for (const _ of undone) { um.redo(); await relay(); }
      for (const c of cs) expect(JSON.stringify(c.ed.getJSON())).toBe(last);
    }
  });
});

// The other types into a table while the step that made it still gathers; the step then writes
// that text anew, one piece with its own, and the text before it behind it.
it('an undo keeps what the other typed in the middle of the step it takes back', async () => {
  open(['abc']);
  const [a, b] = cs, um = a.undo.undoManager, { schema } = a.ed;
  const letters = (c: Client) => c.ed.state.doc.textContent;
  const P = (text: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  const table = (...rows: string[][]) => schema.nodeFromJSON({ type: 'table', content: rows.map((cells) => ({ type: 'tableRow', content: cells.map((t) => ({ type: 'tableCell', content: [P(t)] })) })) });
  a.ed.view.dispatch(a.ed.state.tr.insert(5, table(['', ''], ['', ''])));
  await relay();
  b.ed.view.dispatch(b.ed.state.tr.insertText('0', 9));
  await relay();
  a.ed.view.dispatch(a.ed.state.tr.insertText('XY', 10));
  a.ed.view.dispatch(a.ed.state.tr.replaceWith(0, a.ed.state.doc.content.size, [schema.nodeFromJSON(P('')), table(['0XY', 'abc']), table(['', ''])]));
  await relay();
  expect(um.undoStack).toHaveLength(1);
  const made = letters(a);
  expect(made).toBe('0XYabc');
  um.undo();
  await relay();
  for (const c of cs) expect(letters(c)).toBe('abc0');
  um.redo();
  await relay();
  for (const c of cs) expect(letters(c)).toBe(made);
});

// An undo leaves a row short; the cell filled in belongs to that undo, whichever client writes it.
it.each([0, 1])('a redo leaves no extra column where the undo had a cell filled in by client %i', async (repairer) => {
  open(['abcdefgh', 'ijklmnop']);
  const [a, b] = cs, um = a.undo.undoManager;
  cs.forEach((c, i) => c.undo.setRepairer(() => i === repairer));
  a.ed.chain().setTextSelection(3).insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run();
  await relay();
  for (const [cell, digit] of [[0, '0'], [2, '1'], [3, '2']] as const) {
    const at: number[] = [];
    b.ed.state.doc.descendants((n, p) => { if (n.type.name === 'tableCell') at.push(p + 2); });
    b.ed.view.dispatch(b.ed.state.tr.insertText(digit, at[cell]));
    await relay();
  }
  const rows = (c: Client) => { const out: string[] = []; c.ed.state.doc.descendants((n) => { if (n.type.name === 'tableRow') out.push(Array.from({ length: n.childCount }, (_, i) => n.child(i).textContent).join('|')); }); return out; };
  for (let n = 0; n < 2; n++) {
    um.undo();
    await relay();
    for (const c of cs) expect(rows(c)[1]).toBe('1|2');
    um.redo();
    await relay();
    for (const c of cs) expect(rows(c)).toEqual(['0|', '1|2']);
  }
});

// What the other typed keeps a list or table of an undone step; the paragraphs the step had taken
// out come back on one side of it, in the order they stood in.
describe('an undo puts paragraphs back in their order', () => {
  type Act = (ed: Editor) => void;
  const at = (ed: Editor, ch: string) => { let p = -1; ed.state.doc.descendants((n, pos) => { if (n.isText && p < 0 && n.text!.includes(ch)) p = pos + n.text!.indexOf(ch); }); return p; };
  const cut = (from: string, to: string): Act => (ed) => ed.view.dispatch(ed.state.tr.delete(at(ed, from), at(ed, to)));
  const table = (ch: string): Act => (ed) => { ed.chain().setTextSelection(at(ed, ch)).insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run(); };
  const inEmpty = (type: string): Act => (ed) => { let p = -1; ed.state.doc.descendants((n, pos) => { if (n.type.name === type && !n.textContent && p < 0) p = pos + 2; }); ed.view.dispatch(ed.state.tr.insertText('0', p)); };
  const split = (ch: string): Act => (ed) => { ed.chain().setTextSelection(at(ed, ch)).splitBlock().run(); };
  // `|` ends a step.
  const SCRIPTS: Record<string, { steps: (['A' | 'B', Act] | '|')[]; undone: string[][] }> = {
    'one with no text left beside one whose text stayed': {
      steps: [['A', (ed) => { ed.chain().selectAll().toggleBulletList().run(); }], ['A', cut('a', 'k')], ['B', (ed) => ed.view.dispatch(ed.state.tr.insertText('0', ed.state.doc.content.size - 1))]],
      undone: [['abcdefgh', 'ijklmnop']],
    },
    'one that stood between two whose text was joined': {
      steps: [['A', split('k')], '|', ['A', cut('g', 'n')], ['A', table('f')], ['B', inEmpty('tableCell')]],
      undone: [['abcdefnop'], ['abcdefgh', 'ij', 'klmnop'], ['abcdefgh', 'ijklmnop']],
    },
    'one before another put back by an undo before': {
      steps: [['A', split('f')], '|', ['A', (ed) => { ed.chain().setTextSelection(at(ed, 'f')).joinBackward().run(); }], '|', ['A', cut('h', 'm')], '|', ['A', table('b')], ['B', inEmpty('tableCell')]],
      undone: [['abcdefgmnop'], ['abcdefgh', 'ijklmnop'], ['abcde', 'fgh', 'ijklmnop'], ['abcdefgh', 'ijklmnop']],
    },
  };
  it.each(Object.entries(SCRIPTS))('%s', async (_name, { steps, undone }) => {
    open(['abcdefgh', 'ijklmnop']);
    const um = cs[0].undo.undoManager;
    for (const s of steps) { if (s === '|') um.lastChange = 0; else { s[1](cs[s[0] === 'A' ? 0 : 1].ed); await relay(); } }
    for (const want of undone) {
      um.undo();
      await relay();
      for (const c of cs) { const out: string[] = []; c.ed.state.doc.descendants((n) => { const t = n.isTextblock && n.textContent.replace('0', ''); if (t) out.push(t); }); expect(out).toEqual(want); }
    }
  });
});

// A redo takes moved text away where it stands. Has the paragraph it goes to been removed by the
// other since the undo, for being empty or on purpose, that one comes back with it.
describe('a redo of a move loses no text where its paragraph has gone', () => {
  type Act = (ed: Editor) => void;
  const at = (ed: Editor, ch: string) => { let p = -1; ed.state.doc.descendants((n, pos) => { if (n.isText && p < 0 && n.text!.includes(ch)) p = pos + n.text!.indexOf(ch); }); return p; };
  const type = (ch: string, before: string): Act => (ed) => ed.view.dispatch(ed.state.tr.insertText(ch, at(ed, before)));
  const split = (ch: string): Act => (ed) => { ed.chain().setTextSelection(at(ed, ch)).splitBlock().run(); };
  const move = (from: string, to: string, into: (ed: Editor) => number): Act => (ed) => {
    const a = at(ed, from), b = at(ed, to) + 1, slice = ed.state.doc.slice(a, b), tr = ed.state.tr, p = into(ed);
    ed.view.dispatch(tr.delete(a, b).replace(tr.mapping.map(p), tr.mapping.map(p), slice));
  };
  const drop = (ch: string): Act => (ed) => { const $p = ed.state.doc.resolve(at(ed, ch)); ed.view.dispatch(ed.state.tr.delete($p.before(1), $p.after(1))); };
  const cell = (ed: Editor) => { let p = -1; ed.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') p = pos + 2; }); return p; };
  const SCRIPTS: Record<string, { steps: (['A' | 'B', Act] | '|')[]; between?: ['A' | 'B', Act]; redone: string[] }> = {
    'an empty one the other typed in': {
      steps: [['A', split('a')], ['B', type('0', 'g')], '|', ['A', move('f', 'p', () => 1)], ['A', (ed) => ed.view.dispatch(ed.state.tr.delete(at(ed, 'm'), at(ed, 'c')))], ['B', type('1', 'g')]],
      redone: ['fgh', 'ijklcde'],
    },
    'one with text the other deleted': {
      steps: [['A', move('b', 'd', (ed) => at(ed, 'k'))]],
      between: ['B', drop('k')],
      redone: ['aefgh', 'bcd'],
    },
    'one with text the other deleted, the letters typed between too': {
      steps: [['A', move('b', 'd', (ed) => at(ed, 'k'))], ['B', type('1', 'c')]],
      between: ['B', drop('k')],
      redone: ['aefgh', 'bcd'],
    },
    'an empty one the other deleted': {
      steps: [['A', split('a')], '|', ['A', move('f', 'h', () => 1)]],
      between: ['B', (ed) => ed.view.dispatch(ed.state.tr.delete(0, 2))],
      redone: ['fgh', 'abcde', 'ijklmnop'],
    },
    'an empty cell of a table the other deleted': {
      steps: [['A', (ed) => { ed.chain().setTextSelection(at(ed, 'i')).insertTable({ rows: 1, cols: 1, withHeaderRow: false }).run(); }], '|', ['A', move('b', 'd', cell)]],
      between: ['B', (ed) => { const $p = ed.state.doc.resolve(cell(ed)); ed.view.dispatch(ed.state.tr.delete($p.before(1), $p.after(1))); }],
      redone: ['abcdefgh', 'ijklmnop'],
    },
  };
  it.each(Object.entries(SCRIPTS))('%s', async (_name, { steps, between, redone }) => {
    open(['abcdefgh', 'ijklmnop']);
    const um = cs[0].undo.undoManager;
    for (const s of steps) { if (s === '|') um.lastChange = 0; else { s[1](cs[s[0] === 'A' ? 0 : 1].ed); await relay(); } }
    const texts = (c: Client) => { const out: string[] = []; c.ed.state.doc.descendants((n) => { const t = n.isTextblock && n.textContent.replace(/\d/g, ''); if (t) out.push(t); }); return out; };
    um.undo();
    await relay();
    for (const c of cs) expect(texts(c)).toEqual(['abcdefgh', 'ijklmnop']);
    if (between) { between[1](cs[between[0] === 'A' ? 0 : 1].ed); await relay(); }
    um.redo();
    await relay();
    for (const c of cs) expect(texts(c)).toEqual(redone);
  });
});

// With all of it selected, TipTap makes a document an edit empties one plain paragraph. An undo,
// a redo or the other's edit says itself what is left.
describe('a list or heading emptied with all of it selected', () => {
  const P = { type: 'paragraph', content: [{ type: 'text', text: 'abc' }] };
  const DOCS: Record<string, object> = {
    list: { type: 'bulletList', content: [{ type: 'listItem', content: [P] }] },
    heading: { ...P, type: 'heading', attrs: { level: 1 } },
  };
  const clear = (ed: Editor) => { let p = -1; ed.state.doc.descendants((n, pos) => { if (n.isText) p = pos; }); ed.view.dispatch(ed.state.tr.delete(p, p + 3)); };
  const selectText = (ed: Editor) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.between(ed.state.doc.resolve(0), ed.state.doc.resolve(ed.state.doc.content.size))));
  const json = (ed: Editor) => JSON.stringify(ed.getJSON());
  const CASES = Object.keys(DOCS).flatMap((what) => [0, 1].map((repairer) => ({ what, repairer })));
  it.each(CASES)('stays one on both sides: $what, client $repairer repairs', async ({ what, repairer }) => {
    open([], { type: 'doc', content: [DOCS[what]] });
    for (const [i, c] of cs.entries()) c.undo.setRepairer(() => i === repairer);
    const [{ ed: a, undo }, { ed: b }] = cs, was = json(a);
    a.commands.setTextSelection(1);
    clear(a);
    const now = json(a);
    await relay();
    undo.undoManager.undo();
    await relay();
    for (const ed of [a, b]) expect(json(ed)).toBe(was);
    selectText(a);
    undo.undoManager.redo();
    await relay();
    for (const ed of [a, b]) expect(json(ed)).toBe(now);
    undo.undoManager.undo();
    await relay();
    selectText(a);
    clear(b);
    await relay();
    for (const ed of [a, b]) expect(json(ed)).toBe(now);
  });

  it.each(Object.keys(DOCS))('stays one without a session: %s', (what) => {
    const ed = new Editor({ extensions, content: { type: 'doc', content: [DOCS[what]] } });
    ed.commands.setTextSelection(1);
    clear(ed);
    const now = json(ed);
    ed.commands.undo();
    selectText(ed);
    ed.commands.redo();
    expect(json(ed)).toBe(now);
    ed.destroy();
  });
});

// Nobody has touched the text before, not even to move the caret.
describe('a first edit that leaves a document like a new one', () => {
  const clear = (ed: Editor) => ed.view.dispatch(ed.state.tr.delete(0, ed.state.doc.content.size));
  const P = (text = '') => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  const TABLE = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [P('cell')] }] }] };
  const EDITS: Record<string, { from: object[]; act: (ed: Editor) => void }> = {
    'all of the text deleted': { from: [P('abc'), P('def')], act: clear },
    'all of it selected and cut in one go': { from: [P('abc'), TABLE, P()], act: (ed) => ed.chain().selectAll().deleteSelection().run() },
    'the only paragraph emptied': { from: [P('abc')], act: (ed) => ed.view.dispatch(ed.state.tr.delete(1, 4)) },
    'one of two empty paragraphs deleted': { from: [P(), P()], act: (ed) => ed.view.dispatch(ed.state.tr.delete(0, 2)) },
    'a heading made plain': { from: [{ type: 'heading', attrs: { level: 1 } }], act: (ed) => ed.commands.setParagraph() },
    'an empty document put in its place': { from: [P('abc'), P('def')], act: (ed) => ed.commands.setContent({ type: 'doc', content: [P()] }, { emitUpdate: true }) },
  };
  const CASES = Object.entries(EDITS).flatMap(([name, e]) => ['opened', 'joined'].map((by, who) => ({ name, by, who, ...e })));
  it.each(CASES)('reaches the other and can be undone: $name by the one who $by', async ({ from, act, who }) => {
    open([], { type: 'doc', content: from });
    const json = (c: Client) => JSON.stringify(c.ed.getJSON()), was = json(cs[0]), um = cs[who].undo.undoManager;
    act(cs[who].ed);
    const now = json(cs[who]);
    expect(now).not.toBe(was);
    await relay();
    expect(json(cs[1 - who])).toBe(now);
    for (const [step, want] of [['undo', was], ['redo', now]] as const) {
      um[step]();
      await relay();
      for (const c of cs) expect(json(c)).toBe(want);
    }
  });

  it.each([['text', [P('abc')]], ['an empty paragraph', [P()]], ['empty paragraphs', [P(), P()]]])('opening and joining writes nothing: %s', async (_name, content) => {
    open([], { type: 'doc', content });
    const states = cs.map((c) => Y.encodeStateVector(c.ydoc));
    for (const c of cs) c.ed.commands.setTextSelection(1);
    await relay();
    cs.forEach((c, i) => { expect(Y.encodeStateVector(c.ydoc)).toEqual(states[i]); expect(c.undo.undoManager.undoStack).toHaveLength(0); });
  });
});
