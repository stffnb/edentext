// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A chart the editor can edit: its data table and look, kept on the picture's `chart`
// attribute. The picture is drawn from it (import/chart.ts), and each export builds the
// format's own chart object from it (DOCX chart part with caches and a workbook, ODF chart
// object with its local table), so the file holds a real chart.
import { zipSync } from 'fflate';
import { bytesToBase64 } from '../import/imageFormats';
import type { EmbeddedObject, ObjectPart } from './embeddedObject';

export type ChartKind = 'column' | 'bar' | 'line' | 'area' | 'pie';
export type ChartSeries = { name: string; color: string; values: (number | null)[]; /** A slice's or bar's own colour by row, where it has one. */ points?: (string | null)[] };
export type ChartData = {
  kind: ChartKind;
  stacked: boolean;
  title: string;
  legend: boolean;
  categories: string[];
  series: ChartSeries[];
  axis?: ChartAxis;
};
/** What a file fixes on the value axis: its bounds and, where it is logarithmic, the base (`log`),
 *  where the category axis meets it (without: at 1) and whether lines stand between the powers. */
export type ChartAxis = { min?: number; max?: number; log?: number; cross?: number | 'min' | 'max'; minor?: boolean };

export const CHART_KINDS: ChartKind[] = ['column', 'bar', 'line', 'area', 'pie'];
// Office's default accent cycle, which a new series takes its colour from.
export const DEFAULT_ACCENTS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];
export const MAX_ROWS = 200, MAX_SERIES = 50;

/** An axis as a file or storage gives it, without what no axis or no logarithm has. */
export function asChartAxis(v: unknown): ChartAxis | undefined {
  const a = v as ChartAxis | null;
  if (!a || typeof a !== 'object') return undefined;
  const log = typeof a.log === 'number' && a.log >= 2 && a.log <= 1000 ? a.log : undefined;
  const fits = (n: unknown): n is number => typeof n === 'number' && Math.abs(n) <= 1e300 && (!log || n >= 1e-300);
  const min = fits(a.min) ? a.min : undefined, max = fits(a.max) && a.max > (min ?? -Infinity) ? a.max : undefined;
  const cross = log && ((fits(a.cross) && a.cross !== 1) || a.cross === 'min' || a.cross === 'max') ? a.cross : undefined;
  const axis = { min, max, log, cross, minor: (log && a.minor === true) || undefined };
  const stated = Object.entries(axis).filter(([, value]) => value !== undefined);
  return stated.length ? Object.fromEntries(stated) : undefined;
}

/** The axis for a table after an edit: a bound its new values pass is let go, since only the
 *  file could set one. A bound that cut the values before stays. */
export function axisAfterEdit(before: ChartData, after: ChartData): ChartAxis | undefined {
  const reach = (c: ChartData) => (c.stacked ? c.categories.map((_, i) => c.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0))
    : c.series.flatMap((s) => s.values.filter((v) => v != null))).filter((v) => !c.axis?.log || v > 0);
  const { min, max, ...rest } = before.axis ?? {}, was = reach(before), now = reach({ ...after, axis: before.axis });
  const passed = (cuts: (v: number) => boolean) => now.some(cuts) && !was.some(cuts);
  return asChartAxis({ ...rest, ...(min != null && passed((v) => v < min) ? {} : { min }), ...(max != null && passed((v) => v > max) ? {} : { max }) });
}

