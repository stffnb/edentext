// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// List import, export and round trip: label geometry, level indents, label formatting,
// style spacing and items holding more than one block.
import { wordLetters } from '../normalize';
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';
import { docxOf, roundTrips } from '../docxFixture';
import { charStyleProps, listMarkerFormat } from '../../src/lib/editor/extensions/listMarker';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { Editor, getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { listNumberAt, listStarts, listStyleAttrs } from '../../src/lib/editor/extensions/listStyle';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import { headingNumbers } from '../../src/lib/editor/extensions/outline';
import { outlineCss } from '../../src/lib/styles/outlineNumbering';
import { formatOrdinal } from '../../src/lib/utils/orderedListTypes';
import { plainText } from '../../src/lib/export/textExport';

type N = any;

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
  + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';

const NUM = (numId = 1) => `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`;
const numItem = (text: string, pPr = '', rPr = '') => `<w:p><w:pPr>${pPr}</w:pPr><w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t>${text}</w:t></w:r></w:p>`;
const numbering = (lvl: string, nums = 1) => `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0">${lvl}</w:lvl></w:abstractNum>`
  + Array.from({ length: nums }, (_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="0"/></w:num>`).join('');
const imported = (body: string, parts: Parameters<typeof docxOf>[1]) => importDocx(docxOf(body, parts));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const listOf = (doc: N, type = 'bulletList') => doc.content.find((n: N) => n.type === type);

// A label set a first-line indent right of the text and followed by a space (w:suff),
// with the geometry on the item's own w:ind.
describe('a list label', () => {
  const docx = (ind: string, lvl: string) => imported(numItem('one', NUM() + ind) + numItem('two', NUM() + ind),
    { numbering: numbering(`<w:start w:val="1"/><w:numFmt w:val="decimal"/>${lvl}<w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>`) }).content;
  const label = (doc: N) => {
    const { hanging = null, markerSuffix = null } = doc.content[0].attrs ?? {};
    return { hanging, markerSuffix };
  };
  const right = docx('<w:ind w:left="880" w:firstLine="480"/>', '<w:suff w:val="space"/>');
  const want = { hanging: -0.85, markerSuffix: 'space' };
  it('set a first-line indent right imports as a negative hang and a space suffix', () => {
    expect(label(right)).toEqual(want);
  });
  it('set a first-line indent right survives DOCX and ODT round trips', async () => {
    expect((await roundTrips(right)).map(label)).toEqual([want, want]);
  });
  it('counts a character indent in the paragraph style size', () => {
    // No style size: 10pt, so 2 characters are 0.71cm.
    expect(label(docx('<w:ind w:left="880" w:leftChars="400" w:firstLine="480" w:firstLineChars="200"/>', '')).hanging).toBe(-0.71);
  });
  it('with the usual hang carries no label attrs through either round trip', async () => {
    const doc = docx('', '<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>');
    const none = { hanging: null, markerSuffix: null };
    expect(label(doc)).toEqual(none);
    expect((await roundTrips(doc)).map(label)).toEqual([none, none]);
  });
});

// A level that shows a fixed text, or nothing, in place of a number.
describe('a level without a number', () => {
  const lvl = (ilvl: number, fmt: string, text: string) => `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/></w:lvl>`;
  const levels = (...l: [string, string][]) => `<w:abstractNum w:abstractNumId="0">${l.map(([f, t], i) => lvl(i, f, t)).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
  const item = (ilvl: number) => numItem(`item ${ilvl}`, `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`);
  const args = [undefined, 'portrait', undefined, null, 'A4'] as const;
  const saved = async (doc: N, styles?: N) => importDocx(await buildDocx(doc, ...args, styles));
  const savedOdt = async (doc: N, styles?: N) => {
    const odt = await buildOdt(doc, ...args, styles);
    if (hasXmllint) expect(validateOdt(unzipSync(odt))).toEqual([]);
    return importOdt(odt);
  };
  // Every list's own label, outermost first.
  const labels = (n: N): N[] => [
    ...(/List$/.test(n.type) ? [[n.type, n.attrs?.listStyleType ?? null, n.attrs?.chainTop ?? null, `${n.attrs?.numPrefix ?? ''}${n.attrs?.numSuffix ?? n.attrs?.bulletChar ?? ''}`]] : []),
    ...(n.content ?? []).flatMap(labels)];
  const none = (text = '') => ['orderedList', 'none', null, text];
  it.each<[string, [string, string][], N[]]>([
    ['a fixed text', [['decimal', 'Note:'], ['lowerLetter', '100%']], [none('Note:'), none('100%')]],
    ['a text of a level without a format', [['none', 'Remark'], ['none', 'Hint']], [none('Remark'), none('Hint')]],
    ['no text', [['none', ''], ['decimal', '']], [none(), none()]],
    ['a word as its bullet', [['bullet', 'Note:'], ['bullet', '–']], [none('Note:'), ['bulletList', null, null, '–']]],
    ['a chain below', [['decimal', 'Article'], ['decimal', '%1.%2']], [['orderedList', 'multilevel', 'none', 'Article'], ['orderedList', null, null, '']]],
    ['a % beside the number', [['decimal', '%1%'], ['decimal', '%%2:%']], [['orderedList', null, null, '%'], ['orderedList', 'decimal', null, '%:%']]],
    ['a % beside a chain', [['decimal', '%1.'], ['decimal', '%1.%2%']], [['orderedList', 'multilevel', null, ''], ['orderedList', null, null, '%']]],
    ['an emoji as its bullet', [['bullet', '\u{1f600}'], ['bullet', '\u2764\ufe0f']], [['bulletList', null, null, '\u{1f600}'], ['bulletList', null, null, '\u2764\ufe0f']]],
    ['a joined emoji', [['bullet', '\u{1f468}\u200d\u{1f467}'], ['bullet', '\u{1f44d}\u{1f3fd}']], [none('\u{1f468}\u200d\u{1f467}'), none('\u{1f44d}\u{1f3fd}')]],
  ])('keeps %s in the text and in a cell through two saves', async (_name, given, want) => {
    const body = item(0) + item(1);
    const { content } = imported(`${body}<w:tbl><w:tr><w:tc>${body}</w:tc></w:tr></w:tbl><w:p/>`, { numbering: levels(...given) });
    const shown = (d: N) => labels(d).map(([type, key, top, text]) => [type, type === 'bulletList' ? null : key, top, text]);
    expect(shown(content)).toEqual([...want, ...want]);
    for (const save of [saved, savedOdt]) {
      const once = (await save(content)).content;
      // ODF allows a bullet one code point, so the selector of a coloured emoji goes there.
      const kept = save === saved ? shown(content) : JSON.parse(JSON.stringify(shown(content)).replace(/\ufe0f/g, ''));
      expect([shown(once), shown((await save(once)).content)]).toEqual([kept, kept]);
    }
  });
  it('counts on for the level a chain shows below it', async () => {
    const { content } = imported(item(0) + item(1) + item(2), { numbering: levels(['decimal', '%1.'], ['decimal', 'Item'], ['decimal', '%1.%2.%3.']) });
    for (const json of [content, (await saved(content)).content, (await savedOdt(content)).content]) {
      const doc = getSchema(extensions).nodeFromJSON(json);
      const at: N[] = [];
      doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && n.textContent) at.push(listNumberAt(doc, pos + 1, builtinStyleSheet())); });
      expect(at).toEqual([{ parts: ['1'], shown: '1' }, null, { parts: ['1', '1', '1'], shown: '1.1.1' }]);
    }
  });
  it('labels headings, which count on for the level below', async () => {
    const style = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:numPr><w:ilvl w:val="${n - 1}"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`;
    const head = (n: number) => `<w:p><w:pPr><w:pStyle w:val="Heading${n}"/></w:pPr><w:r><w:t>h${n}</w:t></w:r></w:p>`;
    const doc = imported([1, 2, 3].map(head).join(''), { numbering: levels(['decimal', 'Chapter'], ['decimal', '%1.%2'], ['none', 'Aside']), styles: [1, 2, 3].map(style).join('') });
    for (const d of [doc, await saved(doc.content, doc.styles), await savedOdt(doc.content, doc.styles)]) {
      const pm = getSchema(extensions).nodeFromJSON(d.content);
      expect([...headingNumbers(pm, d.styles.outline).values()].map((h) => h.label.trim())).toEqual(['Chapter', '1.1', 'Aside']);
    }
  });
  it('keeps the bullets heading styles bring, no list items and no numbers', async () => {
    const style = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:numPr><w:ilvl w:val="${n - 1}"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`;
    const head = (n: number) => `<w:p><w:pPr><w:pStyle w:val="Heading${n}"/></w:pPr><w:r><w:t>h${n}</w:t></w:r></w:p>`;
    const symbol = lvl(1, 'bullet', '\uf0b7').replace('</w:lvl>', '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/><w:sz w:val="40"/></w:rPr></w:lvl>');
    const doc = imported([1, 2, 3].map(head).join(''), { numbering: levels(['bullet', '–'], ['bullet', '?'], ['decimal', '%3.']).replace(lvl(1, 'bullet', '?'), symbol), styles: [1, 2, 3].map(style).join('') });
    const shown = (d: N) => {
      const pm = getSchema(extensions).nodeFromJSON(d.content);
      const heads = [...headingNumbers(pm, d.styles.outline).values()].map((h) => [h.label.trim(), h.bullet?.trim()]);
      return [d.content.content.slice(0, 3).map((n: N) => n.type), heads];
    };
    const want = [['heading', 'heading', 'heading'], [['', '–'], ['', '•'], ['1.', undefined]]];
    expect(shown(doc)).toEqual(want);
    expect(doc.styles.outline![1].labelText).toEqual({ fontSizePt: 20, kerning: false });
    for (const save of [saved, savedOdt]) {
      const once = await save(doc.content, doc.styles);
      expect([shown(once), shown(await save(once.content, once.styles))]).toEqual([want, want]);
    }
    const xml = strFromU8(unzipSync(await buildDocx(doc.content, ...args, doc.styles))['word/numbering.xml']);
    expect(xml).toMatch(/<w:numFmt w:val="bullet"\/><w:pStyle w:val="Heading1"\/>(?:(?!<\/w:lvl>).)*<w:lvlText w:val="–"\/>/s);
  });
});

describe('an ODT level without a number', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const list = (attrs: N, ...content: N[]) => ({ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [p('item'), ...content] }] });
  const lists = (n: N): N[] => [...(/List$/.test(n.type) ? [n.attrs ?? {}] : []), ...(n.content ?? []).flatMap(lists)];
  // As LibreOffice writes one: a counting level's text is a list format without a number.
  it('reads the text from the list format, and nothing from an empty format', async () => {
    const level = (n: number, attrs: string) => `<text:list-level-style-number text:level="${n}" ${attrs}/>`;
    const xml = `<office:document-content ${ODF_NS} xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"><office:automatic-styles><text:list-style style:name="L1">`
      + level(1, 'loext:num-list-format="Article" style:num-suffix="Article" style:num-format="1"') + level(2, 'loext:num-list-format="%1%.%2%" style:num-format="1" text:display-levels="2"')
      + level(3, 'style:num-format=""') + '<text:list-level-style-bullet text:level="4" text:bullet-char=""/></text:list-style></office:automatic-styles><office:body><office:text><text:list text:style-name="L1">'
      + '<text:list-item><text:p>x</text:p><text:list>'.repeat(4).slice(0, -'<text:list>'.length) + '</text:list-item></text:list>'.repeat(4) + '</office:text></office:body></office:document-content>';
    const doc = importOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(xml) })).content;
    expect(lists(doc)).toMatchObject([{ listStyleType: 'multilevel', chainTop: 'none', numPrefix: 'Article' }, { numSuffix: '' }, { listStyleType: 'none' }, { listStyleType: 'none' }]);
  });
  it('keeps a second label at a depth and a named list style, in the text and in a cell', async () => {
    const styles = { ...builtinStyleSheet() };
    styles.list = { ...styles.list, Sec: { name: 'Sec', multilevel: true, levels: [{ kind: 'number', numType: 'none', numPrefix: 'Sec' }, { kind: 'number' }] } };
    const body = () => [
      list({ listStyleType: 'multilevel' }, list({}), list({ listStyleType: 'none', numPrefix: 'Item' }, list({}))), p('between'),
      list({ listStyleName: 'Sec' }, list({})), p('between'),
      list({ listStyleName: 'Sec', markerSuffix: 'space' }, list({}))];
    const doc = { type: 'doc', content: [...body(), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: body() }] }] }, p('end')] };
    const back = importOdt(await buildOdt(doc as never, undefined, 'portrait', undefined, null, 'A4', styles));
    const label = ({ listStyleType = null, chainTop = null, numPrefix = null, listStyleName = null }: N) => [listStyleType, chainTop, numPrefix, listStyleName];
    const want = [['multilevel', null, null, null], [null, null, null, null], ['none', null, 'Item', null], [null, null, null, null],
      [null, null, null, 'Sec'], [null, null, null, null], ['multilevel', 'none', 'Sec', null], [null, null, null, null]];
    expect(lists(back.content).map(label)).toEqual([...want, ...want]);
    expect(back.styles!.list.Sec.levels[0]).toMatchObject({ kind: 'number', numType: 'none', numPrefix: 'Sec' });
  });
});

