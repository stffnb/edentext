// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Header/footer zones through ODT and DOCX: blocks, fields, tab stops, margins and the
// per-section sets. ODF keeps every zone in styles.xml, Word in its own part per zone.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { EMPTY_HF_SET, linkZones, type HfSet } from '../../src/lib/storage/headerFooter';
import { withSectionProps } from '../../src/lib/components/sectionSetup';
import { EMPTY_PAGE_DECOR, type PageDecor } from '../../src/lib/storage/pageDecor';
import { documentMarks, markOf, withDocumentMarks } from '../../src/lib/storage/pageMarks';
import { zoneDefaultStops } from '../../src/lib/editor/extensions/tabStops';
import { docxOf, W_NS } from '../docxFixture';

type N = any;

const t = (text: string): N => ({ type: 'text', text });
const p = (...content: N[]): N => ({ type: 'paragraph', ...(content.length ? { content } : {}) });
const zone = (...blocks: N[]): N => ({ type: 'doc', content: blocks });
const body: N = zone(p(t('Body')));
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const hfOf = (zones: Partial<HfSet> & { sections?: HfSet[]; pageCount?: number }) => ({ ...EMPTY_HF_SET, pageCount: 1, ...zones });
// Both formats, as [name, export → import].
const FORMATS = [
  ['ODT', async (d: N, hf: N) => importOdt(await buildOdt(d, MARGINS, 'portrait', hf))],
  ['DOCX', async (d: N, hf: N) => importDocx(await buildDocx(d, MARGINS, 'portrait', hf))],
] as const;
const stylesXml = async (d: N, hf: N) => strFromU8(unzipSync(await buildOdt(d, undefined, 'portrait', hf))['styles.xml']);

