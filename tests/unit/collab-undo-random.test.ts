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

function open(): Client[] {
  const cs: Client[] = [];
  for (let i = 0; i < 2; i++) {
    const ed = new Editor({ extensions, content: { type: 'doc', content: START.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) } });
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

async function history(seed: number, held: boolean): Promise<string> {
  const cs = open();
  const shown = (c: Client) => JSON.stringify(c.ed.getJSON());
  await relay(cs);
  for (let k = 0; k < 70; k++) {
    let x = (seed * 1000003 + k * 7919) | 0;
    const random = () => {
      x = (x + 0x6d2b79f5) | 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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