// An empty bullet level keeps what follows its label, a tab unless it says otherwise.
it.each([['', null], ['<w:suff w:val="nothing"/>', 'nothing']])('an empty bullet level keeps its tab, after both saves too (%s)', async (suff, want) => {
  const doc = imported(numItem('one', NUM()), { numbering: numbering(`<w:start w:val="1"/><w:numFmt w:val="bullet"/>${suff}<w:lvlText w:val=""/><w:lvlJc w:val="left"/>`) }).content;
  const suffix = (d: unknown) => (d as N).content![0].attrs?.markerSuffix ?? null;
  expect(suffix(doc)).toBe(want);
  expect(suffix(importDocx(await buildDocx(doc as never)).content)).toBe(want);
  // LibreOffice drops the tab behind a label with no character; the one that fills it is not read.
  const odt = await buildOdt(doc as never), back = importOdt(odt).content;
  expect(strFromU8(unzipSync(odt)['content.xml'])).toMatch(/text:level="1"[^>]* style:num-suffix="\u200b"/);
  expect([suffix(back), JSON.stringify(back).includes('\u200b')]).toEqual([want, false]);
});

// A nested label set to the right ends where the page draws it, not out by its depth.
it('an aligned label of a sub-list keeps the default hang in ODT', async () => {
  const list = (attrs: N, ...more: N[]) => ({ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, ...more] }] });
  const doc = { type: 'doc', content: [list({}, list({ markerAlign: 'right' }))] };
  expect(strFromU8(unzipSync(await buildOdt(doc as never))['content.xml'])).toMatch(/text:level="2"[^>]*>\s*<[^>]*fo:text-align="end"[^>]*>\s*<[^>]*fo:text-indent="-0.635cm"/);
});

// A number's own text around it ("(1)", "§ 1"): Word's lvlText, ODF's num-prefix/-suffix.
describe('a numbering prefix and suffix', () => {
  const affixes = (doc: N) => {
    const { listStyleType = null, numPrefix = null, numSuffix = null } = listOf(doc, 'orderedList').attrs ?? {};
    return { listStyleType, numPrefix, numSuffix };
  };
  const docx = (lvlText: string) => imported(numItem('one', NUM()) + numItem('two', NUM()),
    { numbering: numbering(`<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${lvlText}"/><w:lvlJc w:val="left"/>`) }).content;
  it.each([
    ['(%1)', { listStyleType: 'decimal-paren', numPrefix: '(', numSuffix: null }],
    ['§ %1', { listStyleType: null, numPrefix: '§ ', numSuffix: '' }],
    ['Step %1:', { listStyleType: null, numPrefix: 'Step ', numSuffix: ':' }],
    ['%1.', { listStyleType: null, numPrefix: null, numSuffix: null }],
  ])('%s imports and survives DOCX and ODT round trips', async (lvlText, want) => {
    const doc = docx(lvlText);
    expect(affixes(doc)).toEqual(want);
    expect((await roundTrips(doc)).map(affixes)).toEqual([want, want]);
  });
  // LibreOffice leaves an empty suffix out, which ODF reads as none.
  it.each([
    ['style:num-suffix="" style:num-format="1"', null],
    ['style:num-format="1"', null],
    ['style:num-format="a"', 'lower-alpha'],
  ])('reads ODF num-prefix and num-suffix: %s', async (attrs, listStyleType) => {
    const xml = `<office:document-content ${ODF_NS} office:version="1.3"><office:automatic-styles><text:list-style style:name="L1">`
      + `<text:list-level-style-number text:level="1" style:num-prefix="§ " ${attrs}/></text:list-style></office:automatic-styles>`
      + '<office:body><office:text><text:list text:style-name="L1"><text:list-item><text:p>one</text:p></text:list-item></text:list></office:text></office:body></office:document-content>';
    const doc = (await importOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(xml) }))).content;
    expect(affixes(doc)).toEqual({ listStyleType, numPrefix: '§ ', numSuffix: '' });
  });
});

