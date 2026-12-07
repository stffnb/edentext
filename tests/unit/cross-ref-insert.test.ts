// Inserting a cross-reference from the window: the reference caches the text of the
// range it was made over, and mints the bookmark that keeps it resolvable. A caption
// lives inside a text box wherever LibreOffice framed it with its picture, which is
// where the reference has to read it from.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { refTargets, refRange } from '../../src/lib/editor/extensions/crossReference';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { DEFAULT_NOTE_SETTINGS } from '../../src/lib/storage/noteSettings';

type N = any;

// jsdom has none; the text box's node view observes its own size.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const seq = { type: 'sequenceField', attrs: { category: 'figure', format: '1', number: 1 } };
const caption: N = {
  type: 'paragraph',
  content: [{ type: 'text', text: 'Figure ' }, seq, { type: 'text', text: ': the dialog' }],
};
const doc = (...content: N[]): N => ({ type: 'doc', content });

function makeEditor(content: N) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({ element: el, extensions, content });
}

// Every reference in the document, in order, as [format, shown text].
const refs = (editor: Editor): [string, string][] => {
  const out: [string, string][] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'crossRef') return true;
    out.push([String(node.attrs.format), String(node.attrs.text)]);
    return false;
  });
  return out;
};

function insertFirst(editor: Editor, format: string, withDirection = false) {
  const [target] = refTargets(editor.state.doc, 'figure', builtinStyleSheet(), DEFAULT_NOTE_SETTINGS);
  expect(target, 'a figure target').toBeTruthy();
  const range = refRange(editor.state.doc, target, format as never);
  editor.commands.setTextSelection(1);
  editor.commands.insertCrossRef({
    name: target.name, from: range.from, to: range.to, format: format as never, kind: target.kind,
    withDirection,
  });
}

describe('inserting a cross-reference', () => {
  it('reads a caption boxed with its picture, not just a loose one', () => {
    const boxed = makeEditor(doc(
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'textBox', content: [caption] }] },
    ));
    insertFirst(boxed, 'text');
    expect(refs(boxed)).toEqual([['text', 'Figure 1: the dialog']]);
    boxed.destroy();

    const loose = makeEditor(doc({ type: 'paragraph' }, caption));
    insertFirst(loose, 'category-and-value');
    expect(refs(loose)).toEqual([['category-and-value', 'Figure 1']]);
    loose.destroy();
  });

  it('words the direction field at once, rather than showing its bookmark name', () => {
    const editor = makeEditor(doc({ type: 'paragraph' }, caption));
    insertFirst(editor, 'text', true);
    expect(refs(editor)).toEqual([['text', 'Figure 1: the dialog'], ['direction', 'below']]);
    editor.destroy();
  });
});

// A reference follows its target once typing pauses, as the other live fields do, and a
// pass that finds nothing new writes nothing — or every client of a session would echo it.
describe('a cross-reference stays live', () => {
  const settle = () => new Promise((r) => setTimeout(r, 450));
  const heading: N = { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Intro text', marks: [{ type: 'bookmark', attrs: { name: 'h' } }] }] };
  const ref = (format: string, name: string, text: string): N => ({ type: 'paragraph', content: [{ type: 'crossRef', attrs: { name, format, text } }] });

  it('takes a renamed heading and a renumbered caption along, then goes quiet', async () => {
    const editor = makeEditor(doc(ref('text', 'h', 'Intro text'), heading, { type: 'paragraph' }, caption));
    const [target] = refTargets(editor.state.doc, 'figure', builtinStyleSheet(), DEFAULT_NOTE_SETTINGS);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertCrossRef({ ...refRange(editor.state.doc, target, 'category-and-value'), format: 'category-and-value', kind: target.kind });
    await settle();
    expect(refs(editor)).toEqual([['text', 'Intro text'], ['category-and-value', 'Figure 1']]);

    // Retitle the heading inside its bookmark, and put a new caption before the referenced one.
    editor.commands.insertContentAt(9, ' to the');
    let at = 0;
    editor.state.doc.forEach((n, pos) => { if (n.type.name === 'paragraph' && !n.content.size && !at) at = pos; });
    editor.commands.insertContentAt(at, caption);
    await settle();
    expect(refs(editor)).toEqual([['text', 'Intro to the text'], ['category-and-value', 'Figure 2']]);

    let writes = 0;
    editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) writes++; });
    editor.commands.updateFields();
    await settle();
    expect(writes).toBe(0);
    editor.destroy();
  });
});
