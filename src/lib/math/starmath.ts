// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// StarMath face of the formula AST, LibreOffice's own formula language. An ODF formula
// object carries it as an annotation beside the MathML: LibreOffice builds its formula from
// that text and reads the MathML alone poorly (it drops every accent, probed in 26.8).

import { type MathNode, FUNCS, SYMBOLS, sizeRatio, colorHex, isBrace, pairBrackets, cellAlign } from './latex';

const SM_COLORS = new Set(['black', 'blue', 'green', 'red', 'cyan', 'magenta', 'yellow', 'white', 'gray', 'lime', 'maroon', 'navy', 'olive', 'purple', 'silver', 'teal', 'aqua', 'fuchsia', 'orange']);

const NARY_SM: Record<string, string> = {
  '∑': 'sum', '∏': 'prod', '∐': 'coprod', '∫': 'int', '∬': 'iint', '∭': 'iiint', '∮': 'lint', lim: 'lim',
};
const ACCENT_SM: Record<string, string> = {
  hat: 'hat', widehat: 'widehat', tilde: 'tilde', widetilde: 'widetilde', bar: 'bar', overline: 'overline',
  underline: 'underline', vec: 'vec', dot: 'dot', ddot: 'ddot', dddot: 'dddot', check: 'check', breve: 'breve',
  acute: 'acute', grave: 'grave', mathring: 'circle',
};
const FENCE_SM: Record<string, [string, string]> = {
  '(': ['(', '('], ')': [')', ')'], '[': ['[', '['], ']': [']', ']'], '{': ['lbrace', 'lbrace'], '}': ['rbrace', 'rbrace'],
  '|': ['lline', 'rline'], '‖': ['ldline', 'rdline'], '⟨': ['langle', 'langle'], '⟩': ['rangle', 'rangle'],
  '⌊': ['lfloor', 'lfloor'], '⌋': ['rfloor', 'rfloor'], '⌈': ['lceil', 'lceil'], '⌉': ['rceil', 'rceil'], '': ['none', 'none'],
  '⟦': ['ldbracket', 'ldbracket'], '⟧': ['rdbracket', 'rdbracket'], '∣': ['lline', 'rline'], '∥': ['ldline', 'rdline'],
};
// A lone bracket is escaped, or StarMath would pair it; its own syntax characters are quoted.
// Brackets and the signs it has a word for are written as that word, as LibreOffice writes them.
const LONE: Record<string, string> = {
  '(': '\\(', ')': '\\)', '[': '\\[', ']': '\\]', '{': '\\{', '}': '\\}', '|': '\\lline', '‖': '\\ldline',
  '⟨': '\\langle', '⟩': '\\rangle', '⌈': '\\lceil', '⌉': '\\rceil', '⌊': '\\lfloor', '⌋': '\\rfloor',
  '⟦': '\\ldbracket', '⟧': '\\rdbracket', '∣': 'divides', '∤': 'ndivides', '∥': 'parallel',
};

// Greek by name, as LibreOffice draws it: small letters italic (%i…) as here, capitals upright
// unless they are the math italic ones.
const GREEK_SM = new Map<string, string>();
for (const [name, ch] of Object.entries(SYMBOLS)) {
  if (/^[\u0391-\u03a9]$/.test(ch)) GREEK_SM.set(ch, `%${name.toUpperCase()}`);
  else if (/^[\u03b1-\u03c9]$/.test(ch) && !name.startsWith('var')) GREEK_SM.set(ch, `%i${name}`);
  else if (/^var[A-Z]/.test(name)) GREEK_SM.set(ch, `%i${name.slice(3).toUpperCase()}`);
}
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
// A sign alone in a group (`NH_4^+`) is quoted: StarMath reads + - ± ∓ as unary operators
// there and draws an error mark for the missing operand.
const SIGN = /^[-+±∓−]$/;
const loneSign = (n: MathNode): boolean => n.k === 'txt' && n.kind === 'o' && SIGN.test(n.s)
  || (n.k === 'row' && n.xs.filter((x) => x.k !== 'space').length === 1 && n.xs.some(loneSign));
const group = (n: MathNode) => `{${loneSign(n) ? (n.k === 'row' ? n.xs : [n]).filter((x) => x.k !== 'space').map((x) => quote((x as { s: string }).s)).join('') : starMath(n)}}`;