describe('a multilevel list\'s label text', () => {
  const lvl = (i: number, fmt: string, text: string, more = '') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>${more}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/></w:lvl>`;
  const at = (text: string, l: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const doc = (body: string, top: string, legal: string, sub = '%1.%2.') => imported(body, { numbering: `<w:abstractNum w:abstractNumId="0">${top}${lvl(1, 'decimal', sub, legal)}</w:abstractNum>`
    + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' }).content;
  // Every list item's label in document order, as a cross-reference to it reads.
  const labels = (d: N) => {
    const node = getSchema(extensions).nodeFromJSON(d);
    const out: string[] = [];
    node.descendants((n, pos) => {
      if (n.type.name !== 'listItem') return;
      const at = listNumberAt(node, pos + 1, builtinStyleSheet())!;
      const { numPrefix, numSuffix } = node.resolve(pos).parent.attrs;
      out.push(`${numPrefix ?? ''}${at.shown}${numSuffix ?? '.'}`);
    });
    return out;
  };
  const items = at('one', 0) + at('sub', 1) + at('sub', 1) + at('two', 0) + at('sub', 1);
  const cell = (inner: string) => `<w:tbl><w:tr><w:tc>${inner}<w:p/></w:tc></w:tr></w:tbl>`;
  it.each<[string, string, string, string, string[], string?]>([
    ['Article I. over 1.1', items, lvl(0, 'upperRoman', 'Article %1.'), '<w:isLgl/>', ['Article I.', '1.1.', '1.2.', 'Article II.', '2.1.']],
    ['the same in a cell', cell(items), lvl(0, 'upperRoman', 'Article %1.'), '<w:isLgl/>', ['Article I.', '1.1.', '1.2.', 'Article II.', '2.1.']],
    ['I. over I.1', items, lvl(0, 'upperRoman', '%1.'), '', ['I.', 'I.1', 'I.2', 'II.', 'II.1'], '%1.%2'],
    ['a. over three levels in a cell', cell(items + at('deep', 2)), lvl(0, 'lowerLetter', '%1.') + lvl(2, 'lowerRoman', '%1.%2.%3.'), '', ['a.', 'a.1.', 'a.2.', 'b.', 'b.1.', 'b.1.i.']],
    ['§ 1 over 1.1', items, lvl(0, 'decimal', '§ %1.'), '', ['§ 1.', '1.1.', '1.2.', '§ 2.', '2.1.']],
    ['1 over 1.1, no period', items, lvl(0, 'decimal', '%1'), '', ['1', '1.1', '1.2', '2', '2.1'], '%1.%2'],
    ['the same in a cell', cell(items), lvl(0, 'decimal', '%1.'), '', ['1.', '(1.1)', '(1.2)', '2.', '(2.1)'], '(%1.%2)'],
    ['a level of its own set in digits', at('one', 0), lvl(0, 'upperRoman', '%1.', '<w:isLgl/>'), '', ['1.']],
  ])('%s', async (_, body, top, legal, want, sub?: string) => {
    const d = doc(body, top, legal, sub);
    expect(labels(d)).toEqual(want);
    expect((await roundTrips(d)).map(labels)).toEqual([want, want]);
  });
});

// Word's w:lvl/w:pPr/w:ind w:left and ODF's label-alignment fo:margin-left are absolute;
// the editor nests one step per level, so the attr is the step past the level above.
describe('list level indents', () => {
  const item = (text: string, sub?: N): N => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...(sub ? [sub] : [])] });
  const levels = (d: N) => {
    const top = listOf(d);
    return [top, top.content[0].content[1]].map((l) => l.attrs?.indent ?? null);
  };
  // 570 and 1526 twips: 1.0054 and 2.6917 cm, whose steps rounded one by one end at 2.70.
  it('stand within a rounding of the file on every level', () => {
    const lvl = (l: number, left: number) => `<w:lvl w:ilvl="${l}"><w:numFmt w:val="bullet"/><w:lvlText w:val="*"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr></w:lvl>`;
    const doc = imported(numItem('one', NUM()) + numItem('two', NUM().replace('w:ilvl w:val="0"', 'w:ilvl w:val="1"')),
      { numbering: `<w:abstractNum w:abstractNumId="0">${lvl(0, 570)}${lvl(1, 1526)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` }).content as N;
    const [one, two] = levels(doc);
    expect(one).toBeCloseTo(-0.26, 5);
    expect(two).toBeCloseTo(0.41, 5);
  });
  // Level 1 off the base, level 2 off its own base: left of it, or left of level 1 itself.
  it.each([[0.5, -0.6], [0.5, -1.9]])('round-trip per level through both formats (%s, %s)', async (one, two) => {
    const doc = { type: 'doc', content: [{ type: 'bulletList', attrs: { indent: one }, content: [
      item('one', { type: 'bulletList', attrs: { indent: two }, content: [item('nested')] }), item('two')] }] };
    for (const back of await roundTrips(doc)) {
      const [top, nested] = levels(back);
      expect(top).toBeCloseTo(one, 2);
      expect(nested).toBeCloseTo(two, 2);
    }
  });
  it('stay on a sub-list when the document is edited, unlike a paragraph\'s in an item', () => {
    const text = (t: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
    const list = (indent: number, ...content: N[]) => ({ type: 'orderedList', attrs: { indent }, content: [{ type: 'listItem', content }] });
    const editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [list(0.5, text('a', { indent: 2 }), list(-0.6, text('b')))] } });
    editor.commands.insertContentAt(3, 'x');
    const doc = editor.getJSON() as N;
    expect(levels({ content: doc.content.map((n: N) => ({ ...n, type: 'bulletList' })) })).toEqual([0.5, -0.6]);
    expect(doc.content[0].content[0].content[0].attrs.indent).toBeNull();
    editor.destroy();
  });
  it('leave an ordinary list unindented in both formats', async () => {
    const plain = { type: 'doc', content: [{ type: 'bulletList', content: [item('one', { type: 'bulletList', content: [item('nested')] })] }] };
    for (const back of await roundTrips(plain)) expect(levels(back)).toEqual([null, null]);
  });
  // A paragraph's own w:ind wins over the numbering level's.
  it('take a DOCX item’s own w:ind over the level’s', () => {
    const doc = imported(numItem('own indent', NUM() + '<w:ind w:left="357" w:hanging="357"/>'),
      { numbering: numbering('<w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>') }).content as N;
    // 0.63cm, one editor step (1.27cm) less than the level's own base.
    expect(doc.content[0].attrs?.indent).toBeCloseTo(0.63 - 1.27, 2);
  });

  // Numbering a paragraph style brings is outranked by that style's own indent, but not
  // by a base style's below it; numbering on the paragraph itself takes the level's.
  describe('with a paragraph style that indents', () => {
    const ind = '<w:ind w:left="357" w:hanging="357"/>';
    const lists = (imported(numItem('style', '<w:pStyle w:val="SNum"/>') + '<w:p/>'
      + numItem('direct', `<w:pStyle w:val="SInd"/>${NUM(2)}`) + '<w:p/>' + numItem('base', '<w:pStyle w:val="SNumOnInd"/>'), {
      styles: `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
        <w:style w:type="paragraph" w:styleId="SNum"><w:name w:val="SNum"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr>${ind}</w:pPr></w:style>
        <w:style w:type="paragraph" w:styleId="SInd"><w:name w:val="SInd"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="8" w:space="4" w:color="FF0000"/></w:pBdr><w:shd w:val="clear" w:fill="FFFF00"/>${ind}</w:pPr></w:style>
        <w:style w:type="paragraph" w:styleId="SNumOnInd"><w:name w:val="SNumOnInd"/><w:basedOn w:val="SInd"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`,
      numbering: numbering('<w:numFmt w:val="bullet"/><w:lvlText w:val="*"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr>', 2),
    }).content as N).content.filter((n: N) => n.type === 'bulletList');
    it.each([
      // 0.63cm absolute: one LIST_LEFT_STEP_CM (1.27) less 0.64.
      ['take the style indent where the style brings the numbering', 0, -0.64],
      ["take the level's where the paragraph sets the numbering", 1, 1.27],
      ["take the level's over a base style's indent", 2, 1.27],
    ])('%s', (_name, i, want) => {
      expect(lists[i].attrs?.indent).toBe(want);
    });
    it('keep the style’s shading and rule lines', () => {
      const box = lists.map((l: N) => l.content[0].content[0].attrs ?? {}).map((a: N) => [a.backgroundColor, a.borderLeft, a.borderPadding]);
      const own = ['#ffff00', '1pt solid #ff0000', 4];
      expect(JSON.stringify(box).toLowerCase()).toBe(JSON.stringify([[], own, own].map((b) => [b[0], b[1], b[2]])).toLowerCase());
    });
  });
});

describe('a named style on a block in a list or a cell', () => {
  const para = { type: 'paragraph', attrs: { styleName: 'Quotations' }, content: [{ type: 'text', text: 'x' }] };
  const plain = { type: 'paragraph', content: [{ type: 'text', text: 'y' }] };
  const item = (...content: N[]) => ({ type: 'orderedList', content: [{ type: 'listItem', content }] });
  const cell = (...content: N[]) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content }] }] });
  const blocks = (n: N, out: N[] = []): N[] => { if (n.type === 'paragraph') out.push(n); (n.content ?? []).forEach((c: N) => blocks(c, out)); return out; };

  it.each([['an item', item(para)], ['a further block', item(plain, para)], ['a cell', cell(para)], ['an item in a cell', cell(item(para))]])('keeps its effect in %s', async (_name, block) => {
    for (const back of await roundTrips({ type: 'doc', content: [block] })) expect(blocks(back).at(-1).attrs?.spaceAfter).toBe(14);
  });

  const box = (...content: N[]) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 90 }, content }] });
  const sheet = builtinStyleSheet();
  const look = { para: { spaceAfter: 14 }, text: { color: '#00AA00', fontSizePt: 14 } };
  sheet.paragraph.Remark = { name: 'Remark', parent: 'Standard', ...look };
  sheet.paragraph['Appendix 1'] = { name: 'Appendix 1', parent: 'Heading 1', outlineLevel: 1, ...look };
  it.each([
    ['paragraph', { styleName: 'Remark' }], ['heading', { styleName: 'Appendix 1', level: 1 }],
  ])('a %s wears it in an item, a cell and a text box', async (type, attrs) => {
    const block = { type, attrs, content: [{ type: 'text', text: 'x' }] };
    for (const holder of [item(block), item(plain, block), cell(block), cell(item(block)), box(block), box(item(block))]) {
      for (const back of await roundTrips({ type: 'doc', content: [holder] }, sheet)) {
        const found: N[] = [];
        (function walk(n: N) { if (n.content?.some((c: N) => c.text === 'x')) found.push(n); (n.content ?? []).forEach(walk); })(back);
        expect(found[0]).toMatchObject({ type, attrs: { spaceAfter: 14, fontSize: '14pt', ...(type === 'heading' ? { level: 1 } : {}) } });
        expect(JSON.stringify(found[0].content)).toContain('#00AA00');
      }
    }
  });
});

describe('a font or bullet name a file can hold', () => {
  const run = (family: string) => ({ type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs: { fontFamily: family } }] });
  const list = (attrs: N, content: N[]) => ({ type: 'doc', content: [{ type: 'bulletList', attrs, content: [{ type: 'listItem', content: [{ type: 'paragraph', content }] }] }] });
  const families = (d: N) => [...JSON.stringify(d).matchAll(/"fontFamily(?:Asian)?":"((?:[^"\\\\]|\\\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));

  it.each(['Liberation Sans', 'Arial', 'AT&T Sans', "Bob's <Font>"])('%s reads back as written wherever it sits', async (family) => {
    const docs = [
      list(null, [run(family)]),
      { type: 'doc', content: [{ type: 'paragraph', attrs: { fontFamily: family }, content: [{ type: 'text', text: 'x' }] }] },
      { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs: { fontFamilyAsian: family } }] }] }] },
    ];
    for (const doc of docs) for (const back of await roundTrips(doc)) expect(new Set(families(back))).toEqual(new Set([family]));
  });

  it('the default font on a list adds no label format of its own', async () => {
    for (const back of await roundTrips(list(null, [run('Liberation Serif')]))) expect(listOf(back).attrs?.markerFormat ?? null).toBeNull();
  });

  // The label of an item opening with an atom takes no format from it, on the page and in a file.
  it.each([
    { type: 'contentControl', attrs: { kind: 'checkbox' } }, { type: 'pageNumber' }, { type: 'formula', attrs: { latex: 'x' } },
    { type: 'sequenceField', attrs: { category: 'figure', number: 1 } }, { type: 'hardBreak' },
  ])('an item opening with a $type in colour keeps its plain label', async (atom) => {
    const marks = [{ type: 'textStyle', attrs: { color: '#C00000' } }];
    const inner = list(null, [{ ...atom, marks }, { type: 'text', text: 'x', marks }]).content[0];
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [inner] }] }] };
    for (const back of await roundTrips({ type: 'doc', content: [inner, cell] })) expect(JSON.stringify(back)).not.toContain('markerFormat');
  });

  // A frame floating at the paragraph is no portion, wherever a file puts its anchor.
  it('a floating picture leaves the label to the text', async () => {
    const pic = { type: 'image', attrs: { src: PNG, width: 20, height: 20, wrap: 'right' } };
    for (const back of await roundTrips(list(null, [run('Liberation Sans'), pic]))) expect(listOf(back).attrs?.markerFormat ?? null).toBeNull();
  });

  // The label takes the paragraph style under the first portion, and a list's own format
  // over both; a style-equal look reads back as no direct format of its own.
  const sheet = builtinStyleSheet();
  const styled = (block: N, attrs: N = null) => ({ type: 'doc', content: [{ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [block] }] }] });
  it.each([
    ['a heading item', styled({ type: 'paragraph', attrs: { styleName: 'Heading 1' }, content: [{ type: 'text', text: 'x' }] }), { fontWeight: 'bold' }, null],
    ['a caption item', styled({ type: 'paragraph', attrs: { styleName: 'Caption' }, content: [{ type: 'text', text: 'x' }] }), { fontStyle: 'italic', fontSize: '10pt' }, null],
    ['a style-equal own format', styled({ type: 'paragraph', attrs: { styleName: 'Heading 1' }, content: [{ type: 'text', text: 'x' }] }, { markerFormat: { fontWeight: 'bold' } }), { fontWeight: 'bold' }, null],
    ['an override', styled({ type: 'paragraph', attrs: { styleName: 'Heading 1' }, content: [{ type: 'text', text: 'x' }] }, { markerFormat: { fontWeight: 'normal', color: '#FF0000' } }),
      { fontWeight: 'normal', color: '#FF0000' }, { fontWeight: 'normal', color: '#FF0000' }],
  ])('%s draws its label in the style and keeps it through both formats', async (_name, doc, look, own) => {
    for (const d of [doc, ...await roundTrips(doc, sheet)]) {
      const list = listOf(d, 'orderedList');
      expect(listMarkerFormat(list, charStyleProps(sheet), null, sheet)).toMatchObject(look);
      if (d !== doc) expect(list.attrs?.markerFormat ?? null).toEqual(own);
    }
  });

  // Held item by item: what every item's text gives is no format of the list, what one lacks is.
  it.each([
    ['one size in two styles', null, null], ['a regular label on bold items', { fontWeight: 'normal' }, { fontWeight: 'normal' }],
  ])('%s keeps the label as it was', async (_name, markerFormat, own) => {
    const big = { type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs: { fontSize: '34pt' } }] };
    const items = [1, 2].map((level) => ({ type: 'listItem', content: [{ type: 'heading', attrs: { level }, content: [markerFormat && level > 1 ? { type: 'text', text: 'y' } : big] }] }));
    if (!markerFormat) items[1].content[0].type = 'paragraph';
    const list = { type: 'orderedList', attrs: { markerFormat }, content: items };
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [list] }] }] };
    for (const back of await roundTrips({ type: 'doc', content: [list, cell] }, sheet)) {
      const found = [...JSON.stringify(back).matchAll(/"markerFormat":(\{[^}]*\})/g)].map((m) => JSON.parse(m[1]));
      expect(found).toEqual(own ? [own, own] : []);
    }
  });

  it("a list's own label format outranks its named style's in a file too", async () => {
    const named = builtinStyleSheet();
    named.list.Dots = { name: 'Dots', levels: [{ kind: 'bullet', bulletChar: '•', marker: { fontSize: '16pt', color: '#FF0000' } }] };
    const doc = list({ listStyleName: 'Dots', markerFormat: { fontSize: '20pt' } }, [{ type: 'text', text: 'x' }]);
    for (const back of await roundTrips(doc, named)) expect(listOf(back).attrs).toMatchObject({ markerFormat: { fontSize: '20pt', color: '#FF0000' } });
  });

  // A sub-list in a style of its own under a named one: its label at the text's size is
  // direct formatting there, as the named style's level would else show.
  it('a sub-list keeps the label size its named parent would override', () => {
    const level = (n: number, mark: string) => `<text:list-level-style-bullet text:level="${n}" text:style-name="${mark}" text:bullet-char="${n > 1 ? "◦" : "•"}"/>`;
    const size = (name: string, pt: number) => `<style:style style:name="${name}" style:family="text"><style:text-properties fo:font-size="${pt}pt"/></style:style>`;
    const { content } = importOdt(zipSync({
      'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${ODF_NS}><office:styles><style:style style:name="Standard" style:family="paragraph"><style:text-properties fo:font-size="12pt"/></style:style>${size('Big', 16)}${size('Text', 12)}
        <text:list-style style:name="Dots">${level(1, 'Big')}${level(2, 'Big')}</text:list-style></office:styles></office:document-styles>`),
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${ODF_NS}><office:automatic-styles>
        <text:list-style style:name="L9">${level(1, 'Text')}${level(2, 'Text')}</text:list-style></office:automatic-styles><office:body><office:text>
        <text:list text:style-name="Dots"><text:list-item><text:p>one</text:p><text:list text:style-name="L9"><text:list-item><text:p>two</text:p></text:list-item></text:list></text:list-item></text:list>
        </office:text></office:body></office:document-content>`),
    }) as never);
    expect((content as N).content[0].content[0].content[1].attrs?.markerFormat).toEqual({ fontSize: '12pt' });
  });

  it.each(['&', '<', '"'])('a bullet %s leaves the file readable', async (bulletChar) => {
    for (const back of await roundTrips(list({ bulletChar }, [{ type: 'text', text: 'x' }]))) expect(listOf(back).attrs?.bulletChar).toBe(bulletChar);
  });
});

// A level's own label formatting (w:lvl/w:rPr) colours and sizes the bullet whatever the
// item's text says; a symbol font's bullet is stored as Unicode and keeps its font, which
// sets the label's height in the line.
it("keeps a numbering level's own label formatting through import and both round trips", async () => {
  const doc = imported(numItem('one', NUM()) + numItem('two', NUM(), '<w:b/>'), { numbering: numbering(
    '<w:numFmt w:val="bullet"/><w:lvlText w:val="\uf0a8"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>'
    + '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/><w:b/><w:color w:val="006465"/><w:sz w:val="28"/></w:rPr>') }).content;
  const want = { fontFamily: 'Symbol', fontWeight: 'bold', fontSize: '14pt', color: '#006465' };
  for (const d of [doc, ...await roundTrips(doc)]) expect(listOf(d).attrs?.markerFormat).toEqual(want);
  // Both files address the glyph by its private-use code under the symbol font.
  const numberingXml = strFromU8(unzipSync(await buildDocx(doc as never))['word/numbering.xml']);
  expect(numberingXml).toMatch(/<w:lvlText w:val="\uf0a8"\/>[\s\S]*?w:ascii="Symbol"/);
  const odt = unzipSync(await buildOdt(doc as never));
  expect(strFromU8(odt['content.xml'])).toContain('text:bullet-char="\uf0a8"');
  expect(strFromU8(odt['styles.xml'])).toContain('fo:font-family="Symbol"');
});

// A named ODT list style's level sets its label in its own font (the level's text
// properties) at its text style's size; the registry keeps it, so the list stays named.
it("keeps a named list style level's label formatting through import and both round trips", async () => {
  const odt = zipSync({
    'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${ODF_NS}><office:styles>
      <style:style style:name="Big" style:family="text"><style:text-properties fo:font-size="16pt" fo:font-family="Liberation Sans"/></style:style>
      <text:list-style style:name="Dots"><text:list-level-style-bullet text:level="1" text:style-name="Big" text:bullet-char="•">
        <style:text-properties fo:font-family="DejaVu Serif"/></text:list-level-style-bullet></text:list-style>
      </office:styles></office:document-styles>`),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${ODF_NS}><office:body><office:text>
      <text:list text:style-name="Dots"><text:list-item><text:p>one</text:p></text:list-item></text:list>
      </office:text></office:body></office:document-content>`),
  });
  const r = importOdt(odt);
  const want = { fontFamily: 'DejaVu Serif', fontSize: '16pt' };
  expect(r.styles.list.Dots.levels[0].marker).toEqual(want);
  const [, back] = await roundTrips(r.content, r.styles);
  expect(listOf(back).attrs).toMatchObject({ listStyleName: 'Dots' });
  const again = importOdt(await buildOdt(r.content as never, undefined, undefined, undefined, undefined, undefined, r.styles));
  expect(again.styles.list.Dots.levels[0].marker).toEqual(want);
  const numberingXml = strFromU8(unzipSync(await buildDocx(r.content as never, undefined, 'portrait', undefined, null, 'A4', r.styles))['word/numbering.xml']);
  expect(numberingXml).toMatch(/<w:lvl w:ilvl="0"[\s\S]*?<w:sz w:val="32"\/>[\s\S]*?<\/w:lvl>/);
});

// A list item carries no style name, so the spacing its own paragraph style gives it
// rides the block; what the default style already gives it stays off.
it("keeps the spacing an item's paragraph style gives beyond the default style's", async () => {
  const r = imported(numItem('one', '<w:pStyle w:val="Bullet"/>') + numItem('two', '<w:pStyle w:val="Bullet"/>'), {
    styles: `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="Bullet"><w:name w:val="Bullet"/><w:basedOn w:val="Normal"/>
        <w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:before="40" w:after="120"/></w:pPr></w:style>`,
    numbering: numbering('<w:numFmt w:val="bullet"/><w:lvlText w:val="-"/><w:pPr><w:ind w:left="357" w:hanging="357"/></w:pPr>'),
  });
  const items = (d: N) => listOf(d).content.map((li: N) => [li.content[0].attrs.spaceBefore ?? null, li.content[0].attrs.spaceAfter ?? null]);
  for (const d of [r.content, ...await roundTrips(r.content, r.styles)]) expect(items(d)).toEqual([[2, null], [2, null]]);
});

// odf-kit writes only an item's first paragraph, so the export merges the rest into it
// (SEG) and splits them out again.
describe('a list item holding more than one block', () => {
  const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const list = (item: N[]) => ({ type: 'bulletList', content: [{ type: 'listItem', content: item }] });
  const doc = (content: N[]) => ({ type: 'doc', content }) as N;
  const shape = (n: N): string => n.type + (n.content ? `(${n.content.map(shape).join(',')})` : '');
  it.each([
    ['round-trips a second paragraph', [p('one'), p('two')], 'doc(bulletList(listItem(paragraph(text),paragraph(text))))'],
    ['keeps a paragraph that follows a nested list, in its place', [p('one'), list([p('sub')]), p('after')],
      'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text))),paragraph(text))))'],
    ['keeps a second sub-list and the paragraph after it', [p('one'), list([p('sub')]), { type: 'orderedList', content: [{ type: 'listItem', content: [p('num')] }] }, p('after')],
      'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text))),orderedList(listItem(paragraph(text))),paragraph(text))))'],
    ['keeps an item opening with a numbered sub-list an item of its own', [p('one'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('a')] },
      { type: 'listItem', content: [{ type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p('n')] }] }] }] }],
    'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text)),listItem(orderedList(listItem(paragraph(text))))))))',
    // DOCX has no item without a label: its restarting sub-list goes back on the item before.
    'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text),orderedList(listItem(paragraph(text))))))))'],
    // Its start counts nothing there (listStarts), so neither file keeps one.
    ['keeps an item opening with a sub-list that states a start an item of its own', [p('one'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('a')] },
      { type: 'listItem', content: [{ type: 'orderedList', attrs: { start: 5 }, content: [{ type: 'listItem', content: [p('n')] }] }] }] }],
    'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text)),listItem(orderedList(listItem(paragraph(text))))))))',
    'doc(bulletList(listItem(paragraph(text),bulletList(listItem(paragraph(text),orderedList(listItem(paragraph(text))))))))'],
    // A list numbering only headings is the list's, not the headings' chapter numbering.
    ['keeps a numbered list of headings alone a list', [{ type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'h' }] }] }] }],
      'doc(bulletList(listItem(orderedList(listItem(heading(text))))))'],
  ] as [string, N[], string, string?][])('%s', async (_name, item, want, docxWant = want) => {
    const odt = await buildOdt(doc([list(item)]));
    if (hasXmllint) expect(validateOdt(unzipSync(odt))).toEqual([]);
    const spacing = (n: N): number => (n.attrs?.spaceBefore != null || n.attrs?.spaceAfter != null ? 1 : 0) + (n.content ?? []).reduce((a: number, c: N) => a + spacing(c), 0);
    for (const [back, w] of [[importOdt(odt).content, want], [importDocx(await buildDocx(doc([list(item)]))).content, docxWant]]) {
      expect(shape(back)).toBe(w);
      expect(spacing(back), 'no block gains spacing of its own').toBe(0);
    }
  });
  // Where a list stands must not change its items: a box in an item's paragraph, a cell.
  it.each([
    ['a text box in a list item', (b: N[]) => [list([{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 280, height: 96, shapeKind: 'textbox' }, content: b }] }])]],
    ['a table cell', (b: N[]) => [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: b }] }] }, p('end')]],
  ] as [string, (b: N[]) => N[]][])('keeps items opening with a sub-list, and a sub-list\'s start, in %s', async (_name, wrap) => {
    const num = (start: number | null, ...items: N[][]) => ({ type: 'orderedList', attrs: { start }, content: items.map((content) => ({ type: 'listItem', content })) });
    const starts = (n: N): string => (n.type === 'orderedList' && (n.attrs?.start ?? 1) !== 1 ? `#${n.attrs.start}` : '') + n.type + (n.content ? `(${n.content.map(starts).join(',')})` : '');
    const src = doc(wrap([list([list([p('n')])]), num(null, [p('a'), num(5, [p('five')])]), p('between'), num(null, [p('a')], [num(1, [p('n')], [p('m')])])]));
    expect(starts(importOdt(await buildOdt(src)).content)).toBe(starts(src));
  });
  // DOCX keeps them on the paragraph; ODF writes a list item's blocks through styles of their own.
  it('keeps each block\'s page break and keep with next through ODF', async () => {
    const h = { type: 'heading', attrs: { level: 1, breakBefore: 'page', keepNext: false }, content: [{ type: 'text', text: 'Chapter' }] };
    const q = { type: 'paragraph', attrs: { keepNext: true }, content: [{ type: 'text', text: 'two' }] };
    const flags = (d: N) => d.content[1].content[0].content.map((b: N) => [b.attrs?.breakBefore ?? null, b.attrs?.keepNext ?? null]);
    const src = doc([p('before'), { type: 'orderedList', content: [{ type: 'listItem', content: [h, q] }] }]);
    expect(flags(importOdt(await buildOdt(src)).content)).toEqual([['page', false], [null, true]]);
  });
  it('writes the further blocks to DOCX too', async () => {
    expect(strFromU8(unzipSync(await buildDocx(doc([list([p('one'), p('two')])])))['word/document.xml'])).toContain('two');
  });
});

