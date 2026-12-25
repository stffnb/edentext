// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The formula AST and its LaTeX face. A formula node stores only its LaTeX source;
// every other representation (MathML on screen and in .odt, OMML in .docx) is derived
// from the tree this module parses. See docs/architecture/formulas.md.

export type TxtKind = 'i' | 'n' | 'o' | 'f'; // identifier, number, operator, upright name

export type MathNode =
  | { k: 'row'; xs: MathNode[] }
  | { k: 'txt'; s: string; kind: TxtKind }
  | { k: 'frac'; num: MathNode; den: MathNode; noBar?: true }
  | { k: 'script'; base: MathNode; sub?: MathNode; sup?: MathNode; lim?: true } // lim: under/over
  | { k: 'sqrt'; x: MathNode; index?: MathNode }
  | { k: 'fence'; open: string; close: string; x: MathNode }
  | { k: 'nary'; op: string; lo?: MathNode; hi?: MathNode; x: MathNode; under: boolean }
  | { k: 'acc'; name: string; x: MathNode }
  | { k: 'matrix'; rows: MathNode[][]; open: string; close: string; align?: string[] } // align: per row, l/c/r per cell
  | { k: 'space'; em: number }
  | { k: 'color'; color: string; x: MathNode }
  | { k: 'phantom'; x: MathNode } // takes its room, draws nothing
  | { k: 'strike'; dir: StrikeDir; x: MathNode }
  | { k: 'size'; size: SizeName | number; x: MathNode };

// A line through: horizontal, up or down the diagonal, or both diagonals.
export type StrikeDir = 'h' | 'u' | 'd' | 'x';
export const STRIKE_CMD: Record<StrikeDir, string> = { h: 'sout', u: 'cancel', d: 'bcancel', x: 'xcancel' };
// The size switches, by their size against the formula's. A file's size that none matches is kept
// in points against the object's base (`\mathsize{16pt}`, LibreOffice's `size 16`; 12pt unless its settings say).
export const SIZES = { tiny: 0.5, scriptsize: 0.7, footnotesize: 0.8, small: 0.9, large: 1.2, Large: 1.44, LARGE: 1.728, huge: 2.074, Huge: 2.488 };
export type SizeName = keyof typeof SIZES;
export const sizeRatio = (size: SizeName | number, base = 12): number => (typeof size === 'number' ? size / base : SIZES[size]);
export function sizeOf(ratio: number, base = 12): SizeName | number | null {
  if (!(ratio > 0) || Math.abs(ratio - 1) < 0.003) return null;
  const named = (Object.keys(SIZES) as SizeName[]).find((n) => Math.abs(SIZES[n] - ratio) < 0.003);
  return named ?? Math.round(ratio * base * 100) / 100;
}

export const row = (xs: MathNode[]): MathNode => (xs.length === 1 ? xs[0] : { k: 'row', xs });
// A table's cell alignment (StarMath's alignl/alignr, LaTeX's array): kept only where one is not centred.
export const cellAlign = (n: { align?: string[] }, r: number, c: number): string => n.align?.[r]?.[c] ?? 'c';
export const withAlign = (m: Extract<MathNode, { k: 'matrix' }>, align: string[][]): MathNode => {
  if (align.some((r) => r.some((a) => a !== 'c'))) m.align = m.rows.map((r, i) => r.map((_, j) => align[i]?.[j] ?? 'c').join(''));
  return m;
};
export const txt = (s: string, kind: TxtKind): MathNode => ({ k: 'txt', s, kind });

const OPENS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '⟨': '⟩', '⌊': '⌋', '⌈': '⌉' };
const isTxt = (n: MathNode | undefined, s: string) => n?.k === 'txt' && n.kind === 'o' && n.s === s;
/** A row's plain bracket pairs (same kind, nested ones too) as fences, for LibreOffice's
 *  "scale all brackets"; `made` collects the fences so made. */
export function pairBrackets(xs: MathNode[], made?: Set<MathNode>): MathNode[] {
  const out: MathNode[] = [];
  for (let i = 0; i < xs.length; i++) {
    const n = xs[i], close = n.k === 'txt' && n.kind === 'o' ? OPENS[n.s] : undefined;
    let depth = 0, j = i + 1;
    for (; close && j < xs.length; j++) {
      if (isTxt(xs[j], (n as { s: string }).s)) depth++;
      else if (isTxt(xs[j], close) && !depth--) break;
    }
    if (!close || j >= xs.length) { out.push(n); continue; }
    const fence: MathNode = { k: 'fence', open: (n as { s: string }).s, close, x: row(pairBrackets(xs.slice(i + 1, j), made)) };
    made?.add(fence);
    out.push(fence);
    i = j;
  }
  return out;
}

const EMPTY: MathNode = { k: 'row', xs: [] };

