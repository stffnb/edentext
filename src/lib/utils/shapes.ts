// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The basic shapes a text box can take. Each non-rectangular one is a polygon given
// once in a 0…100 box: the editor draws it as an SVG path, the ODF export scales the
// same points into the 21600 viewBox <draw:enhanced-path> wants, and Word gets the
// preset's name and draws its own geometry.

export type ShapeKind =
  | 'textbox' | 'roundRect' | 'ellipse'
  | 'triangle' | 'rightTriangle' | 'diamond' | 'pentagon' | 'hexagon' | 'star5'
  | 'trapezoid' | 'parallelogram'
  | 'rightArrow' | 'leftArrow' | 'upArrow' | 'downArrow'
  | 'line' | 'lineArrow' | 'lineDoubleArrow';

/** Which ends of a line carry an arrow head. */
export type LineHeads = 'none' | 'end' | 'both';

type Point = readonly [number, number];

export type ShapePreset = {
  /** ODF <draw:enhanced-geometry draw:type>. */
  odf: string;
  /** DrawingML <a:prstGeom prst>. */
  prst: string;
  /** The outline, 0…100 both ways; absent for the three CSS-drawn kinds. */
  points?: readonly Point[];
  /** Where text goes inside the outline: x0 y0 x1 y1, same 0…100 box. */
  textArea?: readonly [number, number, number, number];
  /**
   * Two endpoints rather than a box, so it holds no text and is stroked, not filled.
   * The value is which ends carry an arrow head.
   */
  line?: LineHeads;
};

// A regular n-gon's corners on the circle around the box, first one straight up.
function ring(n: number, r: number, turn = 0): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (-90 + turn + (360 / n) * i) * (Math.PI / 180);
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] as Point;
  });
}

// Stretch a ring onto the whole box, per axis: an odd-cornered shape leaves gaps at
// its bounds, and the presets both word processors draw fill their frame.
function fit(pts: Point[]): Point[] {
  const span = (i: 0 | 1) => {
    const vs = pts.map((p) => p[i]);
    const lo = Math.min(...vs);
    return { lo, k: 100 / (Math.max(...vs) - lo) };
  };
  const x = span(0);
  const y = span(1);
  return pts.map(([px, py]) => [(px - x.lo) * x.k, (py - y.lo) * y.k] as Point);
}

// A star's corners alternate between the two circles; 0.382 is the ratio a regular
// pentagram gives, which is the one both word processors draw.
function star(n: number, outer: number, inner: number): Point[] {
  const o = ring(n, outer);
  const i = ring(n, inner, 360 / (2 * n));
  return fit(o.flatMap((p, k) => [p, i[k]]));
}

export const SHAPES: Record<ShapeKind, ShapePreset> = {
  textbox: { odf: 'rectangle', prst: 'rect' },
  roundRect: { odf: 'round-rectangle', prst: 'roundRect' },
  ellipse: { odf: 'ellipse', prst: 'ellipse' },
  triangle: {
    odf: 'isosceles-triangle', prst: 'triangle',
    points: [[50, 0], [100, 100], [0, 100]], textArea: [25, 50, 75, 100],
  },
  rightTriangle: {
    odf: 'right-triangle', prst: 'rtTriangle',
    points: [[0, 0], [100, 100], [0, 100]], textArea: [5, 50, 50, 95],
  },
  diamond: {
    odf: 'diamond', prst: 'diamond',
    points: [[50, 0], [100, 50], [50, 100], [0, 50]], textArea: [25, 25, 75, 75],
  },
  pentagon: {
    odf: 'pentagon', prst: 'pentagon',
    points: fit(ring(5, 50)), textArea: [20, 35, 80, 85],
  },
  hexagon: {
    odf: 'hexagon', prst: 'hexagon',
    points: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]], textArea: [15, 5, 85, 95],
  },
  star5: {
    odf: 'star5', prst: 'star5',
    points: star(5, 50, 19.1), textArea: [30, 35, 70, 70],
  },
  trapezoid: {
    odf: 'trapezoid', prst: 'trapezoid',
    points: [[25, 0], [75, 0], [100, 100], [0, 100]], textArea: [25, 5, 75, 95],
  },
  parallelogram: {
    odf: 'parallelogram', prst: 'parallelogram',
    points: [[25, 0], [100, 0], [75, 100], [0, 100]], textArea: [25, 5, 75, 95],
  },
  rightArrow: {
    odf: 'right-arrow', prst: 'rightArrow',
    points: [[0, 25], [50, 25], [50, 0], [100, 50], [50, 100], [50, 75], [0, 75]],
    textArea: [5, 30, 50, 70],
  },
  leftArrow: {
    odf: 'left-arrow', prst: 'leftArrow',
    points: [[100, 25], [50, 25], [50, 0], [0, 50], [50, 100], [50, 75], [100, 75]],
    textArea: [50, 30, 95, 70],
  },
  upArrow: {
    odf: 'up-arrow', prst: 'upArrow',
    points: [[25, 100], [25, 50], [0, 50], [50, 0], [100, 50], [75, 50], [75, 100]],
    textArea: [30, 50, 70, 95],
  },
  downArrow: {
    odf: 'down-arrow', prst: 'downArrow',
    points: [[25, 0], [25, 50], [0, 50], [50, 100], [100, 50], [75, 50], [75, 0]],
    textArea: [30, 5, 70, 50],
  },
  // ODF gives a line its own element (draw:line, two endpoints), where Word draws
  // the `line` preset across the frame and flips it to reach the other diagonal.
  line: { odf: 'line', prst: 'line', line: 'none' },
  lineArrow: { odf: 'line', prst: 'straightConnector1', line: 'end' },
  lineDoubleArrow: { odf: 'line', prst: 'straightConnector1', line: 'both' },
};