// Which end of the hanging indent a list label is set against: Word's w:lvlJc,
// ODF's fo:text-align on the level properties. `right` is what keeps a Roman
// numeral out of the text it labels.
const item = (text: string): N => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const doc = (markerAlign?: string): N => ({
  type: 'doc',
  content: [{
    type: 'orderedList',
    attrs: { listStyleType: 'upper-roman', ...(markerAlign ? { markerAlign } : {}) },
    content: [item('one'), item('two')],
  }],
});

const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const list = (d: N) => d.content.find((n: N) => n.type === 'orderedList');

describe('a list label’s alignment', () => {
  it('round-trips through ODF', async () => {
    expect(list((await importOdt(await buildOdt(doc('right'), margins, 'portrait'))).content).attrs?.markerAlign).toBe('right');
    expect(list((await importOdt(await buildOdt(doc(), margins, 'portrait'))).content).attrs?.markerAlign).toBeUndefined();
  });

  it('round-trips through DOCX', async () => {
    expect(list(importDocx(await buildDocx(doc('right'), margins, 'portrait')).content).attrs?.markerAlign).toBe('right');
    expect(list(importDocx(await buildDocx(doc(), margins, 'portrait')).content).attrs?.markerAlign).toBeUndefined();
  });
});

// DOCX numbers nine levels and ODF ten: a list nested deeper goes on the last one, whose
// kind it takes, and the editor indents no further than the ninth.
describe('a list nested past the levels a format has', () => {
  const chain = (n: number, at = 1): N => ({ type: at % 2 ? 'orderedList' : 'bulletList', content: [{ type: 'listItem', content: [
    { type: 'paragraph', content: [{ type: 'text', text: `L${at}` }] }, ...(at < n ? [chain(n, at + 1)] : [])] }] });
  // Each text's level and the kind of list it is on.
  const levels = (doc: N) => {
    const out: string[] = [];
    const walk = (n: N, level: number, kind: string) => {
      if (n.type === 'text') out.push(`${n.text}:${level}${kind}`);
      const list = n.type === 'bulletList' || n.type === 'orderedList';
      for (const c of n.content ?? []) walk(c, list ? level + 1 : level, list ? n.type[0] : kind);
    };
    walk(doc, 0, '');
    return out;
  };
  const deep = { type: 'doc', content: [chain(12)] };
  it('goes on the ninth level in DOCX and the tenth in ODT, as both read it back', async () => {
    const [docx, odt] = await roundTrips(deep);
    const on = (last: number) => Array.from({ length: 12 }, (_, i) => `L${i + 1}:${Math.min(i + 1, last)}${Math.min(i + 1, last) % 2 ? 'o' : 'b'}`);
    expect(levels(docx)).toEqual(on(9));
    expect(levels(odt)).toEqual(on(10));
    expect(levels(importOdt(await buildOdt(deep)).content)).toEqual(on(10));
    const numbering = strFromU8(unzipSync(await buildDocx(deep))['word/numbering.xml']);
    expect(Math.max(...[...numbering.matchAll(/w:ilvl="(\d+)"/g)].map((m) => Number(m[1])))).toBe(8);
  });
});