// ---- symbols ---------------------------------------------------------------
// One table drives both directions, so an imported α is written back as \alpha.
export const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ',
  varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // Capitals are upright (TeX, ISO, LibreOffice, Word); amsmath's italic ones are the math italic letters.
  varGamma: '𝛤', varDelta: '𝛥', varTheta: '𝛩', varLambda: '𝛬', varXi: '𝛯', varPi: '𝛱',
  varSigma: '𝛴', varUpsilon: '𝛶', varPhi: '𝛷', varPsi: '𝛹', varOmega: '𝛺',
  times: '×', div: '÷', pm: '±', mp: '∓', cdot: '⋅', ast: '∗', star: '⋆',
  circ: '∘', bullet: '∙', oplus: '⊕', ominus: '⊖', otimes: '⊗', odot: '⊙',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', equiv: '≡',
  approx: '≈', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫',
  subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', in: '∈', notin: '∉',
  cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', forall: '∀', exists: '∃',
  neg: '¬', wedge: '∧', vee: '∨', angle: '∠', perp: '⊥', parallel: '∥',
  infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ',
  aleph: 'ℵ', prime: '′', degree: '°', dots: '…', ldots: '…', cdots: '⋯',
  vdots: '⋮', ddots: '⋱',
  rightarrow: '→', to: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦',
  uparrow: '↑', downarrow: '↓',
  leqslant: '⩽', geqslant: '⩾', nless: '≮', ngtr: '≯', prec: '≺', succ: '≻', asymp: '≍',
  doteq: '≐', lessapprox: '⪅', subsetneq: '⊊', supsetneq: '⊋', nsubseteq: '⊈', ni: '∋',
  sqsubseteq: '⊑', sqcup: '⊔', sqcap: '⊓', uplus: '⊎', wr: '≀', amalg: '⨿', dagger: '†',
  ddagger: '‡', mid: '∣', nmid: '∤', vdash: '⊢', dashv: '⊣', models: '⊨', top: '⊤', bot: '⊥',
  land: '∧', lor: '∨', lnot: '¬', nexists: '∄', complement: '∁', varnothing: '∅',
  therefore: '∴', because: '∵', square: '□', Box: '□', triangle: '△', diamond: '⋄',
  wp: '℘', mho: '℧', beth: 'ℶ', imath: 'ı', jmath: 'ȷ', checkmark: '✓', flat: '♭', sharp: '♯',
  longrightarrow: '⟶', longleftarrow: '⟵', longleftrightarrow: '⟷', Longrightarrow: '⟹',
  Longleftarrow: '⟸', Longleftrightarrow: '⟺', implies: '⟹', impliedby: '⟸', iff: '⟺',
  longmapsto: '⟼', hookrightarrow: '↪', hookleftarrow: '↩', updownarrow: '↕', Uparrow: '⇑',
  Downarrow: '⇓', nearrow: '↗', searrow: '↘', nwarrow: '↖', swarrow: '↙', rightleftharpoons: '⇌',
  leftharpoonup: '↼', rightharpoonup: '⇀', circlearrowleft: '↺', circlearrowright: '↻',
  vartriangle: '△', bigtriangleup: '△', bigtriangledown: '▽', bigcirc: '◯', lozenge: '◊',
  digamma: 'ϝ', varkappa: 'ϰ', backslash: '∖', smallsetminus: '∖', cdotp: '·',
  langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', llbracket: '⟦', rrbracket: '⟧',
};

// n-ary operators: the ones whose limits sit under/over the sign in display style.
export const NARY: Record<string, string> = {
  sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭',
  oint: '∮', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂',
  bigwedge: '⋀', bigvee: '⋁', lim: 'lim',
};
const UNDER_LIMITS = new Set(['sum', 'prod', 'coprod', 'bigcup', 'bigcap', 'bigoplus', 'bigotimes', 'bigwedge', 'bigvee', 'lim']);

// Upright function names (LaTeX writes \sin, Word an m:func with m:sty="p").
export const FUNCS = [
  'arccos', 'arcsin', 'arctan', 'arg', 'cosh', 'coth', 'cos', 'cot', 'csc',
  'deg', 'det', 'dim', 'exp', 'gcd', 'hom', 'inf', 'ker', 'lg', 'ln', 'log',
  'max', 'min', 'Pr', 'sec', 'sinh', 'sin', 'sup', 'tanh', 'tan',
];

