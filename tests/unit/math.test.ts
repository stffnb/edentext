// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { parseLatex, astToLatex } from '../../src/lib/math/latex';
import { astToMathml, mathmlDocument, parseMathml } from '../../src/lib/math/mathml';
import { astToOmml, ommlDocument, parseOmml } from '../../src/lib/math/omml';
import { astToStarMath } from '../../src/lib/math/starmath';
import { applyFormulaFonts, formulaSettingsXml, readFormulaFonts } from '../../src/lib/math/formulaFonts';

const parseXml = (xml: string): Element => {
  const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
  return doc.documentElement;
};

// LaTeX is the formula node's only stored form, so every other direction has to land
// back on it unchanged — otherwise editing an imported formula rewrites it.
const roundTrip = (src: string) => astToLatex(parseLatex(src));

// Constructs every face carries: each must come back from MathML without our annotation
// (a LibreOffice re-save) and from OMML as the same source.
const CONSTRUCTS = [
  '\\binom{n}{k}', '\\genfrac{}{}{0pt}{}{a}{b}', '\\underline{x+y}', '\\overline{AB}',
  '\\hat{x}', '\\widehat{xyz}', '\\tilde{a}', '\\widetilde{ab}', '\\bar{x}', '\\vec{v}', '\\dot{x}',
  '\\ddot{x}', '\\dddot{x}', '\\check{x}', '\\breve{x}', '\\acute{x}', '\\grave{x}', '\\mathring{A}',
  '\\sin x', '\\sin ^{2}x+\\cos ^{2}x=1', 'a\\log b', '\\sin \\left(x\\right)', '\\exp \\left(-x\\right)',
  '\\lim_{n} a_{n}', '\\mathbb{R}^{n}', '\\mathcal{L}+\\mathfrak{g}', '\\mathbf{v}\\cdot \\mathbf{w}',
  'x\\in \\mathbb{N}', 'A\\Longrightarrow B', 'p\\therefore q', '\\square ',
  '\\int\\limits_{0}^{1} x', '\\sum\\nolimits_{i} x', '\\textcolor{red}{a+b}', 'a\\textcolor[HTML]{1E90FF}{x}',
  '\\left\\lceil a\\right\\rceil ', 'O\\limits_{0}^{1} a', '\\begin{array}{rl}a & b\\end{array}',
  '\\overset{b}{a}', '\\underset{i}{\\overset{n}{x+y}}', '\\underset{0}{\\frac{a}{b}}', '\\Gamma +\\varGamma ', '\\boldsymbol{a}',
  '\\begin{matrix}a=1 \\\\ \\frac{b}{c}\\end{matrix}',
  '\\overbrace{a+b}^{n}', '\\underbrace{x}_{i}', '\\overbrace{ab}', '\\phantom{a}+b', '\\sout{acb}', '\\cancel{x}',
  '\\bcancel{x}', '\\xcancel{x}', '\\min _{i<j}(x_{i}),\\quad C^{*}(0)=0', 'a\\qquad b', 'a\\,b',
];

describe('LaTeX parse ↔ serialize', () => {
  it('is idempotent over the constructs the editor offers', () => {
    for (const src of [
      'a+b',
      '\\frac{1}{2}',
      '\\frac{a+1}{2\\pi }',
      'x^{2}',
      'x_{i}^{2}',
      '\\phi _{ref}',
      '\\sqrt{x+y}',
      '\\sqrt[3]{x}',
      '\\left(\\frac{1}{2}\\right)',
      '\\left|\\gamma \\right|',
      '\\sum_{i=1}^{n} x_{i}',
      '\\int_{0}^{\\infty } f',
      '\\bar{x}',
      '\\vec{v}',
      '\\sin \\left(x\\right)',
      '\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}',
      ...CONSTRUCTS,
      'b{\\tiny a}', '{\\Large qv}+1', 'b{\\mathsize{16pt} a}', '{\\mathsize{10.5pt} x}', '\\mathit{pdf}(x)', 'a\\!b\\:c\\;d',
    ]) {
      expect(roundTrip(src), src).toBe(src);
      // A second pass must not drift either.
      expect(roundTrip(roundTrip(src)), src).toBe(src);
    }
  });

  it('keeps an unknown macro as readable text instead of dropping it', () => {
    expect(roundTrip('\\wibble')).toBe('\\text{wibble}');
  });

  // Imported sources that each broke the parser once: the n-ary swallowing the enclosing
  // \right, a literal ^ from typed-in code, a run's trailing space, LibreOffice's text.
  it('re-serializes messy imported sources unchanged', () => {
    for (const src of [
      '{}_{92}^{238}U',
      'corr.\\text{^}2\\text{ }.\\text{*}\\text{a_b \\{c\\}}',
      '\\sigma ^{2}=\\int_{-pi}^{pi} [\\phi -{E\\left\\{\\phi \\right\\}]}^{2}pdf(\\phi )d\\phi ',
      'res=1./sqrt(2*L).*sqrt(1-corr.\\^2)./corr',
      '\\phi _{inf}=\\phi _{ref}+\\phi _{top}+\\phi _{atm}',
      'C\\left(r\\right)=\\sigma ^{2}-S(r)/2',
      '\\frac{1}{2*\\left(L-1\\right)}*\\left\\{\\sum_{r=0}^{L-2} \\frac{\\Gamma *\\left(L-\\frac{1}{2}\\right)}{\\Gamma *\\left(L-1\\right)}\\right\\}',
    ]) expect(roundTrip(src), src).toBe(src);
    // Text is typeset as written: its caret is no superscript, its space stays.
    expect(astToMathml(parseLatex('a\\text{^ b}'))).toBe('<mi>a</mi><mtext>^\u00a0b</mtext>');
  });
});

