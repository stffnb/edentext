// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { extensions } from '../../src/lib/editor/extensions';
import { applyRemote, attachYjsUndo, type YjsUndo } from '../../src/lib/editor/undoYjs';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// Random histories of two clients, `held` ones with edits that cross on the way. Then one undoes
// all it did: the other's letters and the document's own words stay, once each.
type Client = { ed: Editor; undo: YjsUndo; ydoc: Y.Doc; out: Uint8Array[] };
const WORDS = ['alpha', 'bravo', 'charlie', 'dolta', 'enough', 'foxtrot', 'gulf', 'hotel', 'india'];
const START = ['alpha bravo charlie.', 'dolta enough foxtrot.', 'gulf hotel india.'];
const OPS = ['word', 'type', 'bold', 'heading', 'align', 'list', 'split', 'join', 'block', 'undo', 'undo', 'undo', 'redo'];
const OWN = [/[\u5e00-\u5fff]/g, /[\u4e00-\u4fff]/g];

function open(content: object = { type: 'doc', content: START.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }): Client[] {
  const cs: Client[] = [];
  for (let i = 0; i < 2; i++) {
    const ed = new Editor({ extensions, content });
    const ydoc = new Y.Doc();
    ydoc.clientID = 100 + i;
    if (i) Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(cs[0].ydoc), 'relay');
    const undo = attachYjsUndo(ed, ydoc);
    undo.setRepairer(() => i === 0);
    const c: Client = { ed, undo, ydoc, out: [] };
    ydoc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'relay') c.out.push(u); });
    cs.push(c);
  }
  return cs;
}

async function relay(cs: Client[]) {
  for (let n = 0; n < 30; n++) {
    await Promise.resolve();
    await Promise.resolve();
    const out = cs.map((c) => c.out.splice(0));
    if (out.every((q) => !q.length)) return;
    out.forEach((q, i) => q.forEach((u) => applyRemote(cs[1 - i].ydoc, u, 'relay')));
  }
}

function edit({ ed, undo }: Client, op: string, word: string, letters: string, right: boolean) {
  const um = undo.undoManager;
  if (op === 'undo' || op === 'redo') { um[op](); return; }
  const { doc, tr } = ed.state;
  let from = -1;
  doc.descendants((n, pos) => { if (from < 0 && n.text?.includes(word)) from = pos + n.text.indexOf(word); });
  if (from < 0 || (op === 'block' && doc.textContent.length < 25)) return;
  const to = from + word.length;
  if (op === 'word') ed.view.dispatch(tr.delete(from, to));
  else if (op === 'block') ed.view.dispatch(tr.delete(doc.resolve(from).before(1), doc.resolve(from).after(1)));
  else if (op === 'bold') ed.chain().setTextSelection({ from, to }).toggleBold().run();
  else {
    ed.commands.setTextSelection(from);
    if (op === 'type') ed.commands.insertContent(letters);
    else if (op === 'heading') ed.commands.setHeading({ level: 1 });
    else if (op === 'align') ed.commands.setTextAlign(right ? 'right' : 'center');
    else if (op === 'list') ed.commands.toggleBulletList();
    else if (op === 'split') ed.commands.splitBlock();
    else ed.commands.joinBackward();
  }
}