// Each accent's mark on screen and in .odt (MathML) and in .docx (OMML, Word's combining
// marks). A narrow accent is a spacing mark that never stretches: Chromium sets a combining
// one beside a single letter. A wide one stretches over its base.
export interface AccentDef { mathml: string; omml: string; wide?: true; under?: true }
export const ACCENTS: Record<string, AccentDef> = {
  hat: { mathml: 'ˆ', omml: '̂' }, widehat: { mathml: '̂', omml: '̂', wide: true },
  tilde: { mathml: '˜', omml: '̃' }, widetilde: { mathml: '~', omml: '̃', wide: true },
  bar: { mathml: '¯', omml: '̅' }, overline: { mathml: '_', omml: '‾', wide: true },
  underline: { mathml: '_', omml: '_', wide: true, under: true },
  vec: { mathml: '→', omml: '⃗' }, dot: { mathml: '˙', omml: '̇' },
  ddot: { mathml: '¨', omml: '̈' }, dddot: { mathml: '⋯', omml: '⃛' }, check: { mathml: 'ˇ', omml: '̌' },
  breve: { mathml: '˘', omml: '̆' }, acute: { mathml: '´', omml: '́' },
  grave: { mathml: '`', omml: '̀' }, mathring: { mathml: '˚', omml: '̊' },
  overbrace: { mathml: '⏞', omml: '⏞', wide: true }, underbrace: { mathml: '⏟', omml: '⏟', wide: true, under: true },
};
// A brace's label is a script over (under) it, as TeX's \overbrace{x}^{n}.
export const isBrace = (n: MathNode): boolean => n.k === 'acc' && (n.name === 'overbrace' || n.name === 'underbrace');
// Every mark a file may use for an accent, spacing or combining, to its name.
const ACCENT_BY_CHAR: Record<string, string> = {
  '^': 'hat', '̂': 'hat', '~': 'tilde', '̃': 'tilde', '̄': 'bar', '̅': 'bar',
  '⃗': 'vec', '⃑': 'vec', '̇': 'dot', '̈': 'ddot', '⃛': 'dddot', '̌': 'check',
  '̆': 'breve', '́': 'acute', '̀': 'grave', '̊': 'mathring',
  '‾': 'overline', '_': 'underline', '̲': 'underline', '̱': 'underline',
  '⏞': 'overbrace', '︷': 'overbrace', '⏟': 'underbrace', '︸': 'underbrace',
};
for (const [name, a] of Object.entries(ACCENTS)) if (!a.wide) ACCENT_BY_CHAR[a.mathml] ??= name;
export const accentOf = (ch: string): string | null => ACCENT_BY_CHAR[ch] ?? null;

// The hat and the tilde come narrow and wide; a file that does not say which (OMML, which
// always stretches) gets the wide one over more than one character.
const WIDE: Record<string, string> = { hat: 'widehat', tilde: 'widetilde' };
export function accentNode(name: string, x: MathNode, wide?: boolean): MathNode {
  const narrow = Object.keys(WIDE).find((k) => WIDE[k] === name) ?? name;
  wide ??= !(x.k === 'txt' && Array.from(x.s).length === 1);
  return { k: 'acc', name: wide && WIDE[narrow] ? WIDE[narrow] : narrow, x };
}

// Letter styles (\mathbb{R}) are the Unicode mathematical letters themselves, so every face
// shows them without a style model: [capital A, small a, digit 0] and the older letterlike holes.
const ALPHA: Record<string, [number, number, number | null, Record<string, string>]> = {
  mathbf: [0x1D400, 0x1D41A, 0x1D7CE, {}],
  boldsymbol: [0x1D468, 0x1D482, 0x1D7CE, {}],
  mathcal: [0x1D49C, 0x1D4B6, null, { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' }],
  mathfrak: [0x1D504, 0x1D51E, null, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }],
  mathbb: [0x1D538, 0x1D552, 0x1D7D8, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }],
  mathsf: [0x1D5A0, 0x1D5BA, 0x1D7E2, {}],
  mathtt: [0x1D670, 0x1D68A, 0x1D7F6, {}],
};
// Math italic has no entry: its letters are plain math letters (h the Planck constant).
export function styledChar(style: string, ch: string): string {
  if (style === 'mathit') return /[A-Z]/.test(ch) ? String.fromCodePoint(0x1D434 + ch.charCodeAt(0) - 65) : ch === 'h' ? 'ℎ' : /[a-z]/.test(ch) ? String.fromCodePoint(0x1D44E + ch.charCodeAt(0) - 97) : ch;
  return styled(style, ch);
}
function styled(style: string, ch: string): string {
  const [cap, small, digit, holes] = ALPHA[style];
  if (holes[ch]) return holes[ch];
  if (/[A-Z]/.test(ch)) return String.fromCodePoint(cap + ch.charCodeAt(0) - 65);
  if (/[a-z]/.test(ch)) return String.fromCodePoint(small + ch.charCodeAt(0) - 97);
  if (/[0-9]/.test(ch) && digit != null) return String.fromCodePoint(digit + ch.charCodeAt(0) - 48);
  return ch;
}
// A styled letter back to its style and plain letter; math italic is plain math.
const STYLE_BY_CHAR = new Map<string, [string, string]>();
for (const style of Object.keys(ALPHA)) {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
    const got = styled(style, ch);
    if (got !== ch && !STYLE_BY_CHAR.has(got)) STYLE_BY_CHAR.set(got, [style, ch]);
  }
}
for (let i = 0; i < 26; i++) {
  STYLE_BY_CHAR.set(String.fromCodePoint(0x1D434 + i), ['', String.fromCharCode(65 + i)]);
  if (i !== 7) STYLE_BY_CHAR.set(String.fromCodePoint(0x1D44E + i), ['', String.fromCharCode(97 + i)]);
}
STYLE_BY_CHAR.set('ℎ', ['', 'h']);