function fenceSide(ch: string, side: 0 | 1): string {
  return FENCE_SM[ch]?.[side] ?? (/^[#%&"_^~`\\]$/.test(ch) ? 'none' : ch);
}

// The object's base size (pt): a size in points is written as it is, a named one against it.
// Where it scales all brackets, a plain pair is StarMath's plain pair, which it then scales.
let base = 12;
let pairs: Set<MathNode> | null = null;
export function astToStarMath(n: MathNode, objectBase?: number, scaleAll = false): string {
  base = objectBase ?? 12;
  pairs = scaleAll ? new Set() : null;
  try { return starMath(n); } finally { base = 12; pairs = null; }
}

function starMath(n: MathNode): string {
  switch (n.k) {
    // A number's digits are one StarMath number: apart, LibreOffice sets a gap between them.
    case 'row': return (pairs ? pairBrackets(n.xs, pairs) : n.xs).map((x, i, xs) => {
      const digits = (y: MathNode | undefined) => y?.k === 'txt' && y.kind === 'n' && /^[0-9.]+$/.test(y.s);
      return `${i && !(digits(x) && digits(xs[i - 1])) ? ' ' : ''}${starMath(x)}`;
    }).join('');
    case 'txt':
      if (n.kind === 'f') return FUNCS.includes(n.s) ? `func ${n.s}` : quote(n.s);
      if (n.kind === 'n') return /^[0-9.]+$/.test(n.s) ? n.s : quote(n.s);
      // Several Latin letters of one identifier are one StarMath identifier, drawn italic and tight.
      if (n.kind === 'i') return /^[A-Za-z]{2,}$/.test(n.s) ? n.s : Array.from(n.s, (ch) => GREEK_SM.get(ch) ?? ch).join(' ');
      if (LONE[n.s]) return LONE[n.s];
      return /[#%&"_^~`\\{}]/.test(n.s) ? quote(n.s) : n.s;
    case 'frac': return `${n.noBar ? 'binom' : ''} ${group(n.num)} ${n.noBar ? '' : 'over '}${group(n.den)}`.trim();
    case 'script': {
      // A brace's label is its second operand; the other script goes on the whole.
      if (n.lim && isBrace(n.base) && n.base.k === 'acc') {
        const label = n.base.name === 'overbrace' ? n.sup : n.sub;
        const rest = n.base.name === 'overbrace' ? n.sub && ` csub ${group(n.sub)}` : n.sup && ` csup ${group(n.sup)}`;
        const brace = `${group(n.base.x)} ${n.base.name} {${label ? starMath(label) : ''}}`;
        return rest ? `{${brace}}${rest}` : brace;
      }
      const [l, h] = n.lim ? ['csub', 'csup'] : ['_', '^'];
      return `${group(n.base)}${n.sub ? ` ${l} ${group(n.sub)}` : ''}${n.sup ? ` ${h} ${group(n.sup)}` : ''}`;
    }
    case 'sqrt': return n.index ? `nroot ${group(n.index)} ${group(n.x)}` : `sqrt ${group(n.x)}`;
    case 'fence': if (pairs?.has(n)) return `${FENCE_SM[n.open][0]} ${group(n.x)} ${FENCE_SM[n.close][1]}`;
      return `left ${fenceSide(n.open, 0)} ${starMath(n.x)} right ${fenceSide(n.close, 1)}`;
    // from/to and csub/csup set limits under and over the sign, _ and ^ beside it.
    case 'nary': {
      // A word of an operator is `oper`'s name, which takes from/to as a sign does.
      const name = NARY_SM[n.op] ?? (/^[A-Za-z]+$/.test(n.op) ? `oper ${n.op}` : undefined);
      const [l, h] = !n.under ? ['_', '^'] : name ? ['from', 'to'] : ['csub', 'csup'];
      const lo = n.lo ? ` ${l} ${group(n.lo)}` : '';
      const hi = n.hi ? ` ${h} ${group(n.hi)}` : '';
      return `${name ?? `{${n.op}}`}${lo}${hi} ${group(n.x)}`;
    }
    // Its own colour names are the CSS ones; anything else goes as hex.
    case 'color': return `color ${SM_COLORS.has(n.color) ? n.color : `hex ${colorHex(n.color)}`} ${group(n.x)}`;
    case 'acc': if (isBrace(n)) return `${group(n.x)} ${n.name} {}`;
      return `${ACCENT_SM[n.name] ?? 'hat'} ${group(n.x)}`;
    case 'matrix': {
      const cell = (c: MathNode, i: number, j: number) => `${{ l: 'alignl ', r: 'alignr ' }[cellAlign(n, i, j)] ?? ''}${starMath(c)}`;
      const body = `matrix {${n.rows.map((r, i) => r.map((c, j) => cell(c, i, j)).join(' # ')).join(' ## ')}}`;
      return n.open || n.close ? `left ${fenceSide(n.open, 0)} ${body} right ${fenceSide(n.close, 1)}` : body;
    }
    case 'phantom': return `phantom ${group(n.x)}`;
    case 'strike': return `overstrike ${group(n.x)}`;
    case 'size': return `size ${+(sizeRatio(n.size, base) * base).toFixed(2)} ${group(n.x)}`;
    // LibreOffice has a small gap (`) and a wide one (~).
    case 'space': return n.em >= 1 ? '~' : n.em > 0 ? '`' : '';
  }
}
