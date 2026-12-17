// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';

// One colour per author, as both word processors draw review markup: LibreOffice's own
// author palette, handed out in order of first appearance. Beyond nine, authors share again.
export const AUTHOR_COLORS = [
  '#c69200', '#0646a2', '#579d1c', '#692b9d', '#c5000b', '#008080', '#8c8400', '#35556b', '#d17600',
];

// Walks the marks itself rather than revisions()/comments(): both extensions colour by it.
const authorsOf = new WeakMap<PMNode, Set<string>>();

// The body and its headers and footers share one author table, the body's authors first.
type Shared = () => { body: PMNode | null; zones: PMNode[] };
let shared: Shared | null = null;
export function shareAuthors(next: Shared | null): void { shared = next; }

/**
 * Author → colour over the whole document, revisions and comments (with their answers)
 * alike, so one reviewer keeps one colour everywhere and hiding markup recolours nothing.
 */
export function authorColors(doc: PMNode): Map<string, string> {
  const { body, zones } = shared?.() ?? { body: null, zones: [] };
  const parts = body && body.type.schema !== doc.type.schema ? [body, ...zones, doc] : [doc, ...zones];
  const out = new Map<string, string>();
  for (const part of parts) {
    for (const a of authorsIn(part)) if (!out.has(a)) out.set(a, AUTHOR_COLORS[out.size % AUTHOR_COLORS.length]);
  }
  return out;
}

function authorsIn(doc: PMNode): Set<string> {
  const known = authorsOf.get(doc);
  if (known) return known;
  const out = new Set<string>();
  const add = (author: unknown) => out.add(String(author ?? ''));
  doc.descendants((node) => {
    if (!node.isText) return true;
    for (const m of node.marks) {
      const name = m.type.name;
      if (name !== 'insertion' && name !== 'deletion' && name !== 'formatChange' && name !== 'comment') continue;
      add(m.attrs.author);
      if (name === 'comment') for (const r of repliesOf(m.attrs.replies)) add(r?.author);
    }
    return false;
  });
  authorsOf.set(doc, out);
  return out;
}

export function authorColor(colors: Map<string, string>, author: string): string {
  return colors.get(author) ?? AUTHOR_COLORS[0];
}

// An author's colour as text on the interface: mixed with the theme's text colour it keeps the hue
// and reads at 4.5:1 on light and dark surfaces alike, which the palette alone does not.
export function authorInk(color: string): string {
  return `color-mix(in srgb, ${color} 55%, var(--color-text))`;
}

function repliesOf(value: unknown): { author?: unknown }[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