const randoms = (x: number) => () => {
  x = (x + 0x6d2b79f5) | 0;
  let t = Math.imul(x ^ (x >>> 15), 1 | x);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

async function history(seed: number, held: boolean): Promise<string> {
  const cs = open();
  const shown = (c: Client) => JSON.stringify(c.ed.getJSON());
  await relay(cs);
  for (let k = 0; k < 70; k++) {
    const random = randoms((seed * 1000003 + k * 7919) | 0);
    const who = random() < 0.5 ? 0 : 1, op = OPS[Math.floor(random() * 13)], word = WORDS[Math.floor(random() * 9)];
    const late = random() < 0.15 && held;
    cs[who].undo.undoManager.lastChange = 0;
    edit(cs[who], op, word, String.fromCharCode((who ? 0x4e00 : 0x5e00) + k, (who ? 0x4f00 : 0x5f00) + k), random() >= 0.5);
    if (!late) await relay(cs);
  }
  await relay(cs);
  const who = seed % 2, um = cs[who].undo.undoManager, steps = um.undoStack.length, rest = um.redoStack.length;
  const text = () => cs[who].ed.state.doc.textContent;
  const before = text();
  for (let n = 0; um.undoStack.length && n < 99; n++) { um.undo(); await relay(cs); }
  const after = text();
  for (let n = 0; um.redoStack.length > rest && n < steps; n++) { um.redo(); await relay(cs); }
  const theirs = (s: string): string[] => s.match(OWN[1 - who]) ?? [], base = (s: string) => (s.match(/[a-z]/g) ?? []).length;
  const wrong = [
    theirs(before).some((l) => !after.includes(l)) && "took the other's text",
    base(after) < base(before) && "took the document's text",
    !held && new Set(theirs(after)).size < theirs(after).length && "doubled the other's text",
    !held && [...text()].sort().join() !== [...before].sort().join() && 'redo gives other text',
    shown(cs[0]) !== shown(cs[1]) && 'apart',
  ].filter(Boolean).join(', ');
  for (const c of cs) { c.undo.detach(); c.ed.destroy(); }
  return wrong && `${seed}: ${wrong}`;
}

// Seeds that once failed, and a few more.
it.each([
  ['one after the other', false, [13, 30, 56, 77, 86, 173, 195, 196, 265, 299, 371, 399, 412, 441, 471, 473, 608, 645, 674]],
  ['with edits that cross', true, [56, 86, 145, 328, 371, 1, 2, 3, 4, 5]],
] as [string, boolean, number[]][])("undoing everything takes nobody else's text: %s", async (_name, held, seeds) => {
  const wrong: string[] = [];
  for (const seed of seeds) wrong.push(await history(seed, held));
  expect(wrong.filter(Boolean)).toEqual([]);
}, 30_000);

// Notes in a table and a list: no edit here deletes one, so after every undo and redo each is
// there once, with its text and kind, its anchor behind its word.
const NOTES = [['n1', 'bravo'], ['n2', 'hotel'], ['n3', 'golf'], ['n4', 'juliet']];
const NOTED = (() => {
  const p = (text: string) => ({ type: 'paragraph', content: text.split(/(n\d)/).filter(Boolean).map((t) => (/^n\d$/.test(t) ? { type: 'noteRef', attrs: { id: t, kind: 'endnote' } } : { type: 'text', text: t })) });
  const row = (...cells: string[]) => ({ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [p(c)] })) });
  return { type: 'doc', content: [
    p('alpha bravon1 charlie.'), { type: 'table', content: [row('delta', 'hoteln2'), row('cargo', 'golfn3x'), row('bingo', 'india')] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [p('julietn4 kilo')] }, { type: 'listItem', content: [p('lima')] }] }, p('enough foxtrot.'),
    { type: 'noteSection', content: NOTES.map(([id]) => ({ type: 'note', attrs: { id, kind: 'endnote' }, content: [{ type: 'text', text: `at ${id}` }] })) }] };
})();
function broken(ed: Editor): string {
  const seen: Record<string, string> = {}, ascii = (s: string) => s.replace(/[^\x20-\x7e]/g, '');
  ed.state.doc.descendants((n, pos) => {
    if (n.type.name === 'note') seen[n.attrs.id] = `${seen[n.attrs.id]} ${n.attrs.kind} ${ascii(n.textContent)}`;
    if (n.type.name !== 'noteRef') return;
    const $p = ed.state.doc.resolve(pos);
    seen[n.attrs.id] = `${seen[n.attrs.id] ?? ''}${n.attrs.kind} ${ascii($p.parent.textBetween(0, $p.parentOffset)).split(' ').at(-1)}`;
  });
  return NOTES.filter(([id, word]) => ![word, ''].some((w) => seen[id] === `endnote ${w} endnote at ${id}`)).map(([id]) => `${id}: ${seen[id]}`).join();
}
async function noted(seed: number, alone: boolean): Promise<string> {
  const cs = open(NOTED), random = randoms(seed * 7919 + 13), log: string[] = [];
  await relay(cs);
  const start = JSON.stringify(cs[0].ed.getJSON());
  let wrong = '';
  const step = async (i: number, op: string, word = '', letter = '', right = false) => {
    const { ed, undo } = cs[i], um = undo.undoManager;
    log.push(`${op}${i}:${word}`);
    um.lastChange = 0;
    if (op === 'undo' || op === 'redo') um[op]();
    else {
      let from = -1, row = -1;
      ed.state.doc.descendants((n, pos) => { if (n.type.name === 'tableRow' && from < 0) row = pos; if (from < 0 && n.text?.includes(word)) from = pos + n.text.indexOf(word); });
      ed.commands.setTextSelection(from);
      const $row = ed.isActive('table') ? ed.state.doc.resolve(row) : null;
      if (op === 'type') ed.commands.insertContent(letter);
      else if (op === 'sort') ed.commands.sortTable({ keys: [{ column: right ? 1 : 0, descending: right, type: 'auto' }], headerRow: false });
      else if (op === 'move') { if ($row?.nodeBefore) ed.view.dispatch(ed.state.tr.delete(row, row + $row.nodeAfter!.nodeSize).insert(row - $row.nodeBefore.nodeSize, $row.nodeAfter!)); }
      else if (op === 'part') ed.commands.splitTable();
      else if (op === 'row') ed.commands.addRowAfter();
      else if (op === 'list') ed.commands.toggleBulletList();
      else if (op === 'split') ed.commands.splitBlock();
      else { ed.commands.setTextSelection(from + word.length); ed.commands.insertNote('endnote'); ed.commands.insertContent(letter); }
    }
    await relay(cs);
    wrong ||= cs.map((c) => broken(c.ed)).find(Boolean) ?? (JSON.stringify(cs[0].ed.getJSON()) === JSON.stringify(cs[1].ed.getJSON()) ? '' : 'apart');
  };
  const ops = ['type', 'type', 'sort', 'sort', 'move', 'part', 'row', 'list', 'split', 'note', 'undo', 'undo', 'redo'], words = ['delta', 'hotel', 'cargo', 'golf', 'bingo', 'enough', 'at n2', 'at n3'];
  for (let k = 0; k < 10 && !wrong; k++) await step(alone || random() < 0.5 ? 0 : 1, ops[Math.floor(random() * 13)], words[Math.floor(random() * 8)], String.fromCharCode(0x4e00 + k), random() < 0.5);
  const i = alone ? 0 : seed % 2, um = cs[i].undo.undoManager, steps = um.undoStack.length, end = JSON.stringify(cs[0].ed.getJSON());
  while (!wrong && um.undoStack.length) await step(i, 'undo');
  if (alone && JSON.stringify(cs[0].ed.getJSON()) !== start) wrong ||= 'not the start';
  for (let n = 0; n < steps && !wrong; n++) await step(i, 'redo');
  if (alone && JSON.stringify(cs[0].ed.getJSON()) !== end) wrong ||= 'not the end';
  for (const c of cs) { c.undo.detach(); c.ed.destroy(); }
  return wrong && `${seed}: ${wrong} (${log.join(' ')})`;
}
it.each([['alone', true], ['with another client', false]])('undo and redo keep every note, its kind and its place: %s', async (_name, alone) => {
  const wrong: string[] = [];
  for (let seed = 11; seed <= 40; seed++) wrong.push(await noted(seed, alone));
  expect(wrong.filter(Boolean)).toEqual([]);
}, 30_000);

