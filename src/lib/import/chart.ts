// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A DrawingML chart part (word/charts/chartN.xml) or an ODF chart object drawn as an SVG
// picture, so a chart occupies its frame with its own data instead of a placeholder. One of
// the kinds the chart dialog knows also gives its table (utils/chartData.ts) to edit.

import { boundedInt, IMPORT_LIMITS, parseImportXml } from './importLimits';
import { asChartAxis, DEFAULT_ACCENTS, EDENTEXT_NS, type ChartAxis, type ChartData } from '../utils/chartData';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';


const AXIS_COLOR = '#a6a6a6';
const TEXT_COLOR = '#595959';
const GRID_COLOR = '#d9d9d9';
const MINOR_COLOR = '#f2f2f2';

type Series = { name: string; color: string; values: (number | null)[]; points?: (string | undefined)[] };
type Chart = {
  kind: 'bar' | 'hbar' | 'line' | 'pie' | 'area' | 'scatter';
  stacked: boolean;
  title: string;
  cats: string[];
  series: Series[];
  legend: boolean;
  grid: boolean;
  catTitle: string;
  valTitle: string;
  // What the file fixes on the value axis, else the data decides.
  axis?: ChartAxis;
  // More than one kind of plot (a column and line combination): drawn, not editable.
  mixed?: boolean;
};

const kids = (el: Element | null, ns: string, name: string): Element[] =>
  el ? Array.from(el.children).filter((c) => c.namespaceURI === ns && c.localName === name) : [];
const kid = (el: Element | null, ns: string, name: string): Element | null => kids(el, ns, name)[0] ?? null;
const val = (el: Element | null, ns: string, name: string): string | null =>
  kid(el, ns, name)?.getAttribute('val') ?? null;

// Every <a:t> under the element, which is how a chart stores any piece of rich text.
function richText(el: Element | null): string {
  if (!el) return '';
  return Array.from(el.getElementsByTagNameNS(A, 't')).map((t) => t.textContent ?? '').join('').trim();
}

// A <c:cat>/<c:val>/<c:xVal> cache: the values the producer last computed, indexed by
// <c:pt idx>. Gaps stay null so a line breaks where the data does.
function cachePoints(holder: Element | null): { text: string[]; nums: (number | null)[] } {
  const text: string[] = [];
  const nums: (number | null)[] = [];
  if (!holder) return { text, nums };
  for (const cache of Array.from(holder.getElementsByTagName('*'))) {
    if (cache.namespaceURI !== C || !/Cache$/.test(cache.localName)) continue;
    const count = boundedInt(val(cache, C, 'ptCount') ?? '0', 0, IMPORT_LIMITS.chartPoints) ?? 0;
    for (let i = 0; i < count; i++) { text[i] = ''; nums[i] = null; }
    for (const pt of kids(cache, C, 'pt')) {
      const idx = boundedInt(pt.getAttribute('idx'), 0, IMPORT_LIMITS.chartPoints);
      const raw = kid(pt, C, 'v')?.textContent ?? '';
      if (idx == null) continue;
      text[idx] = raw;
      const n = parseFloat(raw);
      nums[idx] = Number.isFinite(n) ? n : null;
    }
    break;
  }
  return { text, nums };
}

/** Reads a DrawingML colour holder (a:solidFill) against the document's theme. */
type ColorOf = (holder: Element | null) => string | undefined;

// The colour a series or one of its points states: a line's is its
// stroke or, without one, its markers', any other's its fill.
function statedColor(el: Element, stroke: boolean, accents: string[], colorOf?: ColorOf): string | undefined {
  const spPr = kid(el, C, 'spPr'), own = kid(spPr, A, 'solidFill'), ln = kid(kid(spPr, A, 'ln'), A, 'solidFill');
  const fill = stroke ? ln ?? own ?? kid(kid(kid(el, C, 'marker'), C, 'spPr'), A, 'solidFill') : own;
  const known = colorOf?.(fill);
  if (known) return known;
  const srgb = kid(fill, A, 'srgbClr')?.getAttribute('val');
  if (srgb) return `#${srgb}`;
  const m = /^accent([1-6])$/.exec(kid(fill, A, 'schemeClr')?.getAttribute('val') ?? '');
  return m ? accents[+m[1] - 1] ?? DEFAULT_ACCENTS[+m[1] - 1] : undefined;
}

// A series without a colour of its own takes the theme accent of its place.
const accentAt = (index: number, accents: string[]): string => accents[index % accents.length] ?? DEFAULT_ACCENTS[index % DEFAULT_ACCENTS.length];

