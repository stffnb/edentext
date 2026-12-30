// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table cell formulas and number recognition. The stored language is Word's
// (`SUM(ABOVE)`, `A1*2`, no leading `=`), the wider of the two; the two translations
// below cover the ODF leg, where LibreOffice writes `ooow:sum <A1:A3>`.

export type NumberLocale = { decimal: string; group: string };

// The separators the document's language uses, from Intl. Seven digits: Spanish leaves four
// ungrouped. Austria groups amounts with a point, other numbers with a space, which reading a
// number skips anyway.
export function numberLocale(lang: string): NumberLocale {
  const parts = (['decimal', 'currency'] as const)
    .flatMap((style) => new Intl.NumberFormat(lang || 'en', { style, currency: 'EUR' }).formatToParts(1234567.5));
  const groups = parts.filter((p) => p.type === 'group').map((p) => p.value);
  return {
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
    group: groups.find((g) => g.trim()) ?? groups[0] ?? ',',
  };
}

// A cell's text as a number, or null when it is text. Spaces (incl. NBSP and the
// narrow one Intl groups with) are noise, and so are group separators where a grouped
// number has them, not in a date or a chapter (15.01.2024, 1.2.3 in German); anything
// else beyond one sign and one decimal separator makes it text, as in LibreOffice.
export function parseCellNumber(text: string, loc: NumberLocale): number | null {
  // The Swiss apostrophe is typed straight and printed curly.
  let s = (loc.group === '’' ? text.replace(/'/g, '’') : text).replace(/[\s  ]/g, '');
  if (loc.group && s.includes(loc.group)) {
    const [whole] = s.split(loc.decimal), groups = whole.replace(/^[+-]/, '').split(loc.group);
    // Two digits between separators are Indian grouping.
    if (!groups.every((g, i) => (i === groups.length - 1 ? /^\d{3}$/ : i ? /^\d{2,3}$/ : /^\d{1,3}$/).test(g))) return null;
    s = whole.split(loc.group).join('') + s.slice(whole.length);
  }
  if (!s) return null;
  if (loc.decimal !== '.') s = s.split(loc.decimal).join('.');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// General number format: no grouping, the locale's decimal separator, and the
// float noise of a sum rounded off.
export function formatCellNumber(n: number, loc: NumberLocale): string {
  if (!Number.isFinite(n)) return '';
  const s = String(Math.round(n * 1e10) / 1e10);
  return loc.decimal === '.' ? s : s.replace('.', loc.decimal);
}

export type CellRef = { row: number; col: number };

export type FormulaCtx = {
  rows: number;
  cols: number;
  self: CellRef;
  // null = the cell holds no number, which stops a directional walk. Throws for a formula
  // in error, which the one reading it then is too.
  valueAt: (ref: CellRef) => number | null;
  // The cell a place belongs to: a merged one covers several and counts once.
  cellAt?: (ref: CellRef) => unknown;
};

export function colName(col: number): string {
  let s = '';
  for (let n = col; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

export function parseRef(s: string): CellRef | null {
  const m = /^([A-Z]+)(\d+)$/.exec(s.toUpperCase());
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) {
    col = col * 26 + (ch.charCodeAt(0) - 64);
    if (!Number.isSafeInteger(col)) return null;
  }
  const row = Number(m[2]);
  return Number.isSafeInteger(row) && row > 0 ? { row: row - 1, col: col - 1 } : null;
}

export const refName = (r: CellRef): string => `${colName(r.col)}${r.row + 1}`;

const DIRECTIONS = ['ABOVE', 'BELOW', 'LEFT', 'RIGHT'] as const;
type Direction = (typeof DIRECTIONS)[number];

const FUNCS: Record<string, (v: number[]) => number> = {
  SUM: (v) => v.reduce((a, b) => a + b, 0),
  PRODUCT: (v) => v.reduce((a, b) => a * b, 1),
  AVERAGE: (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0),
  MIN: (v) => (v.length ? Math.min(...v) : 0),
  MAX: (v) => (v.length ? Math.max(...v) : 0),
  COUNT: (v) => v.length,
  ABS: (v) => Math.abs(v[0] ?? 0),
  INT: (v) => Math.trunc(v[0] ?? 0),
  SIGN: (v) => Math.sign(v[0] ?? 0),
  MOD: (v) => (v[0] ?? 0) % (v[1] ?? 0),
  ROUND: (v) => {
    const f = 10 ** Math.trunc(v[1] ?? 0);
    return Math.round((v[0] ?? 0) * f) / f;
  },
};

export const FORMULA_FUNCTIONS = Object.keys(FUNCS);

// LibreOffice's own names for the ones it spells differently.
const WRITER_FUNC: Record<string, string> = { AVERAGE: 'mean' };
const FROM_WRITER_FUNC: Record<string, string> = { MEAN: 'AVERAGE' };

type Token = { kind: 'num'; value: number } | { kind: 'name'; value: string } | { kind: 'ref'; value: string } | { kind: 'op'; value: string };

// One tokenizer for both evaluation and the two translations, so a formula the
// evaluator accepts is exactly one an export can rewrite.
function tokenize(src: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^\d*\.?\d+/.exec(src.slice(i));
      if (!m) return null;
      const value = Number(m[0]);
      if (!Number.isFinite(value)) return null;
      out.push({ kind: 'num', value });
      i += m[0].length;
    } else if (/[A-Za-z]/.test(c)) {
      const m = /^[A-Za-z]+\d*/.exec(src.slice(i))!;
      const word = m[0].toUpperCase();
      out.push(/\d/.test(word) ? { kind: 'ref', value: word } : { kind: 'name', value: word });
      i += m[0].length;
    } else if ('+-*/(),;:%|'.includes(c)) {
      out.push({ kind: 'op', value: c === ';' || c === '|' ? ',' : c });
      i++;
    } else return null;
  }
  return out;
}

class Parser {
  private i = 0;
  constructor(private readonly toks: Token[], private readonly ctx: FormulaCtx) {}

  parse(): number {
    const v = this.expr();
    if (this.i < this.toks.length) throw new Error('trailing');
    return v;
  }

  private at(value: string): boolean {
    const t = this.toks[this.i];
    return !!t && t.kind === 'op' && t.value === value;
  }

  private expr(): number {
    let v = this.term();
    for (;;) {
      if (this.at('+')) { this.i++; v += this.term(); }
      else if (this.at('-')) { this.i++; v -= this.term(); }
      else return v;
    }
  }

  private term(): number {
    let v = this.unary();
    for (;;) {
      if (this.at('*')) { this.i++; v *= this.unary(); }
      else if (this.at('/')) {
        this.i++;
        const d = this.unary();
        if (d === 0) throw new Error('div0');
        v /= d;
      } else return v;
    }
  }

  private unary(): number {
    if (this.at('-')) { this.i++; return -this.unary(); }
    if (this.at('+')) { this.i++; return this.unary(); }
    let v = this.primary();
    while (this.at('%')) { this.i++; v /= 100; }
    return v;
  }

  private primary(): number {
    const t = this.toks[this.i];
    if (!t) throw new Error('eof');
    if (t.kind === 'num') { this.i++; return t.value; }
    if (this.at('(')) {
      this.i++;
      const v = this.expr();
      if (!this.at(')')) throw new Error('paren');
      this.i++;
      return v;
    }
    if (t.kind === 'ref') { this.i++; return this.cells(t.value).reduce((a, b) => a + b, 0); }
    if (t.kind === 'name') {
      this.i++;
      const fn = FUNCS[t.value];
      if (!fn) return this.direction(t.value).reduce((a, b) => a + b, 0);
      // Both `SUM(A1:A3)` and LibreOffice's parenthesis-free `sum <A1:A3>` arrive
      // here as the same tokens, so the brackets are optional.
      const braced = this.at('(');
      if (braced) this.i++;
      const args: number[] = [];
      for (;;) {
        const a = this.toks[this.i];
        if (!a || (a.kind === 'op' && a.value === ')')) break;
        // In brackets a cell can begin a calculation: ROUND(A1*0.19,2).
        const next = this.toks[this.i + (a.kind === 'ref' && opAt(this.toks, this.i + 1, ':') ? 3 : 1)];
        const calculates = braced && next?.kind === 'op' && '+-*/%'.includes(next.value);
        if (!calculates && (a.kind === 'ref' || (a.kind === 'name' && !FUNCS[a.value]))) {
          this.i++;
          args.push(...(a.kind === 'ref' ? this.cells(a.value) : this.direction(a.value)));
        } else args.push(this.expr());
        if (this.at(',')) this.i++;
        else break;
      }
      if (braced) {
        if (!this.at(')')) throw new Error('paren');
        this.i++;
      }
      return fn(args);
    }
    throw new Error('token');
  }

  // A reference or, with a `:` behind it, a rectangular range. A cell holding no
  // number counts as nothing, which is what makes AVERAGE ignore empty cells.
  private cells(name: string): number[] {
    const from = parseRef(name);
    if (!from) throw new Error('ref');
    let to = from;
    if (this.at(':')) {
      this.i++;
      const t = this.toks[this.i];
      if (!t || t.kind !== 'ref') throw new Error('range');
      this.i++;
      const end = parseRef(t.value);
      if (!end) throw new Error('range');
      to = end;
    }
    const out: number[] = [];
    const seen = new Set<unknown>();
    for (let r = Math.min(from.row, to.row); r <= Math.min(Math.max(from.row, to.row), this.ctx.rows - 1); r++) {
      for (let c = Math.min(from.col, to.col); c <= Math.min(Math.max(from.col, to.col), this.ctx.cols - 1); c++) {
        const ref = { row: r, col: c };
        const v = this.ctx.valueAt(ref);
        if (v != null && this.first(ref, seen)) out.push(v);
      }
    }
    return out;
  }

  // Word's ABOVE/LEFT/BELOW/RIGHT: the run of numbers next to the formula cell,
  // stopping at the first cell that holds none.
  private direction(name: string): number[] {
    if (!(DIRECTIONS as readonly string[]).includes(name)) throw new Error('name');
    const out: number[] = [];
    const seen = new Set<unknown>();
    for (const ref of walk(name as Direction, this.ctx)) {
      const v = this.ctx.valueAt(ref);
      if (v == null) break;
      if (this.first(ref, seen)) out.push(v);
    }
    return out;
  }

  private first(ref: CellRef, seen: Set<unknown>): boolean {
    if (!this.ctx.cellAt) return true;
    const cell = this.ctx.cellAt(ref);
    return !seen.has(cell) && !!seen.add(cell);
  }
}

function walk(dir: Direction, ctx: FormulaCtx): CellRef[] {
  const { row, col } = ctx.self;
  const out: CellRef[] = [];
  if (dir === 'ABOVE') for (let r = row - 1; r >= 0; r--) out.push({ row: r, col });
  else if (dir === 'BELOW') for (let r = row + 1; r < ctx.rows; r++) out.push({ row: r, col });
  else if (dir === 'LEFT') for (let c = col - 1; c >= 0; c--) out.push({ row, col: c });
  else for (let c = col + 1; c < ctx.cols; c++) out.push({ row, col: c });
  // A merged cell is not beside itself.
  const own = ctx.cellAt?.(ctx.self);
  return ctx.cellAt ? out.filter((ref) => ctx.cellAt!(ref) !== own) : out;
}

// A typed formula in the stored form: where the language writes a decimal comma, `0,19` is one
// number, `1.250,5` too, and `;` parts a list. A digit behind a letter is a cell's name (A1,2).
export function readTypedFormula(text: string, loc: NumberLocale): string {
  if (loc.decimal !== ',') return text;
  return text.replace(/(?<![\w.,])(?:([1-9]\d{0,2}(?:\.\d{3})+|\d+)(,\d+)?|(,\d+))(?![\w])/g, (_, whole = '', part = '', bare = '') =>
    (/^[1-9]\d{0,2}(\.\d{3})+$/.test(whole) ? whole.replace(/\./g, '') : whole) + (part || bare).replace(',', '.')).replace(/;/g, ',');
}

/** The reverse: the stored formula as the dialog shows it. */
export function shownFormula(formula: string, loc: NumberLocale): string {
  if (loc.decimal !== ',') return formula;
  return formula.replace(/(?<![\w.])(\d*)\.(\d+)|,/g, (m, whole, part) => (m === ',' ? ';' : `${whole || '0'},${part}`));
}

// null = an error: the formula does not parse, has no finite result or reads a cell in error.
export function evalFormula(formula: string, ctx: FormulaCtx): number | null {
  const toks = tokenize(formula.replace(/^=/, '').replace(/[<>]/g, ''));
  if (!toks || toks.length === 0) return null;
  try {
    const value = new Parser(toks, ctx).parse();
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

// The range a direction stands for, so the ODF leg can name cells: LibreOffice's
// formula language has no ABOVE. An empty run collapses to the cell itself.
function resolveDirection(name: string, ctx: FormulaCtx): string {
  if (!(DIRECTIONS as readonly string[]).includes(name)) return name;
  const run: CellRef[] = [];
  for (const ref of walk(name as Direction, ctx)) {
    if (ctx.valueAt(ref) == null) break;
    run.push(ref);
  }
  if (run.length === 0) return refName(ctx.self);
  const [a, b] = [refName(run[run.length - 1]), refName(run[0])];
  return a === b ? a : `${a}:${b}`;
}

const opAt = (toks: Token[], i: number, value: string): boolean => {
  const t = toks[i];
  return !!t && t.kind === 'op' && t.value === value;
};

// `SUM(ABOVE)` → `sum <A1:A3>`: LibreOffice brackets every reference, separates a
// list with `|` and writes a function's argument without parentheses.
export function toWriterFormula(formula: string, ctx: FormulaCtx): string {
  const toks = tokenize(formula.replace(/^=/, '').replace(/[<>]/g, ''));
  if (!toks) return formula;
  // One entry per open bracket: true = a call's, which LibreOffice does not write.
  const swallowed: boolean[] = [];
  let out = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'num') out += String(t.value);
    else if (t.kind === 'ref') {
      const range = opAt(toks, i + 1, ':') && toks[i + 2]?.kind === 'ref';
      out += range ? `<${t.value}:${toks[i + 2].value}>` : `<${t.value}>`;
      if (range) i += 2;
    } else if (t.kind === 'name') {
      if (!FUNCS[t.value]) { out += `<${resolveDirection(t.value, ctx)}>`; continue; }
      out += `${WRITER_FUNC[t.value] ?? t.value.toLowerCase()} `;
      if (opAt(toks, i + 1, '(')) { i++; swallowed.push(true); }
    } else if (t.value === '(') { swallowed.push(false); out += '('; }
    else if (t.value === ')') {
      // Brackets that do not match stay as typed: without them LibreOffice reads a result.
      if (!swallowed.length) return formula;
      if (!swallowed.pop()) out += ')';
    }
    else out += t.value === ',' ? '|' : t.value;
  }
  return swallowed.length ? formula : out.trim();
}

// The reverse, for both foreign legs: LibreOffice's `ooow:sum <A1:A3>` and Word's
// `=SUM(A1:A3)` both land back on the stored form.
export function fromWriterFormula(raw: string): string {
  const body = raw.replace(/^\s*(ooow:|of:)+/, '').replace(/^\s*=/, '').trim();
  const toks = tokenize(body.replace(/[<>]/g, ''));
  if (!toks) return body;
  let open = 0;
  let out = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'num') out += String(t.value);
    else if (t.kind === 'ref') out += t.value;
    else if (t.kind === 'name') {
      const name = FROM_WRITER_FUNC[t.value] ?? t.value;
      if (!FUNCS[name]) { out += name; continue; }
      out += `${name}(`;
      // Only a call LibreOffice wrote without brackets still needs one closed.
      if (opAt(toks, i + 1, '(')) i++;
      else open++;
    } else out += t.value;
  }
  return out + ')'.repeat(open);
}