// DrawingML measures these presets' insets against the shorter side, where the editor's
// outline is a share of one side: [guide, its default, that share, the side]. The adjust
// value that draws the editor's outline therefore depends on the box's proportions.
type Adjust = readonly [name: string, def: number, share?: number, along?: 'w' | 'h'];
const INSET: Adjust[] = [['adj', 25000, 0.25, 'w']];
const ADJUST: Partial<Record<ShapeKind, Adjust[]>> = {
  roundRect: [['adj', 16667]],
  hexagon: INSET, trapezoid: INSET, parallelogram: INSET,
  rightArrow: [['adj1', 50000], ['adj2', 50000, 0.5, 'w']], leftArrow: [['adj1', 50000], ['adj2', 50000, 0.5, 'w']],
  upArrow: [['adj1', 50000], ['adj2', 50000, 0.5, 'h']], downArrow: [['adj1', 50000], ['adj2', 50000, 0.5, 'h']],
};
const adjustFor = ([, def, share, along]: Adjust, w: number, h: number): number =>
  share && w > 0 && h > 0 ? Math.round((share * (along === 'h' ? h : w) * 100000) / Math.min(w, h)) : def;

/** The adjust values a DrawingML preset needs to draw `kind` as the editor does at w×h; defaults left out. */
export function shapeAdjust(kind: ShapeKind, w: number, h: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of ADJUST[kind] ?? []) if (adjustFor(a, w, h) !== a[1]) out[a[0]] = adjustFor(a, w, h);
  return out;
}

/** Whether a file's preset with these adjust values is the outline the editor draws for `kind`. */
export function drawnAsKind(kind: ShapeKind, adj: Record<string, number>, w: number, h: number): boolean {
  return (ADJUST[kind] ?? []).every((a) => Math.abs((adj[a[0]] ?? a[1]) - adjustFor(a, w, h)) <= 100);
}

// A broken pen. Both formats name many patterns; the editor keeps the three classes and
// draws each in multiples of the pen's width.
export type StrokeDash = 'dot' | 'dash' | 'dashDot';
export const asStrokeDash = (v: unknown): StrokeDash | null => (v === 'dot' || v === 'dash' || v === 'dashDot' ? v : null);
const DASH_PATTERN: Record<StrokeDash, number[]> = { dot: [1, 2], dash: [4, 3], dashDot: [4, 3, 1, 3] };
/** An SVG `stroke-dasharray` for a pen `px` wide, or null for a solid one. */
export const dashArray = (dash: StrokeDash | null, px: number): string | null =>
  (dash ? DASH_PATTERN[dash].map((n) => n * Math.max(px, 1)).join(' ') : null);
/** DrawingML's `a:prstDash` and VML-like names (`sysDot`, `lgDashDot`, …) and ODF's dash names by class. */
export const dashFromName = (name: string | null | undefined): StrokeDash | null =>
  (!name || /^solid$/i.test(name) ? null : /dot/i.test(name) ? (/dash/i.test(name) ? 'dashDot' : 'dot') : 'dash');