const PLOTS: Record<string, Chart['kind']> = {
  barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line',
  pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'pie',
  areaChart: 'area', area3DChart: 'area', scatterChart: 'scatter',
};

function parseChart(doc: Document, accents: string[], colorOf?: ColorOf): Chart | null {
  const space = doc.documentElement;
  if (!space || space.localName !== 'chartSpace') return null;
  const chart = kid(space, C, 'chart');
  const plotArea = kid(chart, C, 'plotArea');
  const plot = Array.from(plotArea?.children ?? []).find((c) => c.namespaceURI === C && PLOTS[c.localName]);
  if (!plot) return null;

  const series: Series[] = [];
  let cats: string[] = [];
  const kind = PLOTS[plot.localName], stroke = kind === 'line' || kind === 'scatter';
  kids(plot, C, 'ser').forEach((ser, i) => {
    const { nums } = cachePoints(kid(ser, C, 'val') ?? kid(ser, C, 'yVal'));
    const cat = cachePoints(kid(ser, C, 'cat') ?? kid(ser, C, 'xVal'));
    if (cat.text.length > cats.length) cats = cat.text;
    const tx = kid(ser, C, 'tx');
    const name = richText(tx) || cachePoints(tx).text.find(Boolean) || (kid(tx, C, 'v')?.textContent ?? '').trim();
    const points: (string | undefined)[] = kind === 'pie' ? nums.map((_, n) => accentAt(n, accents)) : [];
    for (const pt of kids(ser, C, 'dPt')) {
      const n = boundedInt(val(pt, C, 'idx'), 0, IMPORT_LIMITS.chartPoints), color = statedColor(pt, false, accents, colorOf);
      if (n != null && color) points[n] = color;
    }
    series.push({ name: name || `Series ${i + 1}`, color: statedColor(ser, stroke, accents, colorOf) ?? accentAt(i, accents), values: nums, points });
  });
  if (!series.length) return null;

  const axes = ['catAx', 'valAx', 'dateAx'].flatMap((n) => kids(plotArea, C, n));
  const axisTitle = (i: number) => richText(kid(axes[i] ?? null, C, 'title'));
  // The value axis the plot names: a scatter chart's second (its first is the x axis), and
  // never the secondary axis of another plot beside it.
  const own = kids(plot, C, 'axId').map((a) => a.getAttribute('val'));
  const valAxes = kids(plotArea, C, 'valAx');
  const valAx = valAxes.filter((ax) => own.includes(val(ax, C, 'axId'))).sort((a, b) => own.indexOf(val(a, C, 'axId')) - own.indexOf(val(b, C, 'axId'))).pop() ?? valAxes[0] ?? null;
  const bound = (name: string) => {
    const v = parseFloat(val(kid(valAx, C, 'scaling'), C, name) ?? '');
    return Number.isFinite(v) ? v : null;
  };
  // Where the category axis meets the value axis is said on the category axis.
  const catAx = axes.find((ax) => ax !== valAx && val(ax, C, 'crossAx') === val(valAx, C, 'axId')) ?? null;
  const crossing = val(catAx, C, 'crosses');
  const axis = asChartAxis({ log: parseFloat(val(kid(valAx, C, 'scaling'), C, 'logBase') ?? ''), min: bound('min'), max: bound('max'),
    cross: crossing === 'min' || crossing === 'max' ? crossing : parseFloat(val(catAx, C, 'crossesAt') ?? ''), minor: !!kid(valAx, C, 'minorGridlines') });
  return {
    ...(axis && kind !== 'pie' ? { axis } : {}),
    kind: kind === 'bar' && val(plot, C, 'barDir') === 'bar' ? 'hbar' : kind,
    stacked: (val(plot, C, 'grouping') ?? '').startsWith('stacked'),
    title: val(chart, C, 'autoTitleDeleted') === '1' ? '' : richText(kid(chart, C, 'title')),
    cats,
    series,
    legend: !!kid(chart, C, 'legend'),
    grid: axes.some((ax) => !!kid(ax, C, 'majorGridlines')),
    catTitle: axisTitle(0),
    valTitle: axisTitle(1),
    mixed: Array.from(plotArea?.children ?? []).filter((c) => c.namespaceURI === C && PLOTS[c.localName]).length > 1,
  };
}

// ---- drawing ---------------------------------------------------------------

