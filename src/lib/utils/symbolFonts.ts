// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Characters of the symbol fonts as Unicode. Such a font has its own glyphs at 0x20–0xFF,
// which files write as that byte or at U+F000 above it, so the text alone says nothing.

import { CANDIDATE_FONTS } from './fontDetect';

// One character per code from 0x20, U+FFFD where Unicode has none. Symbol: unicode.org
// VENDORS/ADOBE/symbol.txt, its corporate-use bracket pieces and duplicates as Unicode's own.
// The others: "Status of encoding of Wingdings and Webdings Symbols" (UTC L2/12-368).
const TABLES: Record<string, string> = {
  symbol: ' !∀#∃%&∋()∗+,−./0123456789:;<=>?'
    + '≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_'
    + '‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼�'
    + '��������������������������������'
    + '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵'
    + 'ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓'
    + '◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪�⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭�',
  wingdings: ' 🖉✂✁👓🕭🕮🕯🕿✆🖂🖃📪📫📬📭🗀🗁🗎🗏🗐🗄⏳🖮🖰🖲🖳🖴🖫🖬✇✍'
    + '🖎✌🖏👍👎☜☞☝🖗🖐☺😐☹💣🕱🏳🏱✈☼🌢❄🕆✞🕈✠✡☪☯🕉☸♈♉'
    + '♊♋♌♍♎♏♐♑♒♓🙰🙵⚫🔾◼🞏🞐❑❒🞟⧫◆❖🞙⌧⮹⌘🏵🏶🙶🙷�'
    + '🄋➀➁➂➃➄➅➆➇➈➉🄌➊➋➌➍➎➏➐➑➒➓🙢🙠🙡🙣🙞🙜🙝🙟∙•'
    + '⬝⭘🞆🞈🞊🞋🔿▪🞎🟁🟅★🟋🟏🟓🟑⯐⌖⯎⯏⯑✪✰🕐🕑🕒🕓🕔🕕🕖🕗🕘'
    + '🕙🕚🕛⮰⮱⮲⮳⮴⮵⮶⮷🙪🙫🙕🙔🙗🙖🙐🙑🙒🙓⌫⌦⮘⮚⮙⮛⮈⮊⮉⮋🡨'
    + '🡪🡩🡫🡬🡭🡯🡮🡸🡺🡹🡻🡼🡽🡿🡾⇦⇨⇧⇩⬄⇳⬁⬀⬃⬂🢬🢭🗶✓🗷🗹�',
  'wingdings 2': ' 🖊🖋🖌🖍✄✀🕾🕽🗅🗆🗇🗈🗉🗊🗋🗌🗍📋🗑🗔🖵🖶🖷🖸🖭🖯🖱🖒🖓🖘🖙'
    + '🖚🖛👈👉🖜🖝🖞🖟🖠🖡👆👇🖢🖣🖑🗴🗸🗵☑⮽☒⮾⮿🛇⦸🙱🙴🙲🙳‽🙹🙺'
    + '🙻🙦🙤🙥🙧🙚🙘🙙🙛⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹❺❻❼❽❾❿�'
    + '☉🌕☽☾⸿✝🕇🕜🕝🕞🕟🕠🕡🕢🕣🕤🕥🕦🕧🙨🙩⋅🞄⦁●○🞅🞇🞉⊙⦿🞌'
    + '🞍◾■□🞑🞒🞓🞔▣🞕🞖🞗🞘⬩⬥◇🞚◈🞛🞜🞝🞞⬪⬧◊🞠◖◗⯊⯋⯀⯁'
    + '⬟⯂⬣⬢⯃⯄🞡🞢🞣🞤🞥🞦🞧🞨🞩🞪🞫🞬🞭🞮🞯🞰🞱🞲🞳🞴🞵🞶🞷🞸🞹🞺'
    + '🞻🞼🞽🞾🞿🟀🟂🟄🟆🟉🟊✶🟌🟎🟐🟒✹🟃🟇✯🟍🟔⯌⯍※⁂������',
  'wingdings 3': ' ⭠⭢⭡⭣⭦⭧⭩⭨⭰⭲⭱⭳⭶⭸⭻⭽⭤⭥⭪⭬⭫⭭⭍⮠⮡⮢⮣⮤⮥⮦⮧'
    + '⮐⮑⮒⮓⮀⮃⭾⭿⮄⮆⮅⮇⮏⮍⮎⮌⭮⭯⎋⌤⌃⌥␣⍽⇪⮸🢠🢡🢢🢣🢤🢥'
    + '🢦🢧🢨🢩🢪🢫🡐🡒🡑🡓🡔🡕🡗🡖🡘🡙▲▼△▽◀▶◁▷◣◢◤◥🞀🞂🞁�'
    + '🞃⯅⯆⯇⯈⮜⮞⮝⮟🠐🠒🠑🠓🠔🠖🠕🠗🠘🠚🠙🠛🠜🠞🠝🠟🠀🠂🠁🠃🠄🠆🠅'
    + '🠇🠈🠊🠉🠋🠠🠢🠤🠦🠨🠪🠬🢜🢝🢞🢟🠮🠰🠲🠴🠶🠸🠺🠹🠻🢘🢚🢙🢛🠼🠾🠽'
    + '🠿🡀🡂🡁🡃🡄🡆🡅🡇⮨⮩⮪⮫⮬⮭⮮⮯🡠🡢🡡🡣🡤🡥🡧🡦🡰🡲🡱🡳🡴🡵🡷'
    + '🡶🢀🢂🢁🢃🢄🢅🢇🢆🢐🢒🢑🢓🢔🢖🢕🢗���������������',
  webdings: ' 🕷🕸🕲🕶🏆🎖🖇🗨🗩🗰🗱🌶🎗🙾🙼🗕🗖🗗⏴⏵⏶⏷⏪⏩⏮⏭⏸⏹⏺🗚🗳'
    + '🛠🏗🏘🏙🏚🏜🏭🏛🏠🏖🏝🛣🔍🏔👁👂🏞🏕🛤🏟🛳🕬🕫🕨🔈🎔🎕🗬🙽🗭🗪🗫'
    + '⮔✔🚲⬜🛡📦🛱⬛🚑🛈🛩🛰🟈🕴⬤🛥🚔🗘🗙❓🛲🚇🚍⛳⦸⊖🚭🗮⏐🗯🗲�'
    + '🚹🚺🛉🛊🚼👽🏋⛷🏂🏌🏊🏄🏍🏎🚘🗠🛢💰🏷💳👪🗡🗢🗣✯🖄🖅🖃🖆🖹🖺🖻'
    + '🕵🕰🖽🖾📋🗒🗓🕮📚🗞🗟🗃🗂🖼🎭🎜🎘🎙🎧💿🎞📷🎟🎬📽📹📾📻🎚🎛📺💻'
    + '🖥🖦🖧🕹🎮🕻🕼📟🖁🖀🖨🖩🖿🖪🗜🔒🔓🗝📥📤🕳🌣🌤🌥🌦☁🌨🌧🌩🌪🌬🌫'
    + '🌜🌡🛋🛏🍽🍸🛎🛍Ⓟ♿🛆🖈🎓🗤🗥🗦🗧🛪🐿🐦🐟🐕🐈🙬🙮🙭🙯🗺🌍🌏🌎🕊',
};

