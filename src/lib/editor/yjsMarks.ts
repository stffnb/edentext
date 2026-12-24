// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, type Mark, type Node as PMNode, type NodeType, type Schema } from '@tiptap/pm/model';

// y-tiptap keeps a text run's marks as formatting but drops a node's (a formula's font
// size): they ride a reserved attribute of the node's element, as one JSON string, so
// concurrent changes resolve last-writer-wins like any attribute and undo restores them.
export const MARKS_ATTR = '_marks';

// It leaves out a null too, which reads back as the attribute's default: a text box without
// fill or line would turn white with a black one. The names of such nulls ride here.
export const NULLS_ATTR = '_nulls';

const defaulted = new WeakMap<NodeType, string[]>();
function nullsOf(node: PMNode): string[] {
  let names = defaulted.get(node.type);
  if (!names) defaulted.set(node.type, names = Object.entries(node.type.spec.attrs ?? {}).filter(([, a]) => a.default != null).map(([k]) => k));
  return names.filter((k) => node.attrs[k] === null);
}

const shared = new WeakMap<PMNode, PMNode>();

/** `doc` as the binding writes it: every non-text node carries its marks and nulls as attributes. */
export function withMarks(doc: PMNode): PMNode {
  if (doc.isText) return doc;
  const known = shared.get(doc);
  if (known) return known;
  const kids: PMNode[] = [];
  let changed = false;
  doc.content.forEach((c) => { const s = withMarks(c); changed ||= s !== c; kids.push(s); });
  let out = changed ? doc.copy(Fragment.fromArray(kids)) : doc;
  const nulls = nullsOf(doc);
  if (doc.marks.length || nulls.length) {
    // A copy of its own: the attribute must never reach the editor's node.
    if (out === doc) out = doc.type.create(doc.attrs, doc.content, doc.marks);
    (out as { attrs: PMNode['attrs'] }).attrs = { ...doc.attrs,
      ...(doc.marks.length ? { [MARKS_ATTR]: JSON.stringify(doc.marks.map((m) => m.toJSON())) } : {}), ...(nulls.length ? { [NULLS_ATTR]: nulls.join(' ') } : {}) };
  }
  shared.set(doc, out);
  return out;
}

/** The attributes and marks of a node the binding draws from an element. */
export function fromShared(schema: Schema, attrs: Record<string, unknown> | null | undefined, marks?: readonly Mark[]) {
  const json = attrs?.[MARKS_ATTR], nulls = attrs?.[NULLS_ATTR];
  if (typeof nulls === 'string') {
    const { [NULLS_ATTR]: _, ...rest } = attrs!;
    // A value set meanwhile stands.
    attrs = { ...Object.fromEntries(nulls.split(' ').map((k) => [k, null])), ...rest };
  }
  if (typeof json !== 'string') return { attrs, marks };
  const { [MARKS_ATTR]: _, ...rest } = attrs!;
  return { attrs: rest, marks: (JSON.parse(json) as unknown[]).map((m) => schema.markFromJSON(m)) };
}