// A picture as a level's bullet: ODF text:list-level-style-image, DOCX w:numPicBullet.
describe('a picture bullet', () => {
  const item = (text: string, sub?: N): N => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...(sub ? [sub] : [])] });
  const doc = (inner?: N) => ({ type: 'doc', content: [{
    type: 'bulletList', attrs: { bulletImage: { src: PNG, width: 9, height: 6 } },
    content: [item('one', inner), item('two')],
  }] });
  const pic = (d: N) => {
    const l = listOf(d);
    const sub = l.content[0].content.find((n: N) => n.type === 'bulletList');
    const of = (n: N) => n?.attrs?.bulletImage ? { ...n.attrs.bulletImage, src: n.attrs.bulletImage.src.slice(0, 22) } : null;
    return [of(l), of(sub)];
  };
  const want = { src: 'data:image/png;base64,', width: 9, height: 6 };
  const plain = { type: 'bulletList', content: [item('inner')] };

  it('round-trips through both formats, leaving a plain sub-list plain', async () => {
    expect((await roundTrips(doc(plain))).map(pic)).toEqual([[want, null], [want, null]]);
  });

  it('keeps the picture of a list in a header', async () => {
    const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'body' }] }] };
    const args = [body, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', { header: doc(), footer: null, pageCount: 1 }] as unknown as Parameters<typeof buildOdt>;
    for (const back of [importOdt(await buildOdt(...args)), importDocx(await buildDocx(...args as unknown as Parameters<typeof buildDocx>))]) {
      expect(pic(back.header as N)[0]).toEqual(want);
    }
  });

  it('round-trips a sub-list with a picture of its own', async () => {
    const sub = { type: 'bulletList', attrs: { bulletImage: { src: PNG, width: 0, height: 0 } }, content: [item('inner')] };
    const [docx, odt] = await roundTrips(doc(sub));
    // Neither format has a size-less picture bullet, so the fallback size comes back.
    const fallback = { ...want, width: 12, height: 12 };
    expect(pic(docx)).toEqual([want, fallback]);
    expect(pic(odt)).toEqual([want, fallback]);
  });

  it('keeps a picture set on a list, or on its sub-list, in a list style', async () => {
    const styled = (l: N, picture: boolean) => ({ ...l, attrs: { listStyleName: 'Diamond Bullets', ...(picture ? { bulletImage: { src: PNG, width: 9, height: 6 } } : {}) } });
    const styles = builtinStyleSheet();
    for (const outer of [true, false]) {
      const d = { type: 'doc', content: [styled({ type: 'bulletList', content: [item('one', styled(plain, !outer)), item('two')] }, outer)] };
      expect((await roundTrips(d, styles)).map(pic)).toEqual(Array(2).fill(outer ? [want, null] : [null, want]));
    }
  });

  it('writes the picture as a part each format links, and DOCX goes on to ODT and back', async () => {
    const odtFiles = unzipSync(await buildOdt(doc()));
    expect(Object.keys(odtFiles).some((p) => /^Pictures\/.*\.png$/.test(p))).toBe(true);
    expect(strFromU8(odtFiles['content.xml'])).toMatch(/<text:list-level-style-image text:level="1"[^>]*xlink:href="Pictures\//);
    const docx = await buildDocx(doc());
    const docxFiles = unzipSync(docx);
    expect(strFromU8(docxFiles['word/numbering.xml'])).toMatch(/<w:numPicBullet w:numPicBulletId="0">[\s\S]*<w:lvlPicBulletId w:val="0"\/>/);
    const viaOdt = importOdt(await buildOdt(importDocx(docx).content as N)).content;
    expect(pic(importDocx(await buildDocx(viaOdt as N)).content)[0]).toEqual(want);
    if (hasXmllint) expect(validateOdt(odtFiles)).toEqual([]);
  });

  it('reads a DrawingML picture bullet, sized by its extent', () => {
    const png = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0));
    const drawing = '<w:drawing><wp:inline><wp:extent cx="114300" cy="76200"/><a:graphic><a:graphicData><pic:pic><pic:blipFill>'
      + '<a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
    const d = imported(numItem('one', NUM()), {
      numbering: `<w:numPicBullet w:numPicBulletId="0">${drawing}</w:numPicBullet>`
        + numbering('<w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlPicBulletId w:val="0"/>'),
      files: {
        'word/_rels/numbering.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
          + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/b.png"/></Relationships>',
        'word/media/b.png': png,
      },
    }).content;
    expect(pic(d)[0]).toEqual(want);
  });
});

// A number format of zeros, w:lvlRestart, Word 6's label spacing and tab stops ride
// along, whether the level is a list's own, a named style's, a text box's or the headings'.
describe('what a DOCX numbering level says and no list shows', () => {
  const custom = '<mc:AlternateContent><mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="001, 002, 003, ..."/></mc:Choice><mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>';
  const legacy = '<w:legacy w:legacy="1" w:legacySpace="120" w:legacyIndent="360"/>';
  const tabs = '<w:tabs><w:tab w:val="num" w:pos="600"/></w:tabs>';
  const lvl = (l: number, fmt: string, more = '', pStyle = '') => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/>${fmt}${more}${pStyle}<w:lvlText w:val="%${l + 1}."/>${l ? legacy : ''}<w:lvlJc w:val="${l ? 'center' : 'left'}"/>${l ? `<w:pPr>${tabs}<w:ind w:left="1440" w:hanging="1200"/></w:pPr>` : ''}</w:lvl>`;
  const levels = (heading = false) => lvl(0, custom, '', heading ? '<w:pStyle w:val="Heading1"/>' : '')
    + lvl(1, '<w:numFmt w:val="decimalZero"/>', '<w:lvlRestart w:val="0"/>', heading ? '<w:pStyle w:val="Heading2"/>' : '');
  const nums = (inner: string) => `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${inner}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>`;
  const item = (l: number, text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const items = item(0, 'a') + item(1, 'b') + item(0, 'c') + item(1, 'd');
  const heading = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:numPr><w:ilvl w:val="${n - 1}"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`;
  const box = `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1800000" cy="900000"/><wp:docPr id="7" name="B"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${items}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r></w:p>`;
  const cases: Record<string, Uint8Array> = {
    'a list': docxOf(items, { numbering: nums(levels()) }),
    'a named list style': docxOf(items, { numbering: nums(levels()).replace('<w:lvl ', '<w:styleLink w:val="L"/><w:lvl '),
      styles: '<w:style w:type="numbering" w:styleId="L"><w:name w:val="L"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>' }),
    'a text box': docxOf(box, { numbering: nums(levels()) }),
    'the heading numbering': docxOf('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>a</w:t></w:r></w:p>', { numbering: nums(levels(true)), styles: heading(1) + heading(2) }),
  };
  const save = async (r: N, content = r.content) => unzipSync(await (buildDocx as N)(content, ...Array(5).fill(undefined), r.styles));
  // The level XML of the numbering that carries something.
  const written = (files: Record<string, Uint8Array>) => {
    const abstract = strFromU8(files['word/numbering.xml']).match(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g)!.at(-1)!;
    return abstract.match(/<w:lvl [\s\S]*?<\/w:lvl>/g)!.slice(0, 2);
  };

  it.each(Object.keys(cases))('survives two saves in %s', async (name) => {
    let r = importDocx(cases[name]) as N;
    for (let i = 0; i < 2; i++) {
      const files = await save(r);
      if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
      const [first, second] = written(files);
      expect(first).toContain(custom);
      expect(first).not.toMatch(/lvlRestart|legacy/);
      expect(second).toContain('<w:lvlRestart w:val="0"/>');
      expect(second).toContain(legacy);
      expect(second).toContain(tabs);
      expect(second).toContain('<w:lvlJc w:val="center"/>');
      expect(second).toContain('<w:numFmt w:val="decimalZero"/>');
      r = importDocx(zipSync(files));
    }
  });

  it('counts a custom format as numbers and goes where the user picks a type', async () => {
    const r = importDocx(cases['a list']) as N;
    expect([r.content.content[0].type, r.content.content[0].attrs.bulletChar]).toEqual(['orderedList', undefined]);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: r.content });
    // Copied and pasted, the list keeps it.
    editor.commands.setContent(editor.getHTML());
    expect(written(await save(r, editor.getJSON()))[0]).toContain('001, 002');
    editor.commands.setTextSelection(3);
    editor.commands.setOrderedListType('decimal');
    const [first, second] = written(await save(r, editor.getJSON()));
    expect(first).not.toContain('custom');
    expect(second).toContain('decimalZero');
    // The stop its label runs to is no part of the type.
    const subs: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (n.isTextblock && editor.state.doc.resolve(pos).depth > 2) subs.push(pos + 1); });
    for (const at of subs) { editor.commands.setTextSelection(at); editor.commands.setOrderedListType('decimal'); }
    const picked = written(await save(r, editor.getJSON()))[1];
    expect(picked).toContain(tabs);
    expect(picked).not.toContain('decimalZero');
    editor.destroy();
  });

  it.each(['a list', 'a named list style'])('keeps a centred label of %s through ODT, until it is set right', async (name) => {
    const first = importDocx(cases[name]) as N, page = getSchema(extensions).nodeFromJSON(first.content);
    expect(listStyleAttrs(page, first.styles).map(({ attrs }) => attrs['data-marker-align'])).toContain('center');
    const r = importDocx(cases[name]) as N;
    for (let i = 0, from = r; i < 2; i++) {
      const odt = await (buildOdt as N)(from.content, ...Array(5).fill(undefined), from.styles);
      const files = unzipSync(odt);
      expect(strFromU8(files['content.xml']) + strFromU8(files['styles.xml'])).toMatch(/text:level="2"[^>]*>\s*<style:list-level-properties[^>]*fo:text-align="center"/);
      from = importOdt(odt) as N;
      expect(written(await save(from))[1]).toContain('<w:lvlJc w:val="center"/>');
    }
    const right = JSON.parse(JSON.stringify(r.content).replaceAll('"docxLevel"', '"markerAlign":"right","docxLevel"'));
    if (name === 'a list') expect(written(await save(r, right))[1]).toContain('<w:lvlJc w:val="right"/>');
  });

  it('takes nothing a crafted attribute adds', async () => {
    const docxLevel = '<w:pStyle w:val="X"/><w:numFmt w:val="custom" w:format="file:///etc"/><w:lvlRestart w:val="12"/><w:legacy w:legacy="x"/>';
    const content = { type: 'doc', content: [{ type: 'orderedList', attrs: { docxLevel }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }] };
    expect(written(await save({}, content as N))[0]).not.toMatch(/pStyle|custom|lvlRestart|legacy/);
  });
});

