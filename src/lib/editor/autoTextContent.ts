// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What an AutoText entry holds: taken as a copy takes it, with its pictures as data, and
// fitted to the editor it is put into. The library itself is storage/autoText.svelte.ts.

import { createNodeFromContent, type Editor, type JSONContent } from '@tiptap/core';
import { DOMParser, DOMSerializer, Fragment, Slice, type Node as PMNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state';
import * as pmView from '@tiptap/pm/view';
import { repairContent } from '../import/repairNode';
import type { AutoTextContent } from '../storage/autoText';
import { mapSrcs, storedImagesOf, withHeldImages } from '../storage/imageStore';
import { mapSdt } from '../utils/docxSdt';
import { insertableBlocks } from '../utils/insertDocument';
import { bookmarkNamesOf } from './extensions/bookmark';
import { newCommentId } from './extensions/comment';
import { pastedSdt } from './extensions/docxSdt';
import { flattenToInline, withoutPictureSquares } from './paste';

/** An entry's content; `missing` counts the pictures of a shared session not here yet,
 *  without which it must not be saved. */
export type AutoTextCapture = { content: JSONContent[]; missing: number };

type NoteBody = { attrs?: JSONContent['attrs']; content?: JSONContent[]; more?: NoteBody[] };
const MAX_DEPTH = 100;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `nodes` with each anchor's note (`noteRef.body`, JSON text) changed by `f`. */
function mapBodies(nodes: JSONContent[], f: (body: unknown) => unknown): JSONContent[] {
  return nodes.map((n) => {
    if (n.type === 'noteRef' && n.attrs?.body) return { ...n, attrs: { ...n.attrs, body: f(n.attrs.body) } };
    return n.content ? { ...n, content: mapBodies(n.content, f) } : n;
  });
}
const openBodies = (nodes: JSONContent[]) => mapBodies(nodes, (b) => {
  try { const v: unknown = JSON.parse(String(b)); return isObject(v) ? v : null; } catch { return null; }
});
const closeBodies = (nodes: JSONContent[]) => mapBodies(nodes, (b) => JSON.stringify(b));

// Synchronous up to the pictures, so a dialog that takes the focus next changes nothing.
async function keepable(slice: Slice, schema: Schema): Promise<AutoTextCapture | null> {
  const nodes = (slice.content.toJSON() ?? []) as JSONContent[];
  const { content } = withoutPictureSquares({ type: 'doc', content: nodes }, schema) as JSONContent;
  const blocks = openBodies(insertableBlocks((content ?? []) as Parameters<typeof insertableBlocks>[0], null) as JSONContent[]);
  if (!blocks.length) return null;
  const held = withHeldImages(blocks).json;
  const stored = await storedImagesOf(held);
  return { content: closeBodies(stored.put(held)), missing: stored.missing };
}

/** `slice` as a copy of it reads: notes along, no recorded change, no half content control. */
function copied({ view }: Editor, slice: Slice): Slice {
  view.someProp('transformCopied', (f) => { slice = f(slice, view); });
  return slice;
}

/** The selection as an entry's content, or null without one. */
export async function autoTextFromSelection(editor: Editor | null | undefined): Promise<AutoTextCapture | null> {
  if (!editor || editor.state.selection.empty) return null;
  return keepable(copied(editor, editor.state.selection.content()), editor.schema);
}

/** One inline node (a form control) with `attrs` over its own. */
export async function autoTextFromNode(editor: Editor, node: PMNode, attrs: Record<string, unknown> = {}): Promise<AutoTextCapture | null> {
  const bare = node.mark(node.marks.filter((m) => !['comment', 'bookmark', 'docxSdt'].includes(m.type.name)));
  const own = copied(editor, new Slice(Fragment.from(bare), 0, 0)).content.firstChild;
  return own && keepable(new Slice(Fragment.from(own.type.create({ ...own.attrs, ...attrs }, own.content, own.marks)), 0, 0), editor.schema);
}

type ParseClipboard = (view: pmView.EditorView, text: string, html: string | null, plain: boolean, $context: ResolvedPos) => Slice | null;

/** A clipboard item (`ClipItem`) as pasting it into an empty document would read it. Needs
 *  the body's editor: a header's knows no notes. */
export async function autoTextFromClip(editor: Editor, item: { html: string; text: string }): Promise<AutoTextCapture | null> {
  // Exported for tests only and so left out of the type declarations.
  const parse = (pmView as unknown as { __parseFromClipboard: ParseClipboard }).__parseFromClipboard;
  const doc = editor.schema.topNodeType.createAndFill()!;
  const selection = Selection.atStart(doc);
  // The caret's font and place must not shape the entry.
  const state = Object.create(editor.state, Object.fromEntries(Object.entries({ doc, selection, storedMarks: null }).map(([k, value]) => [k, { value }])));
  const view = Object.create(editor.view, { state: { value: state } }) as pmView.EditorView;
  const slice = parse(view, item.text, item.html || null, false, selection.$from);
  return slice && keepable(slice, editor.schema);
}

// A table lays out a slot for every column a cell spans, so an absurd span would hang the
// editor: no more than HTML allows a cell.
const MAX_SPAN = 1000;
function boundedSpans(attrs: Record<string, unknown>): Record<string, unknown> {
  const over = ['colspan', 'rowspan'].filter((k) => k in attrs && !(Number(attrs[k]) <= MAX_SPAN));
  return over.length ? { ...attrs, ...Object.fromEntries(over.map((k) => [k, Number(attrs[k]) > MAX_SPAN ? MAX_SPAN : 1])) } : attrs;
}

// What the schema knows of `nodes`; an unknown node leaves its children.
function known(nodes: unknown, schema: Schema, depth = 0): JSONContent[] {
  if (!Array.isArray(nodes) || depth > MAX_DEPTH) return [];
  return nodes.flatMap((n: unknown): JSONContent[] => {
    if (!isObject(n)) return [];
    const content = known(n.content, schema, depth + 1);
    const type = typeof n.type === 'string' ? schema.nodes[n.type] : undefined;
    if (!type) return content;
    if (type.isText && (typeof n.text !== 'string' || !n.text)) return [];
    const marks = Array.isArray(n.marks) ? n.marks.filter((m) => isObject(m) && typeof m.type === 'string' && schema.marks[m.type]) : [];
    return [{
      type: type.name,
      ...(type.isText ? { text: n.text as string } : {}),
      ...(isObject(n.attrs) ? { attrs: boundedSpans(n.attrs) } : {}),
      ...(marks.length ? { marks } : {}),
      ...(content.length && !type.isLeaf ? { content } : {}),
    }];
  });
}

/** An entry's content as `schema` takes it (a header's has fewer nodes, an old entry names
 *  gone ones), or null where nothing is left. */
export function fitAutoText(content: AutoTextContent, schema: Schema): JSONContent[] | null {
  try {
    const nodes = known(typeof content === 'string'
      ? Fragment.from(createNodeFromContent(content, schema, { slice: true, parseOptions: { preserveWhitespace: 'full' } })).toJSON()
      : content, schema);
    if (!nodes.length) return null;
    const inline = nodes.every((n) => schema.nodes[n.type!].isInline);
    const { content: doc } = repairContent({ type: 'doc', content: inline ? [{ type: 'paragraph', content: nodes }] : nodes }, schema);
    const out = (inline ? doc.content?.[0]?.content : doc.content) ?? [];
    return out.length ? out : null;
  } catch {
    return null;
  }
}

/**
 * Content from a file, fitted and then read back from its own HTML in a document that loads
 * and runs nothing: each attribute passes the check a pasted one does, so the file can hold
 * no more than a paste. Null where nothing is left.
 */
export function foreignAutoText(content: AutoTextContent, schema: Schema): JSONContent[] | null {
  const nodes = fitAutoText(content, schema);
  if (!nodes) return null;
  try {
    const clean = (own: JSONContent[]): JSONContent[] => {
      const inert = document.implementation.createHTMLDocument('');
      const local = mapSrcs(own, (src) => (src.startsWith('data:') ? src : '')) as JSONContent[];
      const dom = inert.body.appendChild(inert.createElement('div'));
      DOMSerializer.fromSchema(schema).serializeFragment(Fragment.fromJSON(schema, local), { document: inert }, dom);
      return DOMParser.fromSchema(schema).parse(dom, { preserveWhitespace: 'full' }).toJSON().content ?? [];
    };
    const note = (body: unknown): unknown => {
      if (!isObject(body)) return null;
      const { attrs, content: text, more } = body as NoteBody;
      const parts = [{ attrs, content: text }, ...(Array.isArray(more) ? more : [])]
        .map((p) => ({ type: 'note', attrs: p.attrs, content: known(p.content, schema) }));
      const [first, ...rest] = (clean([{ type: 'noteSection', content: parts }])[0]?.content ?? [])
        .map((p) => ({ attrs: { ...p.attrs, id: undefined }, content: p.content }));
      return first ? { ...first, ...(rest.length ? { more: rest } : {}) } : null;
    };
    const inline = nodes.every((n) => schema.nodes[n.type!].isInline);
    const read = clean(inline ? [{ type: 'paragraph', content: nodes }] : nodes);
    const out = closeBodies(mapBodies(openBodies((inline ? read[0]?.content : read) ?? []), note));
    return fitAutoText(out, schema);
  } catch {
    return null;
  }
}

/** `nodes` with ids of their own: comments and content controls always, a bookmark where
 *  `doc` has its name, along with the references and links in `nodes` that name it. */
function withOwnIds(content: JSONContent[], doc: PMNode): JSONContent[] {
  const nodes = openBodies(content);
  const taken = new Set<string>();
  doc.descendants((n) => { for (const name of bookmarkNamesOf(n.marks)) taken.add(name); });
  const comments = new Map<string, string>(), names = new Map<string, string>();
  const eachMark = (list: JSONContent[], f: (type: string, attrs: Record<string, unknown>) => void) => {
    for (const n of list) {
      for (const m of n.marks ?? []) f(m.type, m.attrs ?? {});
      if (n.content) eachMark(n.content, f);
      if (n.type === 'noteRef' && n.attrs?.body) eachMark([n.attrs.body, ...(n.attrs.body.more ?? [])], f);
    }
  };
  eachMark(nodes, (type, a) => { if (type === 'bookmark') names.set(String(a.name), String(a.name)); });
  for (const name of names.keys()) {
    if (!taken.has(name)) continue;
    let n = 2;
    while (taken.has(`${name.slice(0, 36)}_${n}`) || names.has(`${name.slice(0, 36)}_${n}`)) n++;
    names.set(name, `${name.slice(0, 36)}_${n}`);
    taken.add(names.get(name)!);
  }
  const named = (name: unknown) => names.get(String(name)) ?? name;
  const mark = (m: NonNullable<JSONContent['marks']>[number]) => {
    const a = m.attrs ?? {};
    if (m.type === 'bookmark') return { ...m, attrs: { ...a, name: named(a.name) } };
    if (m.type === 'link' && String(a.href).startsWith('#')) return { ...m, attrs: { ...a, href: `#${named(String(a.href).slice(1))}` } };
    if (m.type !== 'comment') return m;
    const id = String(a.id);
    return { ...m, attrs: { ...a, id: comments.get(id) ?? comments.set(id, newCommentId()).get(id) } };
  };
  const sdt = pastedSdt();
  const own = (list: JSONContent[]) => list.map((n) => mapSdt(walk(n) as Parameters<typeof mapSdt>[0], sdt) as JSONContent);
  const body = (b: NoteBody): NoteBody => ({ ...b, ...(b.content ? { content: own(b.content) } : {}), ...(b.more ? { more: b.more.map(body) } : {}) });
  const walk = (n: JSONContent): JSONContent => ({
    ...n,
    ...(n.type === 'crossRef' && n.attrs?.kind !== 'note' ? { attrs: { ...n.attrs, name: named(n.attrs?.name) } } : {}),
    ...(n.marks ? { marks: n.marks.map(mark) } : {}),
    ...(n.content ? { content: n.content.map(walk) } : {}),
  });
  return closeBodies(mapBodies(own(nodes), (b) => body(b as NoteBody)));
}

/** An entry ready for `tr`'s selection, or null where it holds nothing this editor takes. */
export function insertableAutoText(content: AutoTextContent, tr: Transaction, state: EditorState): JSONContent[] | null {
  const { schema } = state;
  const nodes = fitAutoText(content, schema);
  if (!nodes) return null;
  const { parent } = tr.selection.$from;
  // One paragraph goes into the line, as a paste of it does; into an empty one it goes whole.
  const only = nodes.length === 1 && schema.nodes[nodes[0].type!].isTextblock && parent.isTextblock && parent.content.size > 0;
  const fitted = parent.type.name === 'note'
    ? flattenToInline(new Slice(Fragment.fromJSON(schema, nodes), 0, 0), schema).content.toJSON() as JSONContent[] | null
    : only ? nodes[0].content : nodes;
  return fitted?.length ? withOwnIds(fitted, tr.doc) : null;
}

/** Inserts an entry at the caret of any editor, a header's too. False where nothing was
 *  inserted: a contents table in a note or a header, a text box in a text box. */
export function insertAutoTextEntry(editor: Editor | null | undefined, entry: { content: AutoTextContent }): boolean {
  if (!editor?.isEditable) return false;
  const before = editor.state.doc;
  const done = editor.chain().focus().command(({ tr, state, commands }) => {
    const content = insertableAutoText(entry.content, tr, state);
    return !!content && commands.insertContent(content);
  }).run();
  // A guard may still have refused it (textBox.ts).
  return done && editor.state.doc !== before;
}
