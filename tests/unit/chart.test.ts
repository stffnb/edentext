// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A DrawingML chart part drawn as an SVG picture (import/chart.ts): series values,
// the file's own axis bounds, and the 1..n categories a chart without any gets.
import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { chartDataSvgUrl, chartDataUrl, docxChartData, odfChartData, odfChartDataUrl } from '../../src/lib/import/chart';
import { axisAfterEdit, chartNumber, type ChartData } from '../../src/lib/utils/chartData';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { resolvePart } from '../../src/lib/utils/embeddedObject';
import en from '../../src/lib/i18n/locales/en';
import { docxOf } from '../docxFixture';

const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

const points = (vals: number[]) =>
  `<c:numCache><c:ptCount val="${vals.length}"/>` +
  vals.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('') + '</c:numCache>';

const chartXml = (plot: string, opts: { min?: string; max?: string; cats?: string[] } = {}) =>
  `<c:chartSpace ${C} ${A}><c:chart>` +
  `<c:title><c:tx><c:rich><a:p><a:r><a:t>Phase Std</a:t></a:r></a:p></c:rich></c:tx></c:title>` +
  `<c:plotArea><${plot}><c:ser><c:spPr><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></c:spPr>` +
  (opts.cats ? `<c:cat><c:strCache><c:ptCount val="${opts.cats.length}"/>` +
    opts.cats.map((t, i) => `<c:pt idx="${i}"><c:v>${t}</c:v></c:pt>`).join('') + '</c:strCache></c:cat>' : '') +
  `<c:val><c:numRef>${points([1, 2, 3])}</c:numRef></c:val></c:ser></${plot}>` +
  `<c:catAx><c:title><c:tx><c:rich><a:p><a:r><a:t>interferogram</a:t></a:r></a:p></c:rich></c:tx></c:title></c:catAx>` +
  `<c:valAx><c:scaling><c:orientation val="minMax"/>${opts.max ? `<c:max val="${opts.max}"/>` : ''}${opts.min ? `<c:min val="${opts.min}"/>` : ''}</c:scaling>` +
  `<c:majorGridlines/></c:valAx>` +
  `</c:plotArea></c:chart></c:chartSpace>`;