describe('a DOCX numbering replacing levels of its list', () => {
  const lvl = (l: number, fmt: string, text: string, start = 1, more = '') =>
    `<w:lvl w:ilvl="${l}"><w:start w:val="${start}"/>${fmt && `<w:numFmt w:val="${fmt}"/>`}${more}<w:lvlText w:val="${text}"/></w:lvl>`;
  const base = lvl(0, 'decimal', '%1.') + lvl(1, 'lowerLetter', '%2.');
  const over = (l: number, xml: string, start?: number) => `<w:lvlOverride w:ilvl="${l}">${start == null ? '' : `<w:startOverride w:val="${start}"/>`}${xml}</w:lvlOverride>`;
  const abs = (id: number, inner: string) => `<w:abstractNum w:abstractNumId="${id}">${inner}</w:abstractNum>`;
  const num = (id: number, own = '', of = 0) => `<w:num w:numId="${id}"><w:abstractNumId w:val="${of}"/>${own}</w:num>`;
  const item = (numId: number, l = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
  const listStyle = (numId: number) => `<w:style w:type="numbering" w:customStyle="1" w:styleId="L"><w:name w:val="L"/><w:pPr><w:numPr><w:numId w:val="${numId}"/></w:numPr></w:pPr></w:style>`;
  const linked = abs(0, `<w:styleLink w:val="L"/>${base}`) + abs(1, '<w:numStyleLink w:val="L"/>');

  // The first label of every list and sub-list, as the editor numbers it.
  const labels = (r: N) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: r.content });
    editor.view.dispatch(editor.state.tr.setMeta('styleRegistry', r.styles));
    const out: string[] = [];
    editor.state.doc.descendants((node) => {
      if (!/List$/.test(node.type.name)) return;
      const { listStyleType, bulletChar, numPrefix, numSuffix, start, listStyleName } = node.attrs;
      out.push([listStyleName, numPrefix, listStyleType ?? bulletChar, numSuffix, start].filter((v) => v != null).join(' '));
    });
    editor.destroy();
    return out;
  };

  // EdenText up to 0.18 wrote a sub-list's set start so; its docProps/app.xml names no application.
  it.each([['EdenText', '', 4], ['Word', '<Application>Microsoft Office Word</Application>', null]])('starting elsewhere without an override, in a file of %s', (_n, app, want) => {
    const r = imported(item(1) + item(1, 1), { numbering: abs(0, base) + num(1, over(1, lvl(1, 'lowerLetter', '%2.', 4))), files: { 'docProps/app.xml': `<Properties>${app}</Properties>` } });
    const sub = (r.content as N).content[0].content[0].content[1];
    expect([sub.type, sub.attrs?.start ?? null]).toEqual(['orderedList', want]);
  });

  it.each<[string, string, string, string[], string?]>([
    // A replaced level's own start says nothing without a start override (measured in Word).
    ['in format and text, not its start', num(1, over(0, lvl(0, 'upperRoman', '(%1)', 5))), item(1), ['( upper-roman-paren']],
    ['in format, text and start', num(1, over(0, lvl(0, 'upperRoman', '(%1)', 5), 5)), item(1) + item(1, 1), ['( upper-roman-paren 5', 'lower-alpha-sync']],
    ['with a start override beside it', num(1, over(0, lvl(0, 'decimal', '%1)', 5), 3)), item(1), ['decimal-paren 3']],
    ['on a sub-level, the others staying', num(1, over(1, lvl(1, 'decimal', '%2)', 4), 4)), item(1) + item(1, 1), ['', 'decimal-paren 4']],
    ['with a bullet', num(1, over(0, lvl(0, 'bullet', '–'))), item(1), ['–']],
    // One count, each its own look, so neither continues the other's numbering.
    ['after a list that does not', num(1) + num(2, over(0, lvl(0, 'upperLetter', '%1)'))), item(1) + item(2) + item(1), ['', 'upper-alpha-sync-paren 2', '3']],
    ['stating no format, which is decimal', num(1, over(0, lvl(0, '', '%1)'))), item(1), ['decimal-paren']],
    ['of a list style, which stays as it is', num(1) + num(2, '', 1) + num(3, over(0, lvl(0, 'upperLetter', '%1)')), 1), item(2) + item(3), ['L', 'upper-alpha-sync-paren 2'], listStyle(1)],
    ['restarting a list style, whose list it stays', num(1) + num(2, '', 1) + num(3, over(0, '', 4), 1), item(2) + item(2, 1) + item(3) + item(3, 1) + item(3), ['L', '', 'L 4', ''], listStyle(1)],
  ])('%s', async (_, nums, body, want, styles) => {
    const r = imported(body, { numbering: (styles ? linked : abs(0, base)) + nums, styles }) as N;
    expect(labels(r)).toEqual(want);
    if (styles) expect(r.styles.list.L.levels[0].numType).toBe('decimal');
    let docx = r, odt = r;
    for (let i = 0; i < 2; i++) {
      docx = importDocx(await (buildDocx as N)(docx.content, ...Array(5).fill(undefined), docx.styles));
      odt = importOdt(await (buildOdt as N)(odt.content, ...Array(5).fill(undefined), odt.styles));
      expect(labels(docx)).toEqual(want);
      expect(labels(odt)).toEqual(want);
    }
  });

  it('keeps a sub-list\'s start in a table cell', async () => {
    const cell = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${item(1) + item(1, 1)}</w:tc></w:tr></w:tbl><w:p/>`;
    let r = imported(cell, { numbering: abs(0, base) + num(1, over(1, lvl(1, 'decimal', '%2)', 4), 4)) }) as N;
    for (let i = 0; i < 3; i++) {
      expect(labels(r)).toEqual(['', 'decimal-paren 4']);
      r = importOdt(await (buildOdt as N)(r.content, ...Array(5).fill(undefined), r.styles));
    }
  });

  it('applies through paragraph styles, headings and the list style\'s own numbering', () => {
    const pStyle = (id: string) => `<w:pStyle w:val="${id}"/>`;
    const style = (id: string, name: string, numId: number, more = '') =>
      `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:pPr><w:numPr><w:numId w:val="${numId}"/></w:numPr>${more}</w:pPr></w:style>`;
    const para = (id: string) => `<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const r = imported(para('Item') + para('Heading1') + item(4), {
      numbering: linked + abs(2, base)
        + num(1, over(1, lvl(1, 'decimal', '%2)', 7, pStyle('Item')), 7), 2) + num(2, over(0, lvl(0, 'upperRoman', 'Part %1', 3), 3), 2)
        + num(3, over(0, lvl(0, 'upperLetter', '%1.'))) + num(4, '', 1),
      styles: style('Item', 'Item', 1) + style('Heading1', 'heading 1', 2, '<w:outlineLvl w:val="0"/>') + listStyle(3),
    }) as N;
    expect(labels(r)).toEqual(['', 'decimal-paren 7', 'L']);
    expect(r.styles.outline[0]).toMatchObject({ format: 'I', prefix: 'Part ', start: 3 });
    expect(r.styles.list.L.levels[0].numType).toBe('upper-alpha-sync');
  });

  it('starts the heading numbering where the numbering says', () => {
    const r = imported('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>', {
      numbering: abs(0, base) + num(1, over(0, '', 4)),
      styles: '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr></w:style>',
    }) as N;
    expect(r.styles.outline[0].start).toBe(4);
  });
});

describe('a list\'s place and label format, wherever the list stands', () => {
  const RED = { indent: 1, hanging: 0.9, markerAlign: 'right', markerFormat: { color: '#FF0000', fontWeight: 'bold' } };
  const BLUE = { indent: 0.5, hanging: 0.4, markerSuffix: 'space', markerFormat: { color: '#0000FF', fontSize: '16pt' } };
  const WIDE = { indent: 2, hanging: 1.2 };
  const item = (text: string, ...more: N[]) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...more] });
  const list = (type: string, attrs: N, ...content: N[]) => ({ type, attrs, content });
  const ol = 'orderedList', ul = 'bulletList';
  const lists = (): N[] => [
    list(ul, RED, item('a', list(ul, BLUE, item('b'))), item('c', list(ul, WIDE, item('d')))), { type: 'paragraph' },
    list(ol, RED, item('e', list(ul, BLUE, item('f'))), item('g', list(ol, WIDE, item('h'))), item('i', list(ol, { indent: 0.3 }, item('j')))), { type: 'paragraph' },
    list(ol, { ...RED, listStyleType: 'multilevel' }, item('k', list(ol, BLUE, item('l'))),
      item('m', list(ol, { ...BLUE, indent: 1.5, hanging: 1 }, item('n', list(ol, { indent: 0.4 }, item('o'))), item('p'))), item('q', list(ol, { ...BLUE, indent: -0.3, hanging: -0.5 }, item('r', list(ol, {}, item('s')))))),
  ];
  const cell = (content: N[]) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content }] }] });
  const box = (content: N[]) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 100 }, content }] });
  const KEYS = ['indent', 'hanging', 'markerAlign', 'markerSuffix', 'listStyleType'];
  const looks = (node: N, out: string[] = []): string[] => {
    for (const c of node?.content ?? []) {
      if (c.type === ol || c.type === ul) {
        const m = c.attrs?.markerFormat ?? {};
        out.push([c.content[0].content[0].content[0].text, c.type, ...KEYS.map((k) => c.attrs?.[k] ?? '-'), m.color ?? '-', m.fontWeight ?? '-', m.fontSize ?? '-'].join(' '));
      }
      looks(c, out);
    }
    return out;
  };
  const FORMATS = [['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as [string, N, N][];
  const PLACES: [string, (l: N[]) => N][] = [['body', (l) => ({ body: l })], ['cell', (l) => ({ body: [cell(l)] })], ['box', (l) => ({ body: [box(l)] })],
    ['header', (l) => ({ body: [{ type: 'paragraph' }], header: { type: 'doc', content: l } })],
    ['cell in a header', (l) => ({ body: [{ type: 'paragraph' }], header: { type: 'doc', content: [cell(l), { type: 'paragraph' }] } })]];
  it('hangs the label of every default level alike in an .odt, and keeps a level\'s own hang', async () => {
    const nested = (attrs: N) => [ul, ol].map((type) => list(type, {}, item('a', list(type, attrs, item('b', list(type, {}, item('c')))))));
    const hangs = (xml: string) => new Set(Array.from(xml.matchAll(/<style:list-level-label-alignment[^>]*fo:text-indent="([^"]*)"/g), (m) => m[1]));
    const inner = (bytes: Uint8Array) => JSON.stringify(importOdt(bytes).content).match(/"hanging":[\d.]+/g);
    for (const place of [(l: N[]) => l, (l: N[]) => [cell(l)]]) {
      const files = unzipSync(await buildOdt({ type: 'doc', content: place(nested({})) }));
      const xml = strFromU8(files['content.xml']);
      expect([...hangs(xml)]).toEqual(['-0.635cm']);
      // Files saved up to 0.19 hang the same default by its depth.
      const old = xml.replace(/text:level="(\d+)"[\s\S]*?fo:text-indent="/g, (m, n) => `${m}-${(n * 0.635).toFixed(3)}cm" data-was="`);
      expect(hangs(old).size).toBe(10);
      expect(inner(zipSync({ ...files, 'content.xml': strToU8(old) }))).toBeNull();
      expect(inner(await buildOdt({ type: 'doc', content: place(nested({ hanging: 1.27 })) }))).toEqual(['"hanging":1.27', '"hanging":1.27']);
    }
  });
  it.each(PLACES.flatMap(([place, make]) => FORMATS.map(([f, write, read]) => [place, f, make, write, read] as const)))('%s, %s', async (_p, f, make, write, read) => {
    const { body, header } = make(lists());
    const bytes = await write({ type: 'doc', content: body }, undefined, 'portrait', header ? { header, footer: null, pageCount: 1 } : undefined);
    const back = read(bytes);
    expect(looks(header ? back.header : back.content)).toEqual(looks({ content: f === 'docx' ? wordLetters(lists()) : lists() }));
    if (hasXmllint) expect(f === 'odt' ? validateOdt(unzipSync(bytes)) : validateDocx(unzipSync(bytes))).toEqual([]);
  });
  it.each(FORMATS)('a list of a named style keeps the rest of its look when one setting is its own, %s', async (_f, write, read) => {
    const sheet = builtinStyleSheet();
    sheet.list.Red = { name: 'Red', levels: [{ kind: 'number', indentCm: 1, hanging: 0.9, marker: { color: '#FF0000' } }] } as N;
    const own = () => list(ol, { listStyleName: 'Red', markerAlign: 'right' }, item('a'));
    const back = read(await write({ type: 'doc', content: [own(), cell([own()]), box([own()])] }, undefined, 'portrait', undefined, null, 'A4', sheet));
    expect(looks(back.content)).toEqual(Array(3).fill('a orderedList 1 0.9 right - - #FF0000 - -'));
  });
});

// A level's text may leave levels out, or join them with something other than a dot.
describe('the levels a label names', () => {
  const SETS = [['%1', '%1.%2', '%1.%3', '%1.%2.%3.%4'], ['%1.', '%2.', '%2.%3', '%2.%3.%4'], ['%1', '%1-%2', '%1-%2-%3)', '(%1.%3/%4)'], ['%1.', '%1.%2.', '%3)', '%1.%4']];
  const WANT = [['1', '1.1', '1.1', '1.1.1.1'], ['1', '1', '1.1', '1.1.1'], ['1', '1-1', '1-1-1', '1.1/1'], ['1', '1.1', '1', '1.1']];
  const num = (l: number, id: number) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;
  const para = (ppr: string, t: string) => `<w:p><w:pPr>${ppr}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const abs = (id: number, texts: string[], link = '', style = '') => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/>${link}${texts.map((t, l) =>
    `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>${style ? `<w:pStyle w:val="${style}${l + 1}"/>` : ''}<w:lvlText w:val="${t}"/><w:lvlJc w:val="left"/></w:lvl>`).join('')}</w:abstractNum>`;
  const items = (id: number) => [0, 1, 2, 3].map((l) => para(num(l, id), `L${l}`)).join('');
  const doc = (set: string[]) => imported(`${items(1)}${items(2)}<w:tbl><w:tr><w:tc>${items(4)}<w:p/></w:tc></w:tr></w:tbl>${[1, 2, 3, 4].map((n) => para(`<w:pStyle w:val="Heading${n}"/>`, `H${n}`)).join('')}`, {
    numbering: `${abs(0, set)}${abs(1, set, '<w:styleLink w:val="Mine"/>')}${abs(2, set, '', 'Heading')}${abs(3, set)}${[1, 2, 3, 4].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n - 1}"/></w:num>`).join('')}`,
    styles: `<w:style w:type="numbering" w:customStyle="1" w:styleId="Mine"><w:name w:val="Mine"/><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style>${[1, 2, 3, 4].map((n) =>
      `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr>${num(n - 1, 3)}<w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`).join('')}`,
  }) as N;
  const labels = (d: N): string[] => {
    const node = getSchema(extensions).nodeFromJSON(d.content);
    const out: string[] = [], heads = headingNumbers(node, d.styles.outline);
    node.descendants((n, pos) => {
      if (/^L\d$/.test(n.textContent) && n.isTextblock) out.push(listNumberAt(node, pos + 1, d.styles)!.shown);
      if (n.type.name === 'heading') out.push(heads.get(pos)!.label.trim().replace(/^\(|[.)]$/g, ''));
    });
    return out;
  };
  it.each(SETS.map((set, i) => [set.join(' '), set, WANT[i]] as const))('%s', async (_n, set, want) => {
    const first = doc(set), all = [want, want, want, want].flat();
    expect(labels(first).join(' ')).toBe(all.join(' '));
    for (const [write, read] of [[buildDocx, importDocx], [buildOdt, importOdt]] as [N, N][]) {
      let d = first;
      for (let i = 0; i < 2; i++) {
        d = read(await write(d.content, undefined, 'portrait', undefined, null, 'A4', d.styles));
        expect(labels(d).join(' ')).toBe(all.join(' '));
      }
    }
  });
});

// A chain counts on through cells and the text around them. A level no item has yet stands
// at its start, and its first item is one more (seen in a DOCX's reference rendering).
describe('a chain resumed at a deeper level', () => {
  const NUMBERING = '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>' + [0, 1, 2].map((l) =>
    `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${['%1.', '%1.%2.', '%1.%2.%3.'][l]}"/><w:lvlJc w:val="left"/></w:lvl>`).join('')
    + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
  // An item is its level, | parts two cells, [ ] is a table, t a paragraph without a number.
  const body = (code: string) => code.split(' ').map((c) => (c === '[' ? '<w:tbl><w:tr><w:tc>' : c === '|' ? '</w:tc><w:tc>' : c === ']' ? '</w:tc></w:tr></w:tbl>'
    : c === 't' ? '<w:p><w:r><w:t>t</w:t></w:r></w:p>' : numItem('item', `<w:numPr><w:ilvl w:val="${c}"/><w:numId w:val="1"/></w:numPr>`))).join('');
  const shown = (d: N) => {
    const doc = getSchema(extensions).nodeFromJSON(d.content), out: string[] = [];
    doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'item') out.push(listNumberAt(doc, pos + 1, d.styles)!.shown); });
    return out.join(' ');
  };
  it.each([
    ['in the next cell', '0 1 [ 0 1 | 1 0 ] 1 t 1 2 t', '1 1.1 2 2.1 2.2 3 3.1 3.2 3.2.1'],
    ['two levels down', '0 [ 1 | 1 2 ] [ 2 1 0 1 | 1 ] 0', '1 1.1 1.2 1.2.1 1.2.2 1.3 2 2.1 2.2 3'],
    ['before any item of the level above', '1 0 1 t [ 2 | 0 ] 2', '1.1 2 2.1 2.1.1 3 3.1.1'],
    ['nowhere, cell by cell', '[ 0 0 | 0 ] 0', '1 2 3 4'],
    ['then a fresh sub-list in the next list', '[ 0 1 | 1 0 1 1 ] 1 t 0 1', '1 1.1 1.2 2 2.1 2.2 2.3 3 3.1'],
    ['twice, then a fresh sub-list', '[ 0 1 1 ] 1 t 1 0 1 t 1 0 1', '1 1.1 1.2 1.3 1.4 2 2.1 2.2 3 3.1'],
    ['two levels down, then a fresh one', '[ 0 1 2 2 ] 2 t 2 1 2 0 1 2', '1 1.1 1.1.1 1.1.2 1.1.3 1.1.4 1.2 1.2.1 2 2.1 2.1.1'],
  ])('%s', async (_n, code, want) => {
    const first = imported(body(code) + '<w:p/>', { numbering: NUMBERING }) as N;
    expect(shown(first)).toBe(want);
    for (const [write, read] of [[buildDocx, importDocx], [buildOdt, importOdt]] as [N, N][]) {
      let d = first;
      for (let i = 0; i < 2; i++) {
        d = read(await write(d.content, undefined, 'portrait', undefined, null, 'A4', d.styles));
        expect(shown(d)).toBe(want);
      }
    }
  });
  it('gives LibreOffice the level\'s start in the list style, and RTF in its list table', async () => {
    const d = imported(`${body('0 [ 0 | 1 0 1 ]')}<w:p/>`, { numbering: NUMBERING }) as N;
    const xml = strFromU8(unzipSync(await buildOdt(d.content, undefined, 'portrait', undefined, null, 'A4', d.styles))['content.xml']);
    const [, name] = /<text:list text:style-name="(ListOpen1)"><text:list-item text:start-value="2">/.exec(xml)!;
    const level = new RegExp(`style:name="${name}".*?<text:list-level-style-number text:level="1"([^>]*)>`, 's').exec(xml)![1];
    expect(level).toContain('text:start-value="2"');
    const rtf = rtfDocument(getSchema(extensions).nodeFromJSON(d.content), { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: '' }, d.styles);
    expect([...rtf.matchAll(/\\list\\listtemplateid.*?\\levelstartat(\d+)/gs)].map((m) => m[1])).toEqual(['1', '2', '2']);
  });
});