const esc = (s: string) => s.replace(/[<>&]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;'));

const text = (x: number, y: number, s: string, size: number, anchor = 'middle', rotate = 0) =>
  `<text x="${r(x)}" y="${r(y)}" font-family="sans-serif" font-size="${r(size)}" fill="${TEXT_COLOR}"` +
  ` text-anchor="${anchor}"${rotate ? ` transform="rotate(${rotate} ${r(x)} ${r(y)})"` : ''}>${esc(s)}</text>`;

// A place in the picture; what a number too large to count with led to stays a number.
const r = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);

// Not spread into Math.min: a chart can hold more points than a call takes arguments.
const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), 0);
const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 0);
const MAX_VALUE = 1e300;

// A tick step of 1, 2 or 5 × a power of ten — the series a spreadsheet picks — and the
// axis bounds it rounds the data to. A zero baseline is kept whenever the data allows.
function scale(lo: number, hi: number, want: number, fixLo = false, fixHi = false):
  { min: number; max: number; step: number } {
  [lo, hi] = [lo, hi].map((v) => Math.max(-MAX_VALUE, Math.min(MAX_VALUE, v)));
  if (!fixLo && lo > 0) lo = 0;
  if (!fixHi && hi < 0) hi = 0;
  if (!(hi - lo > 1 / MAX_VALUE)) hi = lo + Math.max(1, Math.abs(lo) * 1e-6);
  const raw = (hi - lo) / Math.max(1, want);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  return {
    min: fixLo ? lo : Math.floor(lo / step) * step,
    max: fixHi ? hi : Math.ceil(hi / step) * step,
    step,
  };
}

// Ticks come out of repeated addition, so 0.1 steps would print 0.30000000000000004.
const tickLabel = (v: number, step: number) => {
  const decimals = Math.max(0, Math.min(6, -Math.floor(Math.log10(step))));
  return v.toFixed(decimals).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m));
};

type ValueAxis = { ticks: number[]; minor: number[]; label: (v: number) => string; share: (v: number) => number };

function linearAxis({ min: lo, max: hi }: ChartAxis, values: number[], want: number): ValueAxis {
  const { min, max, step } = scale(lo ?? least(values), hi ?? most(values), want, lo != null, hi != null);
  return {
    ticks: Array.from({ length: Math.floor((max - min) / step + 1e-6) + 1 }, (_, i) => min + i * step), minor: [],
    label: (v) => tickLabel(v, step),
    // Drawn within the axis: a bar starts at its low end where that is above zero.
    share: (v) => Math.max(0, Math.min(1, (v - min) / (max - min))),
  };
}

// Whole powers of the base around the data and 1, where the category axis stands and the bars
// start unless the file says otherwise, as Word draws it. Bounds the file fixes stand as they are.
function logAxis(base: number, { min: lo, max: hi, cross, minor }: ChartAxis, values: number[], want: number): ValueAxis {
  const power = (v: number) => Math.log(v) / Math.log(base), near = (v: number, to: (n: number) => number) => (Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : to(v));
  const powers = values.map(power);
  let from = lo ? power(lo) : near(least(powers), Math.floor), to = hi ? power(hi) : near(most(powers), Math.ceil);
  if (!(to - from > 1e-9)) { if (hi && !lo) from = near(to, Math.floor) - 1; else to = from + 1; }
  const every = Math.max(1, Math.ceil((to - from) / (want * 2)));
  const ticks = Array.from({ length: Math.floor((to - from) / every + 1e-9) + 1 }, (_, i) => base ** (from + i * every));
  const share = (v: number) => Math.max(0, Math.min(1, (power(v) - from) / (to - from)));
  const origin = cross === 'min' ? 0 : cross === 'max' ? 1 : share(cross ?? 1);
  return {
    ticks,
    minor: minor && every === 1 && base <= 10 ? ticks.flatMap((t) => Array.from({ length: Math.max(0, Math.ceil(base) - 2) }, (_, i) => t * (i + 2))).filter((v) => power(v) < to) : [],
    label: (v) => String(Number(v.toPrecision(12))).replace('e', 'E'),
    share: (v) => (v > 0 ? share(v) : origin),
  };
}

// A pie draws its first series only.
const sliceColor = (c: Chart, i: number): string => c.series[0].points?.[i]
  ?? (c.series.length > 1 ? c.series[i % c.series.length].color : DEFAULT_ACCENTS[i % DEFAULT_ACCENTS.length]);