export const PRST_DASH: Record<StrokeDash, string> = { dot: 'sysDot', dash: 'dash', dashDot: 'dashDot' };
// ODF names a dash and defines it once in styles.xml; these are LibreOffice's own three.
export const ODF_DASH: Record<StrokeDash, { name: string; def: string }> = {
  dot: { name: 'Dot', def: 'draw:dots1="1" draw:dots1-length="100%" draw:distance="200%"' },
  dash: { name: 'Dash', def: 'draw:dots1="1" draw:dots1-length="400%" draw:distance="300%"' },
  dashDot: { name: 'Dash_20_Dot', def: 'draw:dots1="1" draw:dots1-length="400%" draw:dots2="1" draw:dots2-length="100%" draw:distance="300%"' },
};
/** CSS's border style for a box drawn by its border. */
export const dashBorder = (dash: StrokeDash | null): string => (dash === 'dot' ? 'dotted' : dash ? 'dashed' : 'solid');

// A linear fill: its CSS angle (0 = towards the top, clockwise) and its stops, positions 0…1.
export type FillGradient = { angle: number; stops: { pos: number; color: string }[] };
export function asFillGradient(v: unknown): FillGradient | null {
  const g = v as FillGradient | null;
  return g && typeof g === 'object' && Number.isFinite(g.angle) && Array.isArray(g.stops) && g.stops.length >= 2
    && g.stops.every((s) => s && Number.isFinite(s.pos) && typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)) ? g : null;
}
export const gradientCss = (g: FillGradient, opacity = 1): string =>
  `linear-gradient(${g.angle}deg, ${g.stops.map((s) => `${opacity < 1 ? rgba(s.color, opacity) : s.color} ${Math.round(s.pos * 1000) / 10}%`).join(', ')})`;
/** A fill's opacity (0…1), or null for an opaque one. */
export const asOpacity = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v < 1 ? v : null);
/** CSS's gradient line for `angle` across a w×h box, as SVG's x1 y1 x2 y2 in the same units. */
export function gradientLine(angle: number, w: number, h: number): [number, number, number, number] {
  const r = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(r), -Math.cos(r)];
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return [w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half];
}
// A shape's cast shadow: offset and blur in px on the page, colour and its opacity (0…1).
export type ShapeShadow = { x: number; y: number; blur: number; color: string; opacity: number };
export function asShapeShadow(v: unknown): ShapeShadow | null {
  const s = v as ShapeShadow | null;
  return s && typeof s === 'object' && [s.x, s.y, s.blur, s.opacity].every(Number.isFinite)
    && typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s : null;
}
/** `#rrggbb` at an opacity, as CSS's rgba(). */
export const rgba = (hex: string, a: number): string =>
  `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${Math.round(a * 1000) / 1000})`;
/** The CSS `drop-shadow()` of a box turned by `rotation` degrees: the offset stays the page's. */
export function shadowCss(s: ShapeShadow, rotation = 0): string {
  const r = (-rotation * Math.PI) / 180;
  const [x, y] = [s.x * Math.cos(r) - s.y * Math.sin(r), s.x * Math.sin(r) + s.y * Math.cos(r)].map((v) => Math.round(v * 100) / 100);
  return `drop-shadow(${x}px ${y}px ${Math.round(s.blur * 100) / 100}px ${rgba(s.color, s.opacity)})`;
}
/** An angle folded into 0…360. */
export const foldAngle = (deg: number): number => Math.round((((deg % 360) + 360) % 360) * 100) / 100;

export function isLineKind(kind: ShapeKind): boolean {
  return !!SHAPES[kind]?.line;
}

const DEFAULT_SHAPE_WIDTH_PX = 280;
/** The width of a shape or text box (px). A vertical line stands in a frame of no width; any
 *  other without one takes the default. */
export function shapeWidthPx(attrs: { width?: unknown; shapeKind?: unknown } | null | undefined): number {
  const w = attrs?.width, kind = attrs?.shapeKind;
  return typeof w === 'number' && (w > 0 || (w === 0 && isShapeKind(kind) && isLineKind(kind))) ? w : DEFAULT_SHAPE_WIDTH_PX;
}

/** A frame's blocks hold no text: the one empty paragraph the schema requires, setting
 *  nothing of its own (every attr at its null default, joinPrev's being false). One with
 *  an alignment or widow control off is text. A shape like that (a filled bar, a rule)
 *  is written without a text body: an empty one is a line's height plus the insets to a
 *  reader that grows a box round its text. */
export function holdsNoText(content: readonly { type: string; content?: readonly unknown[]; attrs?: Record<string, unknown> | null }[] | undefined): boolean {
  const b = content?.length === 1 ? content[0] : null;
  return !!b && b.type === 'paragraph' && !b.content?.length
    && Object.entries(b.attrs ?? {}).every(([k, v]) => v == null || (k === 'joinPrev' && v === false));
}

/**
 * How long an arrow head is, in px, for a pen of `strokeWidthPt`. Word scales the head
 * with the line; the floor keeps a hairline's head visible, near the fixed 0.3 cm
 * LibreOffice's own dialog offers.
 */