// Paragraphs with notes and formulas between their letters, sorted by both: after one undid all
// of it, then the other too, every word and note is there once.
const PARTS = ['delta alphan1 bravon2 charlie.', '#echo foxtrotn3 gulf.', 'apple', 'cargo hotel#n4 india.', 'bingo juliet'];
const SORTED = { type: 'doc', content: [
  ...PARTS.map((s) => ({ type: 'paragraph', content: s.split(/(n\d|#)/).filter(Boolean).map((t) => (t === '#' ? { type: 'formula', attrs: { latex: 'x' } } : /^n\d$/.test(t) ? { type: 'noteRef', attrs: { id: t, kind: 'endnote' } } : { type: 'text', text: t })) })),
  { type: 'noteSection', content: NOTES.map(([id]) => ({ type: 'note', attrs: { id, kind: 'endnote' }, content: [{ type: 'text', text: 'body' }] })) }] };
async function sorted(seed: number): Promise<string> {
  const cs = open(SORTED), random = randoms(seed * 7919 + 13), log: string[] = [], pick = <T>(of: T[]) => of[Math.floor(random() * of.length)];
  const words = PARTS.join(' ').match(/[a-m][a-z]+(?=n\d|[ .#]|$)/g)!, ops = ['type', 'type', 'sort', 'sort', 'sort', 'formula', 'split', 'join', 'note', 'undo', 'undo', 'redo'];
  const body = (ed: Editor) => { let s = ''; ed.state.doc.forEach((n) => { if (n.isTextblock) s += `${n.textBetween(0, n.content.size, '', (l) => (l.type.name === 'noteRef' && /^n\d$/.test(l.attrs.id) ? `{${l.attrs.id}}` : ''))}\n`; }); return s; };
  await relay(cs);
  for (let k = 0; k < 9; k++) {
    const i = random() < 0.5 ? 0 : 1, { ed, undo } = cs[i], op = pick(ops), word = pick(words), down = random() < 0.5;
    let at = -1;
    ed.state.doc.descendants((n, pos) => { if (at < 0 && n.text?.includes(word)) at = pos + n.text.indexOf(word); });
    log.push(`${op}${i}:${word}`);
    undo.undoManager.lastChange = 0;
    if (at >= 0) ed.commands.setTextSelection(at);
    if (op === 'undo' || op === 'redo') undo.undoManager[op]();
    else if (at < 0) continue;
    else if (op === 'type') ed.commands.insertContent(String.fromCharCode((i ? 0x4e00 : 0x5e00) + k));
    else if (op === 'formula') ed.commands.insertContent({ type: 'formula', attrs: { latex: 'y' } });
    else if (op === 'split') ed.commands.splitBlock();
    else if (op === 'join') ed.commands.joinBackward();
    else if (op === 'note') { ed.commands.setTextSelection(at + word.length); ed.commands.insertNote('endnote'); }
    else { ed.commands.setTextSelection({ from: 1, to: ed.state.doc.content.size - ed.state.doc.lastChild!.nodeSize - 1 }); ed.commands.sortParagraphs({ descending: down, type: 'auto' }); }
    await relay(cs);
  }
  const who = seed % 2, before = body(cs[who].ed).match(OWN[1 - who]) ?? [];
  let wrong = '';
  for (const i of [who, 1 - who]) {
    for (let n = 0; cs[i].undo.undoManager.undoStack.length && n < 99; n++) { cs[i].undo.undoManager.undo(); await relay(cs); }
    const now = body(cs[i].ed);
    for (const w of [...words, '{n1}', '{n2}', '{n3}', '{n4}']) if (now.split(w).length !== 2 && now.replace(/[^\x00-\x7f]/g, '').split(w).length !== 2) wrong ||= `${w} ${now.split(w).length - 1} times`;
    if (i === who && before.some((l) => !now.includes(l))) wrong ||= "took the other's letter";
  }
  if (body(cs[0].ed) !== body(cs[1].ed)) wrong ||= 'apart';
  for (const c of cs) { c.undo.detach(); c.ed.destroy(); }
  return wrong && `${seed}: ${wrong} (${log.join(' ')})`;
}
it('undoing sorts of paragraphs with notes and formulas loses and doubles nothing', async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= 40; seed++) wrong.push(await sorted(seed));
  expect(wrong.filter(Boolean)).toEqual([]);
}, 30_000);
