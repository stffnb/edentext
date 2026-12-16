// What LibreOffice's MathML loses and its StarMath annotation still says. The MathML stays
// the source (its parser is the complete one); the StarMath only settles what the MathML
// writes alike for two things, matched in order and only where the counts agree.

import { type MathNode, parseLatex, txt } from './latex';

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

const GREEK = /^[Α-Ωα-ωϑϕϖϱϵ]$/u;

/** The tree with what `sm` says and its MathML lost put back (changes `ast` in place). */
export function applyStarMathHints(ast: MathNode, sm: string, bareNames: MathNode[] = []): MathNode {
  const ws = words(sm);
  identifiers(ws, bareNames);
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
  // %GAMMA is upright, %iGAMMA italic; LibreOffice writes both as the same <mo>.
  const smGreek = ws.filter((w) => /^%i?[A-Za-z]+$/.test(w) && /^%i?(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|omicron|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)$/i.test(w));
  if (smGreek.length === greek.length) {
    greek.forEach((n, i) => {
      if (n.k !== 'txt') return;
      const cap = /^[Α-Ω]$/.test(n.s);
      Object.assign(n, cap && /^%i[A-Z]/.test(smGreek[i]) ? txt(String.fromCodePoint(0x1D6E2 + n.s.charCodeAt(0) - 0x391), 'i') : { kind: 'i' });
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
