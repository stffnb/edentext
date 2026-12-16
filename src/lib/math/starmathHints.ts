// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What LibreOffice's MathML loses and its StarMath annotation still says. The MathML stays
// the source (its parser is the complete one); the StarMath only settles what the MathML
// writes alike for two things, matched in order and only where the counts agree.

import { type MathNode, parseLatex, txt, withAlign } from './latex';

// StarMath's words outside its quoted text.
const words = (sm: string): string[] => sm.replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/%?[A-Za-z]+|[{}]|[^\s{}A-Za-z%]+/g) ?? [];

// Accents: LibreOffice writes hat and widehat (tilde, vec) with the same mark.
const SM_ACCENTS: Record<string, string> = {
  acute: 'acute', bar: 'bar', breve: 'breve', check: 'check', circle: 'mathring', dot: 'dot', ddot: 'ddot',
  dddot: 'dddot', grave: 'grave', hat: 'hat', widehat: 'widehat', tilde: 'tilde', widetilde: 'widetilde',
  vec: 'vec', widevec: 'vec', harpoon: 'vec', wideharpoon: 'vec', overline: 'overline', underline: 'underline',
  overbrace: 'overbrace', underbrace: 'underbrace',
};

// Each node of the tree, parents first (the order StarMath writes them).
function each(n: MathNode, fn: (n: MathNode) => void): void {
  fn(n);
  switch (n.k) {
    case 'row': n.xs.forEach((x) => each(x, fn)); break;
    case 'frac': each(n.num, fn); each(n.den, fn); break;
    case 'script': each(n.base, fn); if (n.sub) each(n.sub, fn); if (n.sup) each(n.sup, fn); break;
    case 'sqrt': if (n.index) each(n.index, fn); each(n.x, fn); break;
    case 'nary': if (n.lo) each(n.lo, fn); if (n.hi) each(n.hi, fn); each(n.x, fn); break;
    case 'matrix': n.rows.forEach((r) => r.forEach((c) => each(c, fn))); break;
    case 'fence': case 'acc': case 'color': case 'phantom': case 'strike': case 'size': each(n.x, fn); break;
  }
}

// A Greek letter, or a private-use OpenSymbol glyph older LibreOffice wrote for one.
const GREEK = /^[Α-Ωα-ωϑϕϖϱϵ\uE000-\uF8FF]$/u;
const GREEK_NAMES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'];
const greekChar = (name: string): string => {
  const i = GREEK_NAMES.indexOf(name.toLowerCase());
  return String.fromCharCode((/^[A-Z]/.test(name) ? 0x391 : 0x3B1) + i + (i > 16 ? 1 : 0));
};

/** The tree with what `sm` says and its MathML lost put back (changes `ast` in place). `greek`
 *  is the object's GreekCharStyle: 0 upright, 1 italic, 2 small letters italic. */
