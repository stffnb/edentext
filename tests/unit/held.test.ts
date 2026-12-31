// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { extensions } from '../../src/lib/editor/extensions';
import { HeldNode, HeldText } from '../../src/lib/editor/held';
import { applyRemote, attachYjsUndo, type YjsUndo } from '../../src/lib/editor/undoYjs';

// What a dialog holds, through one's own changes without a session and another client's in one.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const open: { ed: Editor; undo?: YjsUndo }[] = [];
afterEach(() => { for (const { ed, undo } of open.splice(0)) { undo?.detach(); ed.destroy(); } });

const content = { type: 'doc', content: [0, 1, 2].map((n) => ({ type: 'paragraph', content: [{ type: 'text', text: 'word ' }, { type: 'formula', attrs: { latex: `x${n}` } }] })) };
const starts = (ed: Editor) => { const at: number[] = []; ed.state.doc.forEach((_, o) => at.push(o)); return at; };

function editors(shared: boolean): { mine: Editor; theirs: Editor } {
  const docs = shared ? [new Y.Doc(), new Y.Doc()] : [];
  const make = (i: number) => {
    const ed = new Editor({ extensions, content });
    if (i) Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]), 'relay');
    const undo = shared ? attachYjsUndo(ed, docs[i]) : undefined;
    undo?.setRepairer(() => i === 0);
    open.push({ ed, undo });
    return ed;
  };
  const mine = make(0);
  if (!shared) return { mine, theirs: mine };
  const theirs = make(1);
  docs[1].on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'relay') applyRemote(docs[0], u, 'relay'); });
  return { mine, theirs };
}

it.each([false, true])('a formula and a word are followed until deleted (in a session: %s)', async (shared) => {
  const { mine, theirs } = editors(shared);
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const second = starts(mine)[1];
  const node = new HeldNode(mine, second + 6), word = new HeldText(mine, second + 1, second + 5);
  const now = () => { const at = word.range(); return [node.pos === null ? null : mine.state.doc.nodeAt(node.pos)?.attrs.latex, at && mine.state.doc.textBetween(at.from, at.to), at && mine.state.doc.resolve(at.from).index(0)]; };
  theirs.commands.insertContentAt(second + 1, 'Q');
  await settle();
  expect(now()).toEqual(['x1', 'word', 1]);
  theirs.commands.deleteRange({ from: 0, to: starts(theirs)[1] });
  await settle();
  expect(now()).toEqual(['x1', 'word', 0]);
  theirs.commands.deleteRange({ from: 0, to: starts(theirs)[1] });
  await settle();
  expect(now()).toEqual([null, null, null]);
});
