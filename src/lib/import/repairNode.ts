// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, type Node, type Schema } from '@tiptap/pm/model';
import type { JSONContent } from '@tiptap/core';

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const MAX_DEPTH = 200;

/** The first thing in `json` the schema does not know (a newer version stored it, or it is damaged), or null. */
export function unknownPart(json: unknown, schema: Schema, depth = 0): string | null {
  if (!isObject(json)) return 'no node';
  const type = typeof json.type === 'string' ? schema.nodes[json.type] : undefined;
  if (!type || depth > MAX_DEPTH) return `node ${String(json.type)}`;
  if (type.isText && (typeof json.text !== 'string' || !json.text)) return 'empty text';
  if (![json.marks ?? [], json.content ?? []].every(Array.isArray)) return `content of ${type.name}`;
  for (const m of (json.marks ?? []) as unknown[]) if (!isObject(m) || !Object.hasOwn(schema.marks, String(m.type))) return `mark ${isObject(m) ? String(m.type) : ''}`;
  for (const n of (json.content ?? []) as unknown[]) {
    const found = unknownPart(n, schema, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Whether a node or mark the schema knows has a set attribute it does not know. Only a newer
 *  version's document may be asked: an older one also holds attributes since dropped or renamed. */
export function hasUnknownAttrs(json: unknown, schema: Schema): boolean {
  if (!isObject(json)) return false;
  const own = (n: Record<string, unknown>, spec: { attrs?: object } | undefined) =>
    !!spec && isObject(n.attrs) && Object.entries(n.attrs).some(([k, v]) => v != null && v !== false && v !== '' && !Object.hasOwn(spec.attrs ?? {}, k));
  return own(json, schema.nodes[String(json.type)]?.spec)
    || (Array.isArray(json.marks) && json.marks.some((m) => isObject(m) && own(m, schema.marks[String(m.type)]?.spec)))
    || (Array.isArray(json.content) && json.content.some((c) => hasUnknownAttrs(c, schema)));
}

/** What the schema knows of `nodes`: an unknown node leaves its content, or the text it names,
 *  an unknown mark goes. `attrs` passes each node's attributes on. */
export function knownNodes(nodes: unknown, schema: Schema, attrs = (a: Record<string, unknown>) => a, depth = 0): JSONContent[] {
  if (!Array.isArray(nodes) || depth > MAX_DEPTH) return [];
  return nodes.flatMap((n: unknown): JSONContent[] => {
    if (!isObject(n)) return [];
    const type = typeof n.type === 'string' ? schema.nodes[n.type] : undefined;
    if (!type) {
      const inner = knownNodes(n.content, schema, attrs, depth + 1);
      const text = isObject(n.attrs) && typeof n.attrs.text === 'string' ? n.attrs.text : n.text;
      return inner.length || typeof text !== 'string' || !text ? inner : [{ type: 'text', text }];
    }
    if (type.isText && (typeof n.text !== 'string' || !n.text)) return [];
    // The text an unknown block held stays one paragraph, also where blocks go.
    const content = type.isLeaf || !Array.isArray(n.content) ? [] : type.inlineContent ? knownNodes(n.content, schema, attrs, depth + 1)
      : n.content.flatMap((c: unknown) => {
        const got = knownNodes([c], schema, attrs, depth + 1);
        const loose = isObject(c) && !schema.nodes[String(c.type)] && got.length > 0 && got.every((g) => schema.nodes[g.type!].isInline);
        return loose ? [{ type: 'paragraph', content: got }] : got;
      });
    const marks = Array.isArray(n.marks) ? n.marks.filter((m) => isObject(m) && Object.hasOwn(schema.marks, String(m.type))) : [];
    return [{
      type: type.name,
      ...(type.isText ? { text: n.text as string } : {}),
      ...(isObject(n.attrs) ? { attrs: attrs(n.attrs) } : {}),
      ...(marks.length ? { marks } : {}),
      ...(content.length ? { content } : {}),
    }];
  });
}

/** A stored document or zone this version cannot read whole, as far as it can: null where it
 *  can, false where nothing readable is left. */
export function readablePart(json: JSONContent, schema: Schema): JSONContent | false | null {
  if (!unknownPart(json, schema)) return null;
  const doc = knownNodes([json], schema)[0];
  if (doc?.type !== schema.topNodeType.name || !doc.content) return false;
  try { return repairContent(doc, schema).content; } catch { return false; }
}

// An importer that misreads a file must cost the reader one spot, not the document:
// content the schema rejects is refitted child by child, and the first error is returned
// for the warning. Valid content comes back untouched.
export function repairContent(json: JSONContent, schema: Schema): { content: JSONContent; error: string | null } {
  const unknown = unknownPart(json, schema);
  if (unknown) json = knownNodes([json], schema)[0] ?? { type: schema.topNodeType.name };
  const doc = schema.nodeFromJSON(json);
  try {
    doc.check();
    if (unknown) return { content: json, error: `unknown ${unknown}` };
    return { content: json, error: null };
  } catch (err) {
    return { content: fix(doc).toJSON(), error: err instanceof Error ? err.message : String(err) };
  }
}

// Each child is kept, given the filler its parent needs before it, wrapped, unpacked into
// its own children, or dropped — the first that fits.
function fix(node: Node): Node {
  if (node.isLeaf) return node;
  let match = node.type.contentMatch;
  const out: Node[] = [];
  const place = (raw: Node): void => {
    const child = raw.mark(node.type.allowedMarks(raw.marks));
    let next = match.matchType(child.type);
    if (!next) {
      const fill = match.fillBefore(Fragment.from(child));
      if (fill) {
        fill.forEach(f => out.push(f));
        next = match.matchFragment(fill)?.matchType(child.type) ?? null;
      }
    }
    if (next) { out.push(child); match = next; return; }
    const wrap = match.findWrapping(child.type);
    let wrapped: Node | null = child;
    for (let i = (wrap?.length ?? 0) - 1; wrapped && i >= 0; i--) wrapped = wrap![i].createAndFill(null, wrapped);
    if (wrap?.length && wrapped) { out.push(wrapped); match = match.matchType(wrapped.type)!; return; }
    if (!child.isLeaf) child.content.forEach(place);
  };
  node.content.forEach(c => place(fix(c)));
  const tail = match.fillBefore(Fragment.empty, true);
  return node.type.create(node.attrs, tail ? Fragment.fromArray(out).append(tail) : Fragment.fromArray(out), node.marks);
}