// The paragraph's own indents rank over the level's, each by itself: the item stands there,
// its neighbours where they stood, the numbers going on.
describe('an item indented on its own', () => {
  const level = (n: number) => `<text:list-level-style-number text:level="${n}" style:num-suffix="." style:num-format="1"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment">`
    + `<style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.635cm" fo:margin-left="${1.27 * n}cm"/></style:list-level-properties></text:list-level-style-number>`;
  const style = (name: string, props: string) => `<style:style style:name="${name}" style:family="paragraph"><style:paragraph-properties ${props}/></style:style>`;
  const item = (t: string, s: string, more = '') => `<text:list-item><text:p text:style-name="${s}">${t}</text:p>${more}</text:list-item>`;
  const list = item('a', 'P', `<text:list>${item('b', 'P')}${item('c', 'Left')}${item('d', 'P')}</text:list>`) + item('e', 'Left') + item('f', 'First') + item('g', 'Right') + item('h', 'P');
  const file = (body: string) => zipSync({ 'content.xml': strToU8(`<office:document-content ${ODF_NS} xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:automatic-styles>`
    + `${style('P', 'fo:text-align="start"')}${style('Left', 'fo:margin-left="4cm"')}${style('First', 'fo:text-indent="0.5cm"')}${style('Right', 'fo:margin-right="3cm"')}`
    + `<text:list-style style:name="L">${level(1)}${level(2)}</text:list-style></office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`) });
  // Each item's number, where its text stands, its label's hang and its right indent.
  const places = (doc: N) => {
    const out: Record<string, number[]> = {};
    const walk = (n: N, left: number) => {
      let next = n.attrs?.start ?? 1;
      for (const c of n.content ?? []) {
        if (c.type === 'orderedList') walk(c, left + 1.27 + (c.attrs?.indent ?? 0));
        else if (c.type === 'listItem') {
          const p = c.content[0];
          out[p.content[0].text] = [next++, Math.round(left * 100) / 100, n.attrs?.hanging ?? 0.635, p.attrs?.indentRight ?? 0];
          walk(c, left);
        } else walk(c, left);
      }
    };
    walk(doc, 0);
    return out;
  };
  // Whether each sub-list counts on from the one before it.
  const subs = (n: N, inItem = false): boolean[] => (n.content ?? []).flatMap((c: N) => [
    ...(inItem && c.type === 'orderedList' ? [!!c.attrs?.continueNumbering] : []), ...subs(c, c.type === 'listItem')]);
  const want = { a: [1, 1.27, 0.635, 0], b: [1, 2.54, 0.635, 0], c: [2, 4, 0.635, 0], d: [3, 2.54, 0.635, 0],
    e: [2, 4, 0.635, 0], f: [3, 1.27, -0.5, 0], g: [4, 1.27, 0.635, 3], h: [5, 1.27, 0.635, 0] };
  const inList = `<text:list text:style-name="L">${list}</text:list>`;
  it.each([['in the text', inList], ['in a cell', `<table:table><table:table-column/><table:table-row><table:table-cell>${inList}</table:table-cell></table:table-row></table:table><text:p/>`]])('keeps its place %s', async (_n, body) => {
    const first = importOdt(file(body)) as N;
    expect(places(first.content)).toEqual(want);
    for (const [write, read] of [[buildOdt, importOdt], [buildDocx, importDocx]] as [N, N][]) {
      let d = first;
      for (let i = 0; i < 2; i++) {
        d = read(await write(d.content, undefined, 'portrait', undefined, null, 'A4', d.styles));
        expect(places(d.content)).toEqual(want);
        expect([write === buildOdt ? 'odt' : 'docx', i, subs(d.content)]).toEqual([write === buildOdt ? 'odt' : 'docx', i, [false, true, true]]);
      }
    }
  });

  it('counts a sub-list on from the one before it in its item', async () => {
    const { Schema } = await import('@tiptap/pm/model');
    const { listStarts } = await import('../../src/lib/editor/extensions/listStyle');
    const attrs = { start: { default: null }, continueNumbering: { default: false }, listStyleName: { default: null } };
    const schema = new Schema({ nodes: { doc: { content: 'block+' }, text: {}, paragraph: { group: 'block', content: 'text*' },
      orderedList: { group: 'block', content: 'listItem+', attrs }, listItem: { content: 'block+' } } });
    const para = { type: 'paragraph' }, li = (...more: N[]) => ({ type: 'listItem', content: [para, ...more] });
    const ol = (attrs: N, ...content: N[]) => ({ type: 'orderedList', attrs, content });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [ol({}, li(ol({}, li(), li()), ol({ start: 2, continueNumbering: true }, li())))] });
    expect(listStarts(doc, { list: {} } as N).fixes.map((f) => f.start)).toEqual([3]);
  });
});