export function arrowHeadPx(strokeWidthPt: number): number {
  return Math.max(8, strokeWidthPt * (96 / 72) * 5);
}

/** The same head as an ODF `draw:marker-*-width`, which is measured across it. */
export function arrowHeadCm(strokeWidthPt: number): number {
  return Math.round((arrowHeadPx(strokeWidthPt) * 0.7 * 2.54) / 96 * 1000) / 1000;
}

/** The line kinds, in the order the shape picker offers them. */
export const LINE_KINDS = (Object.keys(SHAPES) as ShapeKind[]).filter(isLineKind);

// A line's heads decide which kind it is, so a file's own arrow settings land on the
// right one whatever preset it used.
export function lineKindFor(start: boolean, end: boolean): ShapeKind {
  if (start && end) return 'lineDoubleArrow';
  return start || end ? 'lineArrow' : 'line';
}

/** Which ends of an open outline carry an arrow head (a connector's, a curve's). */
export type PathHeads = 'start' | 'end' | 'both';

export function pathHeadsFor(start: boolean, end: boolean): PathHeads | null {
  return start && end ? 'both' : start ? 'start' : end ? 'end' : null;
}

/** The ends a box draws heads at: a line kind's own, else its outline's. */
export function boxHeads(kind: ShapeKind, heads: PathHeads | null, path: string | null): { start: boolean; end: boolean } {
  const line = SHAPES[kind].line;
  if (line) return { start: line === 'both', end: line !== 'none' };
  const own = path ? heads : null;
  return { start: own === 'start' || own === 'both', end: own === 'end' || own === 'both' };
}

/** The kinds drawn as a polygon — everything past the three CSS ones. */
export const POLYGON_KINDS = (Object.keys(SHAPES) as ShapeKind[]).filter((k) => SHAPES[k].points);

/** A box's fill or stroke colour, null for none. A box straight from a file, as an unopened
 *  header or footer holds it, names no colour where it has the default. */
export function boxColor(v: unknown, byDefault: string): string | null {
  return v === undefined ? byDefault : typeof v === 'string' && v ? v : null;
}

