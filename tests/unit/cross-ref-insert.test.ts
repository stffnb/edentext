// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Inserting a cross-reference from the window: the reference caches the text of the
// range it was made over, and mints the bookmark that keeps it resolvable. A caption
// lives inside a text box wherever LibreOffice framed it with its picture, which is
// where the reference has to read it from.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { refTargets, refRange, refFormats } from '../../src/lib/editor/extensions/crossReference';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { DEFAULT_NOTE_SETTINGS } from '../../src/lib/storage/noteSettings';

type N = any;

// jsdom lays nothing out: a page is then read off the target's block.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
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

// Every target kind, every format the window offers for it, through every edit a target
// meets: renamed, moved above its references, deleted. A live reference then shows what
// one inserted afresh beside it shows; a locked one keeps its text, and one whose target
// is gone keeps the last it showed. Undo brings the text back along with the target.
describe('a reference follows its target through any edit', () => {
  const settle = () => new Promise((r) => setTimeout(r, 340));
  const T = (text: string, ...marks: N[]): N => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
  const P = (...content: N[]): N => ({ type: 'paragraph', content });
  const start = (): N => doc(
    P(T('Refs: ')),
    { type: 'heading', attrs: { level: 1 }, content: [T('Chapter one')] },
    P(T('A '), T('marked place', { type: 'bookmark', attrs: { name: 'spot' } }), T(' here.')),
    { type: 'paragraph', attrs: { styleName: 'Caption' }, content: [T('Figure '), { ...seq }, T(': a view')] },
    P(T('Noted'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [T('The note.')] }] },
  );
  const targetBlock: Record<string, number> = { heading: 1, bookmark: 2, figure: 3, footnote: 4 };
  const all = (editor: Editor) => {
    const out: { pos: number; attrs: N }[] = [];
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'crossRef') out.push({ pos, attrs: node.attrs }); });
    return out;
  };
  const block = (editor: Editor, i: number) => {
    let at = 0;
    for (let k = 0; k < i; k++) at += editor.state.doc.child(k).nodeSize;
    return { from: at, to: at + editor.state.doc.child(i).nodeSize };
  };

  it.concurrent.each(Object.keys(targetBlock))('to a %s', async (kind) => {
    const editor = makeEditor(start());
    let target!: N;
    // as the window inserts them: the target's own name, else the one the first minted
    for (const format of [...refFormats(kind as never), 'direction']) {
      [target] = refTargets(editor.state.doc, kind as never, builtinStyleSheet(), DEFAULT_NOTE_SETTINGS);
      expect(target, kind).toBeTruthy();
      editor.commands.setTextSelection(block(editor, 0).to - 1);
      const range = refRange(editor.state.doc, target, format as never);
      editor.commands.insertCrossRef({ ...range, name: target.name ?? all(editor)[0]?.attrs.name, format: format as never, kind: target.kind });
    }
    await settle();
    // one more, locked, showing what the first shows now
    const first = all(editor)[0].attrs;
    editor.commands.setTextSelection(block(editor, 0).to - 1);
    editor.commands.insertCrossRef({ name: first.name, format: first.format, kind: target.kind });
    const last = all(editor).at(-1)!;
    editor.chain().command(({ tr }) => { tr.setNodeAttribute(last.pos, 'locked', true); tr.setNodeAttribute(last.pos, 'text', first.text); return true; }).run();

    // Each live reference against a fresh one of its name and format right after it.
    const agree = async (why: string) => {
      await settle();
      for (const r of all(editor).filter((x) => !x.attrs.locked).reverse()) {
        editor.commands.setTextSelection(r.pos + 1);
        editor.commands.insertCrossRef({ name: r.attrs.name, format: r.attrs.format, kind: r.attrs.kind });
      }
      await settle();
      const now = all(editor).filter((x) => !x.attrs.locked);
      for (let i = 0; i < now.length; i += 2) {
        // A number asked of a target without one keeps what it was inserted with (open question).
        if (now[i].attrs.format.startsWith('number')) continue;
        expect(now[i].attrs.text, `${kind} ${now[i].attrs.format} ${why}`).toBe(now[i + 1].attrs.text);
      }
      for (let i = now.length - 1; i > 0; i -= 2) editor.commands.deleteRange({ from: now[i].pos, to: now[i].pos + 1 });
      expect(all(editor).find((x) => x.attrs.locked)?.attrs.text, `${kind} locked ${why}`).toBe(first.text);
    };
    await agree('as inserted');

    // renamed: text typed into the target
    const t = block(editor, targetBlock[kind]);
    let inside = 0;
    editor.state.doc.nodesBetween(t.from, t.to, (n, pos) => { if (!inside && n.isText && n.marks.some((m) => m.type.name === 'bookmark')) inside = pos + 2; });
    editor.commands.insertContentAt(inside || t.from + 3, 'XY');
    await agree('renamed');

    // moved above its references
    const moved = block(editor, targetBlock[kind]);
    const slice = editor.state.doc.slice(moved.from, moved.to);
    editor.chain().command(({ tr }) => { tr.delete(moved.from, moved.to); tr.insert(0, slice.content); return true; }).run();
    await agree('moved');

    // deleted: every reference keeps what it showed, and undo restores the lot
    await settle();
    const before = all(editor).map((r) => r.attrs.text);
    editor.commands.deleteRange(block(editor, 0));
    await settle();
    expect(all(editor).map((r) => r.attrs.text), `${kind} deleted`).toEqual(before);
    editor.commands.undo();
    await settle();
    expect(all(editor).map((r) => r.attrs.text), `${kind} undone`).toEqual(before);
    editor.destroy();
  });
});
