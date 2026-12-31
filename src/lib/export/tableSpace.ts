// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { DEFAULT_STYLE, resolveStyle, type StyleSheet } from '../styles/styleSheet';
import type { SpacingModel } from '../storage/spacingModel';

type Json = { type?: string; attrs?: Record<string, unknown>; content?: Json[] };

const PT_PER_CM = 72 / 2.54;
const isPara = (n: Json | undefined) => n?.type === 'paragraph' || n?.type === 'heading';
const spaceOf = (n: Json, key: 'marginTop' | 'marginBottom') => (n.type === 'table' ? Math.max(0, Number(n.attrs?.[key]) || 0) * PT_PER_CM : 0);

/** The table spaces among `kids` no paragraph beside the table can take. */
export const strandedTableSpace = (kids: Json[] = []): boolean => kids.some((n, i) =>
  (i > 0 && !!spaceOf(n, 'marginTop') && !isPara(kids[i - 1])) || (i < kids.length - 1 && !!spaceOf(n, 'marginBottom') && !isPara(kids[i + 1])));

/** DOCX and RTF have no space above or below a table: the paragraphs beside it take it, as their
 *  own space below and above. `v` is a document, a zone or any object holding some. */
export function tableSpaceToParagraphs<T>(v: T, sheet: StyleSheet, model: SpacingModel, wordLayout: boolean): T {
  const own = (p: Json, key: 'spaceBefore' | 'spaceAfter', cell: boolean): number => {
    if (typeof p.attrs?.[key] === 'number') return p.attrs[key];
    // A cell's plain paragraph leaves the default style's spacing out (docx.ts cellSpacingOf).
    if (cell && p.type === 'paragraph' && !p.attrs?.styleName && (key === 'spaceAfter' || !wordLayout)) return 0;
    const name = p.type === 'heading' ? `Heading ${Number(p.attrs?.level) || 1}` : (p.attrs?.styleName as string) || DEFAULT_STYLE;
    return resolveStyle(sheet, name).para[key] ?? 0;
  };
  const add = (kids: Json[], i: number, key: 'spaceBefore' | 'spaceAfter', pt: number, cell: boolean) => {
    const p = kids[i];
    if (!pt || !isPara(p)) return;
    const had = own(p, key, cell), now = model === 'max' ? Math.max(had, pt) : had + pt;
    if (now !== had) kids[i] = { ...p, attrs: { ...p.attrs, [key]: Math.round(now * 100) / 100 } };
  };
  const walk = (x: unknown, cell: boolean): unknown => {
    if (!x || typeof x !== 'object') return x;
    if (Array.isArray(x)) {
      const kids = x.map((c) => walk(c, cell));
      x.forEach((n: Json, i) => {
        add(kids as Json[], i - 1, 'spaceAfter', n?.type === 'table' ? spaceOf(n, 'marginTop') : 0, cell);
        add(kids as Json[], i + 1, 'spaceBefore', n?.type === 'table' ? spaceOf(n, 'marginBottom') : 0, cell);
      });
      return kids.some((k, i) => k !== x[i]) ? kids : x;
    }
    if (Object.getPrototypeOf(x) !== Object.prototype) return x;
    const type = (x as Json).type, inCell = type === 'tableCell' || type === 'tableHeader' || (cell && type !== 'textBox');
    let out = x as Record<string, unknown>;
    for (const [k, c] of Object.entries(x)) {
      const to = k === 'attrs' || k === 'marks' ? c : walk(c, inCell);
      if (to !== c) out = { ...(out === x ? { ...out } : out), [k]: to };
    }
    return out;
  };
  return walk(v, false) as T;
}
