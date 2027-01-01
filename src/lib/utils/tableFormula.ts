// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table cell formulas and number recognition. The stored language is Word's
// (`SUM(ABOVE)`, `A1*2`, no leading `=`), the wider of the two; the two translations
// below cover the ODF leg, where LibreOffice writes `ooow:sum <A1:A3>`. Point and comma
// are the stored signs; a file and the dialog spell them their own way (FormulaSigns).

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

/** The signs a formula is spelled with: its decimals and thousands, and what parts a list. */
export type FormulaSigns = NumberLocale & { list: string };

// Formulas take a point for the Arabic decimal sign, which no program reads in one.
const formulaLocale = (loc: NumberLocale): NumberLocale =>
  (/[.,]/.test(loc.decimal) ? loc : { decimal: '.', group: ',' });

/** Word's signs: the file's w:decimalSymbol and w:listSeparator (docxCompat entries), else
 *  the language's. Its regional lists part by `;` where a comma or an apostrophe is in use. */
export function wordSigns(lang: string, settings: readonly string[] = []): FormulaSigns {
  const own = numberLocale(lang), loc = formulaLocale(own);
  const given = (name: string) => settings.find((e) => e.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const decimal = /^[.,]$/.test(given('decimalSymbol')) ? given('decimalSymbol') : loc.decimal;
  const swap = decimal === ',' ? '.' : ',';
  const list = /^[^\w\s.()+\-*/%:]$/.exec(given('listSeparator'))?.[0] ?? (decimal === ',' || loc !== own || /['’]/.test(own.group) ? ';' : ',');
  return { decimal, group: loc.group === decimal ? swap : loc.group, list: list === decimal ? ';' : list };
}

/** LibreOffice's signs in a Writer table: the document language's, a list parted by `|`.
 *  Two regions have a decimal point there and a comma in Intl. */
export function writerSigns(lang: string): FormulaSigns {
  const loc = /^(fr-CH|en-ZA)\b/.test(lang) ? { decimal: '.', group: '’' } : formulaLocale(numberLocale(lang));
  return { ...loc, list: '|' };
}

const typedSigns = (loc: NumberLocale): FormulaSigns => {
  const own = formulaLocale(loc);
  return { ...own, list: own.decimal === ',' ? ';' : ',' };
};

const escapeSign = (sign: string): string => sign.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

// A formula in other signs with point and comma: `0,19` is one number, `1.250,5` too. A digit
// behind a letter is a cell's name (A1,2), and no decimal begins behind a bracket.
function toStoredSigns(text: string, signs: FormulaSigns): string {
  const { decimal, group, list } = signs;
  const parts = group === list ? '(?!)' : /['’]/.test(group) ? "['’]" : group.trim() ? escapeSign(group) : '\\s';
  const d = escapeSign(decimal), grouped = `[1-9]\\d{0,2}(?:${parts}\\d{3})+`;
  const number = new RegExp(`(?<![\\w.,)%])(?:(${grouped}|\\d+)(${d}\\d+)?|(${d}\\d+))(?!\\w)`, 'g');
  const plain = text.replace(number, (_, whole = '', part = '', bare = '') =>
    whole.replace(/\D/g, '') + (part || bare).replace(decimal, '.'));
  return list === ',' ? plain : plain.split(list).join(',');
}

// The reverse.
function fromStoredSigns(formula: string, { decimal, list }: FormulaSigns): string {
  return formula.replace(/(?<![\w.])(\d*)\.(\d+)|,/g, (m, whole, part) => (m === ',' ? list : `${whole || '0'}${decimal}${part}`));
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
  emptyAt?: (ref: CellRef) => boolean;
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

/** Where each row and column of a table went, null for one that is gone. */
export type RefMoves = {
  rows: (number | null)[];
  cols: (number | null)[];
  /** The rows (columns) that were moved past the others; all of them in a sort. */
  moved?: (axis: 'row' | 'column', index: number) => boolean;
};

const LOST = '#REF!';

// The rows (columns) `from`..`to` read after the move: with what came in between, without
// what is gone or was moved out.
function movedSpan(from: number, to: number, places: (number | null)[], moved: (i: number) => boolean, own: number | null): [number, number] | null {
  const kept: { at: number; stays: boolean }[] = [];
  for (let i = from; i <= Math.min(to, places.length - 1); i++) {
    const at = places[i];
    if (at != null) kept.push({ at, stays: !moved(i) });
  }
  if (!kept.length) return null;
  const span = (of: { at: number }[]): [number, number] => [Math.min(...of.map((k) => k.at)), Math.max(...of.map((k) => k.at))];
  let [lo, hi] = span(kept);
  if (hi - lo + 1 !== kept.length && kept.some((k) => !k.stays)) {
    const stay = kept.filter((k) => k.stays);
    if (!stay.length) return [from, to];
    [lo, hi] = span(stay);
  }
  // The sum moved in among its own amounts reads those on the longer side.
  if (own != null && own >= lo && own <= hi) {
    const sides = [kept.filter((k) => k.at < own), kept.filter((k) => k.at > own)].sort((a, b) => b.length - a.length);
    if (sides[0].length) [lo, hi] = span(sides[0]);
  }
  // A range beyond the table's end stays open.
  return [lo, to >= places.length ? Math.max(to, hi) : hi];
}

/** `formula`, in the cell that was at `self`, reading the same cells after a move. */
export function movedRefs(formula: string, { rows, cols, moved = () => false }: RefMoves, self: CellRef): string {
  return formula.replace(/(?<![\w.#])([A-Z]+\d+)(?:(\s*:\s*)([A-Z]+\d+))?(?![\w(])/gi, (text, first: string, colon?: string, last?: string) => {
    const a = parseRef(first), b = last ? parseRef(last) : a;
    if (!a || !b) return text;
    const [top, bottom] = [Math.min(a.row, b.row), Math.max(a.row, b.row)], [left, right] = [Math.min(a.col, b.col), Math.max(a.col, b.col)];
    if (top >= rows.length || left >= cols.length) return text;
    const inRows = self.row >= top && self.row <= bottom, inCols = self.col >= left && self.col <= right;
    const own = (inside: boolean, across: boolean, at: number | null) => (last && across && !inside ? at : null);
    const down = movedSpan(top, bottom, rows, (i) => moved('row', i), own(inRows, inCols, rows[self.row]));
    const over = movedSpan(left, right, cols, (i) => moved('column', i), own(inCols, inRows, cols[self.col]));
    if (!down || !over) return LOST;
    if (down[0] === top && down[1] === bottom && over[0] === left && over[1] === right) return text;
    const from = refName({ row: down[0], col: over[0] });
    return last ? `${from}${colon}${refName({ row: down[1], col: over[1] })}` : from;
  });
}

const DIRECTIONS = ['ABOVE', 'BELOW', 'LEFT', 'RIGHT'] as const;
type Direction = (typeof DIRECTIONS)[number];

/** Whether the formula names cells by where they lie (`ABOVE`), which an ODF range does not say. */
export const namesDirection = (formula: string): boolean => new RegExp(`\\b(?:${DIRECTIONS.join('|')})\\b`, 'i').test(formula);

/** The rows a formula in `row` reads, one span for each reference, and its form: the
 *  formula without the rows, alike in a row and in one that goes on with it. */
export function rowsRead(formula: string, row: number, rows: number): { form: string; reads: { top: number; bottom: number; named: boolean }[] } {
  const reads: { top: number; bottom: number; named: boolean }[] = [];
  const form = plainRefs(formula).toUpperCase().replace(/(?<![\w.#])(?:([A-Z]+)(\d+)(?:\s*:\s*([A-Z]+)(\d+))?|(ABOVE|BELOW))(?![\w(])/g, (text, col, first, toCol, last, named) => {
    if (named) {
      const [top, bottom] = named === 'ABOVE' ? [0, row - 1] : [row + 1, rows - 1];
      if (top <= bottom) reads.push({ top, bottom, named: true });
      return text;
    }
    const a = Number(first) - 1, b = Number(last ?? first) - 1;
    reads.push({ top: Math.min(a, b), bottom: Math.max(a, b), named: false });
    return last ? `${col}#:${toCol}#` : `${col}#`;
  });
  return { form: form.replace(/\s+/g, ''), reads };
}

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

type Token = { kind: 'num'; value: number; text: string } | { kind: 'name'; value: string } | { kind: 'ref'; value: string } | { kind: 'op'; value: string };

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
      out.push({ kind: 'num', value, text: m[0] });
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

/** A typed formula in the stored form; where a comma is the decimal sign, `;` parts a list. */
export function readTypedFormula(text: string, loc: NumberLocale): string {
  return toStoredSigns(text, typedSigns(loc));
}

/** The reverse: the stored formula as the dialog shows it. */
export function shownFormula(formula: string, loc: NumberLocale): string {
  const signs = typedSigns(loc);
  return signs.decimal === '.' ? formula : fromStoredSigns(formula, signs);
}

// LibreOffice brackets its references. Any other `<` compares, in a formula of Word's.
const plainRefs = (formula: string): string => formula.replace(/<([A-Z]+(?:\d+(?::[A-Z]+\d+)?)?)>/gi, '$1');

// null = an error: the formula does not parse, has no finite result or reads a cell in error.
export function evalFormula(formula: string, ctx: FormulaCtx): number | null {
  const toks = tokenize(plainRefs(formula.replace(/^=/, '')));
  if (!toks || toks.length === 0) return null;
  try {
    const value = new Parser(toks, ctx).parse();
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

// The cells a direction stands for, as LibreOffice's formula language names them: it has no
// ABOVE. The empty cells behind the numbers are in, so one filled in later counts; a least or
// greatest value reads them as 0 there. Without a number: those cells, a text beside it, or 0.
function resolveDirection(name: string, ctx: FormulaCtx, emptyIsZero: boolean): string {
  if (!(DIRECTIONS as readonly string[]).includes(name)) return `<${name}>`;
  const cells = walk(name as Direction, ctx);
  let end = cells.findIndex((ref) => ctx.valueAt(ref) == null);
  if (end < 0) end = cells.length;
  if (end === 0 || !emptyIsZero) while (end < cells.length && ctx.emptyAt?.(cells[end])) end++;
  if (cells.length === 0) return '0';
  const [a, b] = [refName(cells[Math.max(end, 1) - 1]), refName(cells[0])];
  return a === b ? `<${a}>` : `<${a}:${b}>`;
}

const opAt = (toks: Token[], i: number, value: string): boolean => {
  const t = toks[i];
  return !!t && t.kind === 'op' && t.value === value;
};

// The index of the bracket closing the one at `from`.
function closing(toks: Token[], from: number): number {
  let depth = 0;
  for (let i = from; i < toks.length; i++) {
    if (opAt(toks, i, '(')) depth++;
    else if (opAt(toks, i, ')') && --depth === 0) return i;
  }
  return toks.length;
}

// The items of a list, by the separators outside brackets.
function listItems(toks: Token[]): Token[][] {
  const items: Token[][] = [[]];
  for (let i = 0; i < toks.length; i++) {
    const end = opAt(toks, i, '(') ? closing(toks, i) : i;
    if (opAt(toks, i, ',')) items.push([]);
    else items[items.length - 1].push(...toks.slice(i, end + 1));
    i = end;
  }
  return items;
}

const isGroup = (toks: Token[]): boolean => opAt(toks, 0, '(') && closing(toks, 0) === toks.length - 1;

// Whether the two languages share the formula: brackets match, every word is known (`known`)
// and no two operands stand side by side. Any other one stays as it is spelled.
function translatable(toks: Token[] | null, known: (name: string) => boolean): toks is Token[] {
  if (!toks) return false;
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], before = toks[i - 1];
    if (opAt(toks, i, '(')) depth++;
    else if (opAt(toks, i, ')') && --depth < 0) return false;
    if (t.kind === 'name' && !known(t.value)) return false;
    if (t.kind === 'op' || !before || before.kind === 'op') continue;
    if (![t, before].some((x) => x.kind === 'name' && isFunc(x.value))) return false;
  }
  return depth === 0;
}

const storedFunc = (name: string): string => FROM_WRITER_FUNC[name] ?? name;
const isFunc = (name: string): boolean => storedFunc(name) in FUNCS;
const isWord = (name: string): boolean => isFunc(name) || (DIRECTIONS as readonly string[]).includes(name);

// The functions that go on reading a list behind their bracket, `max (sum <A1:A2>)|<A3>`
// adding A3 up, and those that take their items in any order.
const TAKES_LIST = new Set(['SUM', 'PRODUCT', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'MOD']);
const ANY_ORDER = new Set(['SUM', 'PRODUCT', 'AVERAGE', 'MIN', 'MAX', 'COUNT']);

/**
 * `SUM(ABOVE)` → `sum <A1:A3>`: LibreOffice brackets every reference, parts a list with `|`
 * and rounds by an operator, `(<A1>*0,19) round 2`. A function takes in what follows it, so
 * a call within a formula is bracketed, and so is an item that calculates.
 */
export function toWriterFormula(formula: string, ctx: FormulaCtx, signs: FormulaSigns = writerSigns('en')): string {
  const toks = tokenize(plainRefs(formula.replace(/^=/, '')));
  if (!translatable(toks, isWord)) return fromStoredSigns(formula, signs);
  const emptyIsZero = toks.some((t) => t.kind === 'name' && (t.value === 'MIN' || t.value === 'MAX'));
  const item = (part: Token[]): string => {
    const text = write(part, false);
    const plain = part.length === 1 || (part.length === 3 && opAt(part, 1, ':'));
    // A call has its brackets already.
    return plain || (part[0]?.kind === 'name' && callEnd(part, 0) === part.length) ? text : `(${text})`;
  };
  const call = (name: string, args: Token[][]): string => {
    if (name === 'ROUND') return `${item(args[0])} round ${args[1] ? item(args[1]) : '0'}`;
    const lists = (part: Token[]) => part.some((t) => t.kind === 'name' && TAKES_LIST.has(t.value));
    const items = ANY_ORDER.has(name) ? [...args.filter((a) => !lists(a)), ...args.filter(lists)] : args;
    return `${WRITER_FUNC[name] ?? name.toLowerCase()} ${items.map(item).join('|')}`;
  };
  const write = (part: Token[], alone: boolean): string => {
    const out: string[] = [];
    for (let i = 0; i < part.length; i++) {
      const t = part[i];
      if (t.kind === 'num') out.push(fromStoredSigns(t.text, signs));
      else if (t.kind === 'ref') {
        const end = opAt(part, i + 1, ':') ? part[i + 2] : undefined;
        out.push(end?.kind === 'ref' ? `<${t.value}:${end.value}>` : `<${t.value}>`);
        if (end?.kind === 'ref') i += 2;
      } else if (t.kind === 'name' && !isFunc(t.value)) out.push(resolveDirection(t.value, ctx, emptyIsZero));
      else if (t.kind === 'name') {
        const end = callEnd(part, i), braced = opAt(part, i + 1, '(');
        const text = call(storedFunc(t.value), listItems(braced ? part.slice(i + 2, end - 1) : part.slice(i + 1, end)));
        out.push(alone && i === 0 && end === part.length ? text : `(${text})`);
        i = end - 1;
      } else if (t.value === '(') {
        const end = closing(part, i);
        out.push(`(${write(part.slice(i + 1, end), false)})`);
        i = end;
      } else if (t.value === '%' && part[i - 1]?.kind !== 'num') out.push(`(${out.pop() ?? ''}/100)`);
      else out.push(t.value === ',' ? '|' : t.value);
    }
    return out.join('');
  };
  return write(toks, true);
}

// Where the call at `i` ends: behind its bracket, else with the formula.
const callEnd = (toks: Token[], i: number): number => (opAt(toks, i + 1, '(') ? closing(toks, i + 1) + 1 : toks.length);

// Where the operand at `i` ends, its signs included.
function operandEnd(toks: Token[], i: number): number {
  while (opAt(toks, i, '-') || opAt(toks, i, '+')) i++;
  const t = toks[i];
  if (opAt(toks, i, '(')) return closing(toks, i) + 1;
  if (t?.kind === 'name' && isFunc(t.value)) return toks.length;
  return Math.min(toks.length, t?.kind === 'ref' && opAt(toks, i + 1, ':') ? i + 3 : i + 1);
}

const spelled = (t: Token): string => (t.kind === 'num' ? t.text : t.value);

/** LibreOffice's `ooow:sum <A1:A3>` in the stored form; one with a function only it has
 *  keeps its spelling. */
export function fromWriterFormula(raw: string, signs: FormulaSigns = writerSigns('en')): string {
  const body = toStoredSigns(raw.replace(/^\s*(ooow:|of:)+/, '').replace(/^\s*=/, '').trim(), signs);
  const toks = tokenize(plainRefs(body));
  if (!translatable(toks, isWord)) return body;
  const inner = (part: Token[]): string => read(isGroup(part) ? part.slice(1, -1) : part).join('');
  const read = (part: Token[]): string[] => {
    const out: string[] = [];
    let term = 0; // where the term begins that a `round` behind it takes
    for (let i = 0; i < part.length; i++) {
      const t = part[i];
      if (t.kind === 'name' && storedFunc(t.value) === 'ROUND' && out.length > term) {
        const left = out.splice(term), end = operandEnd(part, i + 1);
        const value = left.length === 1 && left[0].startsWith('(') ? left[0].slice(1, -1) : left.join('');
        out.push(`ROUND(${value},${inner(part.slice(i + 1, end))})`);
        i = end - 1;
      } else if (t.kind === 'name' && isFunc(t.value)) {
        // Without a list the function is applied to its first operand: `int <A5>*2`.
        const rest = part.slice(i + 1), first = operandEnd(rest, 0);
        const single = listItems(rest).length === 1 && rest[0]?.kind !== 'num' && !opAt(rest, 0, '-');
        const args = single ? rest.slice(0, first) : rest;
        out.push(`${storedFunc(t.value)}(${isGroup(args) ? listItems(args.slice(1, -1)).map((a) => read(a).join('')).join(',')
          : listItems(args).map(inner).join(',')})`);
        i += args.length;
      } else if (opAt(part, i, '(')) {
        const end = closing(part, i), within = part.slice(i + 1, end), text = read(within);
        // A call's own brackets are LibreOffice's.
        const isCall = text.length === 1 && within.length > 1 && !isGroup(within);
        out.push(isCall ? text[0] : `(${text.join('')})`);
        i = end;
      } else {
        const binary = i > 0 && (part[i - 1].kind !== 'op' || opAt(part, i - 1, ')') || opAt(part, i - 1, '%'));
        out.push(spelled(t));
        if (opAt(part, i, ',') || (binary && (opAt(part, i, '+') || opAt(part, i, '-')))) term = out.length;
      }
    }
    return out;
  };
  return read(toks).join('');
}

/** A formula field of a DOCX (` =SUM(A1:A3) `) in the stored form; one with a word or an
 *  operator the editor does not know keeps its spelling, in the stored signs. */
export function fromWordFormula(raw: string, signs: FormulaSigns): string {
  const body = toStoredSigns(raw.replace(/^\s*=/, '').trim(), signs);
  const toks = tokenize(body);
  return translatable(toks, isWord) ? toks.map((t) => (t.kind === 'name' ? storedFunc(t.value) : spelled(t))).join('') : body;
}

/** The reverse. */
export const toWordFormula = fromStoredSigns;