export function applyStarMathHints(ast: MathNode, sm: string, bareNames: MathNode[] = [], greekStyle = 2): MathNode {
  const ws = words(sm);
  // `a wideslash b`: LibreOffice writes an empty <mrow/>. The numerator raised, a large slash, the denominator low.
  const slash = /^\s*(\{[^{}"]*\}|[^\s{}"]+)\s+wide(b?)slash\s+(\{[^{}"]*\}|[^\s{}"]+)\s*$/.exec(sm);
  if (slash && ast.k === 'row' && !ast.xs.length) {
    const part = (s: string) => parseLatex(s.replace(/^\{|\}$/g, ''));
    return { k: 'row', xs: [{ k: 'script', base: { k: 'row', xs: [] }, sup: part(slash[1]) },
      { k: 'size', size: 'Large', x: txt(slash[2] ? '∖' : '/', 'o') }, { k: 'script', base: { k: 'row', xs: [] }, sub: part(slash[3]) }] };
  }
  blanks(sm, bareNames.filter((n) => n.k === 'txt' && !n.s));
  identifiers(ws, bareNames.filter((n) => n.k === 'txt' && n.s));
  const accs: MathNode[] = [], greek: MathNode[] = [], lostBinoms: MathNode[] = [];
  each(ast, (n) => {
    if (n.k === 'acc') accs.push(n);
    if (n.k === 'txt' && GREEK.test(n.s)) greek.push(n);
    // `left( binom a b right)`: LibreOffice writes a table of the first operand alone.
    if (n.k === 'matrix' && n.open === '(' && n.close === ')' && n.rows.length === 1 && n.rows[0].length === 1) lostBinoms.push(n);
  });
  const smAccs = ws.filter((w) => w in SM_ACCENTS && w !== 'overstrike');
  if (smAccs.length === accs.length) accs.forEach((n, i) => { if (n.k === 'acc' && !/(?:line|brace)$/.test(n.name)) n.name = SM_ACCENTS[smAccs[i]]; });
  overstrikes(ast, sm);
  alignments(ast, sm, ws);
  // `oper Op`: LibreOffice's MathML keeps the name's first letter alone.
  const opers = ws.flatMap((w, i) => (w === 'oper' && /^[A-Za-z]+$/.test(ws[i + 1] ?? '') ? [ws[i + 1]] : []));
  const lostOps: MathNode[] = [];
  each(ast, (n) => { if (n.k === 'nary' && opers.some((o) => o.length > 1 && o[0] === n.op)) lostOps.push(n); });
  if (lostOps.length === opers.filter((o) => o.length > 1).length) {
    opers.filter((o) => o.length > 1).forEach((o, i) => { const n = lostOps[i]; if (n.k === 'nary' && n.op === o[0]) n.op = o; });
  }
  // %GAMMA and %iGAMMA are one <mo>: the name says italic, else the object's Greek style.
  const smGreek = ws.filter((w) => new RegExp(`^%i?(?:${GREEK_NAMES.join('|')})$`, 'i').test(w));
  if (smGreek.length === greek.length) {
    greek.forEach((n, i) => {
      if (n.k !== 'txt') return;
      const w = smGreek[i].slice(1), prefixed = /^i/.test(w) && GREEK_NAMES.includes(w.slice(1).toLowerCase());
      const name = prefixed ? w.slice(1) : w;
      if (/^[\uE000-\uF8FF]$/.test(n.s)) n.s = greekChar(name);
      const cap = /^[Α-Ω]$/.test(n.s);
      const italic = prefixed || greekStyle === 1 || (greekStyle === 2 && !cap);
      Object.assign(n, cap && italic ? txt(String.fromCodePoint(0x1D6E2 + n.s.charCodeAt(0) - 0x391), 'i') : { kind: italic || cap ? 'i' : 'f' });
    });
  }
  // The binomial's operands, where both are plain (a number, a letter, a {group} of them).
  const binoms = Array.from(sm.matchAll(/\bbinom\s*(\{[^{}"]*\}|[^\s{}"]+)\s*(\{[^{}"]*\}|[^\s{}"]+)/g));
  if (binoms.length === lostBinoms.length) {
    lostBinoms.forEach((n, i) => {
      const den = binoms[i][2].replace(/^\{|\}$/g, '');
      if (n.k !== 'matrix' || !/^[\w+\-*/=., ]*$/.test(den)) return;
      Object.assign(n, { k: 'fence', open: '(', close: ')', x: { k: 'frac', num: n.rows[0][0], den: parseLatex(den), noBar: true } });
      delete (n as { rows?: unknown }).rows;
    });
  }
  // A bare `binom a b` is a bar-less fraction; `stack`, `matrix` and lines are tables.
  if (ws.includes('binom') && !ws.some((w) => w === 'stack' || w === 'matrix' || w === 'newline')) {
    each(ast, (n) => {
      if (n.k !== 'matrix' || n.open || n.close || n.rows.length !== 2 || n.rows.some((r) => r.length !== 1)) return;
      Object.assign(n, { k: 'frac', num: n.rows[0][0], den: n.rows[1][0], noBar: true });
      delete (n as { rows?: unknown }).rows;
    });
  }
  return ast;
}

// LibreOffice writes a gap (` or ~) as an empty <mi>. Measured in its PDF at 11pt: a grave
// adds ~0.3em to the row's gaps, a tilde ~0.65em; \; and two of them land there.
function blanks(sm: string, nodes: MathNode[]): void {
  const runs = sm.replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[`~]+/g) ?? [];
  if (runs.length !== nodes.length) return;
  const gap = (): MathNode => ({ k: 'space', em: 0.278 });
  nodes.forEach((n, i) => {
    const units = Array.from(runs[i]).reduce((u, c) => u + (c === '~' ? 4 : 1), 0);
    for (const key of Object.keys(n)) delete (n as Record<string, unknown>)[key];
    Object.assign(n, units >= 4 ? { k: 'row', xs: [gap(), gap()] } : gap());
  });
}

// StarMath's function words, drawn upright; any other word is an italic identifier.
const SM_FUNCS = new Set(['sin', 'cos', 'tan', 'cot', 'sinh', 'cosh', 'tanh', 'coth', 'arcsin', 'arccos', 'arctan',
  'arccot', 'arsinh', 'arcosh', 'artanh', 'arcoth', 'ln', 'exp', 'log', 'lim', 'liminf', 'limsup']);

// Older LibreOffice writes `df` and `func df` both as a bare <mi>df</mi>, drawing only the
// first italic: each such name is found among the words in order and set italic unless
// a `func`/`nitalic` precedes it or it is a function word.
function identifiers(ws: string[], names: MathNode[]): void {
  let at = 0;
  for (const n of names) {
    if (n.k !== 'txt') continue;
    const i = ws.indexOf(n.s, at);
    if (i < 0) continue;
    at = i + 1;
    if (!SM_FUNCS.has(n.s) && ws[i - 1] !== 'func' && ws[i - 1] !== 'nitalic' && /^[A-Za-z]+$/.test(n.s)) n.kind = 'i';
  }
}

// `alignl`/`alignr` in a stack's or matrix's cell: LibreOffice's MathML drops them. Each
// table of the StarMath is matched to the tree's in order, where tables and cells agree.
function alignments(ast: MathNode, sm: string, ws: string[]): void {
  if (!ws.some((w) => w === 'alignl' || w === 'alignr') || ws.some((w) => w === 'binom' || w === 'newline')) return;
  const text = sm.replace(/"(?:[^"\\]|\\.)*"/g, (q) => ' '.repeat(q.length));
  const tables: string[][][] = [];
  for (const m of text.matchAll(/\b(stack|matrix)\s*\{/g)) {
    let depth = 1, i = m.index + m[0].length;
    const start = i;
    for (; i < text.length && depth; i++) depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
    // Cells at the table's own # and rows at its ## (not inside a nested group).
    const body = text.slice(start, i - 1), rows: string[][] = [[]];
    let d = 0, last = 0;
    for (let j = 0; j <= body.length; j++) {
      d += body[j] === '{' ? 1 : body[j] === '}' ? -1 : 0;
      if (d || (j < body.length && body[j] !== '#')) continue;
      rows[rows.length - 1].push(body.slice(last, j));
      if (body[j + 1] === '#') { rows.push([]); j++; }
      last = j + 1;
    }
    const align = (c: string) => (/^\s*alignl\b/.test(c) ? 'l' : /^\s*alignr\b/.test(c) ? 'r' : 'c');
    // A stack's # is its rows.
    tables.push(m[1] === 'stack' ? rows.flat().map((c) => [align(c)]) : rows.map((r) => r.map(align)));
  }
  const nodes: MathNode[] = [];
  each(ast, (n) => { if (n.k === 'matrix') nodes.push(n); });
  if (nodes.length !== tables.length) return;
  nodes.forEach((n, i) => {
    if (n.k === 'matrix' && n.rows.length === tables[i].length && n.rows.every((r, j) => r.length === tables[i][j].length)) withAlign(n, tables[i]);
  });
}

// `overstrike x`: LibreOffice's MathML keeps the operand alone. Its text is found in the
// tree (a token, or a row of them) and struck there, in order.
function overstrikes(ast: MathNode, sm: string): void {
  const flat = (n: MathNode): string | null => (n.k === 'txt' ? n.s : n.k === 'row' ? n.xs.map(flat).join('') : null);
  const done = new Set<MathNode>();
  each(ast, (n) => { if (n.k === 'strike') done.add(n.x); });
  if (done.size) return; // a newer LibreOffice writes the strike (menclose)
  for (const m of sm.matchAll(/\boverstrike\s*(\{[^{}"]*\}|[^\s{}"]+)/g)) {
    const want = m[1].replace(/^\{|\}$/g, '').replace(/\s+/g, '');
    let hit: MathNode | null = null;
    each(ast, (n) => { if (!hit && !done.has(n) && n.k !== 'strike' && flat(n)?.replace(/\s+/g, '') === want) hit = n; });
    if (!hit) continue;
    const n = hit as MathNode;
    done.add(n);
    const x = { ...n } as MathNode;
    for (const key of Object.keys(n)) delete (n as unknown as Record<string, unknown>)[key];
    Object.assign(n, { k: 'strike', dir: 'h', x });
    done.add(x);
  }
}