// w:lvlRestart: a level counting on over the one above it, "B." followed by "3.", in a list as
// in the headings; what restarts only after the first level goes on over the second.
describe('a DOCX level that counts on over the level above', () => {
  const lvl = (l: number, restart: number | null, start = 1) => `<w:lvl w:ilvl="${l}"><w:start w:val="${start}"/><w:numFmt w:val="decimal"/>${restart == null ? '' : `<w:lvlRestart w:val="${restart}"/>`}<w:pStyle w:val="Heading${l + 1}"/><w:lvlText w:val="%${l + 1}."/><w:lvlJc w:val="left"/></w:lvl>`;
  const numbering = (inner: string, heading = false) => `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${heading ? inner : inner.replace(/<w:pStyle[^>]*>/g, '')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
  const item = (l: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
  const plain = '<w:p><w:r><w:t>between</w:t></w:r></w:p>';
  const shown = (r: N) => {
    const doc = getSchema(extensions).nodeFromJSON(r.content), out: string[] = [];
    doc.descendants((n, pos, parent) => { if (n.isTextblock && parent?.type.name === 'listItem') out.push(listNumberAt(doc, pos + 1, r.styles)!.shown); });
    return out;
  };
  it.each<[string, string, string, string[]]>([
    ['over every level', lvl(0, null) + lvl(1, 0), [0, 1, 1, 0, 1].map(item).join(''), ['1', '1', '2', '2', '3']],
    ['from a start of its own', lvl(0, null) + lvl(1, 0, 5), [0, 1, 1, 0, 1].map(item).join(''), ['1', '5', '6', '2', '7']],
    ['past a plain paragraph', lvl(0, null) + lvl(1, 0), [0, 1].map(item).join('') + plain + [1, 0, 1].map(item).join(''), ['1', '1', '2', '2', '3']],
    ['over the second level only', lvl(0, null) + lvl(1, null) + lvl(2, 1), [0, 1, 2, 1, 2, 0, 1, 2].map(item).join(''), ['1', '1', '1', '2', '2', '2', '1', '1']],
  ])('%s', async (_n, levels, body, want) => {
    let docx = imported(body, { numbering: numbering(levels) }) as N, odt = docx;
    expect(shown(docx)).toEqual(want);
    for (let i = 0; i < 2; i++) {
      const bytes = await (buildDocx as N)(docx.content, ...Array(5).fill(undefined), docx.styles);
      // One count in the file, so an item added in Word renumbers what follows.
      expect(new Set(strFromU8(unzipSync(bytes)['word/document.xml']).match(/<w:numId w:val="\d+"/g)).size).toBe(1);
      docx = importDocx(bytes);
      odt = importOdt(await (buildOdt as N)(odt.content, ...Array(5).fill(undefined), odt.styles));
      expect(shown(docx)).toEqual(want);
      expect(shown(odt)).toEqual(want);
    }
    const doc = getSchema(extensions).nodeFromJSON(imported(body, { numbering: numbering(levels) }).content);
    expect(plainText(doc.content, docx.styles).match(/\d+(?=\.\s)/g)).toEqual(want);
  });

  it('in the headings', () => {
    const style = (l: number) => `<w:style w:type="paragraph" w:styleId="Heading${l}"><w:name w:val="heading ${l}"/><w:pPr><w:numPr><w:ilvl w:val="${l - 1}"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="${l - 1}"/></w:pPr></w:style>`;
    const head = (l: number) => `<w:p><w:pPr><w:pStyle w:val="Heading${l}"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const r = imported([1, 2, 2, 1, 2].map(head).join(''), { numbering: numbering(lvl(0, null) + lvl(1, 0), true), styles: style(1) + style(2) }) as N;
    const doc = getSchema(extensions).nodeFromJSON(r.content);
    expect([...headingNumbers(doc, r.styles.outline).values()].map((n) => n.label.trim())).toEqual(['1.', '1.', '2.', '2.', '3.']);
    expect(outlineCss(r.styles.outline)).not.toMatch(/counter-set: edt-outline-2 0/);
  });
});

// A level has one look in a DOCX numbering: a chain's sub-list looking different replaces
// it in a w:num of its own over the same abstract, so the count goes on through all of them.
describe('a chain whose sub-lists look different', () => {
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const li = (...content: N[]) => ({ type: 'listItem', content });
  const ol = (attrs: N, ...content: N[]) => ({ type: 'orderedList', attrs, content });
  const odd = { markerAlign: 'right', markerSuffix: 'space', numPrefix: '(', numSuffix: ')' };
  const list = ol({ listStyleType: 'multilevel' }, li(p('a'), ol({}, li(p('b')))), li(p('c'), ol(odd, li(p('d'), ol({}, li(p('e')))))),
    li(p('f'), ol({ start: 3 }, li(p('g')))), li(p('h'), ol(odd, li(p('i')))));
  const seen = (d: N) => {
    const doc = getSchema(extensions).nodeFromJSON(d.content), out: string[] = [];
    doc.descendants((n, pos, parent) => {
      if (n.type.name !== 'paragraph' || parent?.type.name !== 'listItem') return;
      const { markerAlign, markerSuffix, numPrefix, numSuffix } = doc.resolve(pos).node(-1).attrs;
      out.push([listNumberAt(doc, pos + 1, d.styles)!.shown, markerAlign, markerSuffix, numPrefix, numSuffix].filter((v) => v != null).join(' '));
    });
    return out;
  };
  const want = ['1', '1.1', '2', '2.1 right space ( )', '2.1.1', '3', '3.3', '4', '4.1 right space ( )'];
  it.each([['in the text', [list, p('end')]], ['in a text box', [{ type: 'paragraph', content: [{ type: 'textBox', content: [list] }] }]]])('keeps each %s', async (_n, content) => {
    let d: N = { content: { type: 'doc', content }, styles: builtinStyleSheet() };
    for (let i = 0; i < 2; i++) {
      const bytes = await buildDocx(d.content, undefined, 'portrait', undefined, null, 'A4', d.styles);
      if (hasXmllint) expect(validateDocx(unzipSync(bytes))).toEqual([]);
      const xml = strFromU8(unzipSync(bytes)['word/numbering.xml']);
      expect(xml.match(/<w:lvlOverride [^>]*>(?:<w:startOverride [^>]*>)?<w:lvl /g)).toHaveLength(2);
      d = importDocx(bytes);
      expect(seen(d)).toEqual(want);
    }
  });
});

describe('lists and rows ODF writes in another form', () => {
  const read = (body: string) => importOdt(zipSync({ 'content.xml': strToU8(`<office:document-content ${ODF_NS} xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text>${body}</office:text></office:body></office:document-content>`) })).content;
  it('reads numbered paragraphs as the nested list they stand for', () => {
    const p = (t: string, level: number) => `<text:numbered-paragraph text:list-id="l" text:level="${level}"><text:p>${t}</text:p></text:numbered-paragraph>`;
    const item = (t: string, more = '') => `<text:list-item><text:p>${t}</text:p>${more}</text:list-item>`;
    expect(read(p('a', 1) + p('b', 2) + p('c', 2) + p('d', 1)))
      .toEqual(read(`<text:list>${item('a', `<text:list>${item('b')}${item('c')}</text:list>`)}${item('d')}</text:list>`));
  });
  it('reads the rows and columns of a group', () => {
    const row = (t: string) => `<table:table-row><table:table-cell><text:p>${t}</text:p></table:table-cell></table:table-row>`;
    const col = '<table:table-column/>';
    expect(read(`<table:table><table:table-column-group>${col}</table:table-column-group>${row('a')}<table:table-row-group>${row('b')}<table:table-row-group>${row('c')}</table:table-row-group></table:table-row-group></table:table>`))
      .toEqual(read(`<table:table>${col}${row('a')}${row('b')}${row('c')}</table:table>`));
  });
});

// Zeros in front, Word's decimalZero and its custom formats: 01, 1.01, 001.
describe('numbers with zeros in front', () => {
  const custom = (f: string) => `<mc:AlternateContent><mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="${f}"/></mc:Choice><mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>`;
  const zero = '<w:numFmt w:val="decimalZero"/>';
  const lvl = (l: number, fmt: string, text: string, heading: boolean) =>
    `<w:lvl w:ilvl="${l}"><w:start w:val="1"/>${fmt}${heading ? `<w:pStyle w:val="Heading${l + 1}"/>` : ''}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/></w:lvl>`;
  const nums = (levels: string) => `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>`;
  const read = { docx: (b: Uint8Array) => importDocx(b) as N, odt: (b: Uint8Array) => importOdt(b) as N };
  const save = async (r: N, kind: string) => {
    if (kind === 'rtf') {
      const rtf = rtfDocument(getSchema(extensions).nodeFromJSON(r.content), { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, r.styles);
      // LibreOffice numbers nothing for 62 to 64 in the old word.
      expect(rtf).not.toMatch(/\\levelnfc6/);
      return importRtf(new TextEncoder().encode(rtf)) as N;
    }
    const page = r.pageNumbering;
    const files = await (kind === 'docx'
      ? (buildDocx as N)(r.content, ...Array(5).fill(undefined), r.styles, ...Array(3).fill(undefined), r.notes, undefined, undefined, page)
      : (buildOdt as N)(r.content, ...Array(5).fill(undefined), r.styles, ...Array(3).fill(undefined), r.notes, undefined, undefined, page)) as Uint8Array;
    if (hasXmllint) expect((kind === 'docx' ? validateDocx : validateOdt)(unzipSync(files)).join('\n\n')).toBe('');
    return read[kind as 'docx' | 'odt'](files);
  };
  const headings = (r: N) => [...headingNumbers(getSchema(extensions).nodeFromJSON(r.content), r.styles.outline).values()].map((l) => l.label.trim());
  const style = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:numPr><w:ilvl w:val="${n - 1}"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`;
  const head = (n: number) => `<w:p><w:pPr><w:pStyle w:val="Heading${n}"/></w:pPr><w:r><w:t>h</w:t></w:r></w:p>`;
  const item = (l: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>i</w:t></w:r></w:p>`;

  it.each(['docx', 'odt', 'rtf'])('stand in front of headings and list items, through %s', async (kind) => {
    const chapters = docxOf(head(1) + head(2) + head(2) + head(3), { styles: style(1) + style(2) + style(3),
      numbering: nums(lvl(0, '<w:numFmt w:val="decimal"/>', '%1', true) + lvl(1, zero, '%1.%2', true) + lvl(2, custom('001, 002, 003, ...'), '%3', true)) });
    const list = docxOf(item(0) + item(0) + item(1), { numbering: nums(lvl(0, zero, '%1)', false) + lvl(1, custom('0001, 0002, 0003, ...'), '%2.', false)) });
    let a = importDocx(chapters) as N, b = importDocx(list) as N;
    for (let i = 0; i < 3; i++) {
      expect(headings(a)).toEqual(['1', '1.01', '1.02', '001']);
      expect(plainText(getSchema(extensions).nodeFromJSON(b.content)).split('\n').map((l: string) => l.trim()).filter(Boolean)).toEqual(['01)\ti', '02)\ti', '0001.\ti']);
      a = await save(a, kind); b = await save(b, kind);
    }
  });

  it.each([['decimalZero', '01, 02, 03, ...', '07'], ['numberInDash', '-1-', '- 7 -']] as const)('count pages in %s through both formats', async (fmt, format, shown) => {
    const bytes = docxOf(`<w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgNumType w:fmt="${fmt}"/></w:sectPr>`, {});
    let r = importDocx(bytes) as N;
    for (const kind of ['docx', 'odt', 'odt', 'docx']) {
      expect(r.pageNumbering.format).toBe(format);
      expect(formatOrdinal(7, r.pageNumbering.format)).toBe(shown);
      r = await save(r, kind);
    }
  });
});

// Two numberings of one look side by side in a table, and one without an id (an older document's).
it('numberings over table cells stay apart through both formats', async () => {
  const cell = (start: number, id: string | null): N => ({ type: 'tableCell', content: [{ type: 'orderedList', attrs: { ...(start > 1 ? { start, continueNumbering: true } : {}), ...(id ? { numberingId: id } : {}) },
    content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] }] });
  const table = (rows: N[][]): N => ({ type: 'doc', content: [{ type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) }, { type: 'paragraph' }] });
  // The numbers the editor draws, whole and without the second row.
  const drawn = (content: N): string[] => [false, true].map((cut) => {
    const json = structuredClone(content);
    if (cut) json.content.find((n: N) => n.type === 'table').content.splice(1, 1);
    const at = getSchema(extensions).nodeFromJSON(json);
    const fixed = new Map(listStarts(at, { paragraph: {}, character: {}, table: {}, list: {} } as N).fixes.map((f) => [f.pos, f.start]));
    const out: number[] = [];
    at.descendants((n, pos) => { if (n.type.name === 'orderedList') out.push(fixed.get(pos) ?? n.attrs.start ?? 1); });
    return out.join(' ');
  });
  const apart = table([1, 2, 3].map((n) => [cell(n, 'a'), cell(n, 'b')])), through = table([[1, 2], [3, 4], [5, 6]].map((r) => r.map((n) => cell(n, null))));
  for (const [doc, want] of [[apart, ['1 1 2 2 3 3', '1 1 2 2']], [through, ['1 2 3 4 5 6', '1 2 3 4']]] as const) {
    expect(drawn(doc)).toEqual(want);
    for (const again of [async (d: N) => importDocx(await buildDocx(d)).content, async (d: N) => importOdt(await buildOdt(d)).content]) {
      const once = await again(doc);
      expect(drawn(once)).toEqual(want);
      expect(drawn(await again(once))).toEqual(want);
    }
  }
});
