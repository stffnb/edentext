// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a TOC field's switches say it lists. The ones the editor has no counterpart for are
// carried (`fieldSwitches`), so that an update elsewhere still finds them.
import { MAX_HEADING_LEVEL } from '../styles/headings';

type Switches = Map<string, string>;

// Each switch of the field's own instruction with its argument. The rows of a contents in a
// content control follow with fields of their own.
function switchesOf(instr: string): Switches {
  const own = instr.split(/\s(?=(?:PAGEREF|HYPERLINK)\s)/)[0];
  return new Map(Array.from(own.matchAll(/\\([a-z])(?:\s*("[^"]*"|[^\s\\"]+))?/gi), (m) => [m[1].toLowerCase(), (m[2] ?? '').replaceAll('"', '').trim()]));
}

/** `\t "Style,level,Style,level"`: a name may hold the separator the file does not use. */
export function listedStyles(instr: string): { name: string; level: number }[] {
  const arg = switchesOf(instr).get('t') ?? '';
  return Array.from(arg.matchAll(/\s*(\S.*?)\s*[;,]\s*(\d+)\s*(?:[;,]|$)/g), (m) => ({ name: m[1], level: Math.min(MAX_HEADING_LEVEL, Number(m[2]) || 1) }));
}

// What EdenText wrote for a contents of every level before it wrote `\u`.
const OWN_FULL_RANGE = /^\s*TOC\s+\\h\s+\\o\s+"1-9"/;

/** Whether a file of this program has a contents from before it wrote `\u`, which lists
 *  every heading by its outline level. */
export const olderOwnContents = (instr: string): boolean => /^\s*TOC (?:\\h )?\\o "1-/.test(instr) && !/\\o "[^"]*" \\h/.test(instr);

/** The heading levels listed, `to` 0 for none, and whether an outline level alone counts
 *  (`\u`) or only a heading style. The last level a field knows, 9, stands for every one. */
export function headingRange(instr: string): { from: number; to: number; outline: boolean } {
  const sw = switchesOf(instr), outline = sw.has('u') || OWN_FULL_RANGE.test(instr) || !/\bTOC\b/.test(instr);
  if (!sw.has('o') && !outline && ['t', 'f', 'l'].some((s) => sw.has(s))) return { from: 1, to: 0, outline };
  const m = /(\d+)\s*-\s*(\d+)/.exec(sw.get('o') ?? '');
  const from = Math.max(1, Number(m?.[1]) || 1), to = Number(m?.[2]) || 9;
  return { from: Math.min(from, to), to: to >= 9 ? MAX_HEADING_LEVEL : to, outline };
}

/** The deepest level any row can have. */
export function deepestLevel(instr: string): number {
  return Math.max(headingRange(instr).to, ...listedStyles(instr).map((s) => s.level)) || MAX_HEADING_LEVEL;
}

const CARRIED = ['a', 'b', 'd', 'f', 'l', 'p', 's', 'w', 'x', 'z'];

/** The switches kept as they are. `\a`'s label is the index's own category. */
export function carriedSwitches(instr: string): string | null {
  const sw = switchesOf(instr);
  const kept = CARRIED.filter((s) => sw.has(s) && !(s === 'a' && sw.has('c')));
  return kept.map((s) => `\\${s}${s !== 'a' && sw.get(s) ? ` "${sw.get(s)}"` : ''}`).join(' ') || null;
}
