// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { shownCase } from '../utils/textCase';

type Node = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Node[] };

// DOCX has all caps and small caps but no lowercase or capitalize look (ODF
// `fo:text-transform`), so a run carrying one goes out in the letters it shows.
export function bakeCase<T>(doc: T): T {
  const walk = (n: Node): Node => {
    if (!n.content) return n;
    const inline = n.content.some((c) => c.type === 'text');
    if (!inline) return { ...n, content: n.content.map(walk) };
    if (!n.content.some((c) => caps(c))) return { ...n, content: n.content.map(walk) };
    const full = n.content.map((c) => (c.type === 'text' ? c.text ?? '' : '￼')).join('');
    const lang = typeof n.attrs?.lang === 'string' ? n.attrs.lang : undefined;
    let at = 0;
    const content = n.content.map((c) => {
      const from = at;
      at += c.type === 'text' ? (c.text ?? '').length : 1;
      const mode = caps(c);
      if (!mode) return c.type === 'text' ? c : walk(c);
      const marks = c.marks!.map((m) => (m.type === 'textStyle' ? { ...m, attrs: { ...m.attrs, caps: null } } : m));
      return { ...c, text: shownCase(full, from, at, mode, lang), marks };
    });
    return { ...n, content };
  };
  return walk(doc as Node) as T;
}

/** `bakeCase` over every zone doc of a header/footer set and its sections. */
export function bakeZonesCase<T extends object>(hf: T): T {
  const one = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(one)
      : v && typeof v === 'object' && (v as Node).type === 'doc' ? bakeCase(v)
        : v && Object.getPrototypeOf(v) === Object.prototype && !(v as Node).type ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, one(x)]))
          : v;
  return one(hf) as T;
}

function caps(n: Node): 'lowercase' | 'capitalize' | null {
  if (n.type !== 'text') return null;
  const v = n.marks?.find((m) => m.type === 'textStyle')?.attrs?.caps;
  return v === 'lowercase' || v === 'capitalize' ? v : null;
}