const OPEN_CLOSE: Record<string, string> = {
  '(': '(', ')': ')', '[': '[', ']': ']', '\\{': '{', '\\}': '}', '|': '|',
  '\\|': '‖', '\\langle': '⟨', '\\rangle': '⟩', '\\lfloor': '⌊', '\\rfloor': '⌋',
  '\\lceil': '⌈', '\\rceil': '⌉', '.': '', '\\lvert': '|', '\\rvert': '|', '\\lVert': '‖',
  '\\rVert': '‖', '\\vert': '|', '\\Vert': '‖', '\\lbrace': '{', '\\rbrace': '}',
  '\\lbrack': '[', '\\rbrack': ']',
};

const MATRIX_FENCES: Record<string, [string, string]> = {
  matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'],
  Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'],
  cases: ['{', ''],
};

const SPACES: Record<string, number> = { ',': 0.167, ':': 0.222, ';': 0.278, '!': -0.167, quad: 1, qquad: 2 };

// Reverse symbol lookup, first name wins so \le beats \leq when writing back.
const NAME_BY_CHAR = new Map<string, string>();
for (const [name, ch] of Object.entries(SYMBOLS)) if (!NAME_BY_CHAR.has(ch)) NAME_BY_CHAR.set(ch, name);
const NARY_BY_CHAR = new Map<string, string>();
for (const [name, ch] of Object.entries(NARY)) if (!NARY_BY_CHAR.has(ch)) NARY_BY_CHAR.set(ch, name);

export const naryIsUnder = (op: string): boolean => {
  const name = NARY_BY_CHAR.get(op);
  return !!name && UNDER_LIMITS.has(name);
};
export const isNaryOp = (op: string): boolean => NARY_BY_CHAR.has(op);