/** Shown for a character that has no Unicode equivalent; the mark keeps what it stands for. */
export const NO_SYMBOL = '\ufffd';

const FIRST = 0x20;
const maps = new Map(Object.entries(TABLES).map(([name, chars]) => [name, Array.from(chars)]));
const codes = new Map(Array.from(maps, ([name, chars]) =>
  [name, new Map(chars.map((c, i) => [c, FIRST + i] as const).reverse())]));

const bare = (font: string | null | undefined): string =>
  (typeof font === 'string' ? font : '').split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
const key = (font: string | null | undefined): string => {
  const name = bare(font).toLowerCase();
  return /^symbol ?(mt|ps)$/.test(name) ? 'symbol' : name;
};

export const isSymbolFont = (font: string | null | undefined): boolean => maps.has(key(font));

/** Unicode for a code (0x20–0xFF, or U+F020–U+F0FF) of a symbol font, null when it has none. */
export function symbolFontText(font: string | null | undefined, code: number): string | null {
  const low = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  const char = maps.get(key(font))?.[low - FIRST];
  return char && char !== NO_SYMBOL ? char : null;
}

/** The code a symbol font has a Unicode character at, null when it has none. */
export const symbolFontCode = (font: string | null | undefined, char: string): number | null =>
  codes.get(key(font))?.get(char) ?? null;