function drawPie(c: Chart, w: number, h: number, top: number): string {
  const values = c.series[0].values.map((v) => Math.abs(v ?? 0));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const cx = w / 2;
  const cy = top + (h - top) / 2;
  const rad = Math.max(8, Math.min(w, h - top) / 2 - 8);
  let angle = -Math.PI / 2;
  const at = (t: number) => `${r(cx + rad * Math.cos(t))} ${r(cy + rad * Math.sin(t))}`;
  return values.map((v, i) => {
    const sweep = (v / total) * Math.PI * 2;
    const end = angle + sweep;
    const path = sweep >= Math.PI * 2 - 1e-9
      ? `M ${r(cx)} ${r(cy - rad)} A ${r(rad)} ${r(rad)} 0 1 1 ${r(cx - 0.01)} ${r(cy - rad)} Z`
      : `M ${r(cx)} ${r(cy)} L ${at(angle)} A ${r(rad)} ${r(rad)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${at(end)} Z`;
    angle = end;
    return `<path d="${path}" fill="${sliceColor(c, i)}"/>`;
  }).join('');
}

function chartSvg(c: Chart, width: number, height: number): string {
  const fs = Math.max(7, Math.min(11, height / 26));
  const titleFs = fs * 1.3;
  const top = c.title ? titleFs * 2 : 8;
  // A pie's legend names its slices, any other chart's its series.
  const keys = c.kind === 'pie'
    ? c.cats.map((name, i) => ({ name, color: sliceColor(c, i) }))
    : c.series;
  const legendH = c.legend && keys.length ? fs * 2 : 0;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"`
    + ` viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#ffffff"/>`
    + (c.title ? text(width / 2, titleFs * 1.2, c.title, titleFs) : '');
  const legend = () => {
    if (!legendH) return '';
    const y = height - fs * 0.6;
    const w = keys.map((s) => s.name.length * fs * 0.55 + fs * 2.2);
    let x = (width - w.reduce((a, b) => a + b, 0)) / 2;
    return keys.map((s, i) => {
      const box = `<rect x="${r(x)}" y="${r(y - fs * 0.9)}" width="${r(fs)}" height="${r(fs * 0.8)}" fill="${s.color}"/>`
        + text(x + fs * 1.3, y, s.name, fs, 'start');
      x += w[i];
      return box;
    }).join('');
  };

  if (c.kind === 'pie') return `${head}${drawPie(c, width, height - legendH, top)}${legend()}</svg>`;

  // A logarithm has no place for zero and less: such a value is a gap.
  if (c.axis?.log) c = { ...c, series: c.series.map((s) => ({ ...s, values: s.values.map((v) => (v != null && v > 0 ? v : null)) })) };
  const nums = c.series.flatMap((s) => s.values.filter((v): v is number => v != null));
  const sums = c.stacked
    ? c.cats.map((_, i) => c.series.reduce((a, s) => a + (s.values[i] ?? 0), 0))
    : nums;
  const want = Math.max(2, Math.min(100, Math.round(height / 45)));
  const { ticks, minor, label: tickText, share } = c.axis?.log ? logAxis(c.axis.log, c.axis, sums.filter((v) => v > 0), want) : linearAxis(c.axis ?? {}, sums, want);
  const labelW = Math.max(...ticks.map((t) => tickText(t).length)) * fs * 0.6;
  const n = Math.max(1, c.cats.length || Math.max(...c.series.map((s) => s.values.length)));
  // No categories in the file means the spreadsheet's own 1..n, which is what it draws.
  const labels = c.cats.length ? c.cats : Array.from({ length: n }, (_, i) => String(i + 1));
  const longest = most(labels.map((l) => l.length));

  // A bar chart lies on its side: values along the bottom, the first category lowest.
  if (c.kind === 'hbar') {
    const catW = Math.min(width / 3, longest * fs * 0.6);
    const plot = { x: catW + fs * 0.8, y: top, w: 0, h: Math.max(10, height - top - fs * 2 - legendH) };
    plot.w = Math.max(10, width - plot.x - fs * 1.5);
    const xOf = (v: number) => plot.x + share(v) * plot.w;
    const slot = plot.h / n, gap = slot * 0.2;
    const bh = (slot - gap) / (c.stacked ? 1 : c.series.length);
    let body = minor.map((t) => `<line x1="${r(xOf(t))}" y1="${r(plot.y)}" x2="${r(xOf(t))}" y2="${r(plot.y + plot.h)}" stroke="${MINOR_COLOR}"/>`).join('') + ticks.map((t) => (c.grid ? `<line x1="${r(xOf(t))}" y1="${r(plot.y)}" x2="${r(xOf(t))}" y2="${r(plot.y + plot.h)}" stroke="${GRID_COLOR}"/>` : '')
      + text(xOf(t), plot.y + plot.h + fs * 1.3, tickText(t), fs)).join('')
      + `<line x1="${r(xOf(0))}" y1="${r(plot.y)}" x2="${r(xOf(0))}" y2="${r(plot.y + plot.h)}" stroke="${AXIS_COLOR}"/>`;
    const ends = new Array(n).fill(0);
    c.series.forEach((s, si) => {
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        if (v == null) continue;
        const base = c.stacked ? ends[i] : 0;
        const x0 = xOf(base), x1 = xOf(base + v);
        const y = plot.y + plot.h - slot * (i + 1) + gap / 2 + (c.stacked ? 0 : bh * (c.series.length - 1 - si));
        body += `<rect x="${r(Math.min(x0, x1))}" y="${r(y)}" width="${r(Math.abs(x1 - x0))}" height="${r(bh)}" fill="${s.points?.[i] ?? s.color}"/>`;
        ends[i] = base + v;
      }
    });
    const every = Math.ceil(fs / slot);
    body += labels.map((l, i) => (l && i % every === 0 ? text(plot.x - fs * 0.4, plot.y + plot.h - slot * (i + 0.5) + fs * 0.35, l, fs, 'end') : '')).join('');
    return `${head}${body}${legend()}</svg>`;
  }

  const left = labelW + (c.valTitle ? fs * 1.6 : 0) + fs * 0.8;
  const right = fs * 0.8;
  const bottom = fs * 2 + (c.catTitle ? fs * 1.4 : 0) + legendH;
  const plot = { x: left, y: top, w: Math.max(10, width - left - right), h: Math.max(10, height - top - bottom) };
  const yOf = (v: number) => plot.y + plot.h - share(v) * plot.h;

  const axes = minor.map((t) => `<line x1="${r(plot.x)}" y1="${r(yOf(t))}" x2="${r(plot.x + plot.w)}" y2="${r(yOf(t))}" stroke="${MINOR_COLOR}"/>`).join('') + ticks.map((t) =>
    (c.grid ? `<line x1="${r(plot.x)}" y1="${r(yOf(t))}" x2="${r(plot.x + plot.w)}" y2="${r(yOf(t))}" stroke="${GRID_COLOR}"/>` : '')
    + text(plot.x - fs * 0.4, yOf(t) + fs * 0.35, tickText(t), fs, 'end')).join('')
    + `<line x1="${r(plot.x)}" y1="${r(plot.y)}" x2="${r(plot.x)}" y2="${r(plot.y + plot.h)}" stroke="${AXIS_COLOR}"/>`
    + `<line x1="${r(plot.x)}" y1="${r(yOf(0))}" x2="${r(plot.x + plot.w)}" y2="${r(yOf(0))}" stroke="${AXIS_COLOR}"/>`;

  const slot = plot.w / n;
  const every = Math.ceil((longest * fs * 0.62) / Math.max(1, slot));
  const catLabels = labels.map((label, i) => (label && i % every === 0
    ? text(plot.x + slot * (i + 0.5), plot.y + plot.h + fs * 1.3, label, fs) : '')).join('');
  const titles = (c.catTitle ? text(plot.x + plot.w / 2, height - legendH - fs * 0.4, c.catTitle, fs) : '')
    + (c.valTitle ? text(fs * 1.1, plot.y + plot.h / 2, c.valTitle, fs, 'middle', -90) : '');

  let body = '';
  if (c.kind === 'bar') {
    const gap = slot * 0.2;
    const bw = (slot - gap) / (c.stacked ? 1 : c.series.length);
    const tops = new Array(n).fill(0);
    c.series.forEach((s, si) => {
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        if (v == null) continue;
        const base = c.stacked ? tops[i] : 0;
        const y0 = yOf(base + v), y1 = yOf(base);
        const x = plot.x + slot * i + gap / 2 + (c.stacked ? 0 : bw * si);
        body += `<rect x="${r(x)}" y="${r(Math.min(y0, y1))}" width="${r(bw)}" height="${r(Math.abs(y1 - y0))}" fill="${s.points?.[i] ?? s.color}"/>`;
        tops[i] = base + v;
      }
    });
  } else {
    c.series.forEach((s) => {
      const pts = s.values.slice(0, n).map((v, i) => (v == null ? null : `${r(plot.x + slot * (i + 0.5))},${r(yOf(v))}`));
      const line = pts.filter(Boolean).join(' ');
      if (!line) return;
      if (c.kind === 'area') {
        body += `<polygon points="${r(plot.x + slot * 0.5)},${r(yOf(0))} ${line} ${r(plot.x + slot * (n - 0.5))},${r(yOf(0))}"`
          + ` fill="${s.color}" fill-opacity="0.7"/>`;
      }
      body += `<polyline points="${line}" fill="none" stroke="${s.color}" stroke-width="1.6"/>`;
      if (c.kind === 'scatter') {
        body += s.values.slice(0, n).map((v, i) => (v == null ? '' :
          `<circle cx="${r(plot.x + slot * (i + 0.5))}" cy="${r(yOf(v))}" r="2" fill="${s.color}"/>`)).join('');
      }
    });
  }
  return `${head}${axes}${body}${catLabels}${titles}${legend()}</svg>`;
}