export function isShapeKind(v: unknown): v is ShapeKind {
  return typeof v === 'string' && Object.hasOwn(SHAPES, v);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

// An arrow head as a filled triangle: the tip at (x,y), pointing along the unit
// vector (dx,dy). 0.35 of the length to each side is the proportion both word
// processors draw a plain arrow at.
function headPath(x: number, y: number, dx: number, dy: number, len: number): string {
  const bx = x - dx * len;
  const by = y - dy * len;
  const px = -dy * len * 0.35;
  const py = dx * len * 0.35;
  return `M ${r2(x)},${r2(y)} L ${r2(bx + px)},${r2(by + py)} L ${r2(bx - px)},${r2(by - py)} Z`;
}

/**
 * A line kind drawn across a `w`×`h` box: the stroked segment and its filled heads,
 * in real pixels rather than the distorted 0…100 box a polygon uses — an arrow head
 * has to stay proportional to the pen however flat the frame is.
 */
export function linePaths(kind: ShapeKind, w: number, h: number, flip: boolean, headLen: number, flipH = false): { line: string; heads: string[] } | null {
  const heads = SHAPES[kind].line;
  if (!heads) return null;
  // From the top left corner, or from the one each flip moves the start to.
  const [x1, y1] = [flipH ? w : 0, flip ? h : 0];
  const [x2, y2] = [w - x1, h - y1];
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const dx = (x2 - x1) / len;
  const dy = (y2 - y1) / len;
  const cap = Math.min(headLen, len / 2);
  return {
    line: `M ${r2(x1)},${r2(y1)} L ${r2(x2)},${r2(y2)}`,
    heads: heads === 'none' ? []
      : heads === 'end' ? [headPath(x2, y2, dx, dy, cap)]
      : [headPath(x2, y2, dx, dy, cap), headPath(x1, y1, -dx, -dy, cap)],
  };
}

/**
 * The heads of an open outline drawn across a `w`×`h` box, in real pixels like a line's:
 * each points along its stroked parts' own last (or first) segment, a curve's control
 * point giving that direction.
 */
export function pathHeadPaths(path: string, w: number, h: number, heads: PathHeads, headLen: number): string[] {
  const pts: [number, number][] = [];
  for (const c of parseSvgPath(outlineLayers(path).stroke)) {
    if (c.c === 'Z') return [];
    for (let i = 0; i + 1 < c.p.length; i += 2) pts.push([(c.p[i] * w) / 100, (c.p[i + 1] * h) / 100]);
  }
  const head = (tip: [number, number], from: [number, number][]) => {
    const base = from.find(([x, y]) => Math.hypot(tip[0] - x, tip[1] - y) > 0.01);
    if (!base) return null;
    const len = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
    return headPath(tip[0], tip[1], (tip[0] - base[0]) / len, (tip[1] - base[1]) / len, headLen);
  };
  const out: (string | null)[] = [];
  if (pts.length < 2) return [];
  if (heads !== 'start') out.push(head(pts[pts.length - 1], pts.slice(0, -1).reverse()));
  if (heads !== 'end') out.push(head(pts[0], pts.slice(1)));
  return out.filter((d): d is string => !!d);
}

/** The outline as an SVG `d`, in the 0…100 box the node view's viewBox uses. */
export function shapePath(kind: ShapeKind, own?: string | null): string | null {
  if (own) return own;
  const pts = SHAPES[kind].points;
  if (!pts) return null;
  return `M ${pts.map(([x, y]) => `${r2(x)},${r2(y)}`).join(' L ')} Z`;
}

// ODF's viewBox for a custom shape. The rectangular kinds keep the geometry LibreOffice
// itself writes; the polygons derive theirs from the same points the editor draws.
const VB = 21600;
const s = (n: number) => Math.round((n * VB) / 100);

// The round rectangle needs its stretch point and equations: the bare path is scaled
// with the box, and LibreOffice then draws the right corners as long arcs (probed).
const ROUND_RECT_EQUATIONS = ['45', '$0 *sin(?f0 *(pi/180))', '?f1 *3163/7636', 'left+?f2', 'top+?f2',
  'right-?f2', 'bottom-?f2', 'left+$0', 'top+$0', 'bottom-$0', 'right-$0']
  .map((f, i) => `<draw:equation draw:name="f${i}" draw:formula="${f}"/>`).join('');

const STATIC_GEOMETRY: Partial<Record<ShapeKind, string>> = {
  ellipse:
    ' draw:type="ellipse" draw:text-areas="3163 3163 18437 18437"' +
    ' draw:enhanced-path="U 10800 10800 10800 10800 0 360 Z N"',
  roundRect:
    ' draw:path-stretchpoint-x="10800" draw:path-stretchpoint-y="10800" draw:text-areas="?f3 ?f4 ?f5 ?f6"' +
    ' draw:type="round-rectangle" draw:modifiers="3600"' +
    ' draw:enhanced-path="M ?f7 0 X 0 ?f8 L 0 ?f9 Y ?f7 21600 L ?f10 21600 X 21600 ?f9 L 21600 ?f8 Y ?f10 0 Z N"',
};

/** The whole `<draw:enhanced-geometry/>` element for a shape, or null for a plain box. */
export function odfEnhancedGeometry(kind: ShapeKind): string | null {
  const preset = SHAPES[kind];
  const body = STATIC_GEOMETRY[kind] ?? (preset.points
    ? ` draw:type="${preset.odf}"` +
      (preset.textArea ? ` draw:text-areas="${preset.textArea.map(s).join(' ')}"` : '') +
      // One M, one L, then bare pairs — the form LibreOffice writes itself.
      ` draw:enhanced-path="M ${s(preset.points[0][0])} ${s(preset.points[0][1])} L ` +
      `${preset.points.slice(1).map(([x, y]) => `${s(x)} ${s(y)}`).join(' ')} Z N"`
    : null);
  if (body === null) return null;
  const open = `<draw:enhanced-geometry svg:viewBox="0 0 ${VB} ${VB}"${body}`;
  return kind === 'roundRect' ? `${open}>${ROUND_RECT_EQUATIONS}</draw:enhanced-geometry>` : `${open}/>`;
}

// ---- freeform outlines -----------------------------------------------------
// A drawing this editor cannot author but must not drop: a polygon, a polyline, a
// bezier curve or a connector's elbow, kept as its own outline in the same 0…100 box
// a preset's points live in. An open path is stroked only, as both products draw one.

export type PathCmd =
  | { c: 'M' | 'L'; p: number[] }
  | { c: 'C'; p: number[] }
  | { c: 'Z' };

/** The `<letter> <numbers…>` groups of a path, whatever dialect wrote it. */
function pathTokens(d: string): { cmd: string; n: number[] }[] {
  const out: { cmd: string; n: number[] }[] = [];
  for (const m of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    out.push({ cmd: m[1], n });
  }
  return out;
}

const PATH_ARITY: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, A: 7, Z: 0 };

