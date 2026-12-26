// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Every property a style can give, switched off or back to its default on a block or a run:
// the file must say so in both formats, or the style's value is back when it is opened again.
import { describe, it, expect } from 'vitest';
import { styleSheet } from '../../src/lib/styles/sheet.svelte';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import type { ParaProps, TextProps } from '../../src/lib/styles/styleSheet';

type N = any;
const LINE = '1pt solid #ff0000';

// [the style's own properties, what a block of it says instead]
const PARA: [ParaProps, Record<string, unknown>][] = [
  [{ textAlign: 'justify' }, { textAlign: 'left' }],
  [{ textAlign: 'center' }, { textAlign: 'left' }],
  [{ lineHeight: '2' }, { lineHeight: '1' }],
  [{ spaceBefore: 12 }, { spaceBefore: 0 }],
  [{ spaceAfter: 12 }, { spaceAfter: 0 }],
  [{ spaceBefore: 12, spaceAfter: 6 }, { spaceBefore: 0, spaceAfter: 0 }],
  [{ indent: 2 }, { indent: 0 }],
  [{ indentRight: 2 }, { indentRight: 0 }],
  [{ indentFirst: 1 }, { indentFirst: 0 }],
  [{ indent: 1, indentFirst: -1 }, { indentFirst: 0 }],
  [{ indent: 2, indentRight: 2, indentFirst: 1 }, { indent: 0, indentRight: 0, indentFirst: 0 }],
  [{ backgroundColor: '#ffff00' }, { backgroundColor: 'transparent' }],
  [{ contextualSpacing: true }, { contextualSpacing: false }],
  [{ keepNext: true }, { keepNext: false }],
  [{ keepLines: true }, { keepLines: false }],
  [{ widowControl: false }, { widowControl: true }],
  [{ pageBreakBefore: true }, { breakBefore: 'none' }],
  [{ tabStops: '3c;8r.' }, { tabStops: 'none' }],
];

const ts = (attrs: Record<string, unknown>) => ({ type: 'textStyle', attrs });
const TEXT: [TextProps, N][] = [
  [{ bold: true }, ts({ fontWeight: 'normal' })],
  [{ italic: true }, ts({ fontStyle: 'normal' })],
  [{ underline: true }, ts({ noUnderline: true })],
  [{ strike: true }, ts({ noStrike: true })],
  [{ caps: 'uppercase' }, ts({ caps: false })],
  [{ caps: 'smallCaps' }, ts({ caps: false })],
  [{ outline: true }, ts({ outline: false })],
  [{ shadow: true }, ts({ shadow: false })],
  [{ relief: 'embossed' }, ts({ relief: 'none' })],
  [{ letterSpacingPt: 2 }, ts({ letterSpacing: 0 })],
  [{ kerning: false }, ts({ kerning: true })],
  [{ kerning: true }, ts({ kerning: false })],
  [{ textScale: 150 }, ts({ textScale: 100 })],
  [{ textPosition: 4 }, ts({ textPosition: 0 })],
  [{ vertAlign: 'superscript' }, ts({ textPosition: 0 })],
  [{ textBorder: LINE }, ts({ textBorder: 'none' })],
  [{ highlight: '#ffff00' }, { type: 'highlight', attrs: { color: 'transparent' } }],
  [{ hidden: true }, ts({ hidden: false })],
  [{ emphasis: 'dot above' }, ts({ emphasis: false })],
  [{ textRotation: 90 }, ts({ textRotation: 0 })],
  [{ fontSizePt: 20 }, ts({ fontSize: '12pt' })],
  [{ fontFamily: 'Arial' }, ts({ fontFamily: 'Georgia' })],
];

const label = (v: unknown) => JSON.stringify(v).replace(/"/g, '');
const FORMATS: [string, (doc: N, sheet: N) => Promise<N>][] = [
  ['ODT', async (doc, sheet) => importOdt(await buildOdt(doc, undefined, 'portrait', undefined, null, 'A4', sheet))],
  ['DOCX', async (doc, sheet) => importDocx(await buildDocx(doc, undefined, 'portrait', undefined, null, 'A4', sheet))],
];

// One style per case, and one below it that only inherits.
function sheetOf(cases: { para?: ParaProps; text?: TextProps }[]): N {
  const sheet = JSON.parse(JSON.stringify(styleSheet()));
  cases.forEach(({ para = {}, text = {} }, i) => {
    sheet.paragraph[`Case ${i}`] = { name: `Case ${i}`, parent: 'Standard', next: null, para, text };
    sheet.paragraph[`Child ${i}`] = { name: `Child ${i}`, parent: `Case ${i}`, next: null, para: {}, text: {} };
    sheet.character[`Char ${i}`] = { name: `Char ${i}`, parent: null, next: null, para: {}, text };
  });
  return sheet;
}

describe.each(FORMATS)('a style’s value switched off, through %s', (_format, trip) => {
  it('on a block', async () => {
    const block = (name: string, attrs: N) => ({ type: 'paragraph', attrs: { styleName: name, ...attrs }, content: [{ type: 'text', text: name }] });
    const content = PARA.flatMap(([, off], i) => [block(`Case ${i}`, off), block(`Child ${i}`, off), block(`Case ${i}`, {})]);
    const back = (await trip({ type: 'doc', content }, sheetOf(PARA.map(([para]) => ({ para }))))).content.content;
    const got: Record<string, unknown> = {}, want: Record<string, unknown> = {};
    PARA.forEach(([para, off], i) => ['own', 'inherited', 'untouched'].forEach((kind, k) => {
      const attrs = back[i * 3 + k].attrs ?? {}, key = `${label(para)} ${kind}`;
      got[key] = Object.fromEntries(Object.keys(off).map((a) => [a, attrs[a] ?? null]));
      want[key] = k < 2 ? off : Object.fromEntries(Object.keys(off).map((a) => [a, null]));
    }));
    expect(got).toEqual(want);
  });

  it('on a run', async () => {
    const run = (i: number, off: N, char: boolean) => ({ type: 'paragraph', attrs: char ? {} : { styleName: `Case ${i}` },
      content: [{ type: 'text', text: 'off', marks: [...(char ? [{ type: 'charStyle', attrs: { name: `Char ${i}` } }] : []), off] }, { type: 'text', text: ' on' }] });
    const content = TEXT.flatMap(([, off], i) => [run(i, off, false), run(i, off, true)]);
    const back = (await trip({ type: 'doc', content }, sheetOf(TEXT.map(([text]) => ({ text }))))).content.content;
    const got: Record<string, unknown> = {}, want: Record<string, unknown> = {};
    TEXT.forEach(([text, off], i) => ['paragraph style', 'character style'].forEach((kind, k) => {
      const marks = back[i * 2 + k].content?.[0]?.marks ?? [], key = `${label(text)} ${kind}`;
      const mark = marks.find((m: N) => m.type === off.type);
      got[key] = Object.fromEntries(Object.keys(off.attrs).map((a) => [a, mark?.attrs?.[a] ?? null]));
      want[key] = off.attrs;
    }));
    expect(got).toEqual(want);
  });
});
