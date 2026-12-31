// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Typing or pasting over a selection is a deletion and an insertion at once. Recording
// it as the insertion alone dropped the replaced text, so rejecting lost the original.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { TextSelection } from '@tiptap/pm/state';
import { Fragment, Slice } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { TrackChanges, Insertion, Deletion, revisions, trackedReplace } from '../../src/lib/editor/extensions/trackChanges';

function editorOver(text: string) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({
    element: el,
    extensions: [Document, Paragraph, Text, Insertion, Deletion,
      TrackChanges.configure({ recording: () => true, author: () => 'Ada' })],
    content: `<p>${text}</p>`,
  });
}

// Replace "quick" (positions 5–10 in "The quick fox") with "slow".
async function replaceQuick(editor: Editor) {
  const { state, view } = editor;
  view.dispatch(state.tr
    .setSelection(TextSelection.create(state.doc, 5, 10))
    .replaceSelectionWith(state.schema.text('slow'), false));
  await Promise.resolve();
}

describe('recording a replacement', () => {
  it('keeps the replaced text as a deletion beside the insertion', async () => {
    const editor = editorOver('The quick fox');
    await replaceQuick(editor);
    expect(editor.state.doc.textContent).toBe('The quickslow fox');
    expect(revisions(editor.state.doc).map((r) => [r.kind, r.text]))
      .toEqual([['deletion', 'quick'], ['insertion', 'slow']]);
    editor.destroy();
  });

  it('restores the original on reject', async () => {
    const editor = editorOver('The quick fox');
    await replaceQuick(editor);
    editor.commands.rejectRevisions(true);
    expect(editor.state.doc.textContent).toBe('The quick fox');
    editor.destroy();
  });

  it('keeps only the new text on accept', async () => {
    const editor = editorOver('The quick fox');
    await replaceQuick(editor);
    editor.commands.acceptRevisions(true);
    expect(editor.state.doc.textContent).toBe('The slow fox');
    editor.destroy();
  });
});

describe('trackedReplace', () => {
  it('records a replacement under its own author while recording is off', () => {
    const el = document.createElement('div');
    const editor = new Editor({
      element: el,
      extensions: [Document, Paragraph, Text, Insertion, Deletion, TrackChanges],
      content: '<p>The quick fox</p>',
    });
    const { state, view } = editor;
    view.dispatch(trackedReplace(state.tr, 5, 10, new Slice(Fragment.from(state.schema.text('slow')), 0, 0), 'AI'));
    expect(revisions(editor.state.doc).map((r) => [r.kind, r.text, r.author]))
      .toEqual([['deletion', 'quick', 'AI'], ['insertion', 'slow', 'AI']]);
    editor.commands.rejectRevisions(true);
    expect(editor.state.doc.textContent).toBe('The quick fox');
    editor.destroy();
  });
});

it('unsetAllMarks takes the formats off and leaves the changes recorded', async () => {
  setRecordChanges(true);
  const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>one <strong>two</strong></p>' });
  const before = editor.getJSON();
  editor.commands.insertContentAt(1, 'new ');
  editor.commands.deleteRange({ from: 5, to: 8 });
  editor.commands.selectAll();
  editor.commands.unsetAllMarks();
  await Promise.resolve();
  expect(revisions(editor.state.doc).map((r) => [r.kind, r.text])).toEqual([['insertion', 'new '], ['deletion', 'one'], ['formatChange', 'two']]);
  setRecordChanges(false);
  editor.commands.rejectRevisions(true);
  expect(editor.getJSON()).toEqual(before);
  editor.destroy();
});

// TipTap's paste rules read all that a paste changed, the struck selection with it.
describe('a paste recorded over text that looks like markdown or an address', () => {
  (globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event { clipboardData = null; };

  it.each(['www.example.com now', 'a **b** c', 'a ~~b~~ c', 'a *b* c', 'a ==b== c'])('leaves %s as it was, and reads the pasted text', async (old) => {
    setRecordChanges(true);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: `<p>see ${old} here</p>` });
    const before = editor.getJSON();
    editor.commands.setTextSelection({ from: 5, to: 5 + old.length });
    editor.view.pasteText('some **new** text');
    await Promise.resolve();
    expect(editor.getText()).toBe(`see ${old}some new text here`);
    setRecordChanges(false);
    editor.commands.rejectRevisions(true);
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });
});