/** The attribute as stored, or null for anything that is not a chart table. */
export function asChartData(v: unknown): ChartData | null {
  const c = v as ChartData | null;
  if (!c || typeof c !== 'object' || !CHART_KINDS.includes(c.kind)) return null;
  if (!Array.isArray(c.categories) || !Array.isArray(c.series) || !c.series.length) return null;
  if (c.categories.length > MAX_ROWS || c.series.length > MAX_SERIES || !c.categories.every((s) => typeof s === 'string')) return null;
  const okSeries = c.series.every((s) => s && typeof s.name === 'string' && typeof s.color === 'string'
    && (s.points === undefined || (Array.isArray(s.points) && s.points.length <= MAX_ROWS && s.points.every((p) => p === null || /^#[0-9a-f]{6}$/i.test(p))))
    && Array.isArray(s.values) && s.values.length <= MAX_ROWS && s.values.every((v) => v === null || (typeof v === 'number' && Number.isFinite(v))));
  if (!okSeries || typeof c.title !== 'string') return null;
  const { axis: stored, ...rest } = c, axis = asChartAxis(stored);
  return { ...rest, stacked: !!c.stacked, legend: !!c.legend, ...(axis ? { axis } : {}) };
}

/** A typed table value as a number, or null for a gap; `decimal` is the UI language's mark. */
export function chartNumber(text: string, decimal: string): number | null {
  const s = text.replace(/[\s  ']/g, '');
  const m = /^[+-]?[\d.,]*\d/.exec(s);
  if (!m) return null;
  let n = m[0];
  const marks = n.match(/[.,]/g) ?? [];
  // With both marks the last is decimal; one mark repeated groups thousands. A single mark
  // before exactly three digits (1,234 or 1.234, not 0,123) is ambiguous: the UI language's
  // decimal mark reads as decimal, the other as grouping.
  const last = marks.at(-1);
  const single = marks.length === 1 && /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(n);
  const dec = !last || (marks.length > 1 && marks.every((c) => c === last)) ? null
    : single ? (last === decimal ? last : null) : last;
  const cut = dec ? n.lastIndexOf(dec) : -1;
  n = cut < 0 ? n.replace(/[.,]/g, '') : n.slice(0, cut).replace(/[.,]/g, '') + '.' + n.slice(cut + 1);
  const v = parseFloat(n);
  return Number.isFinite(v) ? v : null;
}

/** A small table to start a new chart from. */
export function sampleChart(names: { category: string; series: string }): ChartData {
  const rows = [[4.3, 2.4, 2], [2.5, 4.4, 2], [3.5, 1.8, 3], [4.5, 2.8, 5]];
  return {
    kind: 'column', stacked: false, title: '', legend: true,
    categories: rows.map((_, i) => `${names.category} ${i + 1}`),
    series: [0, 1, 2].map((s) => ({ name: `${names.series} ${s + 1}`, color: DEFAULT_ACCENTS[s], values: rows.map((r) => r[s]) })),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c: string) => (/^#?([0-9a-f]{6})$/i.exec(c)?.[1] ?? '4472C4').toUpperCase();
const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const enc = (s: string) => bytesToBase64(new TextEncoder().encode(s));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// The rows a series' values cover: as many as there are categories, at least one.
const rowCount = (c: ChartData) => Math.max(1, c.categories.length, ...c.series.map((s) => s.values.length));

/** The colour a slice, bar or column is drawn in, null for its series'. */
export const pointColor = (c: Pick<ChartData, 'kind'>, s: ChartSeries, i: number): string | null =>
  (c.kind === 'line' || c.kind === 'area' ? null : s.points?.[i] ?? (c.kind === 'pie' ? DEFAULT_ACCENTS[i % DEFAULT_ACCENTS.length] : null));

// ---- DOCX ------------------------------------------------------------------

const C_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const strCache = (f: string, items: string[]) => `<c:strRef><c:f>${esc(f)}</c:f><c:strCache><c:ptCount val="${items.length}"/>`
  + items.map((s, i) => `<c:pt idx="${i}"><c:v>${esc(s)}</c:v></c:pt>`).join('') + '</c:strCache></c:strRef>';
const numCache = (f: string, items: (number | null)[]) => `<c:numRef><c:f>${esc(f)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${items.length}"/>`
  + items.map((v, i) => (v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('') + '</c:numCache></c:numRef>';
const fill = (c: string, line = false) => `<c:spPr>${line ? `<a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill><a:round/></a:ln>`
  : `<a:solidFill><a:srgbClr val="${hex(c)}"/></a:solidFill>`}</c:spPr>`;
const rich = (s: string) => `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${esc(s)}</a:t></a:r></a:p></c:rich></c:tx>`;

function docxChartXml(c: ChartData): string {
  const n = rowCount(c);
  const cats = Array.from({ length: n }, (_, i) => c.categories[i] ?? '');
  const series = c.kind === 'pie' ? c.series.slice(0, 1) : c.series;
  const ser = series.map((s, si) => {
    const letter = col(si + 1);
    const values = Array.from({ length: n }, (_, i) => s.values[i] ?? null);
    const points = cats.map((_, i) => {
      const own = pointColor(c, s, i), bar = c.kind === 'pie' ? '' : '<c:invertIfNegative val="0"/>';
      return own ? `<c:dPt><c:idx val="${i}"/>${bar}<c:bubble3D val="0"/>${fill(own)}</c:dPt>` : '';
    }).join('');
    return `<c:ser><c:idx val="${si}"/><c:order val="${si}"/><c:tx>${strCache(`Sheet1!$${letter}$1`, [s.name])}</c:tx>`
      + fill(s.color, c.kind === 'line')
      + (c.kind === 'column' || c.kind === 'bar' ? '<c:invertIfNegative val="0"/>' : '')
      + (c.kind === 'line' ? '<c:marker><c:symbol val="none"/></c:marker>' : '') + points
      + `<c:cat>${strCache(`Sheet1!$A$2:$A$${n + 1}`, cats)}</c:cat>`
      + `<c:val>${numCache(`Sheet1!$${letter}$2:$${letter}$${n + 1}`, values)}</c:val>`
      + (c.kind === 'line' ? '<c:smooth val="0"/>' : '') + '</c:ser>';
  }).join('');
  const axIds = '<c:axId val="500000001"/><c:axId val="500000002"/>';
  const grouping = c.kind === 'column' || c.kind === 'bar' ? (c.stacked ? 'stacked' : 'clustered') : (c.stacked ? 'stacked' : 'standard');
  const plot = c.kind === 'pie'
    ? `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>`
    : c.kind === 'line' ? `<c:lineChart><c:grouping val="${grouping}"/><c:varyColors val="0"/>${ser}<c:marker val="1"/>${axIds}</c:lineChart>`
    : c.kind === 'area' ? `<c:areaChart><c:grouping val="${grouping}"/><c:varyColors val="0"/>${ser}${axIds}</c:areaChart>`
    : `<c:barChart><c:barDir val="${c.kind === 'bar' ? 'bar' : 'col'}"/><c:grouping val="${grouping}"/><c:varyColors val="0"/>${ser}`
      + `<c:gapWidth val="150"/>${c.stacked ? '<c:overlap val="100"/>' : ''}${axIds}</c:barChart>`;
  const side = (cat: boolean) => (c.kind === 'bar') === cat ? 'l' : 'b';
  const { min, max, log, cross, minor } = c.axis ?? {}, crosses = typeof cross === 'number' ? `<c:crossesAt val="${cross}"/>` : `<c:crosses val="${cross ?? 'autoZero'}"/>`;
  const scaling = (log ? `<c:logBase val="${log}"/>` : '') + '<c:orientation val="minMax"/>'
    + (max != null ? `<c:max val="${max}"/>` : '') + (min != null ? `<c:min val="${min}"/>` : '');
  // Lines without a colour are near black in LibreOffice.
  const line = (color: string) => `<c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln></c:spPr>`;
  const axes = c.kind === 'pie' ? '' : '<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>'
    + `<c:axPos val="${side(true)}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/>`
    + `<c:tickLblPos val="nextTo"/><c:crossAx val="500000002"/>${crosses}<c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
    + `<c:valAx><c:axId val="500000002"/><c:scaling>${scaling}</c:scaling><c:delete val="0"/>`
    + `<c:axPos val="${side(false)}"/><c:majorGridlines>${line('d9d9d9')}</c:majorGridlines>${minor ? `<c:minorGridlines>${line('f2f2f2')}</c:minorGridlines>` : ''}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/>`
    + `<c:tickLblPos val="nextTo"/><c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="${c.kind === 'area' ? 'midCat' : 'between'}"/></c:valAx>`;
  const title = c.title ? `<c:title>${rich(c.title)}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>';
  const legend = c.legend ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : '';
  return `${XML}<c:chartSpace xmlns:c="${C_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}"><c:roundedCorners val="0"/>`
    + `<c:chart>${title}<c:plotArea><c:layout/>${plot}${axes}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>';
}

// The chart's data as a one-sheet workbook, so "Edit Data" in the other product finds it.
function workbook(c: ChartData): Uint8Array {
  const n = rowCount(c);
  const cell = (ref: string, v: string | number | null) => (v == null || v === '' ? ''
    : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`);
  const rows = [`<row r="1">${c.series.map((s, i) => cell(`${col(i + 1)}1`, s.name)).join('')}</row>`];
  for (let r = 0; r < n; r++) {
    rows.push(`<row r="${r + 2}">${cell(`A${r + 2}`, c.categories[r] ?? '')}${c.series.map((s, i) => cell(`${col(i + 1)}${r + 2}`, s.values[r] ?? null)).join('')}</row>`);
  }
  const t = (s: string) => new TextEncoder().encode(XML + s);
  const SS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return zipSync({
    '[Content_Types].xml': t('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': t(`<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': t(`<workbook xmlns="${SS}" xmlns:r="${R_NS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': t(`<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': t(`<worksheet xmlns="${SS}"><sheetData>${rows.join('')}</sheetData></worksheet>`),
  }, { mtime: WORKBOOK_TIME });
}

// The workbook's bytes are stored in the chart, so one data set always packs alike.
const WORKBOOK_TIME = new Date(2000, 0, 1);

function docxObject(c: ChartData): EmbeddedObject {
  const parts: ObjectPart[] = [
    { path: 'word/charts/chart1.xml', type: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml', data: enc(docxChartXml(c)) },
    { path: 'word/charts/_rels/chart1.xml.rels', type: 'application/vnd.openxmlformats-package.relationships+xml',
      data: enc(`${XML}<Relationships xmlns="${RELS_NS}"><Relationship Id="rId1" Type="${PACKAGE_REL}" Target="../embeddings/Microsoft_Excel_Worksheet.xlsx"/></Relationships>`) },
    { path: 'word/embeddings/Microsoft_Excel_Worksheet.xlsx', type: XLSX_TYPE, data: bytesToBase64(workbook(c)) },
  ];
  return { format: 'docx', kind: 'chart', type: parts[0].type, parts };
}

// ---- ODF -------------------------------------------------------------------

// ODF has no attribute for the base of a logarithmic axis.
export const EDENTEXT_NS = 'urn:edenoffice:names:edentext:1.0';
const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
  + ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'
  + ' xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"'
  + ' xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
  + ` xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0" xmlns:edentext="${EDENTEXT_NS}"`;
const ODF_CLASS: Record<ChartKind, string> = { column: 'bar', bar: 'bar', line: 'line', area: 'area', pie: 'circle' };

function odfContentXml(c: ChartData): string {
  const n = rowCount(c), rowsOf = Array.from({ length: n });
  const series = c.kind === 'pie' ? c.series.slice(0, 1) : c.series;
  const last = n + 1;
  const { min, max, log, cross, minor } = (c.kind !== 'pie' && c.axis) || {};
  const axisStyle = (name: string, props: string) => `<style:style style:name="${name}" style:family="chart"><style:chart-properties chart:display-label="true"${props}/><style:graphic-properties svg:stroke-color="#b3b3b3"/></style:style>`;
  const styles = ['<style:style style:name="chart" style:family="chart"><style:graphic-properties draw:stroke="none" draw:fill-color="#ffffff"/></style:style>',
    ...[['grid', '#d9d9d9'], ['grid-minor', '#f2f2f2']].map(([name, color]) => `<style:style style:name="${name}" style:family="chart"><style:graphic-properties svg:stroke-color="${color}"/></style:style>`),
    axisStyle('axis-x', !log ? '' : ` chart:axis-position="${cross === 'min' ? 'start' : cross === 'max' ? 'end' : cross ?? 1}" chart:tick-mark-position="at-axis"`),
    axisStyle('axis-y', (log ? ' chart:logarithmic="true"' : '') + (min != null ? ` chart:minimum="${min}"` : '') + (max != null ? ` chart:maximum="${max}"` : '')
      + (log && log !== 10 ? ` edentext:log-base="${log}"` : '')),
    '<style:style style:name="wall" style:family="chart"><style:graphic-properties draw:fill="none" draw:stroke="none"/></style:style>',
    `<style:style style:name="plot" style:family="chart"><style:chart-properties chart:vertical="${c.kind === 'bar'}"${c.stacked && c.kind !== 'pie' ? ' chart:stacked="true"' : ''}${c.kind === 'line' ? ' chart:symbol-type="none"' : ''}/></style:style>`,
    ...series.map((s, i) => `<style:style style:name="ser${i}" style:family="chart">${c.kind === 'line' ? '<style:chart-properties chart:symbol-type="none"/>' : ''}`
      + `<style:graphic-properties draw:fill="solid" draw:fill-color="#${hex(s.color).toLowerCase()}" svg:stroke-color="${c.kind === 'pie' ? '#ffffff' : `#${hex(s.color).toLowerCase()}`}"${c.kind === 'line' ? ' svg:stroke-width="0.08cm"' : ''}/></style:style>`),
    ...series.flatMap((s, i) => rowsOf.map((_, p) => {
      const own = pointColor(c, s, p);
      return own ? `<style:style style:name="pt${i}-${p}" style:family="chart"><style:graphic-properties draw:fill="solid" draw:fill-color="${own.toLowerCase()}"/></style:style>` : '';
    })),
  ];
  const ser = series.map((s, i) => `<chart:series chart:style-name="ser${i}" chart:class="chart:${ODF_CLASS[c.kind]}"`
    + ` chart:values-cell-range-address="local-table.$${col(i + 1)}$2:.$${col(i + 1)}$${last}" chart:label-cell-address="local-table.$${col(i + 1)}$1">`
    + (rowsOf.some((_, p) => pointColor(c, s, p)) ? rowsOf.map((_, p) => (pointColor(c, s, p) ? `<chart:data-point chart:style-name="pt${i}-${p}"/>` : '<chart:data-point/>')).join('') : '')
    + '</chart:series>').join('');
  // An axis shows its labels only where its style asks for them.
  const axes = `<chart:axis chart:dimension="x" chart:name="primary-x" chart:style-name="axis-x"><chart:categories table:cell-range-address="local-table.$A$2:.$A$${last}"/></chart:axis>`
    + (c.kind === 'pie' ? '<chart:axis chart:dimension="y" chart:name="primary-y"/>'
      : `<chart:axis chart:dimension="y" chart:name="primary-y" chart:style-name="axis-y"><chart:grid chart:class="major" chart:style-name="grid"/>${minor ? '<chart:grid chart:class="minor" chart:style-name="grid-minor"/>' : ''}</chart:axis>`);
  const cell = (v: string | number | null) => (typeof v === 'number'
    ? `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`
    : v ? `<table:table-cell office:value-type="string"><text:p>${esc(v)}</text:p></table:table-cell>` : '<table:table-cell/>');
  const head = `<table:table-row>${cell(null)}${series.map((s) => cell(s.name)).join('')}</table:table-row>`;
  const body = Array.from({ length: n }, (_, r) => `<table:table-row>${cell(c.categories[r] ?? '')}${series.map((s) => cell(s.values[r] ?? null)).join('')}</table:table-row>`).join('');
  const table = '<table:table table:name="local-table"><table:table-header-columns><table:table-column/></table:table-header-columns>'
    + `<table:table-columns><table:table-column table:number-columns-repeated="${series.length}"/></table:table-columns>`
    + `<table:table-header-rows>${head}</table:table-header-rows><table:table-rows>${body}</table:table-rows></table:table>`;
  return `${XML}<office:document-content ${ODF_NS} office:version="1.3"><office:automatic-styles>${styles.join('')}</office:automatic-styles>`
    + `<office:body><office:chart><chart:chart chart:class="chart:${ODF_CLASS[c.kind]}" chart:style-name="chart">`
    + (c.title ? `<chart:title><text:p>${esc(c.title)}</text:p></chart:title>` : '')
    + (c.legend ? '<chart:legend chart:legend-position="bottom"/>' : '')
    + `<chart:plot-area chart:style-name="plot" table:cell-range-address="local-table.$A$1:.$${col(series.length)}$${last}" chart:data-source-has-labels="both">`
    + `${axes}${ser}<chart:wall chart:style-name="wall"/></chart:plot-area>${table}</chart:chart></office:chart></office:body></office:document-content>`;
}

function odtObject(c: ChartData): EmbeddedObject {
  const type = 'application/vnd.oasis.opendocument.chart';
  return { format: 'odt', kind: 'chart', type, parts: [
    { path: 'content.xml', type: 'text/xml', data: enc(odfContentXml(c)) },
    { path: 'styles.xml', type: 'text/xml', data: enc(`${XML}<office:document-styles ${ODF_NS} office:version="1.3"/>`) },
  ] };
}

/** The chart object a save in `format` writes for a picture's attributes: the one kept from
 *  a file of that format while it is unedited, else one built from the chart's table. */
export function chartObjectFor(attrs: Record<string, unknown> | undefined, format: 'docx' | 'odt', kept: EmbeddedObject | null): EmbeddedObject | null {
  if (kept?.kind === 'ole') return null;
  if (kept?.format === format) return kept;
  const data = asChartData(attrs?.chart);
  return data ? (format === 'docx' ? docxObject(data) : odtObject(data)) : null;
}
