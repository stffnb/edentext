// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// OMML face of the formula AST — Word's math markup (`m:oMath`). Same contract as
// mathml.ts: parse foreign OMML into the AST, never pass it through.

import { type MathNode, row, txt, classify, naryIsUnder, FUNCS, ACCENTS, accentOf, accentNode, isFunc, colorHex, normColor, colored, joinColors, isBrace, cellAlign, withAlign, type StrikeDir } from './latex';

export const OMML_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const attr = (s: string) => esc(s).replace(/"/g, '&quot;');

// `m:e` and friends take element content only, so every slot is serialized whole.
const slot = (tag: string, n: MathNode) => `<${tag}>${astToOmml(n)}</${tag}>`;

// A function name takes the node after it as its argument (m:func), which is what sets the
// space between them in Word; an operator after it is no argument.
function rowOmml(xs: MathNode[]): string {
  let out = '';
  for (let i = 0; i < xs.length; i++) {
    if (!isFunc(xs[i])) { out += astToOmml(xs[i]); continue; }
    const name = xs[i], next = xs[i + 1];
    const takes = !!next && !(next.k === 'txt' && next.kind === 'o') && next.k !== 'space' && !isFunc(next);
    if (takes) i++;
    out += `<m:func><m:funcPr><m:ctrlPr/></m:funcPr>${slot('m:fName', name)}${slot('m:e', takes ? next : row([]))}</m:func>`;
  }
  return out;
}

export function astToOmml(n: MathNode): string {
  switch (n.k) {
    case 'row': return rowOmml(n.xs);
    // m:sty="p" is Word's upright run; without it a function name comes back italic.
    case 'txt': return `<m:r>${n.kind === 'f' ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<m:t xml:space="preserve">${esc(n.s)}</m:t></m:r>`;
    case 'frac': return `<m:f><m:fPr>${n.noBar ? '<m:type m:val="noBar"/>' : ''}<m:ctrlPr/></m:fPr>${slot('m:num', n.num)}${slot('m:den', n.den)}</m:f>`;
    case 'script': {
      // Over and under any base: Word's upper and lower limit, nested for both.
      if (n.lim) {
        const upp = n.sup ? `<m:limUpp><m:limUppPr><m:ctrlPr/></m:limUppPr>${slot('m:e', n.base)}${slot('m:lim', n.sup)}</m:limUpp>` : astToOmml(n.base);
        return n.sub ? `<m:limLow><m:limLowPr><m:ctrlPr/></m:limLowPr><m:e>${upp}</m:e>${slot('m:lim', n.sub)}</m:limLow>` : upp;
      }
      if (n.sub && n.sup) return `<m:sSubSup><m:sSubSupPr><m:ctrlPr/></m:sSubSupPr>${slot('m:e', n.base)}${slot('m:sub', n.sub)}${slot('m:sup', n.sup)}</m:sSubSup>`;
      if (n.sub) return `<m:sSub><m:sSubPr><m:ctrlPr/></m:sSubPr>${slot('m:e', n.base)}${slot('m:sub', n.sub)}</m:sSub>`;
      return `<m:sSup><m:sSupPr><m:ctrlPr/></m:sSupPr>${slot('m:e', n.base)}${slot('m:sup', n.sup ?? row([]))}</m:sSup>`;
    }
    case 'sqrt':
      return n.index
        ? `<m:rad><m:radPr><m:degHide m:val="0"/><m:ctrlPr/></m:radPr>${slot('m:deg', n.index)}${slot('m:e', n.x)}</m:rad>`
        : `<m:rad><m:radPr><m:degHide m:val="1"/><m:ctrlPr/></m:radPr><m:deg/>${slot('m:e', n.x)}</m:rad>`;
    case 'fence':
      return `<m:d><m:dPr><m:begChr m:val="${attr(n.open)}"/><m:endChr m:val="${attr(n.close)}"/><m:ctrlPr/></m:dPr>${slot('m:e', n.x)}</m:d>`;
    case 'nary': {
      // A named limit operator (lim) is no n-ary sign in OMML: Word writes the name with its
      // limit under it as the name of a function (both limits nested, as over any base).
      if (Array.from(n.op).length > 1) {
        const name = astToOmml({ k: 'txt', s: n.op, kind: 'f' });
        const upp = n.hi ? `<m:limUpp><m:limUppPr><m:ctrlPr/></m:limUppPr><m:e>${name}</m:e>${slot('m:lim', n.hi)}</m:limUpp>` : name;
        const lim = n.lo ? `<m:limLow><m:limLowPr><m:ctrlPr/></m:limLowPr><m:e>${upp}</m:e>${slot('m:lim', n.lo)}</m:limLow>` : upp;
        return `<m:func><m:funcPr><m:ctrlPr/></m:funcPr><m:fName>${lim}</m:fName>${slot('m:e', n.x)}</m:func>`;
      }
      const pr =
        `<m:naryPr><m:chr m:val="${attr(n.op)}"/><m:limLoc m:val="${n.under ? 'undOvr' : 'subSup'}"/>` +
        `<m:subHide m:val="${n.lo ? 0 : 1}"/><m:supHide m:val="${n.hi ? 0 : 1}"/><m:ctrlPr/></m:naryPr>`;
      return `<m:nary>${pr}${slot('m:sub', n.lo ?? row([]))}${slot('m:sup', n.hi ?? row([]))}${slot('m:e', n.x)}</m:nary>`;
    }
    case 'acc': {
      // A line over or under a whole expression is Word's bar, any other accent its m:acc.
      // A brace is Word's group character, its label a limit over (under) it.
      if (isBrace(n)) {
        const top = n.name === 'overbrace';
        return `<m:groupChr><m:groupChrPr><m:chr m:val="${ACCENTS[n.name].omml}"/><m:pos m:val="${top ? 'top' : 'bot'}"/><m:vertJc m:val="${top ? 'bot' : 'top'}"/><m:ctrlPr/></m:groupChrPr>${slot('m:e', n.x)}</m:groupChr>`;
      }
      if (n.name === 'overline' || n.name === 'underline') {
        return `<m:bar><m:barPr><m:pos m:val="${n.name === 'overline' ? 'top' : 'bot'}"/><m:ctrlPr/></m:barPr>${slot('m:e', n.x)}</m:bar>`;
      }
      return `<m:acc><m:accPr><m:chr m:val="${attr((ACCENTS[n.name] ?? ACCENTS.hat).omml)}"/><m:ctrlPr/></m:accPr>${slot('m:e', n.x)}</m:acc>`;
    }
    case 'matrix': {
      const cols = Math.max(1, ...n.rows.map(r => r.length));
      // OMML aligns a column, not a cell: the first row's alignment stands for its column.
      const jc = (c: number) => ({ l: 'left', r: 'right' }[cellAlign(n, 0, c)] ?? 'center');
      const mcs = Array.from({ length: cols }, (_, c) => `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${jc(c)}"/></m:mcPr></m:mc>`).join('');
      const props = n.align ? `<m:mPr><m:mcs>${mcs}</m:mcs><m:ctrlPr/></m:mPr>`
        : `<m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs><m:ctrlPr/></m:mPr>`;
      const body = n.rows.map(r => `<m:mr>${r.map(c => slot('m:e', c)).join('')}</m:mr>`).join('');
      const table = `<m:m>${props}${body}</m:m>`;
      if (!n.open && !n.close) return table;
      return `<m:d><m:dPr><m:begChr m:val="${attr(n.open)}"/><m:endChr m:val="${attr(n.close)}"/><m:ctrlPr/></m:dPr><m:e>${table}</m:e></m:d>`;
    }
    case 'phantom': return `<m:phant><m:phantPr><m:show m:val="0"/><m:ctrlPr/></m:phantPr>${slot('m:e', n.x)}</m:phant>`;
    case 'strike': {
      const strikes = { h: ['strikeH'], u: ['strikeBLTR'], d: ['strikeTLBR'], x: ['strikeBLTR', 'strikeTLBR'] }[n.dir];
      const pr = ['hideTop', 'hideBot', 'hideLeft', 'hideRight', ...strikes].map((p) => `<m:${p} m:val="1"/>`).join('');
      return `<m:borderBox><m:borderBoxPr>${pr}<m:ctrlPr/></m:borderBoxPr>${slot('m:e', n.x)}</m:borderBox>`;
    }
    // A size switch has no OMML: Word sizes a run in points, the paragraph's font.
    case 'size': return astToOmml(n.x);
    // OMML has no measured space; a run of blanks is drawn by every reader (LibreOffice drops an em space).
    case 'space': return n.em > 0 ? `<m:r><m:t xml:space="preserve">${' '.repeat(n.em > 1.5 ? 4 : n.em > 0.5 ? 2 : 1)}</m:t></m:r>` : '';
    // A colour is each run's (w:rPr after m:rPr); a run already coloured inside keeps its own.
    case 'color': return astToOmml(n.x).replace(/<m:r>(<m:rPr>(?:(?!<\/m:rPr>).)*<\/m:rPr>)?(?!<w:rPr>)/g,
      (_m, pr: string | undefined) => `<m:r>${pr ?? ''}<w:rPr><w:color w:val="${colorHex(n.color)}"/></w:rPr>`);
  }
}

// The Unicode spaces a file's formula may hold as gaps.
const SPACE_EM: Record<string, number> = { '\u2003': 1, '\u2009': 0.167, '\u2006': 0.167, '\u205f': 0.222, '\u2005': 0.278, '\u2004': 0.278 };

// One `<m:oMath>` element, namespace declared inline so the output never depends on
// what the docx library put on the document root.
export const ommlDocument = (ast: MathNode): string =>
  `<m:oMath xmlns:m="${OMML_NS}" xmlns:w="${W_NS}">${astToOmml(ast)}</m:oMath>`;

// ---- parsing ---------------------------------------------------------------

const mChild = (el: Element, name: string): Element | null => {
  for (const c of Array.from(el.children)) if (c.namespaceURI === OMML_NS && c.localName === name) return c;
  return null;
};
const mVal = (el: Element | null, name: string): string | null => {
  const c = el && mChild(el, name);
  return c ? c.getAttributeNS(OMML_NS, 'val') : null;
};
// An on/off property (CT_OnOff): on when present, unless its value says off.
const mOn = (el: Element | null, name: string): boolean => {
  const c = el && mChild(el, name);
  return !!c && !/^(?:0|false|off)$/.test(c.getAttributeNS(OMML_NS, 'val') ?? '');
};
const part = (el: Element, name: string): MathNode => {
  const c = mChild(el, name);
  return c ? parseOmmlNode(c) : row([]);
};
// Element children, minus the property/control blocks that carry no content.
const kids = (el: Element): Element[] =>
  Array.from(el.children).filter(c => c.namespaceURI === OMML_NS && !/Pr$/.test(c.localName));

// A run's text: `m:sty="p"` (or a Word `w:rPr` without italics on a word) means upright.
function runNode(el: Element): MathNode {
  const text = Array.from(el.children)
    .filter(c => c.namespaceURI === OMML_NS && c.localName === 't')
    .map(c => c.textContent ?? '')
    .join('');
  if (!text) return row([]);
  const upright = mVal(mChild(el, 'rPr'), 'sty') === 'p';
  const wpr = Array.from(el.children).find((c) => c.namespaceURI === W_NS && c.localName === 'rPr');
  const wcolor = Array.from(wpr?.children ?? []).find((c) => c.namespaceURI === W_NS && c.localName === 'color');
  const color = normColor(wcolor?.getAttributeNS(W_NS, 'val'));
  // A run of blanks alone is a gap; beside other characters a blank says nothing (tokenize).
  if (/^ +$/.test(text)) return { k: 'space', em: text.length > 3 ? 2 : text.length > 1 ? 1 : 0.167 };
  // A run that is a function name alone is one whatever its style (LibreOffice drops m:func).
  if ((upright && Array.from(text).length > 1) || FUNCS.includes(text)) return colored(color, { k: 'txt', s: text, kind: 'f' });
  // A run holds a whole expression ("2*L-1"), so split it into per-class tokens —
  // otherwise every digit and operator would inherit the first character's class.
  return colored(color, row(tokenize(text)));
}

// Split a run's text into maximal same-class tokens (letters, digits, operators).
// A blank among them is dropped: math layout ignores it (a gap is a space of SPACE_EM), and
// keeping it would make the LaTeX stop round-tripping through its own parser.
function tokenize(text: string): MathNode[] {
  const out: MathNode[] = [];
  let buf = '';
  let kind = classify(Array.from(text)[0]);
  for (const c of text) {
    if (c in SPACE_EM) {
      if (buf) out.push(txt(buf, kind));
      buf = '';
      const last = out[out.length - 1];
      if (c === '\u2003' && last?.k === 'space' && last.em === 1) last.em = 2;
      else out.push({ k: 'space', em: SPACE_EM[c] });
      continue;
    }
    if (/\s/.test(c)) continue;
    // The minus and asterisk signs typed as - and * come back as those characters.
    const ch = c === '\u2212' ? '-' : c === '\u2217' ? '*' : c;
    const k = classify(ch);
    // Letters stay one token per character: `ab` is a·b in math, not the word "ab".
    if (k === kind && buf && k !== 'i' && k !== 'o') { buf += ch; continue; }
    if (buf) out.push(txt(buf, kind));
    buf = ch;
    kind = k;
  }
  if (buf) out.push(txt(buf, kind));
  return out;
}

// OMML → AST. An element we don't model falls through to its `m:e` children, so its
// content survives even when its structure doesn't.
export function parseOmmlNode(el: Element): MathNode {
  switch (el.localName) {
    case 'oMath':
    case 'oMathPara':
    case 'e':
    case 'num':
    case 'den':
    case 'sub':
    case 'sup':
    case 'deg':
    case 'fName':
      return row(joinColors(kids(el).map(parseOmmlNode)));
    case 'r': return runNode(el);
    case 'f': {
      const frac: MathNode = { k: 'frac', num: part(el, 'num'), den: part(el, 'den') };
      if (mVal(mChild(el, 'fPr'), 'type') === 'noBar') frac.noBar = true;
      return frac;
    }
    case 'sSub': return { k: 'script', base: part(el, 'e'), sub: part(el, 'sub') };
    case 'sSup': return { k: 'script', base: part(el, 'e'), sup: part(el, 'sup') };
    case 'sSubSup': return { k: 'script', base: part(el, 'e'), sub: part(el, 'sub'), sup: part(el, 'sup') };
    case 'rad': {
      const hidden = mOn(mChild(el, 'radPr'), 'degHide');
      const deg = mChild(el, 'deg');
      const index = hidden || !deg || !deg.children.length ? undefined : parseOmmlNode(deg);
      return { k: 'sqrt', x: part(el, 'e'), index };
    }
    case 'd': {
      const pr = mChild(el, 'dPr');
      // Word omits begChr/endChr for the default round brackets.
      const open = mVal(pr, 'begChr') ?? '(';
      const close = mVal(pr, 'endChr') ?? ')';
      const inner = Array.from(el.children).filter(c => c.namespaceURI === OMML_NS && c.localName === 'e');
      const body = inner.length > 1
        // A multi-slot delimiter (m:sepChr) is a matrix-like list; keep it as a row.
        ? row(inner.map(parseOmmlNode))
        : part(el, 'e');
      if (body.k === 'matrix') return { ...body, open, close };
      // Two stacked lines in round brackets are the binomial coefficient (LibreOffice's form).
      const eq = inner.length === 1 ? kids(inner[0]) : [];
      if (open === '(' && close === ')' && eq.length === 1 && eq[0].localName === 'eqArr' && kids(eq[0]).length === 2) {
        const [num, den] = kids(eq[0]).map(parseOmmlNode);
        return { k: 'fence', open, close, x: { k: 'frac', num, den, noBar: true } };
      }
      return { k: 'fence', open, close, x: body };
    }
    case 'nary': {
      const pr = mChild(el, 'naryPr');
      const op = mVal(pr, 'chr') ?? '∫';
      // Without its own m:limLoc an operator takes the document's (m:intLim, m:naryLim).
      const dflt = INTEGRALS.test(op) ? limDefaults.intLim : limDefaults.naryLim;
      const under = (mVal(pr, 'limLoc') ?? dflt ?? (naryIsUnder(op) ? 'undOvr' : 'subSup')) === 'undOvr';
      const lo = mOn(pr, 'subHide') ? undefined : part(el, 'sub');
      const hi = mOn(pr, 'supHide') ? undefined : part(el, 'sup');
      return { k: 'nary', op, lo: nonEmpty(lo), hi: nonEmpty(hi), x: part(el, 'e'), under };
    }
    case 'func': {
      // A word under or over its limits is an operator of its own (\operatorname{Op}\limits).
      const name = part(el, 'fName'), x = part(el, 'e');
      const word = name.k === 'script' && name.lim && name.base.k === 'txt' && name.base.kind === 'f' && Array.from(name.base.s).length > 1;
      return word ? { k: 'nary', op: (name.base as { s: string }).s, lo: name.sub, hi: name.sup, x, under: true } : row([name, x]);
    }
    // Word omits the circumflex, the default accent, and the bottom position of a bar.
    case 'acc': return accentNode(accentOf(mVal(mChild(el, 'accPr'), 'chr') ?? '̂') ?? 'hat', part(el, 'e'));
    case 'bar': return { k: 'acc', name: mVal(mChild(el, 'barPr'), 'pos') === 'top' ? 'overline' : 'underline', x: part(el, 'e') };
    case 'm': {
      const rows = Array.from(el.children)
        .filter(c => c.namespaceURI === OMML_NS && c.localName === 'mr')
        .map(r => kids(r).map(parseOmmlNode));
      // Each m:mc aligns m:count columns.
      const mPr = mChild(el, 'mPr'), mcs = mPr && mChild(mPr, 'mcs');
      const jcs = Array.from(mcs?.children ?? []).flatMap((mc) => {
        const pr = mChild(mc, 'mcPr');
        return Array<string>(Math.max(1, +(mVal(pr, 'count') ?? 1) || 1)).fill(({ left: 'l', right: 'r' } as Record<string, string>)[mVal(pr, 'mcJc') ?? ''] ?? 'c');
      });
      return withAlign({ k: 'matrix', rows, open: '', close: '' }, rows.map((r) => r.map((_, j) => jcs[j] ?? 'c')));
    }
    // Two stacked lines are a bar-less fraction (LibreOffice's form of one).
    case 'eqArr': {
      const lines = kids(el).map(parseOmmlNode);
      return lines.length === 2 ? { k: 'frac', num: lines[0], den: lines[1], noBar: true } : row(lines);
    }
    // Word's brace over or under; another group character keeps its content.
    case 'groupChr': {
      const pr = mChild(el, 'groupChrPr');
      const name = accentOf(mVal(pr, 'chr') ?? '⏟');
      const top = (mVal(pr, 'pos') ?? 'bot') === 'top';
      return name === (top ? 'overbrace' : 'underbrace') ? { k: 'acc', name, x: part(el, 'e') } : part(el, 'e');
    }
    // A phantom shows its content unless m:show is off.
    case 'phant': {
      const pr = mChild(el, 'phantPr');
      return pr && mChild(pr, 'show') && !mOn(pr, 'show') ? { k: 'phantom', x: part(el, 'e') } : part(el, 'e');
    }
    // A line through a box is a strike (the box itself is not modelled).
    case 'borderBox': {
      const pr = mChild(el, 'borderBoxPr');
      const up = mOn(pr, 'strikeBLTR'), down = mOn(pr, 'strikeTLBR');
      const dir: StrikeDir | null = up && down ? 'x' : up ? 'u' : down ? 'd' : mOn(pr, 'strikeH') ? 'h' : null;
      return dir ? { k: 'strike', dir, x: part(el, 'e') } : part(el, 'e');
    }
    case 'limLow': return underOver(part(el, 'e'), part(el, 'lim'), 'sub');
    case 'limUpp': return underOver(part(el, 'e'), part(el, 'lim'), 'sup');
    default: return row(joinColors(kids(el).map(parseOmmlNode)));
  }
}

const nonEmpty = (n: MathNode | undefined): MathNode | undefined =>
  n && n.k === 'row' && n.xs.length === 0 ? undefined : n;

// A limit under or over an operator (lim, ∑ as text) makes it one with limits; over anything
// else it is a script set there, the other one merged in where both are nested.
function underOver(base: MathNode, lim: MathNode, at: 'sub' | 'sup'): MathNode {
  const named = base.k === 'row' && base.xs.map((x) => (x.k === 'txt' ? x.s : '?')).join('') === 'lim';
  if (named || (base.k === 'txt' && (base.kind === 'o' || base.s === 'lim'))) {
    return { k: 'nary', op: named ? 'lim' : (base as { s: string }).s, [at === 'sub' ? 'lo' : 'hi']: lim, x: row([]), under: true };
  }
  if (base.k === 'nary' && base.under && base.x.k === 'row' && !base.x.xs.length && !base[at === 'sub' ? 'lo' : 'hi']) {
    return { ...base, [at === 'sub' ? 'lo' : 'hi']: lim };
  }
  if (base.k === 'script' && base.lim && !base[at]) return { ...base, [at]: lim };
  return { k: 'script', base, [at]: lim, lim: true };
}

const INTEGRALS = /^[∫-∳⨋-⨜]$/;
export interface LimDefaults { intLim?: string | null; naryLim?: string | null }
let limDefaults: LimDefaults = {};

// `m:oMath` / `m:oMathPara` → the formula's LaTeX-ready AST plus its display flag; `lims`
// are the document's m:mathPr defaults for where an operator's limits stand.
export function parseOmml(el: Element, lims: LimDefaults = {}): { ast: MathNode; display: boolean } {
  limDefaults = lims;
  try { return { ast: parseOmmlNode(el), display: el.localName === 'oMathPara' }; } finally { limDefaults = {}; }
}