// Paragraphs, a list, a table and a text box holding a page number come back from both
// formats as the blocks they went out as.
describe.each(FORMATS)('zones hold blocks through %s', (_name, roundTrip) => {
  it('round-trips them', async () => {
    const header = zone(p(t('Line one')), p(t('Line two')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Point'))] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('A'))] }, { type: 'tableCell', content: [p(t('B'))] }] }] },
      p());
    const footer = zone(p({ type: 'textBox', attrs: { width: 80, height: 30 }, content: [p({ type: 'pageNumber' })] }, t('Report')));
    // A block's type and text, down through lists, tables and boxes.
    const shape = (n: N): N => n.type === 'text' ? n.text : [n.type, ...(n.content ?? []).map(shape)];
    const zoneShape = (d: N) => (d?.content ?? []).map(shape);
    const back = await roundTrip(body, { header, footer, pageCount: 1 });
    expect(zoneShape(back.header)).toEqual(zoneShape(header));
    expect(zoneShape(back.footer)).toEqual(zoneShape(footer));
  });
});

describe('a date field in a header', () => {
  const date = (fixed = true): N => ({ type: 'dateTimeField', attrs: { kind: 'date', format: 'DD.MM.YYYY', fixed, value: '2026-03-04T00:00:00' } });
  const hf = hfOf({ header: zone(p(t('Stand: '), date())) });
  const kindsOf = (d: N) => (d?.content?.[0]?.content ?? []).map((n: N) => n.type);

  it('rides styles.xml as a live ODF field and comes back', async () => {
    const files = unzipSync(await buildOdt(body, undefined, 'portrait', hf));
    const styles = strFromU8(files['styles.xml']);
    for (const s of ['<text:date text:date-value="2026-03-04', 'text:fixed="true"', 'xmlns:number=', '<number:date-style']) expect(styles).toContain(s);
    // The sentinel is gone, and nothing leaked into the body.
    expect(styles).not.toMatch(/[\uE000-\uF8FF]/);
    expect(strFromU8(files['content.xml'])).not.toContain('<text:date');
    const back = importOdt(await buildOdt(body, undefined, 'portrait', hf));
    expect(kindsOf(back.header)).toEqual(['text', 'dateTimeField']);
    expect(back.header?.content?.[0]?.content?.[1]?.attrs?.kind).toBe('date');
  });
  it('resolves in a first-page zone too, which is written as raw XML', async () => {
    expect(await stylesXml(body, { ...hf, differentFirstPage: true, headerFirst: zone(p(date())) })).toMatch(/<style:header-first>[\s\S]*<text:date /);
  });
  it('resolves in the zone of a section past the first', async () => {
    const two: N = zone(p(t('One')), { type: 'paragraph', attrs: { sectionBreak: true }, content: [t('Two')] });
    const sectioned = { ...hf, header: null, sections: [{ ...EMPTY_HF_SET }, { ...EMPTY_HF_SET, header: zone(p(date())) }], pageCount: 2 };
    const bytes = await buildOdt(two, undefined, 'portrait', sectioned);
    const styles = strFromU8(unzipSync(bytes)['styles.xml']);
    expect(styles).toContain('<text:date text:date-value="2026-03-04');
    expect(styles).not.toMatch(/\u0001DTF|DTF\d+DTF/);
    expect(kindsOf(importOdt(bytes).hfSections?.[1]?.header)).toEqual(['dateTimeField']);
  });
  // Word has no fixed date field, so only an auto one survives as a field there.
  it('rides the DOCX header field and comes back', async () => {
    const back = importDocx(await buildDocx(body, undefined, 'portrait', { ...hf, header: zone(p(t('Stand: '), date(false))) }));
    expect(kindsOf(back.header)).toEqual(['text', 'dateTimeField']);
  });
});

// What a left⇥centre⇥right header rides on: Word puts the stops on the Header style,
// ODF on the zone paragraph's.
describe('zone tab stops', () => {
  const stopped = (stops: string, text: string) => zone({ type: 'paragraph', attrs: { tabStops: stops }, content: [t(text)] });
  const hf = hfOf({ header: stopped('8.5c;17r', 'Links\tMitte\tRechts'), footer: stopped('17r.', 'Kapitel\tSeite') });
  const stopsOf = (d: N) => d?.content?.[0]?.attrs?.tabStops ?? null;
  it('ride the ODF zone styles', async () => {
    const styles = await stylesXml(body, hf);
    expect(styles).toContain('<style:tab-stop style:position="8.5cm" style:type="center"/>');
    expect(styles).toContain('style:leader-style="dotted" style:leader-text="."');
  });
  it.each(FORMATS)('come back from %s', async (_name, roundTrip) => {
    const back = await roundTrip(body, hf);
    expect([stopsOf(back.header), stopsOf(back.footer)]).toEqual(['8.5c;17r', '17r.']);
  });
  // LibreOffice's Header and Footer styles carry exactly this pair.
  it("start a new zone on LibreOffice's centre/right pair for the text width", () => {
    expect(zoneDefaultStops(17)).toBe('8.5c;17r');
    expect(zoneDefaultStops(25.7)).toBe('12.85c;25.7r');
    expect(zoneDefaultStops(0)).toBeNull();
  });
});

// LibreOffice ignores the space below a zone's last paragraph, so ODF's header and footer
// areas hold it, page one's in a layout of its own where it differs. A file saved again keeps it.
describe.each(FORMATS)('the space around a zone’s text through %s', (_name, roundTrip) => {
  const spaced = (text: string, spaceBefore: number, spaceAfter: number): N => zone(p(t('Above')), { type: 'paragraph', attrs: { spaceBefore, spaceAfter }, content: [t(text)] });
  const listed = (spaceAfter: number): N => zone(p(t('Above')), { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', attrs: { spaceAfter }, content: [t('Point')] }] }] });
  const [head, foot] = [{ header: spaced('H', 24, 18) }, { footer: spaced('F', 24, 8) }];
  it.each<[string, Partial<HfSet>]>([
    ['one zone', head],
    ['both', { ...head, ...foot }],
    ['a list', { header: listed(8), footer: listed(6) }],
    ['another first page', { ...head, ...foot, differentFirstPage: true, headerFirst: spaced('H1', 0, 8), footerFirst: spaced('F1', 6, 0) }],
    ['a first page only', { differentFirstPage: true, headerFirst: spaced('H1', 0, 8), footerFirst: spaced('F1', 6, 12) }],
    ['even pages', { ...head, ...foot, differentOddEven: true, headerEven: spaced('H2', 0, 18), footerEven: spaced('F2', 6, 8) }],
  ])('stays with %s', async (_what, zones) => {
    const KEYS = ['header', 'footer', 'headerFirst', 'footerFirst', 'headerEven', 'footerEven'] as const;
    // Each paragraph's text and space, down through lists.
    const spaces = (n: N): N[] => (n?.type === 'paragraph' ? [[n.content?.[0]?.text, Math.round(n.attrs?.spaceBefore ?? 0), Math.round(n.attrs?.spaceAfter ?? 0)]] : (n?.content ?? []).flatMap(spaces));
    const shown = (set: N) => KEYS.map((key) => spaces(set?.[key]));
    // Word tells even pages apart in the whole document or not at all.
    const bare = { header: zone(p(t('Plain'))), footer: zone(p(t('Plain'))) };
    const plain: HfSet = { ...EMPTY_HF_SET, ...bare, ...(zones.differentOddEven ? { differentOddEven: true, headerEven: bare.header, footerEven: bare.footer } : {}) };
    const own: HfSet = { ...EMPTY_HF_SET, ...zones };
    const pages: N = zone(p(t('Body')), { type: 'paragraph', attrs: { sectionBreak: true }, content: [t('Second')] });
    for (const sections of [[own, plain], [plain, own]]) {
      const back = await roundTrip(pages, hfOf({ ...sections[0], sections, pageCount: 3 }));
      const again = await roundTrip(back.content, hfOf({ ...(back as N), sections: back.hfSections, pageCount: 3 }));
      for (const read of [back, again]) {
        expect([shown(read), shown(read.hfSections[1])]).toEqual(sections.map(shown));
        expect(read.hfSections.map((s: N) => s.marginsFirst ?? null)).toEqual([null, null]);
      }
    }
  });
});

// A section past the first carries its own header/footer: Word puts it on the section's
// sectPr, ODF on a master page the section's first block switches to.
describe('per-section header/footer', () => {
  const set = (h: string, f: string): HfSet => ({ ...EMPTY_HF_SET, header: zone(p(t(h))), footer: zone(p(t(f))) });
  const doc: N = zone(p(t('Section one body')), { type: 'paragraph', attrs: { sectionBreak: true }, content: [t('Section two body')] });
  const sections = [set('First header', 'First footer'), set('Second header', 'Second footer')];
  const hf = hfOf({ header: sections[0].header, footer: sections[0].footer, sections, pageCount: 2 });
  const zoneText = (d: N) => d?.content?.[0]?.content?.map((n: N) => n.text ?? '').join('') ?? null;

  it('rides an ODF master page the section’s first block names', async () => {
    const files = unzipSync(await buildOdt(doc, MARGINS, 'portrait', hf));
    const styles = strFromU8(files['styles.xml']);
    expect(styles).toContain('<style:master-page style:name="Section2"');
    expect(styles).toContain('Second header');
    expect(strFromU8(files['content.xml'])).toMatch(/style:master-page-name="Section2"/);
  });
  it.each(FORMATS)('comes back from %s', async (_name, roundTrip) => {
    const back = await roundTrip(doc, hf);
    expect(back.hfSections.length).toBe(2);
    expect(zoneText(back.hfSections[0].header)).toBe('First header');
    expect(zoneText(back.hfSections[1].header)).toBe('Second header');
    expect(zoneText(back.hfSections[1].footer)).toBe('Second footer');
    expect(((back.content as N).content ?? []).filter((b: N) => b.attrs?.sectionBreak).length).toBe(1);
  });
  // The master the first block names is the first section's, whatever stands ahead of the text.
  const lead = '<text:p text:style-name="Lead">Cover</text:p>';
  const index = `<text:table-of-content text:name="Toc"><text:table-of-content-source/><text:index-body><text:index-title text:name="Toc_Head">${lead}</text:index-title></text:index-body></text:table-of-content>`;
  it.each([
    ['a paragraph', lead],
    ['declarations', `<office:forms/><text:sequence-decls><text:sequence-decl text:display-outline-level="0" text:name="Table"/></text:sequence-decls>${lead}`],
    ['a shape on a page', `<draw:frame text:anchor-type="page" text:anchor-page-number="1" svg:width="3cm" svg:height="1cm"><draw:text-box><text:p>Box</text:p></draw:text-box></draw:frame>${lead}`],
    ['a list', `<text:list><text:list-item>${lead}</text:list-item></text:list>`],
    ['a table', '<table:table table:style-name="Grid"><table:table-column/><table:table-row><table:table-cell><text:p>Cover</text:p></table:table-cell></table:table-row></table:table>'],
    ['a linked section', `<text:section text:name="S"><text:section-source xlink:href="x.odt"/>${lead}</text:section>`],
    ['an index', index],
  ])('opens on the page style its first block names, led by %s', async (_name, first) => {
    const files = unzipSync(await buildOdt(body, MARGINS, 'portrait', hfOf({ footer: zone(p(t('Foot'))), pageCount: 2 })));
    files['styles.xml'] = strToU8(strFromU8(files['styles.xml']).replace('</office:master-styles>',
      '<style:master-page style:name="Cover" style:page-layout-name="pm1" style:next-style-name="Standard"/></office:master-styles>'));
    files['content.xml'] = strToU8(strFromU8(files['content.xml'])
      .replace(/<office:automatic-styles\/>|<\/office:automatic-styles>/, (tag) => `${tag.endsWith('/>') ? '<office:automatic-styles>' : ''}<style:style style:name="Lead" style:family="paragraph" style:master-page-name="Cover"/><style:style style:name="Grid" style:family="table" style:master-page-name="Cover"/></office:automatic-styles>`)
      .replace(/(<office:text\b[^>]*>)[\s\S]*(?=<\/office:text>)/, `$1${first}<text:p>Next</text:p>`));
    const read = importOdt(zipSync(files)) as N;
    const back = importDocx(await buildDocx(read.content, MARGINS, 'portrait', hfOf({ ...read, sections: read.hfSections, pageCount: 2 }))) as N;
    for (const r of [read, back]) {
      expect([r.hfSections.length, r.differentFirstPage, zoneText(r.footer), zoneText(r.footerFirst)]).toEqual([1, true, 'Foot', null]);
      expect(JSON.stringify(r.content)).not.toContain('"sectionBreak":true');
    }
  });
  // Word's "Link to previous" is a sectPr naming no part of that kind; ODF has none, so a
  // section whose zones are all the previous one's reads as linked.
  it.each(FORMATS)('keeps a header linked to the previous section through %s', async (name, roundTrip) => {
    const linked = { ...hf, sections: [sections[0], { ...sections[1], header: sections[0].header, headerLinked: true }] };
    if (name === 'DOCX') {
      const last = strFromU8(unzipSync(await buildDocx(doc, MARGINS, 'portrait', linked))['word/document.xml']).match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)!.at(-1)!;
      expect([last.includes('w:headerReference'), last.includes('w:footerReference')]).toEqual([false, true]);
    }
    const back = await roundTrip(doc, linked);
    expect([!!back.hfSections[1].headerLinked, !!back.hfSections[1].footerLinked]).toEqual([true, false]);
    expect([zoneText(back.hfSections[1].header), zoneText(back.hfSections[1].footer)]).toEqual(['First header', 'Second footer']);
  });
  // A page setting on a section that has no set yet links it, so its zones stay as shown.
  it('keeps the zones a section shows when it first gets a page setup of its own', () => {
    const extra = withSectionProps([], 2, { orientation: 'landscape' }, 3);
    const all = linkZones([sections[0], ...extra]);
    expect(all.map((s) => zoneText(s.header))).toEqual(['First header', 'First header', 'First header']);
    expect(all[2].orientation).toBe('landscape');
    // Unlinked, a section keeps the copy and an edit there stays its own.
    const own = linkZones([sections[0], ...withSectionProps(all.slice(1), 2, { headerLinked: false, header: zone(p(t('Own'))) }, 3)]);
    expect(own.map((s) => zoneText(s.header))).toEqual(['First header', 'First header', 'Own']);
  });
  it('carries a section-only edge distance through both formats', async () => {
    // A header that starts 4cm down, in a body whose own starts at 1.25.
    const own = { ...hf, sections: [sections[0], { ...sections[1], distances: { header: 4, footer: 3 } }] };
    for (const [name, roundTrip] of FORMATS) {
      const back = await roundTrip(doc, own);
      expect(back.hfSections[0].distances ?? null, name).toBe(null);
      expect(back.hfSections[1].distances?.header, name).toBeCloseTo(4, 2);
      expect(back.hfSections[1].distances?.footer, name).toBeCloseTo(3, 2);
    }
  });
  // A zone's area border and padding are ODF's alone (LibreOffice drops them on DOCX
  // export), and keep the zone's paragraphs free of their space.
  it('carries a zone’s area frame through ODF, per section', async () => {
    const frame = { border: { top: '0.5pt solid #FF0000', right: null, bottom: null, left: null }, padding: { top: 0.1, right: 0, bottom: 0, left: 0.2 }, gap: 0.5 };
    const dynamic = { ...frame, dynamic: true, background: '#FFCC00' };
    const own = { ...hf, sections: [{ ...sections[0], frames: { footer: dynamic } }, { ...sections[1], frames: { header: frame } }] };
    const back = importOdt(await buildOdt(doc, MARGINS, 'portrait', own));
    expect(back.hfSections[0].frames?.footer).toEqual(dynamic);
    expect(back.hfSections[0].frames?.header ?? null).toBe(null);
    expect(back.hfSections[1].frames?.header).toEqual(frame);
    expect(back.hfSections[1].header?.content?.[0]?.attrs?.spaceAfter ?? 0).toBe(0);
    expect(back.hfSections[0].footer?.content?.[0]?.attrs?.spaceBefore ?? 0).toBe(0);
  });
  // A first page with its own setup is a master of its own handing over to the section's
  // (LibreOffice's title page); DOCX has no first-page margins or distances to carry.
  it('carries a section’s first-page layout through ODF', async () => {
    const frame = { border: { top: '0.5pt solid #FF0000', right: null, bottom: null, left: null }, padding: { top: 0.1, right: 0, bottom: 0, left: 0 }, gap: 0.3 };
    const second = { ...sections[1], margins: { ...MARGINS, top: 3 }, marginsFirst: { ...MARGINS, top: 5, left: 4 },
      distances: { header: 1, footer: 1 }, distancesFirst: { header: 2, footer: 1.5 }, framesFirst: { header: frame } };
    const back = importOdt(await buildOdt(doc, MARGINS, 'portrait', { ...hf, sections: [sections[0], second] }));
    const s = back.hfSections[1];
    expect(s.margins).toMatchObject(second.margins);
    expect(s.marginsFirst).toMatchObject(second.marginsFirst);
    expect(s.distancesFirst?.header).toBeCloseTo(2, 2);
    expect(s.distancesFirst?.footer).toBeCloseTo(1.5, 2);
    expect(s.framesFirst?.header).toEqual(frame);
    expect(s.frames ?? null).toBe(null);
    expect(zoneText(s.header)).toBe('Second header');
    expect(s.differentFirstPage).toBe(false);
    const titled = { ...second, headerFirst: zone(p(t('Title header'))), differentFirstPage: true };
    const again = importOdt(await buildOdt(doc, MARGINS, 'portrait', { ...hf, sections: [sections[0], titled] })).hfSections[1];
    expect([zoneText(again.headerFirst), zoneText(again.header), again.marginsFirst?.top]).toEqual(['Title header', 'Second header', 5]);
    // The document's own first section: only its frames can differ on page one.
    const lead = { ...sections[0], headerFirst: zone(p(t('Lead title'))), differentFirstPage: true, framesFirst: { header: frame } };
    const led = importOdt(await buildOdt(doc, MARGINS, 'portrait', { ...hf, headerFirst: lead.headerFirst, differentFirstPage: true, sections: [lead, sections[1]] }));
    expect([led.hfSections[0].framesFirst?.header, led.hfSections[0].frames ?? null, zoneText(led.headerFirst), zoneText(led.header)])
      .toEqual([frame, null, 'Lead title', 'First header']);
    expect(led.hfSections.length).toBe(2);
    // A later section in the document's page setup takes the one after the first page.
    const wide = { ...sections[0], marginsFirst: { ...MARGINS, top: 5 } };
    const plain = importOdt(await buildOdt(doc, MARGINS, 'portrait', { ...hf, sections: [wide, sections[1]] }));
    expect([plain.hfSections[0].marginsFirst?.top, plain.hfSections[1].margins?.top]).toEqual([5, MARGINS.top]);
  });
  // A section with zones after one without: the distance it shares with the first page
  // layout is the document's, not the default the first section's missing zones leave.
  it.each(FORMATS)('keeps a later section’s distance its first section has no zones for, through %s', async (_name, roundTrip) => {
    const later = { ...hfOf({ sections: [EMPTY_HF_SET, { ...sections[1], distances: { header: 2, footer: 2 } }], pageCount: 2 }) };
    const back = await roundTrip(doc, later);
    expect(back.hfSections[1].distances?.footer ?? back.footerDistanceCm).toBeCloseTo(2, 2);
    expect(back.hfSections[1].distances?.header ?? back.headerDistanceCm).toBeCloseTo(2, 2);
  });
});

// A header logo placed against the page keeps its place through both formats: the
// importers keep x against the text column and y against the page top (or the body top
// where it is measured from there), and both exporters write that pair back.
// A section without a header of a kind shows the last one a section before it named, also
// past sections that show none of that kind. Read off the file by that rule, before and after
// saving, and off the sets in between. T: a first page of its own; d, f, e: the headers named.
describe('headers inherited over several sections', () => {
  const KINDS = { d: 'default', f: 'first', e: 'even' } as const;
  const shownIn = (bytes: Uint8Array) => {
    const files = unzipSync(bytes), text = (path: string) => strFromU8(files[path] ?? new Uint8Array());
    const evens = /<w:evenAndOddHeaders\/>/.test(text('word/settings.xml'));
    const rels = text('word/_rels/document.xml.rels'), named: Record<string, string> = {};
    return (text('word/document.xml').match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? []).map((sect) => {
      for (const [ref] of sect.matchAll(/<w:headerReference\b[^>]*>/g)) {
        const id = /r:id="([^"]*)"/.exec(ref)![1], rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find(([r]) => r.includes(`Id="${id}"`))![0];
        named[/w:type="([^"]*)"/.exec(ref)![1]] = [...text(`word/${/Target="([^"]*)"/.exec(rel)![1]}`).matchAll(/<w:t\b[^>]*>([^<]*)/g)].map((m) => m[1]).join('');
      }
      const first = /<w:titlePg\/>/.test(sect);
      return [named.default || '', first ? named.first || '' : null, evens ? named.even || '' : null];
    });
  };
  const heldIn = (sets: HfSet[]) => sets.map((s) => [zoneOf(s.header), s.differentFirstPage ? zoneOf(s.headerFirst) : null, s.differentOddEven ? zoneOf(s.headerEven) : null]);
  const zoneOf = (d: N) => d?.content?.[0]?.content?.map((n: N) => n.text ?? '').join('') ?? '';
  const file = (sections: string[]) => {
    const files: Record<string, string> = {}, rels: string[] = [];
    const sects = sections.map((s, i) => `<w:sectPr>${(['d', 'f', 'e'] as const).filter((k) => s.includes(k)).map((k) => {
      const id = `${k}${i + 1}`;
      files[`word/${id}.xml`] = `<w:hdr xmlns:w="${W_NS}"><w:p><w:r><w:t>${id}</w:t></w:r></w:p></w:hdr>`;
      rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="${id}.xml"/>`);
      return `<w:headerReference w:type="${KINDS[k]}" r:id="${id}"/>`;
    }).join('')}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1134" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>${s.includes('T') ? '<w:titlePg/>' : ''}</w:sectPr>`);
    files['word/_rels/document.xml.rels'] = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;
    return docxOf(sects.map((x, i) => `<w:p>${i < sects.length - 1 ? `<w:pPr>${x}</w:pPr>` : ''}<w:r><w:t>Body ${i + 1}</w:t></w:r></w:p>${i < sects.length - 1 ? '' : x}`).join(''),
      { files, ...(sections.some((s) => s.includes('e')) ? { settings: '<w:evenAndOddHeaders/>' } : {}) });
  };
  it.each([
    ['T d f', 'd', 'T'], ['T d f', '', 'T'], ['T d f', 'T d', 'T'], ['T d f', 'f', 'T'], ['d f', 'd', 'T'], ['d f', '', 'T', ''],
    ['T d', 'd', 'T d'], ['T d f', '', '', 'T'], ['d e', 'd', 'T'], ['T d f e', '', 'T e'],
  ])('%s | %s | %s', async (...sections) => {
    const given = file(sections), expected = shownIn(given), doc = importDocx(given);
    const sets = linkZones(doc.hfSections);
    expect(heldIn(sets)).toEqual(expected);
    const zones = { ...hfOf(sets[0]), sections: sets, pageCount: 4 };
    expect(shownIn(await buildDocx(doc.content, MARGINS, 'portrait', zones))).toEqual(expected);
    expect(heldIn(linkZones(importOdt(await buildOdt(doc.content, MARGINS, 'portrait', zones)).hfSections))).toEqual(expected);
  });
  // The same rule on saving: a zone the editor shows blank, or one its own switch hides.
  it.each<[string, Partial<HfSet>[]]>([
    ['a blank first page past a section without one', [{ differentFirstPage: true, headerFirst: zone(p(t('F'))) }, {}, { differentFirstPage: true }]],
    ['a first page switched off', [{ differentFirstPage: true, headerFirst: zone(p(t('F'))) }, { headerFirst: zone(p(t('F'))) }, {}]],
    ['even pages switched off', [{ differentOddEven: true, headerEven: zone(p(t('E'))) }, { headerEven: zone(p(t('E'))) }]],
  ])('saves %s', async (_name, own) => {
    const sets = own.map((s, i): HfSet => ({ ...EMPTY_HF_SET, header: zone(p(t('H'))), ...s, ...(i ? { headerLinked: true } : {}) }));
    const doc = zone(...sets.map((_, i) => ({ type: 'paragraph', attrs: i ? { sectionBreak: true } : {}, content: [t(`Body ${i}`)] })));
    const saved = shownIn(await buildDocx(doc, MARGINS, 'portrait', { ...hfOf(sets[0]), sections: sets, pageCount: 4 }));
    const evens = sets.some((s) => s.differentOddEven);
    expect(saved).toEqual(heldIn(sets).map(([d, f, e]) => [d, f, evens ? e ?? d : null]));
  });
});

describe('a header frame', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (id: string, type: string, target: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/></Relationships>`;
  // 2cm from the page's left edge, 1cm below its top (or the body's), behind the text.
  const source = (vFrom: string, wrap: string, posV = '<wp:posOffset>360000</wp:posOffset>') => importDocx(docxOf('<w:p><w:r><w:t>Body</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId1"/>'
    + '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="567" w:footer="567"/></w:sectPr>', { files: {
    'word/_rels/document.xml.rels': rels('rId1', 'header', 'header1.xml'),
    'word/header1.xml': `<?xml version="1.0"?><w:hdr xmlns:w="${W_NS}" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
      <w:p><w:r><w:drawing><wp:anchor behindDoc="1" allowOverlap="1">
        <wp:positionH relativeFrom="page"><wp:posOffset>720000</wp:posOffset></wp:positionH>
        <wp:positionV relativeFrom="${vFrom}">${posV}</wp:positionV>
        <wp:extent cx="1080000" cy="360000"/>${wrap}
        <a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rIdLogo"/></pic:blipFill></pic:pic></a:graphicData></a:graphic>
      </wp:anchor></w:drawing></w:r><w:r><w:t>Letterhead</w:t></w:r></w:p></w:hdr>`,
    'word/_rels/header1.xml.rels': rels('rIdLogo', 'image', 'media/logo.png'),
    'word/media/logo.png': PNG,
  } }));
  const logo = (zone: N) => zone?.content?.[0]?.content?.find((n: N) => n.type === 'image')?.attrs;
  const margins = { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 };
  const odtOf = (r: N) => buildOdt(r.content, margins, 'portrait', { header: r.header, footer: null, pageCount: 1 });
  // Through ODT and back through DOCX, the frame's attrs at each stop.
  const journey = async (r: N) => {
    const viaOdt = importOdt(await odtOf(r));
    const viaDocx = importDocx(await buildDocx(viaOdt.content as N, margins, 'portrait', { header: viaOdt.header, footer: null, pageCount: 1 }));
    return [logo(viaOdt.header), logo(viaDocx.header)];
  };

  describe('placed against the page', () => {
    const first = source('page', '<wp:wrapNone/>');
    const place = (a: N) => ({ wrap: a?.wrap, x: a?.wrapOffset, y: a?.wrapOffsetY, fromPage: a?.wrapFromPage, inFront: !!a?.inFront });
    const want = { wrap: 'through', x: -0.54, y: 1, fromPage: true, inFront: false };
    it('is read against the text column and the page top', () => {
      expect(place(logo(first.header))).toEqual(want);
    });
    it('keeps its place through ODT and back through DOCX', async () => {
      expect((await journey(first)).map(place)).toEqual([want, want]);
    });
    it('reads an ODT x measured from the page edge against the column', async () => {
      const files = unzipSync(await odtOf(first));
      // The same frame as LibreOffice may write it: x from the page edge.
      const styles = strFromU8(files['styles.xml'])
        .replace(/style:horizontal-rel="paragraph(?:-content)?"/, 'style:horizontal-rel="page"')
        .replace(/svg:x="-0\.54cm"/, 'svg:x="2cm"');
      expect(styles).toMatch(/horizontal-rel="page"[\s\S]*svg:x="2cm"|svg:x="2cm"[\s\S]*horizontal-rel="page"/);
      files['styles.xml'] = strToU8(styles);
      expect(place(logo(importOdt(zipSync(files)).header))).toEqual(want);
    });
  });

  // Measured from the text area's top (DOCX "margin", ODF "page-content"): a frame that
  // reaches into the body and pushes it down there.
  describe('placed against the body', () => {
    const body = source('margin', '<wp:wrapTopAndBottom/>');
    const fromBody = (a: N) => ({ y: a?.wrapOffsetY, fromBody: !!a?.wrapFromBody, fromPage: !!a?.wrapFromPage });
    const want = { y: 1, fromBody: true, fromPage: false };
    it('is read against the body top', () => {
      expect(fromBody(logo(body.header))).toEqual(want);
    });
    it('keeps it through ODT and back through DOCX', async () => {
      expect(strFromU8(unzipSync(await odtOf(body))['styles.xml'])).toMatch(/vertical-rel="page-content"/);
      expect((await journey(body)).map(fromBody)).toEqual([want, want]);
    });
    // Centred on the text area (Word's picture watermark): (24.62cm − 1cm) / 2 below its top.
    const centred = { y: 11.81, fromBody: true, fromPage: false };
    it('reads a frame centred on the body as the y that centres it (DOCX)', () => {
      expect(fromBody(logo(source('margin', '<wp:wrapNone/>', '<wp:align>center</wp:align>').header))).toEqual(centred);
    });
    it('reads a frame centred on the body as the y that centres it (ODT)', async () => {
      const files = unzipSync(await odtOf(body));
      const styles = new DOMParser().parseFromString(strFromU8(files['styles.xml']), 'application/xml');
      for (const gp of Array.from(styles.getElementsByTagName('style:graphic-properties')))
        if (gp.getAttribute('style:vertical-rel') === 'page-content') gp.setAttribute('style:vertical-pos', 'middle');
      files['styles.xml'] = strToU8(new XMLSerializer().serializeToString(styles));
      expect(fromBody(logo(importOdt(zipSync(files)).header))).toEqual(centred);
    });
  });
});

describe('a header box growing with its text', () => {
  const box = (lines: number, attrs = {}) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, wrap: 'right', ...attrs },
    content: Array.from({ length: lines }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Short line' }] })) }] });
  it.each([[1, {}, 15, 40], [8, {}, 120, 190], [1, { height: 60 }, 60, 60]])('goes to DOCX as tall as %i lines, not a default height', async (lines, attrs, least, most) => {
    const hf = { header: { type: 'doc', content: [box(lines, attrs)] }, footer: null, pageCount: 1 } as never;
    const doc = { type: 'doc', content: [{ type: 'paragraph' }] };
    const odt = importOdt(await buildOdt(doc, undefined, 'portrait', hf));
    const files = unzipSync(await buildDocx(odt.content as never, undefined, 'portrait', { header: odt.header, footer: null, pageCount: 1 } as never));
    const header = Object.keys(files).filter((f) => /header\d*\.xml$/.test(f)).map((f) => strFromU8(files[f])).join('');
    const height = Number(/<wp:extent [^>]*cy="(\d+)"/.exec(header)?.[1]) / 9525;
    expect(height).toBeGreaterThanOrEqual(least);
    expect(height).toBeLessThanOrEqual(most);
  });
});

// A watermark lives in a header part, so it belongs to a section and a kind of page.
describe.each([
  ['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx],
] as const)('watermarks stay on their pages through %s', (_name, build, read) => {
  const text = (s: string) => ({ watermark: { text: s, font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50 } });
  const picture = { picture: { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', widthPt: 100, heightPt: 50, scale: 100, washout: true } };
  // The second names a size, the first takes the one it has by itself.
  const A = text('DRAFT'), B = { watermark: { ...text('SECRET').watermark, widthPt: 300, heightPt: 60 } }, none = null;
  const h = zone(p(t('Head')));
  const first = { differentFirstPage: true }, even = { differentOddEven: true };
  // Two sections: what each shows, its header and what tells its pages apart.
  it.each([
    ['only the second', { default: none }, { default: A }, {}, {}],
    ['only the first', { default: A }, { default: none }, {}, {}],
    ['the whole document', { default: A }, { default: A }, { header: h }, { header: h }],
    ['another one each', { default: A }, { default: B }, { header: h }, { header: h }],
    ['a text and a picture', { default: picture }, { default: B }, {}, { header: h }],
    ['not on the title page', { default: A, first: none }, { default: A }, { ...first, header: h }, {}],
    ['only on the title page, no header', { default: none, first: A }, { default: none }, first, {}],
    ['a title page only the linked second has', { default: A }, { default: A }, { header: h }, { ...first, header: h, headerLinked: true }],
    ['left pages of the second', { default: none }, { default: none, even: B }, even, { ...even, header: h, headerLinked: true }],
  ] as [string, N, N, Partial<HfSet>, Partial<HfSet>][])('%s', async (_case, one, two, setOne, setTwo) => {
    const doc: N = zone(p(t('One')), { type: 'paragraph', attrs: { sectionBreak: true, breakBefore: 'page' }, content: [t('Two')] });
    const save = (content: N, decor: PageDecor, sections: HfSet[]) => build(content, MARGINS, 'portrait', hfOf({ ...sections[0], sections }),
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, decor);
    let r = await read(await save(doc, withDocumentMarks(EMPTY_PAGE_DECOR, one), [{ ...EMPTY_HF_SET, ...setOne }, { ...EMPTY_HF_SET, ...setTwo, marks: two }]));
    const shown = () => [0, 1].flatMap((i) => (['default', 'first', 'even'] as const).map((kind) =>
      markOf((i ? r.hfSections![1].marks : null) ?? documentMarks(r.decor), kind, r.hfSections![i])));
    const want = [[one, setOne], [two, setTwo]].flatMap(([m, s]) => (['default', 'first', 'even'] as const).map((kind) => markOf(m as N, kind, s as HfSet)));
    const plain = (marks: N[]) => marks.map((m) => (m?.watermark ? [m.watermark.text, Math.round(m.watermark.widthPt ?? 0), Math.round(m.watermark.heightPt ?? 0)].join(' ') : null) ?? (m?.picture ? 'picture' : null));
    expect(plain(shown())).toEqual(plain(want));
    r = await read(await save(r.content, r.decor, r.hfSections!));
    expect(plain(shown())).toEqual(plain(want));
  });
});

// Both formats hold only the size a picture watermark is drawn at; its scale comes from the
// picture's own size, at the resolution it states.
it.each([
  ['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx],
] as const)('a picture watermark keeps its scale through %s', async (_name, build, read) => {
  const u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const chunk = (type: string, data: number[]) => [...u32(data.length), ...Array.from(type, (c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  const png = (w: number, h: number, perMetre: number) => `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 2, 0, 0, 0]), ...(perMetre ? chunk('pHYs', [...u32(perMetre), ...u32(perMetre), 1]) : []), ...chunk('IDAT', []), ...chunk('IEND', [])))}`;
  const wide = { src: png(160, 80, 0), widthPt: 120, heightPt: 60 }, tall = { src: png(300, 1200, 11811), widthPt: 72, heightPt: 288 };
  const cases = [...[0, 50, 100, 150, 200, 500].flatMap((scale) => [{ ...wide, scale }, { ...tall, scale }]),
    { ...wide, widthPt: 90, heightPt: 30, scale: 100 }]; // no choice of the picture's own size
  for (const head of [null, zone(p(t('Head')))]) for (const pic of cases) {
    const picture = { ...pic, washout: true };
    const bytes = await build(zone(p(t('Body'))), MARGINS, 'portrait', hfOf({ header: head }), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { ...EMPTY_PAGE_DECOR, picture });
    const { src: _, ...want } = picture;
    expect((await read(bytes)).decor.picture).toMatchObject(want);
  }
});

// Word sets the letters larger under `trim`, which its own watermarks do not name.
it('a DOCX watermark is trimmed only where the file says so', async () => {
  for (const trim of [undefined, true] as const) {
    const mark = { watermark: { text: 'DRAFT', font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50, widthPt: 300, heightPt: 60, ...(trim ? { trim } : {}) } };
    const bytes = await buildDocx(zone(p(t('Body'))), MARGINS, 'portrait', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      withDocumentMarks(EMPTY_PAGE_DECOR, { default: mark }));
    const files = unzipSync(bytes), vml = Object.keys(files).filter((f) => /header\d*\.xml$/.test(f)).map((f) => strFromU8(files[f])).join('');
    expect(vml).toContain('string="DRAFT"');
    expect(/\btrim="t"/.test(vml)).toBe(!!trim);
    expect((await importDocx(bytes)).decor.watermark).toEqual(mark.watermark);
  }
});

// Paragraph and list styles come before the page layout, with margins of their own.
it('an ODT watermark spans the text area whatever the styles indent', async () => {
  const indented = { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Item'))] }] };
  const mark = { watermark: { text: 'DRAFT', font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50 } };
  const bytes = await buildOdt(zone({ ...p(t('Body')), attrs: { indent: 2 } }, indented), { ...MARGINS, left: 3.5, right: 2 }, 'portrait', hfOf({ header: zone({ type: 'blockquote', content: [p(t('Head'))] }) } as never),
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, withDocumentMarks(EMPTY_PAGE_DECOR, { default: mark }));
  const styles = strFromU8(unzipSync(bytes)['styles.xml']);
  expect(Number(/PowerPlusWaterMarkObject[^>]*svg:width="([\d.]+)cm"/.exec(styles)?.[1])).toBeCloseTo(15.5, 1);
});

it.each([['header', 0], ['footer', 0], ['header', 1], ['footer', 1]] as const)('ODT: a %s on the first page alone keeps the odd/even switch of section %i + 1', async (kind, at) => {
  const p = (text: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const own = { ...EMPTY_HF_SET, differentFirstPage: true, differentOddEven: true, [`${kind}First`]: { type: 'doc', content: [p('Title')] } };
  const sections = [EMPTY_HF_SET, EMPTY_HF_SET].map((s, i) => (i === at ? own : s));
  const bytes = await buildOdt({ type: 'doc', content: [p('a'), p('b', { sectionBreak: true, breakBefore: 'page' })] }, undefined, 'portrait', { ...sections[0], sections });
  const read = (await importOdt(bytes)).hfSections!;
  expect(read.map((s) => [s.differentFirstPage, s.differentOddEven])).toEqual([0, 1].map((i) => [i === at, i === at]));
  expect(JSON.stringify(read[at][`${kind}First`])).toContain('Title');
});
