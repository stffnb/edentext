// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Section properties the editor does not draw, carried from an opened DOCX to its next save
// (docx-coverage.test.ts asks for each alone): per section, through edits of the sections,
// a reload and hostile values, and never against what the user set.
import { beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { docWith, openAndSave } from '../docxAudit';
import { docxOf, W_NS } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { loadDocxSection, saveDocxSection } from '../../src/lib/storage/docxSection';
import { importOdt } from '../../src/lib/import/odt';
import { EMPTY_HF_SET, zoneEdges, type HfSet } from '../../src/lib/storage/headerFooter';
import { borderRing, readBorder, restyleBorder } from '../../src/lib/storage/pageDecor';
import { DEFAULT_NOTE_SETTINGS } from '../../src/lib/storage/noteSettings';
import { switchLines, adoptLayout, documentLook, firstSectionOwn, layout, resetLayout } from '../../src/lib/storage/pageLayout.svelte';
import { applySetup, mergeSection, withSection } from '../../src/lib/components/sectionSetup';

type N = any;

const PAGE = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/>';
const FIRST = '<w:footnotePr><w:numFmt w:val="custom" w:format="001, 002"/><w:numStart w:val="4"/></w:footnotePr><w:type w:val="oddPage"/>' + PAGE
  + '<w:paperSrc w:first="7" w:other="4"/><w:pgNumType w:fmt="ideographZodiac" w:chapStyle="1" w:chapSep="colon"/><w:formProt w:val="0"/><w:vAlign w:val="center"/><w:noEndnote/>'
  + '<w:textDirection w:val="tbRl"/><w:rtlGutter/><w:docGrid w:type="linesAndChars" w:linePitch="360" w:charSpace="-820"/>';
const SECOND = `<w:endnotePr><w:numFmt w:val="decimal"/></w:endnotePr><w:type w:val="nextColumn"/>${PAGE}<w:paperSrc w:first="2"/>`
  + '<w:lnNumType w:countBy="1" w:start="9" w:restart="newSection"/><w:docGrid w:type="snapToChars" w:linePitch="360"/>';
const doc = docWith(`<w:p><w:pPr><w:sectPr>${FIRST}</w:sectPr></w:pPr><w:r><w:t>one</w:t></w:r></w:p>`, { sect: SECOND });
const file = docxOf(doc.body, doc.parts);

const sects = (files: Record<string, Uint8Array>) => strFromU8(files['word/document.xml']).match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? [];
const P = (text: string, attrs: N = {}): N => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
/** Saves two sections (one where `second` is null) and gives their w:sectPr. */
async function save(first: Partial<HfSet>, second: Partial<HfSet> | null, over: Record<number, N> = {}, opener: N = {}) {
  const args = Array(26).fill(undefined);
  args[1] = 'portrait';
  args[2] = { header: null, footer: null, pageCount: 1, sections: [{ ...EMPTY_HF_SET, ...first }, ...(second ? [{ ...EMPTY_HF_SET, ...second }] : [])] };
  for (const [i, v] of Object.entries(over)) args[Number(i)] = v;
  const files = unzipSync(await (buildDocx as N)({ type: 'doc', content: [P('a'), P('b', { sectionBreak: true, ...opener })] }, ...args));
  if (hasXmllint) expect(validateDocx(files).join('\n')).toBe('');
  return sects(files);
}
const both = () => { const r = importDocx(file) as N; return r.hfSections.map((s: HfSet) => s.docxSect) as string[]; };

describe('carried section properties', () => {
  beforeEach(resetLayout);

  it('stay with their section through a save, a second one, and validate', async () => {
    const once = await openAndSave(file);
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    const [one, two] = sects(once.files);
    for (const part of ['w:val="custom" w:format="001, 002"', '<w:numStart w:val="4"/>', '<w:type w:val="oddPage"/>', 'w:other="4"', 'w:fmt="ideographZodiac"', 'w:chapSep="colon"',
      '<w:formProt w:val="0"/>', '<w:noEndnote/>', 'w:val="tbRl"', '<w:rtlGutter/>', 'w:charSpace="-820"']) expect(one).toContain(part);
    for (const part of ['<w:type w:val="nextColumn"/>', 'w:first="2"', 'w:start="9"', 'w:restart="newSection"', 'w:type="snapToChars"']) expect(two).toContain(part);
    expect(two).not.toMatch(/formProt|textDirection|ideographZodiac/);
    expect(/<w:endnotePr>.*<\/w:endnotePr>/.exec(two)![0]).toContain('<w:numFmt w:val="decimal"/>');
    expect(sects((await openAndSave(once.bytes)).files)).toEqual([one, two]);
  });

  it('give way to what the user sets', async () => {
    const [first, second] = both();
    const own = await save({ docxSect: first }, { docxSect: second }, {
      0: { top: 2, bottom: 2, left: 3, right: 2, gutter: 1 }, 12: { format: 'i', start: 3 },
      9: { ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, startAt: 2 } },
    }, { breakBefore: 'page' });
    expect(own[0]).toContain('w:fmt="lowerRoman"');
    expect(own[0]).toContain('w:chapStyle="1"');
    // No line grid, no line numbers, a gutter, notes from 2, a page start: none is undone.
    expect(own.join('')).not.toMatch(/ideographZodiac|rtlGutter|linesAndChars|snapToChars|lnNumType|oddPage|nextColumn|001, 002/);
    expect(own[0]).toMatch(/<w:footnotePr>.*<w:numStart w:val="2"\/>/);
  });

  it('follow a section that is split, merged or has none of its own', async () => {
    const [first, second] = both();
    layout.docxSection = first;
    const split = withSection([], 1)[0].docxSect!;
    expect(split).toContain('w:fmt="ideographZodiac"');
    expect(split).not.toMatch(/w:type w:val|numStart/);
    // A section the change made is no other than one without a set shows.
    expect((await save({ docxSect: first }, null))[1]).toBe((await save({ docxSect: first }, { docxSect: split }))[1]);
    const doc = { margins: layout.pageMargins, distances: layout.hfDistances, differentFirstPage: false, differentOddEven: false };
    expect(applySetup([], doc, 1, 2, 'section', { margins: { left: 4 } }).sections[0].docxSect).toBe(split);
    // The break goes: the text takes the section after it, beginning as the one before did.
    const zones = { header: null, footer: null, headerFirst: null, footerFirst: null, headerEven: null, footerEven: null };
    const was = { ...doc, ...firstSectionOwn(), format: 'A4' as const, orientation: 'portrait' as const, numbering: layout.pageNumbering, zones, look: documentLook() };
    const merged = mergeSection([{ ...EMPTY_HF_SET, docxSect: second }], was, 1).first.docxSect!;
    expect(merged).toContain('<w:type w:val="oddPage"/>');
    expect(merged).toContain('w:first="2"');
    expect(merged).not.toMatch(/nextColumn|ideographZodiac/);
    const later = mergeSection([{ ...EMPTY_HF_SET, docxSect: second }, { ...EMPTY_HF_SET, docxSect: '<w:noEndnote/>' }], was, 2).sections[0].docxSect;
    expect(later).toBe('<w:type w:val="nextColumn"/><w:noEndnote/>');
  });

  it('survive a reload, and nothing else gets in', async () => {
    const [first] = both();
    saveDocxSection(first);
    expect(loadDocxSection()).toBe(first);
    saveDocxSection(null);
    expect(loadDocxSection()).toBeNull();
    const plain = await save({}, {});
    for (const bad of ['<w:printerSettings r:id="rId1"/>', '<w:headerReference w:type="default" r:id="rId1"/>', '<w:textDirection w:val="x&quot;/&gt;"/>', '<w:paperSrc w:first="http://a.b"/>',
      '<w:type w:val="nextColumn"/><w:t>', '<!DOCTYPE x><w:noEndnote/>', 'text', { a: 1 }]) {
      expect(await save({ docxSect: bad as N }, { docxSect: bad as N })).toEqual(plain);
    }
  });
});