// ---- colour ------------------------------------------------------------------
// A formula's colour is a name of this table (MathML's and StarMath's, as CSS defines
// them; a hex one of them is too) or #RRGGBB; OMML stores the hex. Anything else is none.
export const COLOR_HEX: Record<string, string> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', cyan: '00FFFF',
  magenta: 'FF00FF', yellow: 'FFFF00', gray: '808080', silver: 'C0C0C0', maroon: '800000', olive: '808000',
  lime: '00FF00', aqua: '00FFFF', teal: '008080', navy: '000080', fuchsia: 'FF00FF', purple: '800080', orange: 'FFA500',
};
export function normColor(v: string | null | undefined): string | null {
  const s = (v ?? '').trim().toLowerCase();
  if (s in COLOR_HEX) return s;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(s);
  if (!m) return null;
  const hex = (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase();
  return Object.keys(COLOR_HEX).find((name) => COLOR_HEX[name] === hex) ?? `#${hex}`;
}
export const colorHex = (c: string): string => COLOR_HEX[c] ?? c.replace(/^#/, '');
export const colored = (color: string | null, x: MathNode): MathNode => (color ? { k: 'color', color, x } : x);

// Neighbours of one colour become one coloured run (a file colours each token).
export function joinColors(xs: MathNode[]): MathNode[] {
  const out: MathNode[] = [];
  for (const n of xs) {
    const last = out[out.length - 1];
    if (n.k === 'color' && last?.k === 'color' && last.color === n.color) {
      out[out.length - 1] = { k: 'color', color: n.color, x: row([...(last.x.k === 'row' ? last.x.xs : [last.x]), ...(n.x.k === 'row' ? n.x.xs : [n.x])]) };
    } else out.push(n);
  }
  return out;
}

// The character class decides the MathML element (mi/mn/mo) and OMML styling.
export function classify(ch: string): TxtKind {
  if (/[0-9.]|\p{Nd}/u.test(ch)) return 'n';
  if (/\p{L}/u.test(ch)) return 'i'; // latin, greek, letterlike, the mathematical letters
  if (/[℀-⅏]/.test(ch)) return 'i';
  return 'o';
}

// A function name, bare or with scripts (\sin, \sin^2): an operator with an argument after it.
export const isFunc = (n: MathNode | undefined): boolean =>
  !!n && ((n.k === 'txt' && n.kind === 'f' && FUNCS.includes(n.s)) || (n.k === 'script' && isFunc(n.base)));

// A row's invisible operators (function application, invisible times, …) carry no content.
export const INVISIBLE = /^[⁡-⁤]+$/;

// ---- parser ----------------------------------------------------------------

class Parser {
  private i = 0;
  constructor(private readonly src: string) {}

  parse(): MathNode {
    const xs = this.parseUntil(null);
    return row(xs);
  }

  // Reads nodes until `stop` (a control word like `right` or `end`) or the input ends.
  // The terminator is consumed by the caller's dedicated reader, not here.
  private parseUntil(stop: string | null): MathNode[] {
    const out: MathNode[] = [];
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === '}') break;
      if (stop && this.peekCmd() === stop) break;
      if (c === '&' || (c === '\\' && this.src.startsWith('\\\\', this.i))) break;
      // \color and the size switches set the rest of their group.
      if (this.peekCmd() === 'color') {
        this.readCmd();
        const color = this.colorArg();
        out.push(colored(color, row(this.parseUntil(stop))));
        break;
      }
      if (Object.hasOwn(SIZES, this.peekCmd() ?? '') || this.peekCmd() === 'mathsize') {
        const cmd = this.readCmd();
        const pt = cmd === 'mathsize' ? parseFloat(this.rawGroup()) : NaN;
        const size = cmd !== 'mathsize' ? cmd as SizeName : pt > 0 ? Math.round(pt * 100) / 100 : null;
        const x = row(this.parseUntil(stop));
        out.push(size == null ? x : { k: 'size', size, x });
        break;
      }
      const n = this.atom();
      if (!n) break;
      out.push(this.scripts(n, stop));
    }
    return out;
  }

  // A trailing _/^ binds to the atom just read; both orders and a bare `\limits` are
  // accepted, and an n-ary's scripts become its limits rather than a script pair.
  private scripts(base: MathNode, stop: string | null): MathNode {
    let sub: MathNode | undefined;
    let sup: MathNode | undefined;
    let under: boolean | undefined;
    for (;;) {
      this.ws();
      const c = this.src[this.i];
      if (c === '_' && sub === undefined) { this.i++; sub = this.group(); }
      else if (c === '^' && sup === undefined) { this.i++; sup = this.group(); }
      else if (this.peekCmd() === 'limits' || this.peekCmd() === 'nolimits') under = this.readCmd() === 'limits';
      else break;
    }
    if (sub === undefined && sup === undefined) return base;
    // \limits makes any operator one with limits under and over it.
    if (under && base.k === 'txt' && base.kind !== 'n') base = { k: 'nary', op: base.s, x: EMPTY, under };
    if (base.k === 'nary' && base.x.k === 'row' && base.x.xs.length === 0) {
      if (under !== undefined) base = { ...base, under };
      // \sum_{i=1}^n f — the limits attach to the operator, the body is the rest of
      // the enclosing group, so it has to stop where that group does (\right, \end).
      const body = this.parseUntil(stop);
      // Only the immediately following atoms belong to the operator; the parse loop
      // owns the rest, so put them back by returning a row.
      return { ...base, lo: sub, hi: sup, x: row(body) };
    }
    return { k: 'script', base, sub, sup, ...(isBrace(base) ? { lim: true as const } : {}) };
  }

  // A `{…}` group, a single character, or one command.
  private group(): MathNode {
    this.ws();
    if (this.src[this.i] === '{') {
      this.i++;
      const xs = this.parseUntil(null);
      if (this.src[this.i] === '}') this.i++;
      return row(xs);
    }
    return this.atom() ?? EMPTY;
  }

  // A `{…}` group's source text as written (\genfrac's delimiters and thickness).
  private rawGroup(): string {
    this.ws();
    if (this.src[this.i] !== '{') return '';
    let depth = 0;
    const start = this.i + 1;
    for (; this.i < this.src.length; this.i++) {
      if (this.src[this.i] === '\\') { this.i++; continue; }
      if (this.src[this.i] === '{') depth++;
      else if (this.src[this.i] === '}' && --depth === 0) break;
    }
    const text = this.src.slice(start, this.i);
    this.i++;
    return text;
  }

  // \textcolor's and \color's colour: {name} or [HTML]{RRGGBB}.
  private colorArg(): string | null {
    this.ws();
    const model = this.src[this.i] === '[' ? this.bracket() : '';
    const raw = this.rawGroup();
    return normColor(model.trim().toUpperCase() === 'HTML' ? `#${raw}` : raw);
  }

  // An optional `[…]` argument's text.
  private bracket(): string {
    const end = this.src.indexOf(']', this.i);
    const text = end < 0 ? '' : this.src.slice(this.i + 1, end);
    this.i = end < 0 ? this.src.length : end + 1;
    return text;
  }

  private peekBrace(): boolean { this.ws(); return this.src[this.i] === '{'; }

  private ws() { while (this.i < this.src.length && /\s/.test(this.src[this.i])) this.i++; }

  private peekCmd(): string | null {
    let j = this.i;
    while (j < this.src.length && /\s/.test(this.src[j])) j++;
    if (this.src[j] !== '\\') return null;
    const m = /^\\([A-Za-z]+)/.exec(this.src.slice(j));
    return m ? m[1] : null;
  }

  private readCmd(): string {
    this.ws();
    this.i++; // backslash
    const m = /^[A-Za-z]+/.exec(this.src.slice(this.i));
    if (!m) { const c = this.src[this.i] ?? ''; this.i++; return c; }
    this.i += m[0].length;
    return m[0];
  }

  private atom(): MathNode | null {
    this.ws();
    if (this.i >= this.src.length) return null;
    const c = this.src[this.i];
    if (c === '}' || c === '&') return null;
    if (c === '\\') return this.command();
    if (c === '_' || c === '^') return null; // handled by scripts()
    if (c === '{') return this.group();
    const ch = String.fromCodePoint(this.src.codePointAt(this.i)!);
    this.i += ch.length;
    return txt(ch, classify(ch));
  }

  private command(): MathNode | null {
    if (this.src.startsWith('\\\\', this.i)) return null;
    const name = this.readCmd();

    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      return { k: 'frac', num: this.group(), den: this.group() };
    }
    if (name === 'binom' || name === 'dbinom' || name === 'tbinom') {
      return { k: 'fence', open: '(', close: ')', x: { k: 'frac', num: this.group(), den: this.group(), noBar: true } };
    }
    // \genfrac{left}{right}{thickness}{style}{num}{den}: a zero thickness drops the bar.
    if (name === 'genfrac') {
      const [open, close, thick] = [this.rawGroup(), this.rawGroup(), this.rawGroup()];
      this.rawGroup();
      const frac: MathNode = { k: 'frac', num: this.group(), den: this.group() };
      if (/^\s*0*\.?0*\s*[a-z]*\s*$/.test(thick) && /\d/.test(thick)) frac.noBar = true;
      const fenceChar = (d: string) => OPEN_CLOSE[d.trim()] ?? d.trim();
      return open.trim() || close.trim() ? { k: 'fence', open: fenceChar(open), close: fenceChar(close), x: frac } : frac;
    }
    if (name in ALPHA) {
      const style = name;
      return row(Array.from(flatText(this.group())).map((ch) => {
        const s = styled(style, ch);
        return txt(s, classify(s));
      }));
    }
    if (name === 'sqrt') {
      let index: MathNode | undefined;
      this.ws();
      if (this.src[this.i] === '[') {
        const end = this.src.indexOf(']', this.i);
        const inner = end < 0 ? '' : this.src.slice(this.i + 1, end);
        this.i = end < 0 ? this.src.length : end + 1;
        index = parseLatex(inner);
      }
      return { k: 'sqrt', x: this.group(), index };
    }
    if (name === 'textcolor') return colored(this.colorArg(), this.group());
    // amsmath's \overset/\underset: a script over or under any base, nested for both.
    if (name === 'overset' || name === 'underset') {
      const script = this.group(), base = this.group();
      const at = name === 'overset' ? 'sup' : 'sub';
      if (base.k === 'script' && base.lim && !base[at]) return { ...base, [at]: script };
      return { k: 'script', base, [at]: script, lim: true };
    }
    if (name === 'left') return this.fence();
    if (name === 'begin') return this.environment();
    // \text{…} is text: its ^, _ and spaces are characters, a \-escape the character it names.
    if (name === 'text' && this.peekBrace()) {
      const raw = this.rawGroup();
      if (!/\\[A-Za-z]/.test(raw)) return { k: 'txt', s: raw.replace(/\\(.)/gu, '$1'), kind: 'f' };
      this.i -= raw.length + 2;
    }
    if (name === 'text' || name === 'mathrm' || name === 'mathit' || name === 'operatorname') {
      const g = this.group();
      return { k: 'txt', s: flatText(g), kind: name === 'mathit' ? 'i' : 'f' };
    }
    if (name in ACCENTS) return { k: 'acc', name, x: this.group() };
    if (name === 'phantom') return { k: 'phantom', x: this.group() };
    const strike = (Object.keys(STRIKE_CMD) as StrikeDir[]).find((d) => STRIKE_CMD[d] === name);
    if (strike) return { k: 'strike', dir: strike, x: this.group() };
    if (name in NARY) return { k: 'nary', op: NARY[name], x: EMPTY, under: UNDER_LIMITS.has(name) };
    if (FUNCS.includes(name)) return { k: 'txt', s: name, kind: 'f' };
    if (name in SYMBOLS) return txt(SYMBOLS[name], classify(SYMBOLS[name]));
    if (name in SPACES) return { k: 'space', em: SPACES[name] };
    if (name === '{' || name === '}' || name === '|') return txt(name === '|' ? '‖' : name, 'o');
    if (/^[^A-Za-z]$/.test(name)) return txt(name, classify(name)); // \$, \%, \&, …
    // An unknown macro degrades to its own name rather than vanishing.
    return { k: 'txt', s: name, kind: 'f' };
  }

  private fence(): MathNode {
    const open = this.delimiter();
    const xs = this.parseUntil('right');
    let close = '';
    if (this.peekCmd() === 'right') { this.readCmd(); close = this.delimiter(); }
    return { k: 'fence', open, close, x: row(xs) };
  }

  private delimiter(): string {
    this.ws();
    if (this.src[this.i] === '\\') {
      const name = this.readCmd();
      const key = `\\${name}`;
      return key in OPEN_CLOSE ? OPEN_CLOSE[key] : (SYMBOLS[name] ?? name);
    }
    const c = this.src[this.i] ?? '';
    this.i++;
    return OPEN_CLOSE[c] ?? c;
  }

  private environment(): MathNode {
    const name = flatText(this.group());
    const fences = MATRIX_FENCES[name] ?? ['', ''];
    // array's column letters, and a cell's own in \multicolumn{1}{l}{…}.
    const cols = name === 'array' ? flatText(this.group()).replace(/[^lcr]/g, '') : '';
    const rows: MathNode[][] = [], align: string[][] = [[]];
    let cells: MathNode[] = [];
    for (;;) {
      if (this.peekCmd() === 'end') { this.readCmd(); this.group(); break; }
      if (this.i >= this.src.length) break;
      this.ws();
      let own = '';
      if (this.peekCmd() === 'multicolumn') { this.readCmd(); this.group(); own = flatText(this.group()).replace(/[^lcr]/g, ''); }
      align[rows.length].push(own || cols[cells.length] || 'c');
      cells.push(row(this.parseUntil('end')));
      this.ws();
      if (this.src[this.i] === '&') { this.i++; continue; }
      if (this.src.startsWith('\\\\', this.i)) { this.i += 2; rows.push(cells); cells = []; align.push([]); continue; }
      if (this.peekCmd() === 'end') { this.readCmd(); this.group(); break; }
      break;
    }
    if (cells.length) rows.push(cells);
    return withAlign({ k: 'matrix', rows, open: fences[0], close: fences[1] }, align);
  }
}