/**
 * An elliptical arc as cubics, in quarter turns at most: centre, radii, the start
 * angle on the ellipse's own parameter and the sweep, in radians with y pointing down.
 */
export function arcBeziers(cx: number, cy: number, rx: number, ry: number, t0: number, sweep: number): PathCmd[] {
  const out: PathCmd[] = [];
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
  const d = sweep / n;
  const k = (4 / 3) * Math.tan(d / 4);
  for (let i = 0, t = t0; i < n; i++, t += d) {
    const [c0, s0, c1, s1] = [Math.cos(t), Math.sin(t), Math.cos(t + d), Math.sin(t + d)];
    out.push({ c: 'C', p: [
      cx + rx * (c0 - k * s0), cy + ry * (s0 + k * c0),
      cx + rx * (c1 + k * s1), cy + ry * (s1 - k * c1),
      cx + rx * c1, cy + ry * s1,
    ] });
  }
  return out;
}

// SVG's endpoint arc as centre and angles (SVG 1.1, appendix F.6.5).
function svgArc(x1: number, y1: number, a: number[], x2: number, y2: number): PathCmd[] {
  let [rx, ry] = [Math.abs(a[0]), Math.abs(a[1])];
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [{ c: 'L', p: [x2, y2] }];
  const phi = (a[2] * Math.PI) / 180;
  if (phi) return [{ c: 'L', p: [x2, y2] }];
  const [px, py] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const lam = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (lam > 1) [rx, ry] = [rx * Math.sqrt(lam), ry * Math.sqrt(lam)];
  const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const f = Math.sqrt(Math.max(0, num / (rx * rx * py * py + ry * ry * px * px))) * (a[3] === a[4] ? -1 : 1);
  const [cxp, cyp] = [(f * rx * py) / ry, (-f * ry * px) / rx];
  const [cx, cy] = [cxp + (x1 + x2) / 2, cyp + (y1 + y2) / 2];
  const t0 = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let dt = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - t0;
  if (a[4] && dt < 0) dt += 2 * Math.PI;
  if (!a[4] && dt > 0) dt -= 2 * Math.PI;
  return arcBeziers(cx, cy, rx, ry, t0, dt);
}

/**
 * SVG path data as absolute M/L/C/Z. A quadratic is raised to a cubic, a smooth
 * curve takes its own start as the first control point and an arc becomes cubics;
 * a rotated arc is joined by a line, which neither product writes for a freeform.
 */
export function parseSvgPath(d: string): PathCmd[] {
  const out: PathCmd[] = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  for (const { cmd, n } of pathTokens(d)) {
    const rel = cmd === cmd.toLowerCase();
    const k = cmd.toUpperCase();
    const step = PATH_ARITY[k];
    if (step === undefined) continue;
    if (k === 'Z') { out.push({ c: 'Z' }); [x, y] = [sx, sy]; continue; }
    // A repeated group continues the command, and the one after an M is an L.
    for (let i = 0; i + step <= n.length; i += step) {
      const a = n.slice(i, i + step);
      const at = (dx: number, dy: number): [number, number] => rel ? [x + dx, y + dy] : [dx, dy];
      if (k === 'M' || k === 'L' || k === 'T') {
        const [px, py] = at(a[0], a[1]);
        out.push({ c: k === 'M' && i === 0 ? 'M' : 'L', p: [px, py] });
        if (k === 'M' && i === 0) [sx, sy] = [px, py];
        [x, y] = [px, py];
      } else if (k === 'H' || k === 'V') {
        const [px, py] = k === 'H' ? [rel ? x + a[0] : a[0], y] : [x, rel ? y + a[0] : a[0]];
        out.push({ c: 'L', p: [px, py] });
        [x, y] = [px, py];
      } else if (k === 'A') {
        const [px, py] = at(a[5], a[6]);
        out.push(...svgArc(x, y, a, px, py));
        [x, y] = [px, py];
      } else {
        const pts: number[] = [];
        for (let j = 0; j + 1 < step; j += 2) pts.push(...at(a[j], a[j + 1]));
        const [ex, ey] = [pts[pts.length - 2], pts[pts.length - 1]];
        const p = k === 'C' ? pts
          : k === 'S' ? [x, y, ...pts]
          : [x + (2 / 3) * (pts[0] - x), y + (2 / 3) * (pts[1] - y),
             ex + (2 / 3) * (pts[0] - ex), ey + (2 / 3) * (pts[1] - ey), ex, ey];
        out.push({ c: 'C', p });
        [x, y] = [ex, ey];
      }
    }
  }
  return out;
}