// The page border and line numbers of each section (storage/sectionLook.ts), read and written.
describe('the look of each section', () => {
  beforeEach(resetLayout);
  const border = (color: string, space: number | number[] = 4, from = 'text') => `<w:pgBorders w:offsetFrom="${from}">${['top', 'left', 'bottom', 'right'].map((s, i) => `<w:${s} w:val="single" w:sz="8" w:space="${typeof space === 'number' ? space : space[i]}" w:color="${color}"/>`).join('')}</w:pgBorders>`;
  const lines = (attrs: string) => `<w:lnNumType w:countBy="1" ${attrs}/>`;
  type Part = { look?: string; type?: string; cols?: number; text?: string };
  const COLS = '<w:cols w:num="2" w:space="708"/>';
  /** A file of these sections, each a paragraph. */
  const fileOf = (parts: Part[], settings = '') => {
    const pr = (p: Part) => `<w:sectPr>${p.type ? `<w:type w:val="${p.type}"/>` : ''}${PAGE}${p.look ?? ''}${p.cols ? COLS : ''}</w:sectPr>`;
    return docxOf(parts.map((p, i) => (i < parts.length - 1 ? `<w:p><w:pPr>${pr(p)}</w:pPr><w:r><w:t>s${i}</w:t></w:r></w:p>` : `<w:p><w:r><w:t>s${i}</w:t></w:r></w:p>${pr(p)}`)).join(''), { settings });
  };
  /** Per w:sectPr: the border's colour and what the line numbers say. */
  const shown = (files: Record<string, Uint8Array>) => sects(files).map((x) => {
    const n = /<w:lnNumType\b[^>]*>/.exec(x)?.[0];
    const at = (name: string) => new RegExp(`w:${name}="([^"]*)"`).exec(n ?? '')?.[1];
    return [/<w:pgBorders\b.*?w:color="(\w+)"/.exec(x)?.[1] ?? '-', n ? [at('countBy'), at('restart'), at('start')].filter(Boolean).join(' ') : '-'].join(' | ');
  });
  const RED = border('C00000'), BLUE = border('0000C0', 10);
  const next = 'nextPage', on = 'continuous';

  const CASES: [string, Part[], string[], number][] = [
    ['only the last has them', [{}, { type: next, look: RED + lines('w:restart="newPage"') }], ['- | -', 'C00000 | 1 newPage'], 2],
    ['only the first has them', [{ look: RED + lines('w:restart="continuous"') }, { type: next }], ['C00000 | 1 continuous', '- | -'], 2],
    ['another border and count in each', [{ look: RED + lines('w:restart="newSection" w:start="4"') }, { type: next, look: BLUE + lines('w:restart="newPage" w:start="2"') }, { type: next }, { type: next, look: RED }],
      ['C00000 | 1 newSection 4', '0000C0 | 1 newPage 2', '- | -', 'C00000 | -'], 4],
    ['no restart named is each page', [{ look: lines('') }, { type: next, look: lines('w:start="0"') }], ['- | 1 newPage', '- | 1 newPage'], 2],
    ['continuous sections', [{ look: lines('w:restart="continuous"') }, { type: on, look: lines('w:restart="newSection"') }, { type: on }], ['- | 1 continuous', '- | 1 newSection', '- | -'], 3],
    ['a count that begins later and goes on', [{ look: lines('w:restart="continuous" w:start="4"') }, { type: next, look: lines('w:restart="continuous"') }, { type: next, look: lines('w:restart="continuous" w:start="4"') }],
      ['- | 1 continuous 4', '- | 1 continuous', '- | 1 continuous 4'], 3],
    ['columns inside a section count on', [{ look: RED + lines('w:restart="newSection" w:start="4"') }, { type: on, cols: 2, look: RED + lines('w:restart="continuous"') }, { type: on, look: RED + lines('w:restart="continuous"') }],
      ['C00000 | 1 newSection 4', 'C00000 | 1 continuous', 'C00000 | 1 continuous'], 1],
    ['columns inside a section numbered by page', [{ look: lines('w:restart="newPage"') }, { type: on, cols: 2, look: lines('w:restart="newPage"') }, { type: on, look: lines('') }], ['- | 1 newPage', '- | 1 newPage', '- | 1 newPage'], 1],
    ['columns that restart the count', [{ look: lines('w:restart="continuous"') }, { type: on, cols: 2, look: lines('w:restart="newSection"') }, { type: on, look: lines('w:restart="continuous"') }],
      ['- | 1 continuous', '- | 1 newSection', '- | 1 continuous'], 2],
    ['columns without the numbers', [{ look: lines('w:restart="continuous"') }, { type: on, cols: 2 }, { type: on, look: lines('w:restart="continuous"') }], ['- | 1 continuous', '- | -', '- | 1 continuous'], 3],
  ];
  it.each(CASES)('%s', async (_name, parts, want, sections) => {
    const bytes = fileOf(parts);
    expect((importDocx(bytes) as N).hfSections).toHaveLength(sections);
    const once = await openAndSave(bytes);
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    expect(shown(once.files)).toEqual(want);
    const twice = await openAndSave(once.bytes);
    expect(sects(twice.files)).toEqual(sects(once.files));
    expect((importDocx(once.bytes) as N).hfSections).toHaveLength(sections);
  });

  // Columns further down a section whose own setup is only in the one named part: a section, whatever
  // that part is. Without it, or with a page number start as well, they go on with the section.
  const SETUPS: [string, (sect: string) => string, number][] = [
    ['nothing', (s) => s, 1],
    ['a page number start', (s) => s.replace('<w:cols', '<w:pgNumType w:start="1"/><w:cols'), 1],
    ['the page number format', (s) => s.replace('<w:cols', '<w:pgNumType w:fmt="lowerRoman"/><w:cols'), 3],
    ['the vertical alignment', (s) => s.replace('</w:sectPr>', '<w:vAlign w:val="center"/></w:sectPr>'), 3],
    ['a first page', (s) => s.replace('</w:sectPr>', '<w:titlePg/></w:sectPr>'), 2],
    ['the text direction', (s) => s.replace('</w:sectPr>', '<w:textDirection w:val="tbRl"/></w:sectPr>'), 3],
    ...['top', 'bottom', 'left', 'header', 'footer'].map((side): [string, (sect: string) => string, number] =>
      [`the ${side} margin`, (s) => s.replace(new RegExp(`w:${side}="\\d+"`), `w:${side}="${/er$/.test(side) ? 283 : 2268}"`), 3]),
  ];
  it.each(SETUPS)('columns with %s of their own', async (_name, change, sections) => {
    const plain = strFromU8(unzipSync(fileOf([{}, { type: on, cols: 2 }, { type: on }]))['word/document.xml']);
    const body = /<w:body>([\s\S]*)<\/w:body>/.exec(plain)![1].replace(/<w:sectPr>(?:(?!<\/w:sectPr>)[\s\S])*<w:cols [\s\S]*?<\/w:sectPr>/, change);
    const given = importDocx(docxOf(body)) as N;
    expect(given.hfSections).toHaveLength(sections);
    const once = await openAndSave(docxOf(body));
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    expect((importDocx(once.bytes) as N).hfSections).toEqual(given.hfSections);
  });

  // The second's line is as far from every edge, which without a word is LibreOffice's form of "from the edge".
  it('names a distance of the line numbers only where the file does, through DOCX and ODT', async () => {
    for (const [attrs, want] of [['', null], ['w:distance="0"', '0'], ['w:distance="283"', '283'], ['w:distance="720"', '720']] as const) {
      const once = await openAndSave(fileOf([{ look: lines(attrs) }])), odt = await openAndSave(once.bytes, 'odt');
      const back = await openAndSave((await openAndSave(odt.bytes, 'odt')).bytes, 'docx');
      for (const { files } of [once, back]) expect(/<w:lnNumType\b[^>]*?(?:w:distance="(\d+)"[^>]*)?\/>/.exec(sects(files)[0])?.[1] ?? null).toBe(want);
    }
  });

  it('draws no line numbers where the file names no interval', () => {
    const on = (look: string) => importDocx(fileOf([{ look }])).lineNumbering?.on ?? false;
    expect(['<w:lnNumType w:restart="continuous"/>', '<w:lnNumType w:countBy="0"/>', lines('')].map(on)).toEqual([false, false, true]);
  });

  it('keeps what the file says of numbers it does not show, per section, until they are switched', async () => {
    const said = ['<w:lnNumType w:start="9" w:distance="283" w:restart="newSection"/>', '<w:lnNumType w:countBy="0" w:restart="continuous"/>', '<w:lnNumType/>'];
    const parts = [...said, '', lines('w:start="3"')].map((look, i) => ({ look, ...(i ? { type: next } : {}) }));
    const found = (files: Record<string, Uint8Array>) => sects(files).map((x) => (/<w:lnNumType\b[^>]*>/.exec(x)?.[0] ?? '').match(/w:\w+(="[^"]*")?/g)?.sort().join(' ') ?? '');
    const want = said.map((x) => x.match(/w:\w+(="[^"]*")?/g)!.sort().join(' '));
    const once = await openAndSave(fileOf(parts)), twice = await openAndSave(once.bytes);
    for (const { files } of [once, twice]) expect([found(files).slice(0, 4), found(files)[4] !== '']).toEqual([[...want, ''], true]);
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    const file = importDocx(once.bytes) as N;
    layout.docxSection = file.hfSections[0].docxSect;
    const left = switchLines(file.hfSections.slice(1), { on: false }) as N[];
    expect([layout.docxSection, ...left.map((s) => s.docxSect)].join('')).not.toContain('lnNumType');
  });

  it('keeps the four distances of a border, through DOCX and ODT', async () => {
    const even = PAGE.replace(/<w:pgMar[^>]*>/, '<w:pgMar w:top="1134" w:right="1134" w:bottom="1254" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/>');
    for (const [page, from, space] of [[PAGE, 'text', [1, 4, 12, 24]], [even, 'text', [4, 4, 10, 4]], [PAGE, 'page', [24, 10, 31, 12]]] as const) {
      const spaces = (files: Record<string, Uint8Array>) => [/w:offsetFrom="(\w+)"/.exec(sects(files)[0])?.[1], ...Array.from(sects(files)[0].matchAll(/w:space="(\d+)" w:color/g), (m) => Number(m[1]))];
      const start = docxOf(`<w:p><w:r><w:t>a</w:t></w:r></w:p><w:sectPr>${page}${border('C00000', [...space], from)}</w:sectPr>`);
      const once = await openAndSave(start), odt = await openAndSave(once.bytes, 'odt'), odt2 = await openAndSave(odt.bytes, 'odt');
      const back = await openAndSave(odt2.bytes, 'docx');
      for (const { files } of [once, back]) expect(spaces(files)).toEqual([from, ...space]);
    }
  });

  it('keeps each side\'s own line, and a side without one, through DOCX and ODT', async () => {
    type Side = [name: string, val: string, sz: number, space: number, color: string];
    const look = (sides: Side[], from = 'text') => `<w:pgBorders w:display="allPages" w:offsetFrom="${from}">${sides.map(([n, v, z, s, c]) => `<w:${n} w:val="${v}" w:sz="${z}" w:space="${s}" w:color="${c}"/>`).join('')}</w:pgBorders>`;
    const bottom = look([['bottom', 'single', 12, 6, 'C00000']]), left = look([['left', 'dashed', 24, 24, '0000C0']], 'page');
    const mixed = look([['top', 'single', 4, 4, '000000'], ['left', 'double', 8, 4, '00A000'], ['bottom', 'single', 24, 10, 'C00000']]);
    const none = look([['top', 'none', 0, 0, 'auto'], ['right', 'single', 8, 4, 'C00000']]);
    for (const mirror of ['', '<w:mirrorMargins/>']) {
      const file = fileOf([{ look: bottom }, { type: next, look: mixed }, { type: next, look: left }, { type: next, look: none }], mirror);
      const once = await openAndSave(file), odt = await openAndSave(once.bytes, 'odt'), odt2 = await openAndSave(odt.bytes, 'odt');
      const back = await openAndSave(odt2.bytes, 'docx');
      for (const { files } of [once, back]) {
        if (hasXmllint) expect(validateDocx(files).join('\n')).toBe('');
        expect(sects(files).map((x) => /<w:pgBorders.*?<\/w:pgBorders>/.exec(x)?.[0])).toEqual([bottom, mixed, left, none.replace(/<w:top[^>]*>/, '')]);
        expect(sects(files).map((x) => /<w:pgMar[^>]*>/.exec(x)?.[0])).toEqual(sects(once.files).map((x) => /<w:pgMar[^>]*>/.exec(x)?.[0]));
      }
    }
    // A colour or width set by hand goes to the sides that are there.
    const own = (importDocx(fileOf([{ look: mixed }])) as N).decor.border;
    const red = readBorder(restyleBorder(own, { color: '#ff0000' }))!;
    expect(red.sides!.map((s) => s && [s.widthPt, s.color])).toEqual([[0.5, '#ff0000'], null, [3, '#ff0000'], [3, '#ff0000']]);
    expect(readBorder({ ...own, sides: Array(4).fill(own.sides[2]) })).toEqual({ widthPt: 3, color: '#c00000', paddingCm: own.paddingCm, paddings: own.paddings });
  });

  it('is the first section\'s for the document, and stored only where another differs', () => {
    const r = importDocx(fileOf([{ look: RED + lines('w:start="4"') }, { type: next, look: RED + lines('w:start="4"') }, { type: next }])) as N;
    expect(r.lineNumbering).toMatchObject({ on: true, restart: 'page', start: 5 });
    expect(r.decor.border.color).toBe('#c00000');
    const [, same, none] = r.hfSections;
    expect([same.border, same.lineNumbering]).toEqual([undefined, undefined]);
    expect(none.border).toBe(false);
    expect(none.lineNumbering.on).toBe(false);
  });

  describe('direction', () => {
    const rtl = '<w:bidi/>';
    const para = (t: string, pPr = '') => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const TABLE = '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>'
      + ['x', 'y'].map((t) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${para(t)}</w:tc>`).join('') + '</w:tr></w:tbl>';
    /** Sections that each hold a plain, a right-to-left and a left-to-right paragraph, the last one a table. */
    const file = (looks: string[], defaults = '') => docxOf(looks.map((look, i) => {
      const pr = `<w:sectPr>${PAGE}${look}</w:sectPr>`, last = i === looks.length - 1;
      return para(`p${i}`) + para(`r${i}`, rtl) + (last ? TABLE : '') + para(`l${i}`, `<w:bidi w:val="0"/>${last ? '' : pr}`) + (last ? pr : '');
    }).join(''), { styles: `<w:docDefaults><w:rPrDefault/><w:pPrDefault><w:pPr>${defaults}</w:pPr></w:pPrDefault></w:docDefaults>` });
    /** How each paragraph and table runs, as `name:rtl`, resolved against the document. */
    const runs = (bytes: Uint8Array) => {
      const r = importDocx(bytes) as N, out: string[] = [];
      const walk = (n: N) => {
        if (n.type === 'table') out.push(`table:${n.attrs.dir ?? (r.rtl ? 'rtl' : 'ltr')}`);
        else if (n.type === 'paragraph' && n.content?.[0]?.text) out.push(`${n.content[0].text}:${n.attrs?.dir ?? (r.rtl ? 'rtl' : 'ltr')}`);
        else n.content?.forEach(walk);
      };
      walk(r.content);
      return { text: out.join(' '), pages: [r.rtl, ...r.hfSections.slice(1).map((s: HfSet) => s.rtl ?? r.rtl)] };
    };
    const plain = (i: number, table = '') => `p${i}:ltr r${i}:rtl ${table}l${i}:ltr`;
    it.each([[['', rtl]], [[rtl, '']], [['', rtl, '']], [[rtl, rtl]], [['', '']]])('of sections %j is theirs, never their text\'s', async (looks) => {
      const want = { text: looks.map((_, i) => plain(i, i === looks.length - 1 ? 'table:ltr ' : '')).join(' '), pages: looks.map(Boolean) };
      const bytes = file(looks);
      expect(runs(bytes)).toEqual(want);
      const once = await openAndSave(bytes);
      if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
      expect(runs(once.bytes)).toEqual(want);
      expect(sects(once.files).map((x) => x.includes('<w:bidi/>'))).toEqual(want.pages);
      const twice = await openAndSave(once.bytes);
      expect(runs(twice.bytes)).toEqual(want);
      expect(strFromU8(twice.files['word/document.xml'])).toBe(strFromU8(once.files['word/document.xml']));
      const xml = strFromU8(once.files['word/document.xml']);
      // LibreOffice mirrors a table by its section, so one running against it says so.
      expect(/<w:bidiVisual w:val="(?:0|false|off)"\/>/.test(xml)).toBe(!!(looks[0] || looks[looks.length - 1]));
      // A left-to-right document's paragraphs name a direction only where they run the other way.
      if (!looks[0]) expect(xml.replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, '').match(/<w:bidi\b[^>]*>/g)).toEqual(looks.map(() => rtl));
    });
  });

  it('keeps where the border is measured from and the pages it shows on', async () => {
    const at = (attrs: string, look = RED) => look.replace(' w:offsetFrom="text"', attrs);
    const parts = [{ look: at(' w:display="firstPage" w:offsetFrom="page"') }, { type: next, look: at(' w:display="notFirstPage"', BLUE) }, { type: next, look: at('') }, { type: next, look: at(' w:offsetFrom="page"') }];
    const file = fileOf(parts, '<w:bordersDoNotSurroundHeader/>');
    const once = await openAndSave(file), twice = await openAndSave(once.bytes);
    const said = (files: Record<string, Uint8Array>) => sects(files).map((x) => /<w:pgBorders ([^>]*)>.*?w:space="(\d+)"/.exec(x)?.slice(1).join(' '));
    expect(said(once.files)).toEqual(['w:display="firstPage" w:offsetFrom="page" 4', 'w:display="notFirstPage" w:offsetFrom="text" 10',
      'w:display="allPages" w:offsetFrom="text" 4', 'w:display="allPages" w:offsetFrom="page" 4']);
    expect(said(twice.files)).toEqual(said(once.files));
    if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
    const r = importDocx(file) as N;
    expect([r.decor.border, ...r.hfSections.slice(1).map((x: HfSet) => x.border)].map((b) => [b.from, b.pages]))
      .toEqual([['page', 'first'], [undefined, 'rest'], [undefined, undefined], ['page', undefined]]);
  });

  it('keeps the border off header and footer whichever section has it', async () => {
    const flags = '<w:bordersDoNotSurroundHeader/><w:bordersDoNotSurroundFooter/>';
    for (const parts of [[{}, { type: next, look: RED }], [{ look: RED }, { type: next }], [{}, { type: next }]]) {
      const settings = strFromU8((await openAndSave(fileOf(parts, flags))).files['word/settings.xml']);
      expect(settings.match(/<w:bordersDoNotSurround\w+/g)).toHaveLength(2);
    }
  });

  // Both word processors wrap a header or footer that is there though blank, and LibreOffice
  // none that is not: the band 12.5 mm down or the 20 mm margin, less the padding and line.
  it('wraps a blank header and footer the section has, through DOCX and ODT saves', async () => {
    const ref = (kind: string, type = 'default') => `<w:${kind}Reference w:type="${type}" r:id="${kind}"/>`;
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const files = {
      'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['header', 'footer'].map((k) => `<Relationship Id="${k}" Type="${REL}/${k}" Target="${k}1.xml"/>`).join('')}</Relationships>`,
      'word/header1.xml': `<w:hdr xmlns:w="${W_NS}"><w:p/></w:hdr>`, 'word/footer1.xml': `<w:ftr xmlns:w="${W_NS}"><w:p/></w:ftr>`,
    };
    /** Whether each section's border wraps the band at its page's top and bottom. */
    const wraps = (r: N) => r.hfSections.map((s: HfSet, i: number) => {
      const border = (i && (s as N).border) || r.decor.border;
      const zones = zoneEdges(s, s.distances ?? { header: r.headerDistanceCm ?? 1.25, footer: r.footerDistanceCm ?? 1.25 }, border);
      const ring = borderRing(border, s.margins ?? r.margins, zones, false);
      return [ring.top, ring.bottom].map((px) => (px / 96) * 2.54 < 1.25);
    });
    for (const [first, second, want] of [
      [ref('header') + ref('footer'), '', [[true, true], [true, true]]],
      ['', ref('header'), [[false, false], [true, false]]],
      [ref('footer'), ref('header'), [[false, true], [true, true]]],
    ] as const) {
      const at = { start: docxOf(`<w:p><w:pPr><w:sectPr>${first}${PAGE}${RED}</w:sectPr></w:pPr><w:r><w:t>a</w:t></w:r></w:p>`
        + `<w:p><w:r><w:t>b</w:t></w:r></w:p><w:sectPr>${second}${PAGE}${BLUE}</w:sectPr>`, { files }) };
      expect(wraps(importDocx(at.start))).toEqual(want);
      const once = await openAndSave(at.start), twice = await openAndSave(once.bytes);
      if (hasXmllint) expect(validateDocx(once.files).join('\n')).toBe('');
      for (const { bytes } of [once, twice]) expect(wraps(importDocx(bytes))).toEqual(want);
      expect(wraps(importOdt((await openAndSave(at.start, 'odt')).bytes))).toEqual(want);
    }
  });

  it('stays with its section through a split and a deletion, and past the stored sets', async () => {
    const r = importDocx(fileOf([{ look: RED }, { type: next, look: BLUE + lines('w:restart="newSection" w:start="4"') }])) as N;
    adoptLayout(r);
    const own = r.hfSections.slice(1) as HfSet[];
    const args = (sections: HfSet[]) => ({ 2: { header: null, footer: null, pageCount: 1, sections: [EMPTY_HF_SET, ...sections] }, 13: layout.pageDecor, 14: layout.lineNumbering });
    const files = async (sections: HfSet[], count: number) => {
      const a: N[] = Array(26).fill(undefined);
      a[1] = 'portrait';
      Object.entries(args(sections)).forEach(([i, v]) => { a[Number(i)] = v; });
      return unzipSync(await (buildDocx as N)({ type: 'doc', content: Array.from({ length: count }, (_, i) => P(`s${i}`, i ? { sectionBreak: true, breakBefore: 'page' } : {})) }, ...a));
    };
    const blue = '0000C0 | 1 newSection 4';
    expect(shown(await files(withSection(own, 2), 3))).toEqual(['C00000 | -', blue, blue]);
    expect(shown(await files(own, 4))).toEqual(['C00000 | -', blue, blue, blue]);
    // The first section goes: the second one's look is the document's, a third keeps what it showed.
    const zones = { header: null, footer: null, headerFirst: null, footerFirst: null, headerEven: null, footerEven: null };
    const was = { margins: layout.pageMargins, distances: layout.hfDistances, differentFirstPage: false, differentOddEven: false, ...firstSectionOwn(), format: 'A4' as const, orientation: 'portrait' as const,
      numbering: layout.pageNumbering, zones, look: documentLook() };
    const merged = mergeSection([...own, { ...EMPTY_HF_SET }], was, 1);
    layout.pageDecor = { ...layout.pageDecor, border: merged.first.look.border };
    layout.lineNumbering = merged.first.look.lineNumbering;
    expect(shown(await files(merged.sections, 2))).toEqual([blue, 'C00000 | -']);
  });
});

describe('a section that does not state its page', () => {
  const read = (sect: string) => { const r = importDocx(docxOf(`<w:p><w:r><w:t>x</w:t></w:r></w:p>${sect}`)) as N; return [r.format, r.orientation, r.margins]; };
  const inch = { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 };

  it('is Letter with inch margins, stated or not', () => {
    expect(read('')).toEqual(['letter', 'portrait', inch]);
    expect(read('<w:sectPr/>')).toEqual(['letter', 'portrait', inch]);
    expect(read('<w:sectPr><w:pgMar w:left="1440" w:top="1440"/></w:sectPr>')).toEqual(['letter', 'portrait', inch]);
  });

  it('keeps the size and the margins it states', () => {
    expect(read(`<w:sectPr>${PAGE}</w:sectPr>`)).toEqual(['A4', 'portrait', { top: 2, bottom: 2, left: 2, right: 2 }]);
  });
});