export function parseLatex(src: string): MathNode {
  return new Parser(src ?? '').parse();
}

// The plain text of a subtree — used for \text{…} bodies and environment names.
function flatText(n: MathNode): string {
  switch (n.k) {
    case 'txt': return n.s;
    case 'row': return n.xs.map(flatText).join('');
    default: return '';
  }
}

// ---- serializer ------------------------------------------------------------

const FENCE_CMD: Record<string, string> = {
  '{': '\\{', '}': '\\}', '‖': '\\|', '⟨': '\\langle', '⟩': '\\rangle',
  '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil', '⟦': '\\llbracket', '⟧': '\\rrbracket', '': '.',
};
// A named gap ends in a letter: the space keeps it apart from a letter after it.
const SPACE_CMD: Record<string, string> = { '0.167': '\\,', '0.222': '\\:', '0.278': '\\;', '-0.167': '\\!' };
const spaceCmd = (em: number): string => SPACE_CMD[String(em)] ?? (em > 1.5 ? '\\qquad ' : em > 0.5 ? '\\quad ' : '\\,');

// A styled letter is written as \0style\0letter\0 first, so a run of one style can be
// joined into one \mathbb{…} once the whole source is out.
const STYLED_RUN = /(?:\0(\w+)\0(.)\0)+/gu;