const svgOf = (xml: string, accents: string[] = []) => {
  const url = chartDataUrl(xml, 400, 300, accents);
  expect(url?.startsWith('data:image/svg+xml')).toBe(true);
  return decodeURIComponent(url!.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
};

describe('a chart part', () => {
  it('draws its bars, title, axis title and the theme accent it names', () => {
    const svg = svgOf(chartXml('c:barChart'), ['#111111', '#22AA33']);
    expect(svg).toContain('Phase Std');
    expect(svg).toContain('interferogram');
    expect(svg).toContain('#22AA33');
    expect((svg.match(/<rect /g) ?? []).length).toBe(4); // one background + three bars
  });

  it('takes the value axis bound from the file, not from the data', () => {
    expect(svgOf(chartXml('c:barChart', { max: '10' }))).toContain('>10<');
    expect(svgOf(chartXml('c:barChart'))).not.toContain('>10<');
  });

  describe('with a logarithmic axis', () => {
    // What stands at which height: a tick's label with its line, a bar's or a point's top.
    const log = (values: number[], scaling = '<c:logBase val="10"/>', o: { cat?: string; plot?: string; grid?: string } = {}) => svgOf(chartXml(o.plot ?? 'c:barChart')
      .replace(/<c:numCache>.*?<\/c:numCache>/, points(values)).replace('<c:scaling>', `<c:scaling>${scaling}`)
      .replace('</c:catAx>', `${o.cat ?? ''}</c:catAx>`).replace('<c:majorGridlines/>', `<c:majorGridlines/>${o.grid ?? ''}`));
    const labels = (svg: string) => [...svg.matchAll(/text-anchor="end">([^<]*)</g)].map((m) => m[1]);
    const bars = (svg: string) => [...svg.matchAll(/<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);

    it('puts the powers of its base at equal distances, bars standing on 1', () => {
      const svg = log([1, 10, 1000]), heights = bars(svg).map(([, h]) => h);
      expect(labels(svg)).toEqual(['1', '10', '100', '1000']);
      expect(heights[0]).toBe(0);
      expect(heights[2]).toBeCloseTo(3 * heights[1], 0);
      expect(labels(log([3, 9], '<c:logBase val="2"/>'))).toEqual(['1', '2', '4', '8', '16']);
      // Below 1 they hang down from it.
      const [low, high] = bars(log([0.01, 100]));
      expect(low[0]).toBeCloseTo(high[0] + high[1], 1);
    });

    it('takes the bounds and the crossing from the file, and draws nothing for zero and less', () => {
      const bounds = '<c:logBase val="10"/><c:max val="10000"/><c:min val="10"/>';
      expect(labels(log([5, 100, 1000], bounds))).toEqual(['10', '100', '1000', '10000']);
      const [up, down] = bars(log([1000, 10], '<c:logBase val="10"/>', { cat: '<c:crossesAt val="100"/>' }));
      expect(up[0] + up[1]).toBeCloseTo(down[0], 1);
      expect(bars(log([0, -5, 10]))).toHaveLength(1);
      expect(/<polyline points="([^"]*)"/.exec(log([10, 0, 100], undefined, { plot: 'c:lineChart' }))![1].split(' ')).toHaveLength(2);
      const lines = (svg: string) => svg.match(/<line /g)!.length;
      expect(lines(log([1, 10], undefined, { grid: '<c:minorGridlines/>' })) - lines(log([1, 10]))).toBe(8);
      expect(log([0, 0])).not.toContain('NaN');
    });
  });

  it('labels no tick above the maximum the file fixes', () => {
    const svg = svgOf(chartXml('c:barChart', { min: '20', max: '150' }));
    expect([...svg.matchAll(/text-anchor="end">([^<]*)</g)].every((m) => Number(m[1]) <= 150)).toBe(true);
  });

  // Above 2^53 adding a step may change nothing, so counting up would never end.
  it('draws an axis whose bounds lie closer than a number can count, or the wrong way round', () => {
    expect(svgOf(chartXml('c:barChart', { min: '1e20', max: '100000000000000020000' })).length).toBeLessThan(10_000);
    expect(svgOf(chartXml('c:barChart', { min: '5', max: '1' }))).not.toMatch(/NaN|Infinity/);
  });

  it('draws within the axis the plot names, whatever the numbers', () => {
    const heights = (svg: string) => [...svg.matchAll(/<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map((m) => +m[1] + +m[2]);
    // A bar over an axis from 1.5 ends on that axis, not below the picture.
    expect(Math.max(...heights(svgOf(chartXml('c:barChart', { min: '1.5' }))))).toBeLessThan(300);
    const scaling = (id: number, max: number) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:max val="${max}"/></c:scaling></c:valAx>`;
    const axes = (own: string) => chartXml('c:scatterChart').replace('</c:scatterChart>', `${own}</c:scatterChart>`)
      .replace(/<c:valAx>.*<\/c:valAx>/, scaling(7, 900) + scaling(8, 10));
    expect(svgOf(axes('<c:axId val="7"/><c:axId val="8"/>'))).toContain('>10<');
    expect(svgOf(axes('<c:axId val="7"/><c:axId val="8"/>'))).not.toContain('>900<');
    for (const [min, max] of [['0', '1e-323'], ['-1.7e308', '1.7e308'], ['1e308', '1e309']]) {
      expect(svgOf(chartXml('c:barChart', { min, max }))).not.toMatch(/NaN|Infinity/);
    }
    const stacked = chartXml('c:barChart').replace('<c:ser>', '<c:grouping val="stacked"/><c:ser>').replace(/<c:ser>.*<\/c:ser>/, (ser) => (ser + ser).replaceAll('<c:v>3<', '<c:v>1.7e308<'));
    expect(svgOf(stacked)).not.toMatch(/NaN|Infinity/);
  });

  it('draws more points than a call takes arguments, and a stray index as the few there are', () => {
    const many = chartXml('c:lineChart').replace(/<c:ser>.*<\/c:ser>/, (ser) => (ser.replace(/<c:numCache>.*<\/c:numCache>/, points(Array.from({ length: 70_000 }, (_, i) => i)))).repeat(2));
    expect(svgOf(many)).toContain('<polyline');
    const stray = chartXml('c:barChart', { cats: ['a', 'b', 'c'] }).replace('<c:ser>', '<c:barDir val="bar"/><c:ser>').replaceAll('<c:ptCount val="3"/>', '<c:ptCount val="100000"/>');
    expect(svgOf(stray).length).toBeLessThan(10_000);
  });

  it('numbers the categories 1..n when the file names none, and keeps the ones it does', () => {
    const plain = svgOf(chartXml('c:barChart'));
    expect(plain).toContain('>1<');
    expect(plain).toContain('>3<');
    expect(svgOf(chartXml('c:barChart', { cats: ['Mo', 'Di', 'Mi'] }))).toContain('>Di<');
  });

  it('draws a line and a pie chart, and declines a plot it cannot draw', () => {
    expect(svgOf(chartXml('c:lineChart'))).toContain('<polyline');
    expect(svgOf(chartXml('c:pieChart'))).toContain('<path');
    expect(chartDataUrl(chartXml('c:surfaceChart'), 400, 300, [])).toBeNull();
    expect(chartDataUrl('not xml at all', 400, 300, [])).toBeNull();
  });
});


// ---- ODF charts: <chart:chart> plus the local table that holds its numbers ----

const NSDECL = 'xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0"'
  + ' xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'
  + ' xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
  + ' xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
  + ' xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
  + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

const row = (cells: string[]) => `<table:table-row>${cells.map((c) => c).join('')}</table:table-row>`;
const strCell = (s: string) => `<table:table-cell office:value-type="string"><text:p>${s}</text:p></table:table-cell>`;
const numCell = (v: number) => `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;

const odfChart = (cls: string) =>
  `<office:document-content ${NSDECL}><office:automatic-styles>` +
  `<style:style style:name="ch6" style:family="chart"><style:chart-properties chart:maximum="4"/></style:style>` +
  `<style:style style:name="ch9" style:family="chart"><style:graphic-properties draw:fill-color="#22AA33"/></style:style>` +
  `</office:automatic-styles><office:body><office:chart>` +
  `<chart:chart chart:class="${cls}"><chart:title><text:p>Phase Std</text:p></chart:title>` +
  `<chart:plot-area>` +
  `<chart:axis chart:dimension="x"><chart:title><text:p>interferogram</text:p></chart:title>` +
  `<chart:categories table:cell-range-address="local-table.$A$2:.$A$4"/></chart:axis>` +
  `<chart:axis chart:dimension="y" chart:style-name="ch6"><chart:grid chart:class="major"/></chart:axis>` +
  `<chart:series chart:style-name="ch9" chart:values-cell-range-address="local-table.$B$2:.$B$4"` +
  ` chart:label-cell-address="local-table.$B$1"/>` +
  `</chart:plot-area>` +
  `<table:table table:name="local-table">` +
  row([strCell(''), strCell('Series1')]) +
  row([strCell('Mo'), numCell(1)]) + row([strCell('Di'), numCell(2)]) + row([strCell('Mi'), numCell(3)]) +
  `</table:table></chart:chart></office:chart></office:body></office:document-content>`;

const odfSvg = (cls: string) => {
  const doc = new DOMParser().parseFromString(odfChart(cls), 'application/xml');
  const url = odfChartDataUrl(doc, 400, 300);
  expect(url?.startsWith('data:image/svg+xml')).toBe(true);
  return decodeURIComponent(url!.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
};

describe('an ODF chart object', () => {
  // LibreOffice writes position 0, which no logarithm has, and draws the bars from the low end.
  it('stands the bars of a logarithmic axis on its low end unless it states a crossing', () => {
    const chart = (x: string) => odfChartData(new DOMParser().parseFromString(odfChart('chart:bar')
      .replace('chart:maximum="4"', 'chart:logarithmic="true"').replace('<style:style ', `<style:style style:name="x" style:family="chart"><style:chart-properties ${x}/></style:style><style:style `)
      .replace('chart:dimension="x"', 'chart:dimension="x" chart:style-name="x"'), 'application/xml'))?.axis;
    expect(chart('chart:axis-position="0"')).toEqual({ log: 10, cross: 'min' });
    expect(chart('chart:axis-position="1"')).toEqual({ log: 10 });
    expect(chart('chart:axis-position="end"')).toEqual({ log: 10, cross: 'max' });
  });

  it('draws its series from the local table, in the file’s own colour', () => {
    const svg = odfSvg('chart:bar');
    expect(svg).toContain('Phase Std');
    expect(svg).toContain('interferogram');
    expect(svg).toContain('#22AA33');
    expect(svg).toContain('>Di<');
    expect((svg.match(/<rect /g) ?? []).length).toBe(4); // one background + three bars
  });

  it('takes the value axis bound from the axis style, and declines an unknown class', () => {
    expect(odfSvg('chart:bar')).toContain('>4<');
    const doc = new DOMParser().parseFromString(odfChart('chart:surface'), 'application/xml');
    expect(odfChartDataUrl(doc, 400, 300)).toBeNull();
  });
});

// A chart is drawn as a picture and its parts ride the node: a save in its own format
// writes them back unchanged, the other format gets the picture and the app says so.
describe('a chart in an imported document', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const workbook = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 250]);
  const docx = (plot: string) => docxOf(
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="3810000" cy="2286000"/>'
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">'
    + '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdC"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',
    { files: {
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>'
        + '<Override PartName="/word/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>',
      'word/_rels/document.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rIdC" Type="${REL}/chart" Target="charts/chart1.xml"/></Relationships>`,
      'word/charts/chart1.xml': chartXml(plot),
      'word/charts/_rels/chart1.xml.rels': `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/package" Target="../embeddings/Microsoft_Excel_Worksheet.xlsx"/></Relationships>`,
      'word/embeddings/Microsoft_Excel_Worksheet.xlsx': workbook,
    } });
  const objectStyles = '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"/>';
  const odt = (cls: string) => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'META-INF/manifest.xml': strToU8('<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">'
      + '<manifest:file-entry manifest:full-path="Object 1/" manifest:media-type="application/vnd.oasis.opendocument.chart"/></manifest:manifest>'),
    'Object 1/content.xml': strToU8(odfChart(cls)),
    'Object 1/styles.xml': strToU8(objectStyles),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NSDECL} xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"`
      + ' xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text><text:p><draw:frame text:anchor-type="as-char" svg:width="10cm" svg:height="6cm">'
      + '<draw:object xlink:href="./Object 1"/></draw:frame></text:p></office:text></office:body></office:document-content>'),
  });
  const warns = (res: { warnings: Iterable<string> }) => [...res.warnings].filter((w) => /chart/i.test(w));
  const images = (doc: unknown): any[] => {
    const out: any[] = [];
    const walk = (n: any) => { if (n?.type === 'image') out.push(n); n?.content?.forEach(walk); };
    walk(doc);
    return out;
  };
  const text = (b?: Uint8Array) => (b ? strFromU8(b) : '');

  it.each([
    ['DOCX', () => importDocx(docx('c:barChart')), 'docx'],
    ['ODT', () => importOdt(odt('chart:bar')), 'odt'],
  ])('%s: drawn as a picture that keeps the chart, without a warning', (_f, read, format) => {
    const res = read();
    const [img] = images(res.content);
    expect(img.attrs.src).toMatch(/^data:image\/svg\+xml/);
    expect(img.attrs.object.format).toBe(format);
    expect(warns(res)).toEqual([]);
  });

  it('DOCX: series and points show the theme colours they name, lighter and darker, and a line its stroke', () => {
    const clr = (slot: string, mods = '') => `<a:solidFill><a:schemeClr val="${slot}">${mods}</a:schemeClr></a:solidFill>`;
    const theme = '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="T"><a:dk2><a:srgbClr val="44546A"/></a:dk2>'
      + '<a:accent1><a:srgbClr val="156082"/></a:accent1><a:accent2><a:srgbClr val="C55A11"/></a:accent2></a:clrScheme></a:themeElements></a:theme>';
    const colors = (plot: string, own: string, point = '') => {
      const files = unzipSync(docx(plot));
      const xml = text(files['word/charts/chart1.xml']).replace(/<c:spPr>.*?<\/c:spPr>/, `${own && `<c:spPr>${own}</c:spPr>`}${point && `<c:dPt><c:idx val="1"/><c:spPr>${point}</c:spPr></c:dPt>`}`);
      const [img] = images(importDocx(zipSync({ ...files, 'word/theme/theme1.xml': strToU8(theme), 'word/charts/chart1.xml': strToU8(xml) })).content);
      return [img.attrs.chart?.series[0].color, ...new Set(decodeURIComponent(img.attrs.src).match(/(?:fill|stroke)="#(?!595959)[0-9A-F]{6}"/g)?.map((c) => c.slice(-8, -1)))];
    };
    const lighter = (mod: number) => `<a:lumMod val="${mod}000"/><a:lumOff val="${100 - mod}000"/>`;
    expect(colors('c:barChart', clr('accent2', lighter(60)), clr('tx2'))).toEqual(['#F1985C', '#F1985C', '#44546A']);
    expect(colors('c:barChart', clr('accent1', lighter(20)))).toEqual(['#C1E5F5', '#C1E5F5']);
    expect(colors('c:lineChart', `<a:ln>${clr('accent2', '<a:lumMod val="75000"/>')}</a:ln>`)).toEqual(['#94440D', '#94440D']);
    expect(colors('c:pieChart', '', clr('accent1', lighter(20)))).toEqual(['#156082', '#156082', '#C1E5F5']);
  });

  it('DOCX: one it cannot draw is a placeholder, under the placeholder warning only, and still kept', () => {
    const res = importDocx(docx('c:surfaceChart'));
    expect(warns(res)).toEqual([en.importWarn.chartsReplaced]);
    expect(images(res.content)[0].attrs.object.format).toBe('docx');
  });

  it('DOCX: a save writes the chart part and its workbook back, and they read back as the chart', async () => {
    const doc = importDocx(docx('c:barChart')).content;
    const files = unzipSync(await buildDocx(doc as never));
    const rels = text(files['word/_rels/document.xml.rels']);
    const target = /Type="[^"]*\/chart" Target="([^"]+)"/.exec(rels)?.[1];
    expect(target).toBeTruthy();
    const part = `word/${target}`;
    expect(text(files[part])).toBe(chartXml('c:barChart'));
    expect(text(files['[Content_Types].xml'])).toContain(`PartName="/${part}"`);
    const chartRels = text(files[part.replace(/([^/]+)$/, '_rels/$1.rels')]);
    const xlsx = /Target="([^"]+)"/.exec(chartRels)![1];
    expect(files[resolvePart(part.replace(/[^/]+$/, ''), xlsx)]).toEqual(workbook);
    expect(text(files['word/document.xml'])).toMatch(/<c:chart [^>]*r:id="/);
    const again = images(importDocx(await buildDocx(doc as never)).content)[0];
    expect(again.attrs.object.parts.find((p: any) => p.path.endsWith('.xlsx'))).toBeTruthy();
    expect(formatLosses(doc as never, 'docx')).toEqual([]);
  });

  it('ODT: a save writes the object directory back beside its replacement picture', async () => {
    const doc = importOdt(odt('chart:bar')).content;
    const files = unzipSync(await buildOdt(doc as never));
    const content = text(files['content.xml']);
    const dir = /<draw:object xlink:href="\.\/([^"]+)"/.exec(content)?.[1];
    expect(dir).toBeTruthy();
    expect(content).toMatch(/<draw:object [^>]*\/><draw:image /);
    expect(text(files[`${dir}/content.xml`])).toBe(odfChart('chart:bar'));
    expect(text(files[`${dir}/styles.xml`])).toBe(objectStyles);
    expect(text(files['META-INF/manifest.xml'])).toContain(`manifest:full-path="${dir}/" manifest:media-type="application/vnd.oasis.opendocument.chart"`);
    const res = importOdt(await buildOdt(doc as never));
    expect(images(res.content)[0].attrs.object.format).toBe('odt');
    expect(warns(res)).toEqual([]);
    expect(formatLosses(doc as never, 'odt')).toEqual([]);
  });

  it.each([
    ['DOCX → ODT', () => importDocx(docx('c:scatterChart')).content, 'odt'],
    ['ODT → DOCX', () => importOdt(odt('chart:scatter')).content, 'docx'],
  ])('%s: one without a table the dialog knows gets the picture there, and the save says so', async (_f, read, format) => {
    const doc = read();
    expect(formatLosses(doc as never, format)).toEqual(['charts']);
    const files = unzipSync(format === 'odt' ? await buildOdt(doc as never) : await buildDocx(doc as never));
    expect(Object.keys(files).some((p) => /^Object \d|charts\//.test(p))).toBe(false);
    // DOCX draws the SVG picture to PNG, which needs a canvas the tests have not.
    if (format === 'odt') expect(Object.keys(files).some((p) => p.startsWith('Pictures/'))).toBe(true);
  });

  // A chart with its table on the node (utils/chartData.ts): each format writes a chart of its
  // own from it, and reading that back gives the table again, whatever format it came from.
  describe('an editable chart', () => {
    const table = (kind: ChartData['kind'], stacked = false): ChartData => ({
      kind, stacked, title: kind === 'pie' ? '' : 'Sales & costs', legend: kind !== 'line',
      categories: ['North', 'South', '', 'West'],
      series: [
        { name: 'Q1', color: '#4472C4', values: [4.3, 2.5, 3.5, 4.5] },
        { name: 'Q2 <net>', color: '#ED7D31', values: [2.4, null, 1.8, -2.8] },
      ],
    });
    const docOf = (chart: ChartData) => ({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'image', attrs: { src: chartDataSvgUrl(chart, 400, 240), width: 400, height: 240, chart } },
    ] }] });
    const imageOf = (doc: unknown): any => images(doc)[0];
    const expected = (c: ChartData) => (c.kind === 'pie' ? { ...c, series: c.series.slice(0, 1) } : c);

    it.each([{ log: 10 }, { log: 2, min: 0.5, max: 64, cross: 'min' }, { log: 10, max: 1e6, cross: 100, minor: true }, { log: 10, cross: 'max' },
      { min: -10, max: 0 }, { min: 0 }, { max: 12.5 }] as const)('keeps what the file fixes on the value axis: %j', async (axis) => {
      const chart: ChartData = { ...table('column'), axis };
      for (const again of [importDocx(await buildDocx(docOf(chart) as never)), importOdt(await buildOdt(docOf(chart) as never))]) {
        const { attrs } = imageOf(again.content);
        expect(attrs.chart).toEqual(chart);
        expect(decodeURIComponent(attrs.src).toLowerCase()).toBe(decodeURIComponent(chartDataSvgUrl(chart, attrs.width, attrs.height)).toLowerCase());
      }
    });

    it('names in both formats the colours its gridlines are drawn in', async () => {
      const chart: ChartData = { ...table('column'), axis: { log: 10, minor: true } };
      const drawn = [...new Set([...decodeURIComponent(chartDataSvgUrl(chart, 400, 300)).matchAll(/<line[^>]*stroke="#(\w+)"/g)].map((m) => m[1].toLowerCase()))];
      for (const bytes of [await buildDocx(docOf(chart) as never), await buildOdt(docOf(chart) as never)]) {
        const files = unzipSync(bytes), xml = Object.keys(files).filter((n) => /charts\/chart|^Object 1\/content/.test(n)).map((n) => strFromU8(files[n])).join('').toLowerCase();
        expect(['d9d9d9', 'f2f2f2'].filter((c) => drawn.includes(c) && xml.includes(c))).toHaveLength(2);
      }
    });

    it('lets go a bound of the axis that an edit passes, not one that cut the chart before', () => {
      const before: ChartData = { ...table('column'), axis: { min: 0, max: 5 } };
      const edited = (value: number, was = before) => axisAfterEdit(was, { ...was, series: [{ ...was.series[0], values: [value, 1, 1, 1] }, was.series[1]] });
      expect(edited(4)).toEqual({ min: 0, max: 5 }); // -2.8 lay below the minimum already
      expect(edited(9)).toEqual({ min: 0 });
      expect(edited(9, { ...before, axis: { log: 10, max: 5 } })).toEqual({ log: 10 });
    });

    it.each([
      ['column', false], ['column', true], ['bar', false], ['bar', true], ['line', false], ['area', true], ['pie', false],
    ] as const)('%s (stacked %s) comes back from DOCX and ODT as the same table', async (kind, stacked) => {
      const chart = table(kind, stacked);
      const fromDocx = imageOf(importDocx(await buildDocx(docOf(chart) as never)).content);
      expect(fromDocx.attrs.chart).toEqual(expected(chart));
      expect(fromDocx.attrs.object.format).toBe('docx');
      const fromOdt = imageOf(importOdt(await buildOdt(docOf(chart) as never)).content);
      expect(fromOdt.attrs.chart).toEqual(expected(chart));
      expect(fromOdt.attrs.object.format).toBe('odt');
      expect(formatLosses(docOf(chart) as never, 'docx')).toEqual([]);
      expect(formatLosses(docOf(chart) as never, 'odt')).toEqual([]);
    });

    it.each(['pie', 'column', 'bar'] as const)('%s: a slice or bar keeps the colour of its own', async (kind) => {
      const chart = table(kind);
      chart.series[0].points = chart.categories.map((_, i) => (i === 1 ? '#112233' : null));
      for (const back of [importDocx(await buildDocx(docOf(chart) as never)), importOdt(await buildOdt(docOf(chart) as never))]) {
        const got = imageOf(back.content).attrs.chart;
        expect(got.series[0].points).toEqual(chart.series[0].points);
        expect(decodeURIComponent(chartDataSvgUrl(got, 400, 240))).toContain('#112233');
      }
    });

    it('DOCX carries number and string caches and a workbook holding the table', async () => {
      const files = unzipSync(await buildDocx(docOf(table('column')) as never));
      const part = Object.keys(files).find((p) => /^word\/charts\/[^/]+\.xml$/.test(p))!;
      const xml = text(files[part]);
      expect(xml).toContain('<c:strCache>');
      expect(xml).toContain('<c:numCache>');
      const xlsx = Object.keys(files).find((p) => p.endsWith('.xlsx'))!;
      expect(text(files['[Content_Types].xml'])).toContain(`PartName="/${xlsx}"`);
      const sheet = text(unzipSync(files[xlsx])['xl/worksheets/sheet1.xml']);
      expect(sheet).toContain('North');
      expect(sheet).toContain('<v>-2.8</v>');
    });

    it('an imported chart whose data can be read is editable, and goes to the other format as a chart', async () => {
      const fromDocx = importDocx(docx('c:barChart')).content;
      expect(imageOf(fromDocx).attrs.chart).toMatchObject({ kind: 'column', title: 'Phase Std', series: [{ values: [1, 2, 3] }] });
      expect(formatLosses(fromDocx as never, 'odt')).toEqual([]);
      const odtBack = imageOf(importOdt(await buildOdt(fromDocx as never)).content);
      expect(odtBack.attrs.object.format).toBe('odt');
      expect(odtBack.attrs.chart.series[0].values).toEqual([1, 2, 3]);

      const fromOdt = importOdt(odt('chart:line')).content;
      expect(imageOf(fromOdt).attrs.chart).toMatchObject({ kind: 'line', categories: ['Mo', 'Di', 'Mi'], series: [{ name: 'Series1', color: '#22AA33' }] });
      const docxBack = imageOf(importDocx(await buildDocx(fromOdt as never)).content);
      expect(docxBack.attrs.object.format).toBe('docx');
      expect(docxBack.attrs.chart.categories).toEqual(['Mo', 'Di', 'Mi']);
    });

    // The dialog's typed values: the last of two marks is decimal, a repeated one groups,
    // a lone one before three digits follows the UI language.
    it.each([
      ['1,234.5', '.', 1234.5], ['1.234,5', ',', 1234.5], ['1.234,5', '.', 1234.5], ['1 234,5', '.', 1234.5],
      ['1,5', '.', 1.5], ['1.5', ',', 1.5], ['0,125', '.', 0.125], ['-3.25', ',', -3.25],
      ['1,234', '.', 1234], ['1,234', ',', 1.234], ['1.234', '.', 1.234], ['1.234', ',', 1234],
      ['1,234,567', ',', 1234567], ['1.234.567,8', '.', 1234567.8], ['12%', '.', 12], ['', '.', null], ['n/a', '.', null],
    ] as const)('%s with decimal %s reads as %s', (text, decimal, want) => {
      expect(chartNumber(text, decimal)).toBe(want);
    });

    it('a series name kept in a string cache is read, not numbered', () => {
      const xml = chartXml('c:barChart').replace('<c:ser>', '<c:ser><c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Revenue</c:v></c:pt></c:strCache></c:strRef></c:tx>');
      expect(docxChartData(xml, [])?.series[0].name).toBe('Revenue');
    });
  });
});