/**
 * VML's path language, which is SVG's with the cases swapped: `m l c x` are the
 * absolute commands and `t r v` their relative twins, `e` ends the path. A value left
 * empty (`m,l21600,`) is 0; a path with arcs or quadrants (`al`, `qx`, …) reads as none.
 */
export function parseVmlPath(d: string): PathCmd[] {
  if (/[^mlcxtrvenfs\d\s,.+-]/i.test(d)) return [];
  const filled = d.replace(/[^a-z]+/gi, (args) => args.includes(',') ? args.split(',').map((v) => v.trim() || '0').join(',') : args);
  const svg = filled.replace(/[a-z]/g, (c) => ({ m: 'M', l: 'L', c: 'C', x: 'Z', t: 'm', r: 'l', v: 'c', e: '', n: '', f: '', s: '' }[c] ?? ''));
  return parseSvgPath(svg);
}

/** `draw:points="0,0 4001,1000"` — ODF's polygon and polyline outline. */
export function parseOdfPoints(points: string, closed: boolean): PathCmd[] {
  const nums = (points.match(/-?[\d.]+/g) ?? []).map(Number);
  const out: PathCmd[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push({ c: i ? 'L' : 'M', p: [nums[i], nums[i + 1]] });
  if (closed && out.length) out.push({ c: 'Z' });
  return out;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * An outline's parts, in ODF's own notation: each ends with `N`, and one marked `F` is
 * stroked only, one marked `S` filled only — how a preset fills a face once and draws
 * its features as lines. `H I J K` shade a face darker, a little darker, lighter, a little lighter.
 */
export type Shade = 'H' | 'I' | 'J' | 'K';
export type OutlinePart = { d: string; fill: boolean; stroke: boolean; shade?: Shade };

export function outlineParts(path: string): OutlinePart[] {
  return path.split('N').map((p) => {
    const shade = /[HIJK]/.exec(p)?.[0] as Shade | undefined;
    return { d: p.replace(/[FSHIJK]/g, '').trim(), fill: !p.includes('F'), stroke: !p.includes('S'), ...(shade ? { shade } : {}) };
  }).filter((p) => p.d);
}

const flags = (p: OutlinePart) => `${p.shade ? ` ${p.shade}` : ''}${p.fill ? '' : ' F'}${p.stroke ? '' : ' S'} N`;

export function joinOutlineParts(parts: OutlinePart[]): string {
  // A lone open part is never filled, so its `F` says nothing.
  const [one] = parts;
  if (parts.length === 1 && one.stroke && !one.shade && (one.fill || !one.d.includes('Z'))) return one.d;
  return parts.map((p) => `${p.d}${flags(p)}`).join(' ');
}

/** The filled parts, one path per shade in drawing order, and the stroked parts as one path. */
export function outlineLayers(path: string): { fills: { d: string; shade?: Shade }[]; stroke: string } {
  const parts = outlineParts(path);
  const fills: { d: string; shade?: Shade }[] = [];
  for (const p of parts.filter((q) => q.fill)) {
    const last = fills[fills.length - 1];
    if (last && last.shade === p.shade) last.d += ` ${p.d}`;
    else fills.push({ d: p.d, ...(p.shade ? { shade: p.shade } : {}) });
  }
  return { fills, stroke: parts.filter((p) => p.stroke).map((p) => p.d).join(' ') };
}

// LibreOffice's factors and truncation (measured on its render of a cube): darken scales
// toward black, lighten mixes toward white.
const SHADE: Record<Shade, number> = { H: -0.4, I: -0.2, J: 0.4, K: 0.2 };

/** A `#rrggbb` fill shaded as a face marked `shade`. */
export function shadeColor(hex: string, shade?: Shade): string {
  if (!shade || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const f = SHADE[shade];
  return `#${[1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.floor(f < 0 ? c * (1 + f) : c + (255 - c) * f).toString(16).padStart(2, '0');
  }).join('')}`;
}

/** A DrawingML preset as a node keeps it: its name, the adjust values the file set, its flips. */
export type DrawingMlPreset = { name: string; adj: Record<string, number>; flipH?: boolean; flipV?: boolean };
export type TextArea = [number, number, number, number];

// Stored attrs and imported text areas checked before use: a text area lies inside the
// box (LibreOffice's DOCX export scales its own `a:rect` by 635, probed in 26.2).
export const asTextArea = (v: unknown): TextArea | null => {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite)) return null;
  const [l, t, r, b] = v as TextArea;
  return l >= -0.5 && t >= -0.5 && r <= 100.5 && b <= 100.5 && l < r && t < b ? v as TextArea : null;
};
export const asShapePreset = (v: unknown): DrawingMlPreset | null => {
  const p = v as DrawingMlPreset | null;
  return typeof p?.name === 'string' && /^\w+$/.test(p.name) && p.adj && typeof p.adj === 'object'
    && Object.values(p.adj).every(Number.isFinite) ? p : null;
};

/** An outline whose stroked parts never close: a line, which may carry arrow heads. */
export function isOpenOutline(path: string): boolean {
  return !outlineLayers(path).stroke.includes('Z');
}

/** The outline mapped from its own viewBox into the 0…100 box the editor draws in. */
export function fitPath(cmds: PathCmd[], vbW: number, vbH: number, vbX = 0, vbY = 0): string {
  if (!cmds.length || vbW <= 0 || vbH <= 0) return '';
  const parts = cmds.map((c) => {
    if (c.c === 'Z') return 'Z';
    const nums = c.p.map((v, i) => r3(((v - (i % 2 ? vbY : vbX)) * 100) / (i % 2 ? vbH : vbW)));
    return `${c.c} ${nums.join(' ')}`;
  });
  return parts.join(' ');
}

/**
 * ODF's `draw:enhanced-path` for an outline the editor holds in its 0…100 box. The
 * shading letters are LibreOffice's own (`drawooo:`); `plain` leaves them out for `draw:`.
 */
export function odfEnhancedPath(path: string, plain = false): string {
  return outlineParts(path).map((p) => {
    const body = parseSvgPath(p.d).map((c) => (c.c === 'Z' ? 'Z'
      : `${c.c} ${c.p.map((v) => Math.round((v * VB) / 100)).join(' ')}`)).join(' ');
    return `${body}${flags(plain ? { ...p, shade: undefined } : p)}`;
  }).join(' ');
}

const ML_SHADE: Record<Shade, string> = { H: 'darken', I: 'darkenLess', J: 'lighten', K: 'lightenLess' };
export const shadeFromDrawingMl = (fill: string | null): Shade | undefined =>
  (Object.keys(ML_SHADE) as Shade[]).find((k) => ML_SHADE[k] === fill);

/** DrawingML's `<a:path>`s for the same outline, one per part, in a `w`×`h` space. */
export function drawingMlPath(path: string, w: number, h: number): string {
  return outlineParts(path).map(({ d, fill, stroke, shade }) => drawingMlPart(d, w, h,
    `${!fill ? ' fill="none"' : shade ? ` fill="${ML_SHADE[shade]}"` : ''}${stroke ? '' : ' stroke="0"'}`)).join('');
}

function drawingMlPart(path: string, w: number, h: number, attrs: string): string {
  const pt = (x: number, y: number) => `<a:pt x="${Math.round((x * w) / 100)}" y="${Math.round((y * h) / 100)}"/>`;
  const body = parseSvgPath(path).map((c) => {
    if (c.c === 'Z') return '<a:close/>';
    const pts = [];
    for (let i = 0; i + 1 < c.p.length; i += 2) pts.push(pt(c.p[i], c.p[i + 1]));
    return c.c === 'M' ? `<a:moveTo>${pts[0]}</a:moveTo>`
      : c.c === 'L' ? `<a:lnTo>${pts[0]}</a:lnTo>`
      : `<a:cubicBezTo>${pts.join('')}</a:cubicBezTo>`;
  }).join('');
  return `<a:path w="${w}" h="${h}"${attrs}>${body}</a:path>`;
}

// The three line kinds share their names, and the heads a file declares are what
// tells them apart (lineKindFor), so only the bare one is reachable by name.
const NAMED = (Object.keys(SHAPES) as ShapeKind[]).filter((k) => SHAPES[k].line !== 'end' && SHAPES[k].line !== 'both');
const BY_ODF = new Map(NAMED.map((k) => [SHAPES[k].odf, k]));
const BY_PRST = new Map([...NAMED.map((k) => [SHAPES[k].prst, k] as const), ['straightConnector1', 'line' as ShapeKind]]);

// null = a preset we don't draw, which the importers report rather than flatten to a
// rectangle. LibreOffice writes `circle` for an ellipse constrained to one.
export function shapeFromOdfType(type: string | null | undefined): ShapeKind | null {
  if (!type) return 'textbox';
  if (type === 'circle') return 'ellipse';
  // LibreOffice keeps a DOCX preset under its OOXML name ("ooxml-rect").
  if (type.startsWith('ooxml-')) return shapeFromPrst(type.slice(6));
  return BY_ODF.get(type) ?? null;
}

export function shapeFromPrst(prst: string | null | undefined): ShapeKind | null {
  if (!prst) return 'textbox';
  return BY_PRST.get(prst) ?? null;
}
