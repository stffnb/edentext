// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An entry marked for a contents where it stands: Word's TC field, ODF's text:toc-mark. The
// editor keeps it as a foreignField holding the TC code, in both formats.
import { MAX_HEADING_LEVEL } from '../../styles/headings';

export type TocMark = { text: string; level: number; type: string; pageless: boolean };

// The identifier of an entry that names none.
const DEFAULT_TYPE = 'C';

export function tocMarkOf(node: { type: string; attrs?: Record<string, unknown> | null }): TocMark | null {
  const m = node.type === 'foreignField' && node.attrs?.format === 'docx'
    ? /^\s*TC\s+(?:"((?:[^"\\]|\\.)*)"|([^\s"\\]+))(.*)$/is.exec(String(node.attrs.code ?? '')) : null;
  const text = (m?.[1]?.replace(/\\(.)/g, '$1') ?? m?.[2] ?? '').trim();
  if (!text) return null;
  const arg = (name: string) => new RegExp(`\\\\${name}\\s*"?\\s*([^\\s"\\\\]+)`, 'i').exec(m![3])?.[1];
  return { text, level: Math.min(MAX_HEADING_LEVEL, Math.max(1, Number(arg('l')) || 1)), type: (arg('f') ?? DEFAULT_TYPE).toUpperCase(), pageless: /\\n(?![a-z])/i.test(m![3]) };
}

export const tocMarkCode = (text: string, level: number): string => `TC "${text.replace(/["\\]/g, '\\$&')}" \\f ${DEFAULT_TYPE} \\l "${level}"`;

/** Which marks a contents lists beside its headings: `\f` those of an identifier, `\l`
 *  those of a range of levels. Null where the field has neither. */
export function listsTocMark(type: string | null, levels: string | null): ((mark: TocMark) => boolean) | null {
  if (type === null && levels === null) return null;
  const range = /(\d+)\s*(?:-\s*(\d+))?/.exec(levels ?? '');
  const from = Number(range?.[1]) || 1, to = Number(range?.[2]) || Number(range?.[1]) || MAX_HEADING_LEVEL;
  return (mark) => mark.type === (type || DEFAULT_TYPE).toUpperCase() && mark.level >= from && mark.level <= to;
}