export function astToLatex(n: MathNode): string {
  return toLatex(n).replace(STYLED_RUN, (run) => {
    let out = '';
    let style = '', letters = '';
    for (const m of run.matchAll(/\0(\w+)\0(.)\0/gu)) {
      if (m[1] !== style && letters) { out += `\\${style}{${letters}}`; letters = ''; }
      style = m[1];
      letters += m[2];
    }
    return out + `\\${style}{${letters}}`;
  });
}

// A subtree needs braces wherever LaTeX takes a single token (fraction parts, scripts).
const braced = (n: MathNode): string => `{${toLatex(n)}}`;

function toLatex(n: MathNode): string {
  switch (n.k) {
    case 'row': return n.xs.map(toLatex).join('');
    // Several letters of one italic identifier (a file's <mi>pdf</mi>) stay one: as loose
    // letters they re-parse as a product, which LibreOffice spacing sets apart.
    case 'txt': return n.kind === 'f' ? funcLatex(n.s) : n.kind === 'i' && /^[A-Za-z]{2,}$/.test(n.s) ? `\\mathit{${n.s}}` : Array.from(n.s).map(charLatex).join('');
    case 'frac':
      return n.noBar ? `\\genfrac{}{}{0pt}{}${braced(n.num)}${braced(n.den)}` : `\\frac${braced(n.num)}${braced(n.den)}`;
    case 'script': {
      if (n.lim && isBrace(n.base)) return toLatex(n.base) + (n.sub ? `_${braced(n.sub)}` : '') + (n.sup ? `^${braced(n.sup)}` : '');
      if (n.lim) {
        const over = n.sup ? `\\overset${braced(n.sup)}${braced(n.base)}` : toLatex(n.base);
        return n.sub ? `\\underset${braced(n.sub)}{${over}}` : over;
      }
      const base = needsBrace(n.base) ? braced(n.base) : toLatex(n.base);
      return base + (n.sub ? `_${braced(n.sub)}` : '') + (n.sup ? `^${braced(n.sup)}` : '');
    }
    case 'sqrt': return `\\sqrt${n.index ? `[${toLatex(n.index)}]` : ''}${braced(n.x)}`;
    case 'fence':
      // A bar-less fraction in round brackets is a binomial coefficient.
      if (n.open === '(' && n.close === ')' && n.x.k === 'frac' && n.x.noBar) return `\\binom${braced(n.x.num)}${braced(n.x.den)}`;
      return `\\left${fenceCmd(n.open)}${toLatex(n.x)}\\right${fenceCmd(n.close)}`;
    case 'nary': {
      const name = NARY_BY_CHAR.get(n.op);
      // A word of an operator (LibreOffice's `oper`) is one name, or it re-parsed as letters.
      const op = name ? `\\${name}` : /^[A-Za-z]{2,}$/.test(n.op) ? `\\operatorname{${n.op}}` : Array.from(n.op).map(charLatex).join('');
      const lo = n.lo ? `_${braced(n.lo)}` : '';
      const hi = n.hi ? `^${braced(n.hi)}` : '';
      // Limits where the operator does not put them by default say so.
      const lim = (lo || hi) && n.under !== naryIsUnder(n.op) ? (n.under ? '\\limits' : '\\nolimits') : '';
      return `${op}${lim}${lo}${hi} ${toLatex(n.x)}`;
    }
    case 'color': {
      const c = n.color.startsWith('#') ? `[HTML]{${n.color.slice(1)}}` : `{${n.color}}`;
      return `\\textcolor${c}${braced(n.x)}`;
    }
    case 'acc': return `\\${n.name}${braced(n.x)}`;
    case 'phantom': return `\\phantom${braced(n.x)}`;
    case 'strike': return `\\${STRIKE_CMD[n.dir]}${braced(n.x)}`;
    case 'size': return `{\\${typeof n.size === 'number' ? `mathsize{${n.size}pt}` : n.size} ${toLatex(n.x)}}`;
    case 'matrix': {
      if (n.align) {
        // An array: a column's most common alignment (the first row's on a tie), another cell's own in \multicolumn.
        const cols = Array.from({ length: Math.max(...n.rows.map((r) => r.length)) }, (_, c) => {
          const all = n.rows.map((_, r) => cellAlign(n, r, c));
          return all.reduce((best, a) => (all.filter((x) => x === a).length > all.filter((x) => x === best).length ? a : best), all[0]);
        });
        const cell = (c: MathNode, i: number, j: number) => (cellAlign(n, i, j) === cols[j] ? toLatex(c) : `\\multicolumn{1}{${cellAlign(n, i, j)}}${braced(c)}`);
        const arr = `\\begin{array}{${cols.join('')}}${n.rows.map((r, i) => r.map((c, j) => cell(c, i, j)).join(' & ')).join(' \\\\ ')}\\end{array}`;
        return n.open || n.close ? `\\left${fenceCmd(n.open || '.')}${arr}\\right${fenceCmd(n.close || '.')}` : arr;
      }
      const env = matrixEnv(n.open, n.close);
      const body = n.rows.map(r => r.map(toLatex).join(' & ')).join(' \\\\ ');
      return `\\begin{${env}}${body}\\end{${env}}`;
    }
    case 'space': return spaceCmd(n.em);
  }
}