// The chart part as an SVG data-URI of the frame's own size, or null when it holds no
// plot this can draw — the caller then keeps its placeholder.
export function chartDataUrl(xml: string, widthPx: number, heightPx: number, accents: string[], colorOf?: ColorOf): string | null {
  const w = Math.max(80, Math.round(widthPx));
  const h = Math.max(60, Math.round(heightPx));
  let doc: Document;
  try {
    doc = parseImportXml(xml, 'docx');
  } catch { return null; }
  if (doc.getElementsByTagName('parsererror').length) return null;
  const chart = parseChart(doc, accents.length ? accents : DEFAULT_ACCENTS, colorOf);
  return chart ? svgUrl(chart, w, h) : null;
}

const svgUrl = (chart: Chart, widthPx: number, heightPx: number) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    chartSvg(chart, Math.max(80, Math.round(widthPx)), Math.max(60, Math.round(heightPx))))}`;

// ---- ODF charts ------------------------------------------------------------
// An embedded ODF chart document (LibreOffice's "Object N/content.xml"): the same
// picture, read from <chart:chart> and the local table that holds its numbers.

const NS_CHART = 'urn:oasis:names:tc:opendocument:xmlns:chart:1.0';
const NS_TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const NS_OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const NS_STYLE = 'urn:oasis:names:tc:opendocument:xmlns:style:1.0';
const NS_DRAW = 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0';

const ODF_PLOTS: Record<string, Chart['kind']> = {
  bar: 'bar', line: 'line', circle: 'pie', ring: 'pie', area: 'area', scatter: 'scatter',
};

// "local-table.$B$2:.$B$24" → the column index and the row span it covers (1-based,
// as the sheet counts them). Only single-column ranges occur in a chart's own table.
function cellRange(addr: string | null): { col: number; from: number; to: number } | null {
  const m = /\.?\$?([A-Z]+)\$?(\d+)(?::\.?\$?[A-Z]+\$?(\d+))?/.exec(addr ?? '');
  if (!m) return null;
  const col = [...m[1]].reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0);
  return { col, from: +m[2], to: +(m[3] ?? m[2]) };
}

// The chart's own <table:table> as rows of cells, repeats expanded. A cell's number is
// office:value; its label is the text, which is what a category axis shows.
function localTable(chart: Element): { num: (number | null)[]; text: string[] }[] {
  const table = chart.getElementsByTagNameNS(NS_TABLE, 'table')[0];
  const rows: { num: (number | null)[]; text: string[] }[] = [];
  for (const tr of Array.from(table?.getElementsByTagNameNS(NS_TABLE, 'table-row') ?? [])) {
    const num: (number | null)[] = [];
    const text: string[] = [];
    for (const td of Array.from(tr.children)) {
      if (td.namespaceURI !== NS_TABLE || !td.localName.startsWith('table-cell')) continue;
      const repeat = Math.min(64, parseInt(td.getAttributeNS(NS_TABLE, 'number-columns-repeated') ?? '1', 10) || 1);
      const raw = td.getAttributeNS(NS_OFFICE, 'value');
      const v = raw != null ? parseFloat(raw) : NaN;
      for (let i = 0; i < repeat; i++) {
        num.push(Number.isFinite(v) ? v : null);
        text.push((td.textContent ?? '').trim());
      }
    }
    rows.push({ num, text });
  }
  return rows;
}

const odfStyleProp = (styles: Map<string, Element>, name: string | null, ns: string, family: string, attr: string) => {
  const props = styles.get(name ?? '')?.getElementsByTagNameNS(NS_STYLE, family)[0];
  return props?.getAttributeNS(ns, attr) ?? null;
};

function parseOdfChart(doc: Document): Chart | null {
  const chart = doc.getElementsByTagNameNS(NS_CHART, 'chart')[0];
  const kind = ODF_PLOTS[(chart?.getAttributeNS(NS_CHART, 'class') ?? '').replace(/^chart:/, '')];
  if (!chart || !kind) return null;
  const styles = new Map<string, Element>();
  for (const st of Array.from(doc.getElementsByTagNameNS(NS_STYLE, 'style'))) {
    const n = st.getAttributeNS(NS_STYLE, 'name');
    if (n) styles.set(n, st);
  }
  const plotArea = chart.getElementsByTagNameNS(NS_CHART, 'plot-area')[0] ?? null;
  const rows = localTable(chart);
  const column = (addr: string | null, pick: 'num' | 'text') => {
    const range = cellRange(addr);
    if (!range) return [];
    return rows.slice(range.from - 1, range.to).map((row) => (row?.[pick][range.col - 1] ?? null));
  };

  const axis = (dim: string) => Array.from(plotArea?.getElementsByTagNameNS(NS_CHART, 'axis') ?? [])
    .find((a) => a.getAttributeNS(NS_CHART, 'dimension') === dim) ?? null;
  const titleOf = (el: Element | null) =>
    (el?.getElementsByTagNameNS(NS_CHART, 'title')[0]?.textContent ?? '').trim();
  const yStyle = axis('y')?.getAttributeNS(NS_CHART, 'style-name') ?? null;
  const bound = (attr: string) => {
    const v = parseFloat(odfStyleProp(styles, yStyle, NS_CHART, 'chart-properties', attr) ?? '');
    return Number.isFinite(v) ? v : null;
  };

  const series: Series[] = Array.from(plotArea?.getElementsByTagNameNS(NS_CHART, 'series') ?? []).map((ser, i) => {
    const fill = odfStyleProp(styles, ser.getAttributeNS(NS_CHART, 'style-name'), NS_DRAW, 'graphic-properties', 'fill-color');
    const label = column(ser.getAttributeNS(NS_CHART, 'label-cell-address'), 'text')[0];
    const values = column(ser.getAttributeNS(NS_CHART, 'values-cell-range-address'), 'num') as (number | null)[];
    return {
      name: (typeof label === 'string' && label) || `Series ${i + 1}`,
      color: fill ?? DEFAULT_ACCENTS[i % DEFAULT_ACCENTS.length],
      values,
      points: Array.from(ser.getElementsByTagNameNS(NS_CHART, 'data-point')).flatMap((pt) => {
        const own = odfStyleProp(styles, pt.getAttributeNS(NS_CHART, 'style-name'), NS_DRAW, 'graphic-properties', 'fill-color') ?? undefined;
        return Array<string | undefined>(boundedInt(pt.getAttributeNS(NS_CHART, 'repeated') ?? '1', 1, IMPORT_LIMITS.chartPoints) ?? 1).fill(own);
      }).slice(0, values.length),
    };
  });
  if (!series.length) return null;
  const classes = new Set(Array.from(plotArea?.getElementsByTagNameNS(NS_CHART, 'series') ?? [])
    .map((ser) => (ser.getAttributeNS(NS_CHART, 'class') ?? '').replace(/^chart:/, '') || kind));

  const catAddr = plotArea?.getElementsByTagNameNS(NS_CHART, 'categories')[0]
    ?.getAttributeNS(NS_TABLE, 'cell-range-address') ?? null;
  const xStyle = axis('x')?.getAttributeNS(NS_CHART, 'style-name') ?? null, axisProp = (style: string | null, name: string) => odfStyleProp(styles, style, NS_CHART, 'chart-properties', name);
  const position = axisProp(xStyle, 'axis-position');
  // A position no logarithm has (LibreOffice writes 0) stands at the low end, as it draws it.
  const own = asChartAxis({
    log: axisProp(yStyle, 'logarithmic') !== 'true' ? undefined : parseFloat(odfStyleProp(styles, yStyle, EDENTEXT_NS, 'chart-properties', 'log-base') ?? '10'), min: bound('minimum'), max: bound('maximum'),
    cross: position === 'start' ? 'min' : position === 'end' ? 'max' : parseFloat(position ?? '') || 'min',
    minor: Array.from(axis('y')?.getElementsByTagNameNS(NS_CHART, 'grid') ?? []).some((g) => g.getAttributeNS(NS_CHART, 'class') === 'minor'),
  });
  return {
    ...(own && kind !== 'pie' ? { axis: own } : {}),
    kind: kind === 'bar' && odfStyleProp(styles, plotArea?.getAttributeNS(NS_CHART, 'style-name') ?? null,
      NS_CHART, 'chart-properties', 'vertical') === 'true' ? 'hbar' : kind,
    stacked: odfStyleProp(styles, plotArea?.getAttributeNS(NS_CHART, 'style-name') ?? null,
      NS_CHART, 'chart-properties', 'stacked') === 'true',
    title: titleOf(chart),
    cats: column(catAddr, 'text').map((v) => (typeof v === 'string' ? v : '')),
    series,
    legend: !!chart.getElementsByTagNameNS(NS_CHART, 'legend').length,
    grid: !!axis('y')?.getElementsByTagNameNS(NS_CHART, 'grid').length,
    catTitle: titleOf(axis('x')),
    valTitle: titleOf(axis('y')),
    mixed: [...classes].some((k) => ODF_PLOTS[k] !== kind),
  };
}

// An embedded ODF chart document as an SVG data-URI, or null when it holds no plot
// this can draw — the caller then keeps its placeholder.
export function odfChartDataUrl(doc: Document, widthPx: number, heightPx: number): string | null {
  const chart = parseOdfChart(doc);
  return chart ? svgUrl(chart, widthPx, heightPx) : null;
}

// ---- editable charts ----------------------------------------------------------

const KIND_OF: Partial<Record<Chart['kind'], ChartData['kind']>> = { bar: 'column', hbar: 'bar', line: 'line', area: 'area', pie: 'pie' };

// The table of a drawn chart, where the dialog can show all that its picture does.
function tableOf(c: Chart | null): ChartData | null {
  const kind = c && !c.mixed ? KIND_OF[c.kind] : undefined;
  if (!c || !kind) return null;
  const n = Math.max(c.cats.length, ...c.series.map((s) => s.values.length));
  // Every series is filled up to the longest: past this it is a stray index, not a table to edit.
  if (n * c.series.length > IMPORT_LIMITS.chartPoints * 5) return null;
  return {
    kind, stacked: c.stacked && kind !== 'pie', title: c.title, legend: c.legend, ...(c.axis ? { axis: c.axis } : {}),
    categories: Array.from({ length: n }, (_, i) => c.cats[i] ?? ''),
    series: c.series.map((s) => {
      // A slice in the colour it takes anyway needs none of its own.
      const points = Array.from({ length: n }, (_, i) => s.points?.[i]?.toUpperCase() ?? null)
        .map((p, i) => (kind === 'pie' && p === DEFAULT_ACCENTS[i % DEFAULT_ACCENTS.length] ? null : p));
      return { name: s.name, color: s.color.toUpperCase(), values: Array.from({ length: n }, (_, i) => s.values[i] ?? null), ...(points.some(Boolean) ? { points } : {}) };
    }),
  };
}

/** A DOCX chart part's table, or null where it holds a plot the dialog has no kind for. */
export function docxChartData(xml: string, accents: string[], colorOf?: ColorOf): ChartData | null {
  try {
    const doc = parseImportXml(xml, 'docx');
    return doc.getElementsByTagName('parsererror').length ? null : tableOf(parseChart(doc, accents.length ? accents : DEFAULT_ACCENTS, colorOf));
  } catch { return null; }
}

/** An ODF chart object's table (its local table), or null as for DOCX. */
export function odfChartData(doc: Document): ChartData | null {
  return tableOf(parseOdfChart(doc));
}

/** The picture of a chart table, at the frame's size. */
export function chartDataSvgUrl(d: ChartData, widthPx: number, heightPx: number): string {
  const pie = d.kind === 'pie';
  return svgUrl({
    kind: d.kind === 'column' ? 'bar' : d.kind === 'bar' ? 'hbar' : d.kind,
    stacked: d.stacked && !pie, title: d.title, cats: d.categories,
    series: (pie ? d.series.slice(0, 1) : d.series).map((s) => ({ ...s, points: s.points?.map((p) => p ?? undefined) })), legend: d.legend, grid: !pie,
    catTitle: '', valTitle: '', ...(d.axis && !pie ? { axis: d.axis } : {}),
  }, widthPx, heightPx);
}
