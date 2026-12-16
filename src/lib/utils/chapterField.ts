// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The chapter a page runs under (ODF text:chapter, probed from LibreOffice): the
// header shows the chapter in force at the page's top — a heading counts there only
// once it opens a page — while the footer shows the last one begun on the page.
// `number` is the heading's numbering label, `plain` its bare ordinals, where it has one.
export type ChapterStart = { page: number; level: number; text: string; atTop?: boolean; number?: string; plain?: string };
// ODF text:display: the heading's name, its number, or both.
export type ChapterDisplay = 'name' | 'number-and-name' | 'number' | 'plain-number';
export const CHAPTER_DISPLAYS: readonly ChapterDisplay[] = ['name', 'number-and-name', 'number', 'plain-number'];

// A running head read from a DOCX or RTF STYLEREF field's switches: `\n`/`\r`/`\w` show
// the heading's number, `\t` strips the text around its digits.
export function styleRefDisplay(instr: string): 'number' | 'plain-number' | null {
  if (!/\\[nrw]\b/i.test(instr)) return null;
  return /\\t\b/i.test(instr) ? 'plain-number' : 'number';
}

type FieldJson = { type: string; attrs?: Record<string, unknown>; text?: string; content?: FieldJson[] };
// The chapter's number, a space and its name, as the DOCX and RTF exports write number
// and name: one field.
export function foldChapterNames(node: FieldJson): void {
  const c = node.content;
  if (!c) return;
  for (let i = c.length - 3; i >= 0; i--) {
    const [num, gap, name] = [c[i], c[i + 1], c[i + 2]];
    if (num.type !== 'chapterField' || num.attrs?.display !== 'number' || gap.type !== 'text' || gap.text !== ' '
      || name.type !== 'chapterField' || name.attrs?.display || name.attrs?.level !== num.attrs?.level) continue;
    c.splice(i, 3, { ...name, attrs: { ...name.attrs, display: 'number-and-name' } });
  }
  c.forEach(foldChapterNames);
}

export function chapterOn(
  starts: readonly ChapterStart[], page: number, level: number, zone: 'header' | 'footer',
  display: ChapterDisplay = 'name',
): string {
  let at: ChapterStart | null = null;
  for (const c of starts) {
    if (c.page > page || (zone === 'header' && c.page === page && !c.atTop)) continue;
    if (c.level <= level) at = c;
  }
  if (!at) return '';
  // A line break in the heading is a space in the running head, which stays one line.
  const name = at.text.replace(/\s*\n\s*/g, ' ');
  if (display === 'number') return at.number ?? '';
  if (display === 'plain-number') return at.plain ?? '';
  return display === 'number-and-name' && at.number ? `${at.number} ${name}` : name;
}