/** The mark on a character a file names by font and code: `font` as written, `char` in hex. */
export type SymbolRef = { font: string; char: string };

// Fonts beside the known five whose glyphs are symbols too; any other listed font is a text
// font, where a code above U+F000 stands for the character that far below it.
const PICTURE_FONTS = /^(marlett|zapf ?dingbats|bookshelf symbol|ms reference specialty|mt extra|monotype sorts)/i;
const textFonts = new Set(CANDIDATE_FONTS.map((f) => f.toLowerCase()));

/** What a referenced character shows as: always something, `NO_SYMBOL` at worst. */
export function shownSymbol({ font, char }: SymbolRef): string {
  const code = /^[0-9a-f]{1,6}$/i.test(char) ? parseInt(char, 16) : 0;
  if (isSymbolFont(font)) return symbolFontText(font, code) ?? NO_SYMBOL;
  const shifted = code >= 0xf000 && code <= 0xf0ff;
  const text = shifted && textFonts.has(bare(font).toLowerCase()) && !PICTURE_FONTS.test(bare(font));
  const c = text ? code - 0xf000 : code;
  if (c < 0x20 || (c >= 0x7f && c < 0xa0) || (c >= 0xd800 && c < 0xf900) || c > 0x10ffff || (c & 0xfffe) === 0xfffe) return NO_SYMBOL;
  return String.fromCodePoint(c);
}

/** The character a SYMBOL field shows, which Word stores without a result. */
export function symbolFieldRef(instr: string): SymbolRef | null {
  const m = /^\s*SYMBOL\s+(?:0x([0-9a-f]+)|(\d+)|(\S))(?=\s|$)/i.exec(instr);
  if (!m) return null;
  const code = m[1] ? parseInt(m[1], 16) : m[2] ? Number(m[2]) : m[3].charCodeAt(0);
  const font = /\\f\s*(?:"([^"]*)"|(\S+))/i.exec(instr);
  const ref = { font: font?.[1] ?? font?.[2] ?? '', char: '' };
  return { ...ref, char: (isSymbolFont(ref.font) && code <= 0xff ? 0xf000 | code : code).toString(16).toUpperCase() };
}

export const symbolFieldText = (instr: string): string => {
  const ref = symbolFieldRef(instr);
  return ref ? shownSymbol(ref) : '';
};

type Piece = { text: string; symbol?: SymbolRef };

/** A text in a symbol font, cut into the characters it draws and what it leaves as it is. */
export function symbolFontPieces(text: string, font: string): Piece[] {
  const out: Piece[] = [];
  for (const c of text) {
    const code = c.codePointAt(0)!;
    const shifted = code >= 0xf020 && code <= 0xf0ff;
    // A no-break space and a soft hyphen are typed as such more often than as a glyph.
    const own = shifted || (code > 0x20 && code <= 0xff && code !== 0xa0 && code !== 0xad) ? code & 0xff : code > 0xff ? symbolFontCode(font, c) : null;
    const shown = own == null ? null : symbolFontText(font, own) ?? (shifted ? NO_SYMBOL : null);
    if (own != null && shown && (shown !== c || code > 0xff)) {
      out.push({ text: shown, symbol: { font: bare(font), char: (0xf000 | own).toString(16).toUpperCase() } });
    } else if (out.length && !out[out.length - 1].symbol) out[out.length - 1].text += c;
    else out.push({ text: c });
  }
  return out;
}

/** A text under a symbol mark, cut into the symbols still standing there and typed text. */
export function markedPieces(text: string, symbol: SymbolRef | null | undefined): Piece[] {
  if (!symbol?.font || !symbol.char) return [{ text }];
  const shown = shownSymbol(symbol);
  const out: Piece[] = [];
  text.split(shown).forEach((part, i) => {
    if (i) out.push({ text: shown, symbol });
    if (part) out.push({ text: part });
  });
  return out;
}

type Json = { type?: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Json[] } & Record<string, unknown>;
type JsonMark = NonNullable<Json['marks']>[number];