describe('MathML', () => {
  it('emits the elements the browser needs to typeset', () => {
    expect(astToMathml(parseLatex('\\frac{1}{2}'))).toBe('<mfrac><mn>1</mn><mn>2</mn></mfrac>');
    expect(astToMathml(parseLatex('x^2'))).toBe('<msup><mi>x</mi><mn>2</mn></msup>');
    expect(astToMathml(parseLatex('\\sqrt{x}'))).toBe('<msqrt><mi>x</mi></msqrt>');
    // A sum's limits sit under/over the sign, an integral's beside it.
    expect(astToMathml(parseLatex('\\sum_{i}^{n} x'))).toContain('<munderover>');
    expect(astToMathml(parseLatex('\\int_{0}^{1} x'))).toContain('<msubsup>');
    // Brackets must be stretchy or they stay glyph-height next to a fraction; a plain one
    // must not, or the dictionary would stretch it to the row's tallest.
    const paren = (src: string) => Array.from(parseXml(`<math>${astToMathml(parseLatex(src))}</math>`).getElementsByTagName('mo'))
      .find((mo) => mo.textContent === '(')?.getAttribute('stretchy');
    expect(paren('\\left(x\\right)')).toBe('true');
    expect(paren('C(b) = \\frac{1}{2}')).toBe('false');
  });

  // Narrow accents keep their glyph and wide ones stretch; neither is a combining mark,
  // which Chromium sets beside a single letter and which lends a box no width.
  it('marks accents, bar-less fractions and function names as the engines need', () => {
    const mos = (src: string) => Array.from(parseXml(`<math>${astToMathml(parseLatex(src))}</math>`).getElementsByTagName('mo'));
    for (const [src, stretchy] of [['\\hat{x}', 'false'], ['\\vec{v}', 'false'], ['\\dot{x}', 'false'],
      ['\\bar{x}', 'false'], ['\\widehat{xy}', 'true'], ['\\overline{xy}', 'true'], ['\\underline{xy}', 'true']]) {
      const mark = mos(src).at(-1)!;
      expect(mark.getAttribute('stretchy'), src).toBe(stretchy);
      if (stretchy === 'false') expect(mark.textContent, src).not.toMatch(/[̀-ͯ⃐-⃿]/);
    }
    expect(astToMathml(parseLatex('\\binom{n}{k}'))).toContain('<mfrac linethickness="0">');
    expect(astToMathml(parseLatex('\\underline{x}'))).toContain('<munder accentunder="true">');
    // A function name is applied to what follows, with TeX's thin space, but none before a bracket.
    expect(astToMathml(parseLatex('\\sin x'))).toMatch(/⁡|&#x2061;/);
    expect(astToMathml(parseLatex('\\sin x'))).toContain('<mspace width="0.1667em"/>');
    for (const src of ['\\sin (x)', '\\sin \\left(x\\right)', '\\det \\begin{pmatrix}a\\end{pmatrix}']) expect(astToMathml(parseLatex(src)), src).not.toContain('<mspace');
  });

  it('reads every construct back from its presentation markup alone', () => {
    for (const src of [...CONSTRUCTS, 'b{\\tiny a}', '\\frac{{\\Large qv}}{2}', 'b{\\mathsize{16pt} a}']) {
      const el = parseXml(mathmlDocument(parseLatex(src), false));
      expect(astToLatex(parseMathml(el).ast), src).toBe(src);
    }
  });

  it('round-trips through the document element', () => {
    const src = '\\frac{a+1}{2\\pi }';
    const el = parseXml(mathmlDocument(parseLatex(src), false, src));
    const got = parseMathml(el);
    expect(got.latex).toBe(src);          // our own annotation is preferred verbatim
    expect(astToLatex(got.ast)).toBe(src); // and the presentation markup agrees
    expect(got.display).toBe(false);
  });

  it('reads foreign MathML that carries no annotation', () => {
    const el = parseXml(
      '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>' +
      '<msub><mi>&#x3D5;</mi><mi mathvariant="normal">ref</mi></msub>' +
      '<mo>=</mo><mfrac><mn>1</mn><mi>&#x3C0;</mi></mfrac></mrow></math>',
    );
    const got = parseMathml(el);
    expect(got.latex).toBeNull();
    expect(astToLatex(got.ast)).toBe('\\phi _{\\text{ref}}=\\frac{1}{\\pi }');
    expect(got.display).toBe(true);
    // LibreOffice's forms: bare function names, a binomial as a table, math minus and asterisk.
    const lo = (body: string) => astToLatex(parseMathml(parseXml(`<math xmlns="http://www.w3.org/1998/Math/MathML">${body}</math>`)).ast);
    expect(lo('<mrow><mi>sin</mi><mi>x</mi></mrow>')).toBe('\\sin x');
    expect(lo('<mrow><mo stretchy="true">(</mo><mtable><mtr><mtd><mi>n</mi></mtd></mtr><mtr><mtd><mi>k</mi></mtd></mtr></mtable><mo stretchy="true">)</mo></mrow>')).toBe('\\binom{n}{k}');
    expect(lo('<mrow><mi>a</mi><mo>\u2212</mo><mi>b</mi><mo>\u2217</mo><mi>c</mi></mrow>')).toBe('a-b*c');
    // Drawn as the signs LibreOffice and Word draw: the minus and the centred asterisk.
    expect(astToMathml(parseLatex('a-b*c'))).toMatch(/<mo>\u2212<\/mo>.*<mo>\u2217<\/mo>/);
    expect(lo('<mover accent="true"><mrow><mi>A</mi><mi>B</mi></mrow><mo>¯</mo></mover>')).toBe('\\overline{AB}');
    expect(lo('<mrow><mi>arcoth</mi><mi mathvariant="italic">ab</mi></mrow>')).toBe('\\text{arcoth}\\mathit{ab}');
    expect(lo('<mmultiscripts><mi>U</mi><mprescripts/><mn>92</mn><mn>238</mn></mmultiscripts>')).toBe('{}_{92}^{238}U');
    // left( … right) as mfenced, its brackets attributes, its children comma-separated.
    expect(lo('<mfenced open="[" close="]"><mi>a</mi><mi>b</mi></mfenced>')).toBe('\\left[a,b\\right]');
    expect(lo('<mfenced><mtable><mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr></mtable></mfenced>')).toBe('\\begin{pmatrix}a & b\\end{pmatrix}');
    // Limits under (int from) or beside (sum_) as written; a sign typed as text is the sign;
    // colour on any element, in either attribute, a run of tokens of one colour as one.
    expect(lo('<mrow><munder><mo>∫</mo><mo>ℜ</mo></munder><mi>f</mi></mrow>')).toBe('\\int\\limits_{\\Re } f');
    expect(lo('<mrow><msub><mo>∑</mo><mi>i</mi></msub><mi>x</mi></mrow>')).toBe('\\sum\\nolimits_{i} x');
    expect(lo('<mrow><mi>a</mi><mtext>=</mtext><mi>b</mi><mtext>is</mtext></mrow>')).toBe('a=b\\text{is}');
    expect(lo('<msub><mi mathvariant="normal">H</mi><mn>2</mn></msub>')).toBe('\\text{H}_{2}');
    // StarMath's csup/csub, stack and bold, a lone Greek capital as MathML sets it (italic).
    expect(lo('<mover><mi>a</mi><mrow><mi>b</mi></mrow></mover>')).toBe('\\overset{b}{a}');
    expect(lo('<mtable><mtr><mtd><mi>a</mi></mtd></mtr><mtr><mtd><mi>b</mi></mtd></mtr></mtable>')).toBe('\\begin{matrix}a \\\\ b\\end{matrix}');
    expect(lo('<mstyle mathvariant="bold"><mi>a</mi><mn>2</mn><mtext>ab</mtext></mstyle>')).toBe('\\boldsymbol{a}\\mathbf{2ab}');
    expect(lo('<mrow><mi>Γ</mi><mi mathvariant="normal">Δ</mi><mo>Θ</mo></mrow>')).toBe('\\varGamma \\Delta \\Theta ');
    expect(lo('<mrow><mstyle color="green"><mi>C</mi></mstyle><mi mathcolor="#00f">D</mi><mi mathcolor="#00e">E</mi></mrow>'))
      .toBe('\\textcolor{green}{C}\\textcolor{blue}{D}\\textcolor[HTML]{0000EE}{E}');
  });

  it('takes what LibreOffice\'s MathML loses from its StarMath', () => {
    const lo = (body: string, sm: string) => astToLatex(parseMathml(parseXml(`<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics>${body}`
      + `<annotation encoding="StarMath 5.0">${sm}</annotation></semantics></math>`)).ast);
    const hat = '<mover accent="true"><mi mathvariant="italic">ab</mi><mo stretchy="false">̂</mo></mover>';
    expect(lo(hat, 'widehat ab')).toBe('\\widehat{\\mathit{ab}}');
    expect(lo(hat, 'hat ab')).toBe('\\hat{\\mathit{ab}}');
    expect(lo('<mrow><mo>Γ</mo><mo>Γ</mo></mrow>', '%iGAMMA %GAMMA')).toBe('\\varGamma \\Gamma ');
    // Older files: math:-prefixed attributes, a private-use glyph for a Greek name, a gap as an
    // empty <mi/>; the object's Greek style (0: upright) unless the name says italic.
    const old = (body: string, sm: string) => astToLatex(parseMathml(parseXml('<math:math xmlns:math="http://www.w3.org/1998/Math/MathML"><math:semantics>'
      + `${body}<math:annotation math:encoding="StarMath 5.0">${sm}</math:annotation></math:semantics></math:math>`), 12, 0).ast);
    expect(old('<math:mrow><math:mo math:stretchy="false">\uE0C8</math:mo><math:mi/><math:mo>α</math:mo></math:mrow>', '%sigma ~ %ialpha')).toBe('\\text{σ}\\;\\;\\alpha ');
    expect(lo('<mrow><mi>a</mi><mi/><mi>b</mi></mrow>', 'a ` b')).toBe('a\\;b');
    // An italic name is the text face's italic, its letters kept plain: the engines ignore mathvariant.
    expect(astToMathml(parseLatex('\\mathit{pdf}'))).toMatch(/<mi mathvariant="italic" style="[^"]*font-style:italic">pdf</);
    expect(lo('<mfenced><mrow><mtable><mtr><mtd><mn>100</mn></mtd></mtr></mtable></mrow></mfenced>', 'left( binom 100 7 right)')).toBe('\\binom{100}{7}');
    const two = '<mtable><mtr><mtd><mi>a</mi></mtd></mtr><mtr><mtd><mi>b</mi></mtd></mtr></mtable>';
    expect(lo(two, 'binom a b')).toBe('\\genfrac{}{}{0pt}{}{a}{b}');
    expect(lo(two, 'stack{a # b}')).toBe('\\begin{matrix}a \\\\ b\\end{matrix}');
    // Lost in its MathML: a cell's alignl/alignr, oper's name, a wideslash whole.
    const aligned = lo(two, 'stack{a # alignl b}');
    expect(aligned).toBe('\\begin{array}{c}a \\\\ \\multicolumn{1}{l}{b}\\end{array}');
    expect(astToLatex(parseMathml(parseXml(mathmlDocument(parseLatex(aligned), true, aligned))).ast)).toBe(aligned);
    expect(astToStarMath(parseLatex(aligned))).toBe('matrix {a ## alignl b}');
    const oper = lo('<mrow><munderover><mo stretchy="false">O</mo><mn>0</mn><mn>1</mn></munderover><mi>a</mi></mrow>', 'oper Op from 0 to 1 a');
    expect(oper).toBe('\\operatorname{Op}\\limits_{0}^{1} a');
    expect(astToStarMath(parseLatex(oper))).toBe('oper Op from {0} to {1} {a}');
    // Brackets and signs by their StarMath words, a number in one piece, a lone sign quoted.
    expect(astToStarMath(parseLatex('\\langle a\\rceil \\left\\llbracket b\\right. a\\mid 12x^{-}'))).toBe('\\langle a \\rceil left ldbracket b right none a divides 12 {x} ^ {"-"}');
    expect(lo('<mrow/>', 'a wideslash b')).toBe('{}^{a}{\\Large /}{}_{b}');
    // overstrike leaves the operand alone; nbold is written upright and drawn italic.
    expect(lo('<mrow><mi>x</mi><mo>+</mo><mi mathvariant="italic">acb</mi></mrow>', 'x + overstrike acb')).toBe('x+\\sout{\\mathit{acb}}');
    expect(lo('<mstyle mathvariant="normal"><mrow><mi>a</mi></mrow></mstyle>', 'nbold a')).toBe('a');
    expect(lo('<mstyle mathvariant="normal"><mi mathvariant="normal">a</mi></mstyle>', 'nitalic a')).toBe('\\text{a}');
    // Older files write an identifier and `func` alike as a bare <mi>: only the identifier is italic.
    const df = '<mrow><mi>df</mi><mi>df</mi><mi>arcoth</mi></mrow>';
    expect(lo(df, 'df func df arcoth')).toBe('\\mathit{df}\\text{df}\\text{arcoth}');
    // Its braces, phantoms and sizes in points against its 12pt base.
    expect(lo('<mover><mover><mrow><mi>b</mi></mrow><mo stretchy="false">⏞</mo></mover><mi>a</mi></mover>', '{b} overbrace a')).toBe('\\overbrace{b}^{a}');
    expect(lo('<munder><munder><mi>b</mi><mo stretchy="false">⏟</mo></munder><mi>f</mi></munder>', '{b} underbrace f')).toBe('\\underbrace{b}_{f}');
    expect(lo('<mphantom><mstyle><mrow><mi>a</mi></mrow></mstyle></mphantom>', 'phantom a')).toBe('\\phantom{a}');
    expect(lo('<mrow><mi>b</mi><mstyle mathsize="5pt"><mi>a</mi></mstyle><mstyle mathsize="12pt"><mi>c</mi></mstyle></mrow>', 'b size 5{a} size 12 c')).toBe('b{\\mathsize{5pt} a}c');
    expect(lo('<mrow><mstyle mathsize="16pt"><mi>a</mi></mstyle><mstyle mathsize="6pt"><mi>c</mi></mstyle></mrow>', 'size 16 a size 6 c')).toBe('{\\mathsize{16pt} a}{\\tiny c}');
    // Plain brackets stay at the text's size; left( right) stretch.
    expect(lo('<mrow><mi>ln</mi><mrow><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo></mrow></mrow>', 'ln(x)')).toBe('\\ln (x)');
    expect(lo('<mrow><mi>f</mi><mrow><mo fence="true" stretchy="true">(</mo><mi>x</mi><mo fence="true" stretchy="true">)</mo></mrow></mrow>', 'f left(x right)')).toBe('f\\left(x\\right)');
    expect(lo('<mrow><mo stretchy="false">〈</mo><mi>a</mi><mo stretchy="false">〉</mo></mrow>', 'langle a rangle')).toBe('\\langle a\\rangle ');
    // Every stretchy pair stays scalable, one-sided too.
    expect(lo('<mrow><mo fence="true" stretchy="true">⟦</mo><mi>a</mi><mo fence="true" stretchy="true">⟧</mo></mrow>', 'left ldbracket a right rdbracket')).toBe('\\left\\llbracket a\\right\\rrbracket ');
    expect(lo('<mrow><mo fence="true" stretchy="true">{</mo><mi>a</mi></mrow>', 'left lbrace a right none')).toBe('\\left\\{a\\right.');
    expect(lo('<mrow><mo stretchy="false">(</mo><mtable><mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr></mtable><mo stretchy="false">)</mo></mrow>', '( matrix{a # b} )')).toBe('(\\begin{matrix}a & b\\end{matrix})');
  });

  it('sets an object\'s letters, numbers and text in its fonts, the signs in the math font', () => {
    const host = document.createElement('span');
    host.innerHTML = mathmlDocument(parseLatex('x+\\sin 2\\text{if}\\alpha '), false);
    applyFormulaFonts(host, { variables: 'Liberation Sans', functions: 'DejaVu Sans', numbers: 'Liberation Mono' });
    const style = (el: Element | null | undefined) => el?.getAttribute('style') ?? '';
    const font = (text: string) => /font-family: ([^,;]*)/.exec(style(Array.from(host.querySelectorAll('*')).find((e) => e.textContent === text)))?.[1] ?? '';
    expect(['x', 'sin', '2', '+', 'if'].map(font)).toEqual(['var(--font-heading)', '"DejaVu Sans"', '"Liberation Mono"', '', '']);
    // An italic letter is the text face's italic, not a mathematical letter it lacks; Greek keeps the math font.
    expect([host.querySelector('mi')!.getAttribute('mathvariant'), style(host.querySelector('mi'))]).toEqual(['normal', expect.stringContaining('font-style: italic')]);
    expect(style(Array.from(host.querySelectorAll('mi')).find((e) => e.textContent === 'α'))).toBe('');
    // The object's base size, upright variables, bold numbers: read, drawn and written back alike.
    const settings = (items: string) => parseXml(`<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><config:config-item-set>${items}</config:config-item-set></office:document-settings>`).ownerDocument;
    const item = (n: string, t: string, v: string) => `<config:config-item config:name="${n}" config:type="${t}">${v}</config:config-item>`;
    const fonts = readFormulaFonts(settings(item('BaseFontHeight', 'short', '11') + item('FontVariablesIsItalic', 'boolean', 'false')
      + item('FontNumbersIsBold', 'boolean', 'true') + item('FontTextIsItalic', 'boolean', 'false') + item('FontNameText', 'string', 'Liberation Serif')))!;
    expect(fonts).toEqual({ size: 11, italic: { variables: false }, bold: { numbers: true }, greek: 0 });
    expect(readFormulaFonts(settings(item('GreekCharStyle', 'short', '2')))).toBeNull();
    expect(readFormulaFonts(parseXml(formulaSettingsXml(fonts)).ownerDocument)).toEqual(fonts);
    // "Scale all brackets" goes back as it came, and stretches a plain pair on screen only.
    const scaled = readFormulaFonts(settings(item('IsScaleAllBrackets', 'boolean', 'true')))!;
    expect(readFormulaFonts(parseXml(formulaSettingsXml(scaled)).ownerDocument)).toEqual({ scaleAll: true, greek: 0 });
    const pair = (src: string, file?: string) => parseXml(mathmlDocument(parseLatex(src), false, file, undefined, null, null, scaled));
    expect(Array.from(pair('x(\\frac{a}{b}[c])').querySelectorAll('mo'), (m) => m.getAttribute('stretchy'))).toEqual(['true', 'true', 'true', 'true']);
    expect(pair('x(\\frac{a}{b}[c]', 'x').querySelectorAll('mo[stretchy="true"]')).toHaveLength(0);
    expect(pair('(a(b)', null as unknown as undefined).querySelectorAll('mo[stretchy="true"]')).toHaveLength(2);
    expect(astToStarMath(parseLatex('x(\\frac{a}{b})\\{c\\}'), 11, true)).toBe('x ( {{a} over {b}} ) lbrace {c} rbrace');
    // A size in points is against the object's base, read and written alike (LibreOffice's absolute `size 16`).
    const big = parseXml('<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow><mi>b</mi><mstyle mathsize="16pt"><mi>a</mi></mstyle><mstyle mathsize="13.2pt"><mi>c</mi></mstyle></mrow></math>');
    expect(astToLatex(parseMathml(big, 11).ast)).toBe('b{\\mathsize{16pt} a}{\\large c}');
    expect(astToStarMath(parseLatex('{\\mathsize{16pt} a}{\\large c}'), 11)).toBe('size 16 {a} size 13.2 {c}');
    expect(mathmlDocument(parseLatex('{\\mathsize{16pt} a}'), false, undefined, undefined, null, null, { base: 11 })).toContain('mathsize="145.45%"');
    expect(readFormulaFonts(settings(item('BaseFontHeight', 'short', '12') + item('FontVariablesIsItalic', 'boolean', 'true') + item('GreekCharStyle', 'short', '2')))).toBeNull();
    const drawn = document.createElement('span');
    drawn.innerHTML = mathmlDocument(parseLatex('x+2'), false);
    applyFormulaFonts(drawn, fonts);
    expect([drawn.querySelector('math')!.getAttribute('style'), drawn.querySelector('mi')!.getAttribute('mathvariant'), style(drawn.querySelector('mn'))])
      .toEqual([expect.stringContaining('font-size: 11pt'), 'normal', expect.stringContaining('font-weight: bold')]);
  });

  it('names LibreOffice spacing in a file and draws it only on screen', () => {
    const src = 'a=b+\\sin x';
    for (const spacing of ['lo', null] as const) {
      const file = parseMathml(parseXml(mathmlDocument(parseLatex(src), false, src, undefined, true, spacing)));
      expect([file.spacing, file.latex]).toEqual([spacing, src]);
    }
    // On screen the spacing is drawn, and the markup still reads as the same formula.
    const shown = parseMathml(parseXml(mathmlDocument(parseLatex('a=b'), false, undefined, undefined, true, 'lo')));
    expect(astToLatex(shown.ast).replace(/\\[,:;]/g, '')).toBe('a=b');
    // A brace over (under) a fraction stands off its numerator's (denominator's) line there.
    for (const src of ['\\overbrace{\\frac{a}{b}}^{n}', '\\underbrace{\\genfrac{}{}{0pt}{}{a}{b}}_{n}']) {
      const xml = mathmlDocument(parseLatex(src), false, undefined, undefined, true, 'lo');
      expect(xml).toMatch(/<mfrac[^>]*>(<mrow>)?.*<mspace (height|depth)/);
      expect(astToLatex(parseMathml(parseXml(xml)).ast).replace(/\\[,:;]/g, '')).toBe(src);
    }
  });

  it('carries a display style apart from display', () => {
    const doc = (style: boolean | null) => parseMathml(parseXml(mathmlDocument(parseLatex('\\frac{1}{2}'), false, undefined, undefined, style)));
    expect(doc(true).displayStyle).toBe(true);
    expect(doc(null).displayStyle).toBeNull();
    expect(parseXml(mathmlDocument(parseLatex('x'), true, undefined, undefined, false)).getAttribute('displaystyle')).toBe('false');
  });

  it('reads colour switches and keeps limits where written', () => {
    expect(roundTrip('a\\color{red}b+c')).toBe('a\\textcolor{red}{b+c}');
    expect(roundTrip('\\left(\\color{blue}x\\right)')).toBe('\\left(\\textcolor{blue}{x}\\right)');
    expect(roundTrip('\\textcolor{nocolour}{x}')).toBe('x');
    expect(astToMathml(parseLatex('\\int\\limits_{0}^{1} x'))).toContain('<munderover>');
    expect(astToMathml(parseLatex('\\sum\\nolimits_{0}^{1} x'))).toContain('<msubsup>');
    expect(astToMathml(parseLatex('\\textcolor{red}{x}'))).toContain('<mstyle mathcolor="red"');
  });
});

describe('OMML', () => {
  it('emits Word\'s elements', () => {
    expect(astToOmml(parseLatex('\\frac{1}{2}'))).toContain('<m:f>');
    expect(astToOmml(parseLatex('x_i'))).toContain('<m:sSub>');
    expect(astToOmml(parseLatex('\\sqrt{x}'))).toContain('<m:rad>');
    expect(astToOmml(parseLatex('\\left[x\\right]'))).toContain('<m:begChr m:val="["/>');
    expect(astToOmml(parseLatex('\\sum_{i}^{n} x'))).toContain('<m:limLoc m:val="undOvr"/>');
    // A function name has to be marked upright or Word renders "sin" italic.
    expect(astToOmml(parseLatex('\\sin x'))).toContain('<m:sty m:val="p"/>');
  });

  it('reads the Unicode spaces of a formula as gaps', () => {
    const el = parseXml(`<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>a,\u2003b\u2003\u2003c\u2005d = e</m:t></m:r></m:oMath>`);
    expect(astToLatex(parseOmml(el).ast)).toBe('a,\\quad b\\qquad c\\;d=e');
  });

  it('round-trips our own output', () => {
    for (const src of ['\\frac{a}{b}', 'x_{i}^{2}', '\\sqrt[3]{x}', '\\sum_{i=1}^{n} x', '\\left(a+b\\right)', '\\operatorname{Op}\\limits_{0}^{1} a', ...CONSTRUCTS]) {
      const el = parseXml(ommlDocument(parseLatex(src)));
      expect(astToLatex(parseOmml(el).ast), src).toBe(src);
    }
  });

  // Lifted verbatim from a real Word document; markup of this shape was dropped on
  // import before this feature existed.
  it('reads Word\'s own markup', () => {
    const NS = ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"' +
      ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const sub = parseXml(
      `<m:oMath${NS}><m:sSub><m:sSubPr><m:ctrlPr><w:rPr><w:i/></w:rPr></m:ctrlPr></m:sSubPr>` +
      '<m:e><m:r><m:t>\u03D5</m:t></m:r></m:e><m:sub><m:r><m:t>ref</m:t></m:r></m:sub></m:sSub></m:oMath>',
    );
    expect(astToLatex(parseOmml(sub).ast)).toBe('\\phi _{ref}');

    const frac = parseXml(
      `<m:oMathPara${NS}><m:oMath><m:f><m:fPr><m:ctrlPr/></m:fPr>` +
      '<m:num><m:sSup><m:sSupPr><m:ctrlPr/></m:sSupPr><m:e><m:d><m:dPr><m:begChr m:val="|"/><m:endChr m:val="|"/><m:ctrlPr/></m:dPr>' +
      '<m:e><m:r><m:t>\u03B3</m:t></m:r></m:e></m:d></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:num>' +
      '<m:den><m:r><m:t>2\u03C0</m:t></m:r></m:den></m:f>' +
      '<m:func><m:funcPr><m:ctrlPr/></m:funcPr><m:fName><m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>arcsin</m:t></m:r></m:fName>' +
      '<m:e><m:d><m:dPr><m:ctrlPr/></m:dPr><m:e><m:r><m:t>\u03B2</m:t></m:r></m:e></m:d></m:e></m:func></m:oMath></m:oMathPara>',
    );
    const got = parseOmml(frac);
    expect(got.display).toBe(true);
    // On/off properties: present means on unless its value says off, absent means off.
    const rad = (pr: string) => astToLatex(parseOmml(parseXml(`<m:oMath${NS}><m:rad><m:radPr>${pr}</m:radPr>`
      + '<m:deg><m:r><m:t>3</m:t></m:r></m:deg><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad></m:oMath>')).ast);
    for (const [pr, want] of [['', '\\sqrt[3]{x}'], ['<m:degHide/>', '\\sqrt{x}'], ['<m:degHide m:val="on"/>', '\\sqrt{x}'],
      ['<m:degHide m:val="off"/>', '\\sqrt[3]{x}'], ['<m:degHide m:val="0"/>', '\\sqrt[3]{x}']]) expect(rad(pr), pr).toBe(want);
    expect(astToLatex(got.ast)).toBe(
      '\\frac{\\left|\\gamma \\right|^{2}}{2\\pi }\\arcsin \\left(\\beta \\right)',
    );
  });

  // Word writes accents as combining marks (the circumflex by omitting m:chr), a bar under
  // its base unless m:pos says top, and a binomial as a bar-less fraction in brackets.
  it('reads Word\'s accents, bars and binomials', () => {
    const NS = ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
    const read = (xml: string) => astToLatex(parseOmml(parseXml(`<m:oMath${NS}>${xml}</m:oMath>`)).ast);
    const x = '<m:e><m:r><m:t>x</m:t></m:r></m:e>';
    for (const [chr, want] of [['', '\\hat{x}'], ['̃', '\\tilde{x}'], ['̅', '\\bar{x}'], ['̇', '\\dot{x}'],
      ['̈', '\\ddot{x}'], ['̌', '\\check{x}'], ['̆', '\\breve{x}'], ['́', '\\acute{x}'],
      ['̀', '\\grave{x}'], ['⃗', '\\vec{x}']]) {
      expect(read(`<m:acc><m:accPr>${chr && `<m:chr m:val="${chr}"/>`}</m:accPr>${x}</m:acc>`), want).toBe(want);
    }
    expect(read(`<m:bar><m:barPr/>${x}</m:bar>`)).toBe('\\underline{x}');
    expect(read(`<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${x}</m:bar>`)).toBe('\\overline{x}');
    expect(read('<m:d><m:dPr/><m:e><m:f><m:fPr><m:type m:val="noBar"/></m:fPr><m:num><m:r><m:t>n</m:t></m:r></m:num>'
      + '<m:den><m:r><m:t>k</m:t></m:r></m:den></m:f></m:e></m:d>')).toBe('\\binom{n}{k}');
    // LibreOffice's forms: a function name as a plain run, a binomial as an equation array,
    // a bar-less fraction as a bare one.
    expect(read('<m:eqArr><m:e><m:r><m:t>a</m:t></m:r></m:e><m:e><m:r><m:t>b</m:t></m:r></m:e></m:eqArr>')).toBe('\\genfrac{}{}{0pt}{}{a}{b}');
    expect(read('<m:r><m:t>sin</m:t></m:r><m:r><m:t>x</m:t></m:r><m:r><m:t>\u2212</m:t></m:r><m:r><m:t>1</m:t></m:r>')).toBe('\\sin x-1');
    expect(read('<m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:eqArr><m:e><m:r><m:t>n</m:t></m:r></m:e>'
      + '<m:e><m:r><m:t>k</m:t></m:r></m:e></m:eqArr></m:e></m:d>')).toBe('\\binom{n}{k}');
  });

  // Runs carry their colour in w:rPr; an operator without m:limLoc takes the document's default.
  it('reads run colours and the document\'s limit defaults', () => {
    const NS = ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const run = (t: string, c: string) => `<m:r><w:rPr><w:color w:val="${c}"/></w:rPr><m:t>${t}</m:t></m:r>`;
    expect(astToLatex(parseOmml(parseXml(`<m:oMath${NS}>${run('a', 'FF0000')}${run('+b', 'FF0000')}${run('c', 'auto')}</m:oMath>`)).ast))
      .toBe('\\textcolor{red}{a+b}c');
    const nary = parseXml(`<m:oMath${NS}><m:nary><m:naryPr><m:chr m:val="∫"/></m:naryPr><m:sub><m:r><m:t>0</m:t></m:r></m:sub><m:sup/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary></m:oMath>`);
    expect(astToLatex(parseOmml(nary).ast)).toBe('\\int_{0} x');
    expect(astToLatex(parseOmml(nary, { intLim: 'undOvr' }).ast)).toBe('\\int\\limits_{0} x');
  });

  it('splits a run that holds a whole expression into typed tokens', () => {
    const NS = ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
    const el = parseXml(`<m:oMath${NS}><m:r><m:t>2*L-1</m:t></m:r></m:oMath>`);
    expect(astToMathml(parseOmml(el).ast))
      .toBe('<mn>2</mn><mo>∗</mo><mi>L</mi><mo>−</mo><mn>1</mn>');
  });
});