// A multi-character or structural base must be braced or `_`/`^` would bind to its last token.
function needsBrace(n: MathNode): boolean {
  if (n.k === 'txt') return Array.from(n.s).length !== 1 && !(n.kind === 'f' && FUNCS.includes(n.s));
  return n.k !== 'fence' && n.k !== 'sqrt' && n.k !== 'frac';
}

// A literal ^ or _ from an imported formula's text must be escaped, or re-parsing
// would read it as a script marker (Word documents do contain typed-in code).
function charLatex(ch: string): string {
  const name = NAME_BY_CHAR.get(ch);
  if (name) return `\\${name} `;
  const style = STYLE_BY_CHAR.get(ch);
  if (style) return style[0] ? `\0${style[0]}\0${style[1]}\0` : style[1];
  return /[#$%&_{}^]/.test(ch) ? `\\${ch}` : ch;
}

function funcLatex(s: string): string {
  if (FUNCS.includes(s)) return `\\${s} `;
  return `\\text{${s.replace(/[{}\\]/g, '\\$&')}}`;
}

// A named delimiter ends in a letter: the space keeps it apart from a letter after it.
function fenceCmd(ch: string): string {
  const cmd = FENCE_CMD[ch] ?? (ch || '.');
  return /\\[A-Za-z]+$/.test(cmd) ? `${cmd} ` : cmd;
}

function matrixEnv(open: string, close: string): string {
  for (const [name, [o, c]] of Object.entries(MATRIX_FENCES)) {
    if (name !== 'matrix' && o === open && c === close) return name;
  }
  return 'matrix';
}