export const symbolOf = (marks: readonly JsonMark[] | undefined): SymbolRef | null =>
  (marks?.find((m) => m.type === 'symbol')?.attrs as SymbolRef | undefined) ?? null;

const fontOf = (n: Json) => n.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontFamily as string | undefined;

// The mark names the font, so the run's own goes: what is typed beside it is ordinary text.
function withoutFont(marks: JsonMark[] | undefined): JsonMark[] {
  return (marks ?? []).flatMap((m) => {
    if (m.type !== 'textStyle') return [m];
    const attrs = Object.fromEntries(Object.entries(m.attrs ?? {}).filter(([k, v]) => !(FONT_KEYS.has(k) && isSymbolFont(v as string))));
    return Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : [];
  });
}
const FONT_KEYS = new Set(['fontFamily', 'fontFamilyAsian']);

/** Every text in an imported tree set in a symbol font shows as what that font draws. */
export function symbolFontsToMarks(value: unknown): void {
  if (Array.isArray(value)) { for (const v of value) symbolFontsToMarks(v); return; }
  if (!value || typeof value !== 'object') return;
  const node = value as Json;
  if (Array.isArray(node.content)) {
    const attrs = node.attrs as Record<string, unknown> | undefined;
    const block = attrs?.fontFamily as string | undefined;
    node.content = node.content.flatMap((n) => {
      if (n.type !== 'text') return [n];
      if (symbolOf(n.marks)) return [{ ...n, marks: withoutFont(n.marks) }];
      const font = fontOf(n) ?? block;
      if (!font || !isSymbolFont(font)) return [n];
      return symbolFontPieces(n.text ?? '', font).map(({ text, symbol }) =>
        (symbol ? { ...n, text, marks: [...withoutFont(n.marks), { type: 'symbol', attrs: symbol }] } : { ...n, text }));
    });
    // A block whose symbols alone gave it the font has no use for it any more.
    if (isSymbolFont(block) && node.content.some((n) => symbolOf(n.marks)) && node.content.every((n) => n.type !== 'text' || symbolOf(n.marks) || fontOf(n))) {
      delete attrs!.fontFamily;
      if (!Object.keys(attrs!).length) delete node.attrs;
    }
  }
  for (const v of Object.values(node)) if (v && typeof v === 'object') symbolFontsToMarks(v);
}

// The private-use character a font draws a symbol at; any other code is no character to write.
function fontChar({ font, char }: SymbolRef): string {
  const code = parseInt(char, 16);
  if (isSymbolFont(font)) return String.fromCodePoint(0xf000 | (code & 0xff));
  return code >= 0xe000 && code <= 0xf8ff ? String.fromCodePoint(code) : NO_SYMBOL;
}

// ODF has no such element: a symbol goes out as Unicode in its font; as the font's own code
// where text fonts lack it (LibreOffice drew a gap) or the block has such a font; below
// U+0100, where the font would draw another glyph, as plain text.
export function symbolMarksToFonts<T>(value: T): T {
  if (Array.isArray(value)) return value.map(symbolMarksToFonts) as T;
  if (!value || typeof value !== 'object') return value;
  const node = value as unknown as Json;
  if (!Array.isArray(node.content)) return value;
  const block = isSymbolFont((node.attrs as Record<string, unknown> | undefined)?.fontFamily as string | undefined);
  return { ...node, content: node.content.flatMap((n) => {
    const symbol = symbolOf(n.marks);
    if (n.type !== 'text' || !symbol) return [symbolMarksToFonts(n)];
    const marks = n.marks!.filter((m) => m.type !== 'symbol');
    return markedPieces(n.text ?? '', symbol).map((p) => {
      const code = p.text.codePointAt(0)!;
      const own = p.text === NO_SYMBOL || (isSymbolFont(symbol.font) && (code >= 0x2b00 || (block && code < 0x100)));
      if (!p.symbol || (!own && (!isSymbolFont(symbol.font) || code < 0x100))) return { ...n, text: p.text, marks };
      const style = marks.find((m) => m.type === 'textStyle');
      return { ...n, text: own ? fontChar(symbol) : p.text,
        marks: [...marks.filter((m) => m !== style), { type: 'textStyle', attrs: { ...style?.attrs, fontFamily: symbol.font } }] };
    });
  }) } as unknown as T;
}
