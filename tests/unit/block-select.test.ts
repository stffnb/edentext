// Block (column) selection: copy gives the slices line by line, Delete removes each,
// typing replaces each, and every one of them is recorded while recording.
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { open } from '../trackChangesCases';
import { BlockSelection, blockText, replaceBlock } from '../../src/lib/editor/extensions/blockSelect';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

const editors: Editor[] = [];
afterEach(() => { while (editors.length) editors.pop()!.destroy(); setRecordChanges(false); });

// Columns 2–4 of each of three lines: "bcd", "fgh", "jkl".
function columns() {
  const e = open('<p>abcde</p><p>efghi</p><p>ijklm</p>');
  editors.push(e);
  const spans: [number, number][] = [[2, 5], [9, 12], [16, 19]];
  e.view.dispatch(e.state.tr.setSelection(BlockSelection.from(e.state.doc, spans)!));
  return e;
}
const paras = (e: Editor) => e.state.doc.content.content.map((p) => p.textContent);
const settled = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('block selection', () => {
  it('copies the slices one line each', () => {
    expect(blockText(columns().state)).toBe('bcd\nfgh\njkl');
  });

  it('keeps itself through an edit elsewhere', () => {
    const e = columns();
    e.view.dispatch(e.state.tr.insertText('x', 1));
    expect(e.state.selection).toBeInstanceOf(BlockSelection);
    expect(blockText(e.state)).toBe('bcd\nfgh\njkl');
  });

  it('deletes each slice, and typing replaces each', () => {
    const e = columns();
    e.view.dispatch(replaceBlock(e.state, '')!);
    expect(paras(e)).toEqual(['ae', 'ei', 'im']);
    const f = columns();
    f.view.dispatch(replaceBlock(f.state, '-')!);
    expect(paras(f)).toEqual(['a-e', 'e-i', 'i-m']);
  });

  it('records each slice while recording', async () => {
    setRecordChanges(true);
    const e = columns();
    e.view.dispatch(replaceBlock(e.state, '')!);
    await settled();
    expect(e.state.doc.textContent).toBe('abcdeefghiijklm');
    expect(revisions(e.state.doc).filter((r) => r.kind === 'deletion')).toHaveLength(3);
  });
});
