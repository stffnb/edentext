// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Random everyday edits under recording: rejecting all gives the document back after every
// edit, accepting all what the same edits give unrecorded, a crash and an edit lost from the
// record count as well.
import { it, expect, afterEach, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { edit, open } from '../trackChangesCases';
import { closeEditors } from '../openEditors';
import { copiedSlice, revisions, settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { mulberry32 } from '../fuzzDoc';
import { firstDiff } from '../normalize';

const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const F = (a: string) => `<img src="${PIC}" ${a}>`;
const STARTS: Record<string, string> = {
  paras: '<p>abcd</p><p>efgh</p><p>ijkl</p><p>mnop</p>',
  blanks: '<p>abcd</p><p></p><p>efgh</p><p></p><p></p><p>ijkl</p>',
  heads: '<h1>Aa</h1><p>bbbb</p><h2>Cc</h2><p style="text-align:center">dddd</p><p>eeee</p>',
  runs: '<p>a<strong>bc</strong>d <em>ef</em></p><p><strong>ghij</strong></p><p>kl</p>',
  list: '<p>head</p><ul><li><p>abc</p></li><li><p>def</p></li><li><p>ghi</p></li></ul><p>tail</p>',
  num: '<ol><li><p>abc</p></li><li><p>def</p></li></ol><p>mid</p><ol start="3"><li><p>ghi</p></li></ol><p>end</p>',
  nested: '<p>head</p><ul><li><p>abc</p><ul><li><p>def</p></li><li><p>ghi</p></li></ul></li><li><p>jkl</p></li></ul><p>tail</p>',
  pics: `<p>ab${F('width="4" height="3"')}cd</p><p>${F('width="4" height="3"')}</p><p>ef</p>`,
  breaks: '<p>abcd</p><p data-page-break-before="page">efgh</p><h1 data-page-break-before="page">ij</h1><p>kl</p>',
};
const NOTED = ['paras', 'list'];
type Op = [string, number, number];
const OPS = ('type,type,back,back,del,del,backStart,delEnd,backStart,delEnd,selDel,selDel,selType,selEnter,enter,enter,paste,paste2,paste3,pasteC,pasteC2,insC,pasteList,selPaste,move,h1,center,style,bold,color,ul,ol,ulSel,in,out,note,noteDel,pic,pb,ctl,field,br').split(',');
/** The accepted view of `e`, and where a position of it stands in the document. */
function view(e: Editor) {
  let got!: Transaction;
  e.commands.command(({ tr, commands }) => { tr.setMeta('preventDispatch', true); commands.acceptRevisions(true); got = tr; return false; });
  return got;
}
let log: string[] = [];
function run(e: Editor, [name, a, b]: Op, rec: boolean) {
  const tr = rec ? view(e) : e.state.tr, d = tr.doc, size = d.content.size;
  const back = tr.mapping.invert(), at = (p: number, side = 1) => rec ? back.map(p, side) : p;
  const spots: number[] = [], blocks: [number, number][] = [];
  d.descendants((n, pos) => {
    if (n.type.name === 'noteSection') return false;
    if (n.isTextblock) { blocks.push([pos + 1, pos + 1 + n.content.size]); for (let i = 0; i <= n.content.size; i++) spots.push(pos + 1 + i); }
    return !n.isTextblock;
  });
  const pick = (x: number) => spots[Math.min(spots.length - 1, Math.floor(x * spots.length))], blk = (x: number) => blocks[Math.min(blocks.length - 1, Math.floor(x * blocks.length))];
  const doc = () => e.state.doc;
  const sel = (f: number, t = f) => {
    const F = at(f, f === t ? -1 : 1), T = f === t ? F : at(t, -1);
    e.view.dispatch(e.state.tr.setSelection(TextSelection.between(doc().resolve(Math.min(F, T)), doc().resolve(Math.max(F, T)))));
  };
  const range = () => { const p = pick(a), q = pick((a + b * b * 0.8) % 1); sel(Math.min(p, q), Math.max(p, q)); return p !== q; };
  const key = (k: string) => e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
  const paste = (h: string) => e.view.pasteHTML(h, new Event('paste') as ClipboardEvent);
  const press = (dir: -1 | 1) => {
    if (key(dir < 0 ? 'Backspace' : 'Delete')) return;
    const { $head, head } = e.state.selection, next = dir < 0 ? $head.nodeBefore : $head.nodeAfter;
    if (next) e.view.dispatch(e.state.tr.delete(dir < 0 ? head - 1 : head, dir < 0 ? head : head + 1));
  };
  // What the browser does with the key the editor leaves alone: one character of the paragraph.
  const erase = async (p: number, dir: -1 | 1) => {
    // Struck text takes a press each, which moves the caret over it.
    if (rec) {
      const was = JSON.stringify(js(d)); let last = -1;
      for (sel(p); last !== e.state.selection.head && JSON.stringify(js(view(e).doc)) === was;) { last = e.state.selection.head; await edit(e, [() => press(dir)]); }
      return true;
    }
    sel(p); if (key(dir < 0 ? 'Backspace' : 'Delete')) return true;
    const $p = d.resolve(p), i = $p.parentOffset; if (dir < 0 ? i === 0 : i === $p.parent.content.size) return false;
    const f = at(dir < 0 ? p - 1 : p, 1), t = at(dir < 0 ? p : p + 1, -1);
    if (t <= f) return false;
    e.view.dispatch(e.state.tr.delete(f, t)); return true;
  };
  switch (name) {
    case 'type': sel(pick(a)); return e.view.dispatch(e.state.tr.insertText('xyz'[Math.floor(b * 2.99)]));
    case 'back': return erase(pick(a), -1);
    case 'del': return erase(pick(a), 1);
    case 'backStart': return erase(blk(a)[0], -1);
    case 'delEnd': return erase(blk(a)[1], 1);
    case 'selDel': if (!range()) return false; if (!key('Backspace')) e.commands.deleteSelection(); return;
    case 'selType': if (!range()) return false; return e.view.dispatch(e.state.tr.insertText('w'));
    case 'selEnter': if (!range()) return false; return key('Enter');
    case 'enter': sel(b < 0.3 ? blk(a)[0] : b < 0.6 ? blk(a)[1] : pick(a)); return key('Enter');
    case 'paste': sel(pick(a)); return paste('PQ');
    case 'paste2': sel(b < 0.4 ? blk(a)[0] : pick(a)); return paste('<p>PP</p><p>QQ</p>');
    case 'paste3': sel(pick(a)); return paste('<h1>HH</h1><p>PP</p><p>QQ</p>');
    case 'pasteC': sel(b < 0.6 ? blk(a)[0] : pick(a)); return paste('<h1>HH</h1><p style="text-align:center">CC</p>');
    case 'pasteC2': sel(b < 0.6 ? blk(a)[0] : pick(a)); return paste('<p>HH</p><p style="text-align:center">CC</p><p></p>');
    case 'insC': { const p = at(blk(a)[0]); return e.view.dispatch(e.state.tr.insert(e.state.doc.resolve(p).before(), e.schema.nodes.paragraph.create({ textAlign: 'center' }, b < 0.5 ? null : e.schema.text('CC')))); }
    case 'pasteList': sel(b < 0.4 ? blk(a)[1] : pick(a)); return paste('<ul><li><p>LL</p></li><li><p>MM</p></li></ul>');
    case 'selPaste': if (!range()) return false; return paste(b < 0.3 ? 'PQ' : '<p>PP</p><p>QQ</p>');
    case 'move': {
      if (!range()) return false;
      const s = e.state.selection, to = at(pick(b * 0.97)); if (to >= s.from && to <= s.to) return false;
      const slice = copiedSlice(s.content(), false), t = e.state.tr.deleteSelection(), q = t.mapping.map(to);
      return e.view.dispatch(t.replaceRange(q, q, slice).setMeta('uiEvent', 'drop'));
    }
    case 'moveB': sel(pick(a)); return e.commands.moveBlock(b < 0.5 ? -1 : 1);
    case 'h1': sel(pick(a)); return e.commands.setParagraphStyle(b < 0.3 ? 'Standard' : 'Heading 1');
    case 'style': range(); return b < 0.5 ? e.commands.setParagraph() : e.commands.clearDirectFormatting();
    case 'center': range(); return e.commands.setTextAlign('center');
    case 'bold': if (!range()) return false; return e.commands.toggleBold();
    case 'color': if (!range()) return false; return e.commands.setMark('textStyle', { color: '#ff0000' });
    case 'ul': sel(pick(a)); return e.commands.toggleBulletList();
    case 'ol': sel(pick(a)); return e.commands.toggleOrderedList();
    case 'ulSel': range(); return e.commands.toggleBulletList();
    case 'in': sel(blk(a)[0]); return e.commands.indentListForward();
    case 'out': sel(blk(a)[0]); return e.commands.indentListBackward();
    case 'note': sel(pick(a)); return e.commands.insertNote('footnote');
    case 'noteDel': case 'atomDel': {
      let p = -1; d.descendants((n, pos) => { if (p < 0 && (name === 'noteDel' ? n.type.name === 'noteAnchor' : n.isInline && n.isAtom && !n.isText)) p = pos; });
      if (p < 0) return false;
      if (b < 0.4) return erase(p + 1, -1);
      const f = at(Math.max(blockOf(d, p), p - 1), 1), t = at(p + 1, -1);
      return e.view.dispatch(e.state.tr.delete(f, t));
    }
    case 'pic': sel(pick(a)); return e.commands.insertContent({ type: 'image', attrs: { src: PIC, width: 4, height: 3 } });
    case 'pb': sel(pick(a)); return e.commands.insertPageBreak();
    case 'ctl': b < 0.5 ? sel(pick(a)) : range(); return e.commands.insertContentControl('text' as never);
    case 'field': sel(pick(a)); return b < 0.5 ? e.commands.insertContent({ type: 'pageNumber' }) : e.commands.insertDateTimeField({ kind: 'date', format: 'YYYY', fixed: true } as never);
    case 'br': sel(pick(a)); return e.commands.setHardBreak();
    case 'undo': return e.commands.undo();
    case 'redo': return e.commands.redo();
  }
  throw new Error('no op ' + name);
}
const blockOf = (d: any, p: number) => d.resolve(p).start();
const strip = (k: string, v: any) => (k === 'id' || k === 'colwidth' || k === 'value' || k === 'markRun' ? undefined : v);
// The notes' own repair drops the body of a note whose anchor went; a settled copy has not run it.
const js = (d: any) => {
  const held = new Set<string>(), json = d.toJSON();
  d.descendants((n: any) => { if (n.type.name === 'noteAnchor') held.add(n.attrs.id); });
  json.content = json.content.flatMap((n: any) => { if (n.type !== 'noteSection') return [n]; const content = n.content.filter((x: any) => held.has(x.attrs.id)); return content.length ? [{ ...n, content }] : []; });
  const flat = (n: any) => { if (/^note/.test(n.type) && n.attrs) delete n.attrs.text; if (n.attrs) delete n.attrs.continueNumbering; n.content?.forEach(flat); };
  const out = JSON.parse(JSON.stringify(json, strip)); flat(out); return out;
};
afterEach(() => { setRecordChanges(false); closeEditors(); });
const textOf = (n: any): string => n.type === 'text' ? n.text : n.content ? n.content.map(textOf).join('') : n.type === 'paragraph' || n.type === 'heading' ? '' : '#';
const blockTexts = (n: any): string[] => /^(paragraph|heading|note)$/.test(n.type) ? [textOf(n)] : (n.content ?? []).flatMap(blockTexts);
const brief = (n: any): string => n.type === 'text' ? n.text + (n.marks ? `{${n.marks.map((m: any) => m.type).join()}}` : '') : `${({ paragraph: 'p', heading: 'h', bulletList: 'ul', orderedList: 'ol', listItem: 'li' } as any)[n.type] ?? n.type}${n.attrs?.textAlign ? '^' : ''}${n.attrs?.breakBefore ? '!' : ''}(${(n.content ?? []).map(brief).join(' ')})`;
// Accepting merges blocks by the file's rule, where the plain edit keeps the first block's format:
// one struck whole goes with its format, and Backspace at an item's start strikes the mark before it.
function byFileRule(doc: any, op: string, want: any, got: any): boolean {
  if (/^back/.test(op)) { if (textOf(want) === textOf(got) && JSON.stringify(got).includes('listItem')) return true; }
  let whole = /^sel(Enter|Type|Paste)$|^ctl$/.test(op);
  doc.descendants((n: any) => {
    let live = false;
    n.descendants((c: any) => { live ||= c.isInline && !c.marks.some((m: any) => m.type.name === 'deletion'); });
    whole ||= n.isTextblock && !!n.attrs.revMark?.deletion && !live;
  });
  // A toggle reads the block behind a struck mark by its own style.
  return (whole || op === 'bold') && JSON.stringify(blockTexts(want)) === JSON.stringify(blockTexts(got));
}
// Every change settled by itself, in any order.
function oneByOne(doc: any, accept: boolean, r: () => number) {
  for (let left = 200, list = revisions(doc); list.length && left; left--, list = revisions(doc)) doc = settledDoc(doc, accept, list[Math.floor(r() * list.length)].id);
  return doc;
}
async function check(start: string, ops: Op[]): Promise<string | null> {
  const lost = vi.spyOn(console, 'error').mockImplementation(() => {});
  const [base, noted] = start.split('+');
  const setup = async () => { setRecordChanges(false); const e = open(STARTS[base]); if (noted) await edit(e, [(x) => x.commands.setTextSelection(4), (x) => x.commands.insertNote('footnote'), (x) => x.commands.setTextSelection(10), (x) => x.commands.insertNote('footnote')]); return e; };
  let res: string | null = null, rec: Editor | null = null;
  try {
    const plain = await setup(), before = js(plain.state.doc);
    rec = await setup();
    for (const o of ops) {
      setRecordChanges(false);
      await edit(plain, [(e) => run(e, o, false)]);
      setRecordChanges(true);
      let done: unknown;
      await edit(rec, [(e) => { done = run(e, o, true); }]);
      await done;
      rec.state.doc.check();
      const S = settledDoc(rec.state.doc, false), A = settledDoc(rec.state.doc, true); S.check(); A.check();
      const rej = firstDiff(before, js(S));
      if (lost.mock.calls.length) { res = `LOST ${String(lost.mock.calls[0]).slice(0, 80)}`; break; }
      if (rej) { res = `reject: ${rej}`; break; }
      const want = js(plain.state.doc), got = js(A), acc = firstDiff(want, got);
      // From there on the positions mean something else.
      if (acc && byFileRule(rec.state.doc, o[0], want, got)) break;
      if (acc) { res = `accept: ${acc} | want ${brief(want)} got ${brief(got)}`; break; }
    }
    for (const accept of [true, false]) if (!res) {
      const all = blockTexts(js(settledDoc(rec!.state.doc, accept))), one = blockTexts(js(oneByOne(rec!.state.doc, accept, mulberry32(ops.length))));
      if (JSON.stringify(all) !== JSON.stringify(one)) res = `${accept ? 'accept' : 'reject'} one by one: ${JSON.stringify(one)} for ${JSON.stringify(all)}`;
    }
  } catch (err) { res = `threw ${String((err as Error).stack).replace(/\(?file:\S*\/(node_modules|track-random)\//g, '').slice(0, 300)}`; }
  setRecordChanges(false); lost.mockRestore(); closeEditors();
  return res;
}

const KEPT: [string, string, ...Op[]][] = [
  ['a list on a block behind a struck mark', 'paras', ['delEnd', 0.09, 0.97], ['ulSel', 0.8, 0.9]],
  ['a heading on a block behind a struck mark', 'pics', ['backStart', 0.93, 0.16], ['h1', 0.82, 0.88]],
  ['Delete over struck text up to the next block', 'heads', ['selDel', 0.27, 0.76], ['delEnd', 0.6, 0.96]],
  ['dragging up to a block with a page break', 'breaks', ['move', 0.02, 0.93]],
  ['dragging over a struck paragraph mark', 'list', ['delEnd', 0.09, 0.94], ['move', 0.28, 0.97]],
  ['a new block above pasted ones', 'runs', ['paste3', 0.86, 0.35], ['insC', 0.41, 0.44]],
  ['another style on a pasted block', 'pics', ['pasteC', 0.09, 0.48], ['style', 0.93, 0.49]],
  ['another style on the first of pasted blocks', 'pics', ['delEnd', 0.11, 0.11], ['paste3', 0.71, 0.4], ['style', 0.5, 0.41]],
  ['pasting over a pasted block', 'breaks', ['paste2', 0.36, 0.21], ['insC', 0.86, 0.88], ['backStart', 0.91, 0.4], ['selPaste', 0.35, 0.35]],
  ['another style above new text in an empty block', 'blanks', ['paste2', 0.77, 0.22], ['selEnter', 0.1, 0.67], ['h1', 0.42, 0.73]],
  ['dragging from the end of a block to the start of one', 'paras', ['move', 0.68, 0.82]],
  ['dragging items of a numbered list', 'num', ['move', 0.32, 0.97]],
  ['centring blocks from one behind a struck mark', 'blanks', ['selPaste', 0.1, 0.88], ['center', 0.33, 0.58]],
];
it.each(KEPT)('%s', async (_name, start, ...ops) => expect(await check(start, ops)).toBeNull());

it('one change after the other rejects as all at once, in any order', async () => {
  const e = open(STARTS.blanks);
  setRecordChanges(true);
  await edit(e, [(x) => run(x, ['insC', 0.16, 0.08], true), (x) => run(x, ['paste', 0.04, 0.33], true)]);
  setRecordChanges(false);
  // The record that guards the old block against the new one above it is no change to list.
  expect([...new Set(revisions(e.state.doc).map((r) => r.kind))]).toEqual(['insertion']);
  await edit(e, [(x) => { x.commands.setTextSelection(6); return x.commands.setTextAlign('right'); }]);
  for (let seed = 1; seed < 5; seed++) expect(js(oneByOne(e.state.doc, false, mulberry32(seed)))).toEqual(js(settledDoc(e.state.doc, false)));
});

it.each([17, 21])('rejecting gives the document back, accepting the edits, seed %i', async (seed) => {
  const r = mulberry32(seed), names = [...Object.keys(STARTS), ...NOTED.map((n) => n + '+note')], bad: string[] = [];
  for (let k = 0; k < 66; k++) {
    const start = names[k % names.length];
    const ops: Op[] = Array.from({ length: 1 + Math.floor(r() * 7) }, () => [OPS[Math.floor(r() * OPS.length)], +r().toFixed(2), +r().toFixed(2)]);
    const res = await check(start, ops);
    if (res) bad.push(`${JSON.stringify([start, ...ops])}: ${res}`);
  }
  expect(bad).toEqual([]);
}, 30000);
