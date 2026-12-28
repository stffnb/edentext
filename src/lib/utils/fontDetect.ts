// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { loadFont } from '../fonts/loadFont';

// Curated list of font families that ship with one or more of:
// Windows (core + ClearType + Office), macOS, iOS, common Linux distros, MS Office.
// Detection filters this down to fonts actually installed on the current machine.
export const CANDIDATE_FONTS: readonly string[] = [
  // Web-safe / cross-platform staples
  'Arial', 'Arial Black', 'Arial Narrow', 'Arial Rounded MT Bold',
  'Courier New', 'Georgia', 'Helvetica', 'Helvetica Neue',
  'Impact', 'Lucida Console', 'Lucida Sans Unicode', 'Palatino',
  'Tahoma', 'Times', 'Times New Roman', 'Trebuchet MS', 'Verdana',

  // Windows core + ClearType
  'Calibri', 'Calibri Light', 'Cambria', 'Cambria Math',
  'Candara', 'Consolas', 'Constantia', 'Corbel',
  'DengXian', 'DengXian Light', 'DFKai-SB', 'FangSong',
  'Franklin Gothic Medium', 'Gabriola', 'Gadugi', 'Javanese Text',
  'KaiTi', 'Leelawadee UI', 'Lucida Sans', 'Malgun Gothic', 'Marlett',
  'Microsoft Himalaya', 'Microsoft JhengHei', 'Microsoft JhengHei UI',
  'Microsoft New Tai Lue', 'Microsoft PhagsPa', 'Microsoft Sans Serif',
  'Microsoft Tai Le', 'Microsoft YaHei', 'Microsoft YaHei UI',
  'Microsoft Yi Baiti', 'MingLiU', 'MingLiU-ExtB', 'Mongolian Baiti',
  'Meiryo', 'Meiryo UI', 'MS Gothic', 'MS Mincho', 'MS PGothic', 'MS PMincho', 'MV Boli',
  'Myanmar Text', 'Nirmala UI', 'NSimSun', 'Palatino Linotype', 'PMingLiU',
  'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Black',
  'Segoe UI Emoji', 'Segoe UI Historic', 'Segoe UI Light',
  'Segoe UI Semibold', 'Segoe UI Semilight', 'Segoe UI Symbol',
  'SimHei', 'SimSun', 'Sitka', 'Sylfaen', 'Symbol', 'Webdings', 'Wingdings',
  'Yu Gothic', 'Yu Gothic UI', 'Yu Mincho', 'BIZ UDGothic', 'BIZ UDMincho',
  'Batang', 'Gulim', 'Dotum', 'Gungsuh',

  // MS Office bundled
  'Bahnschrift', 'Bookshelf Symbol 7', 'Ebrima', 'MS Reference Sans Serif',
  'MS Reference Specialty', 'Plantagenet Cherokee',

  // macOS system fonts
  'American Typewriter', 'Andale Mono', 'Apple Chancery', 'Apple Color Emoji',
  'Apple SD Gothic Neo', 'Apple Symbols', 'AppleGothic', 'AppleMyungjo',
  'Avenir', 'Avenir Next', 'Avenir Next Condensed', 'Baskerville',
  'Big Caslon', 'Bodoni 72', 'Bodoni 72 Oldstyle', 'Bodoni 72 Smallcaps',
  'Bradley Hand', 'Brush Script MT', 'Chalkboard', 'Chalkboard SE',
  'Chalkduster', 'Charter', 'Cochin', 'Comic Sans MS', 'Copperplate',
  'Courier', 'Damascus', 'Didot', 'Futura', 'Geneva', 'Gill Sans',
  'GungSeo', 'HeadLineA', 'Heiti SC', 'Heiti TC', 'Herculanum',
  'Hiragino Maru Gothic Pro',
  'Hiragino Kaku Gothic ProN', 'Hiragino Mincho ProN', 'Hiragino Sans', 'Hiragino Sans GB',
  'Hoefler Text', 'Iowan Old Style', 'Kaiti SC', 'Kaiti TC', 'Kefa',
  'Khmer Sangam MN', 'Kohinoor Bangla', 'Kohinoor Devanagari',
  'Kohinoor Telugu', 'Krungthep', 'Lao Sangam MN', 'Lucida Grande',
  'Luminari', 'Marker Felt', 'Menlo', 'Monaco', 'Mukta Mahee',
  'Nadeem', 'New Peninim MT', 'Noteworthy', 'Optima', 'Papyrus',
  'PingFang HK', 'PingFang SC', 'PingFang TC', 'PT Mono', 'PT Sans', 'PT Serif',
  'Rockwell', 'Savoye LET', 'SF Compact', 'SF Mono', 'SF Pro', 'SF Pro Display',
  'SF Pro Rounded', 'SF Pro Text', 'Sinhala Sangam MN', 'Skia',
  'Snell Roundhand', 'Songti SC', 'Songti TC', 'STIX Two Math', 'STSong',
  'Superclarendon', 'Tamil Sangam MN',
  'Telugu Sangam MN', 'Thonburi', 'Trattatello', 'Zapf Dingbats', 'Zapfino',

  // Arabic families of Windows, macOS and the open-source ones
  'Traditional Arabic', 'Simplified Arabic', 'Arabic Typesetting', 'Sakkal Majalla',
  'Aldhabi', 'Andalus', 'Urdu Typesetting', 'Geeza Pro', 'Al Nile', 'Al Bayan', 'Baghdad',
  'Amiri', 'Scheherazade New', 'Noto Sans Arabic', 'Noto Kufi Arabic',

  // The Indian scripts: Windows (its supplemental font features), macOS, then the free
  // families, those of the Linux distributions and the ones offered on the web.
  'Gautami', 'Vani', 'Mangal', 'Aparajita', 'Kokila', 'Utsaah', 'Sanskrit Text', 'Latha', 'Vijaya',
  'Vrinda', 'Shonar Bangla', 'Shruti', 'Raavi', 'Tunga', 'Kartika', 'Kalinga',
  'Bangla MN', 'Bangla Sangam MN', 'Devanagari MT', 'Devanagari Sangam MN', 'Gujarati MT',
  'Gujarati Sangam MN', 'Gurmukhi MN', 'Gurmukhi MT', 'Gurmukhi Sangam MN', 'InaiMathi',
  'ITF Devanagari', 'Kannada MN', 'Kannada Sangam MN', 'Kohinoor Gujarati', 'Malayalam MN',
  'Malayalam Sangam MN', 'Oriya MN', 'Oriya Sangam MN', 'Shree Devanagari 714', 'Tamil MN',
  'Telugu MN',
  'Noto Sans Telugu', 'Noto Serif Telugu', 'Ramabhadra', 'Mandali', 'Hind Guntur', 'Anek Telugu',
  'Baloo Tammudu 2', 'Tiro Telugu', 'Mallanna', 'NTR', 'Suranna', 'Gurajada', 'Gidugu', 'Dhurjati',
  'Timmana', 'Ramaraja', 'Peddana', 'Suravaram', 'Sree Krushnadevaraya', 'Tenali Ramakrishna',
  'Ponnala', 'Sirivennela', 'Chathura', 'Lakki Reddy', 'Ravi Prakash', 'Noto Sans Devanagari',
  'Noto Serif Devanagari', 'Hind', 'Mukta', 'Baloo 2', 'Tiro Devanagari Hindi', 'Anek Devanagari',
  'Noto Sans Bengali', 'Noto Serif Bengali', 'Hind Siliguri', 'Baloo Da 2', 'Tiro Bangla',
  'Anek Bangla', 'Noto Sans Gujarati', 'Noto Serif Gujarati', 'Hind Vadodara', 'Mukta Vaani',
  'Baloo Bhai 2', 'Anek Gujarati', 'Noto Sans Gurmukhi', 'Noto Serif Gurmukhi', 'Baloo Paaji 2',
  'Tiro Gurmukhi', 'Anek Gurmukhi', 'Noto Sans Kannada', 'Noto Serif Kannada', 'Baloo Tamma 2',
  'Tiro Kannada', 'Anek Kannada', 'Noto Sans Malayalam', 'Noto Serif Malayalam', 'Manjari',
  'Gayathri', 'Baloo Chettan 2', 'Anek Malayalam', 'Noto Sans Oriya', 'Noto Serif Oriya',
  'Baloo Bhaina 2', 'Anek Odia', 'Noto Sans Tamil', 'Noto Serif Tamil', 'Hind Madurai',
  'Mukta Malar', 'Catamaran', 'Baloo Thambi 2', 'Tiro Tamil', 'Anek Tamil',
  'Lohit Telugu', 'Lohit Devanagari', 'Lohit Tamil', 'Lohit Bengali', 'Lohit Assamese',
  'Lohit Gujarati', 'Lohit Gurmukhi', 'Lohit Punjabi', 'Lohit Kannada', 'Lohit Malayalam',
  'Lohit Marathi', 'Lohit Odia',

  // Common Linux / open-source families
  'DejaVu Sans', 'DejaVu Sans Mono', 'DejaVu Serif',
  'Liberation Mono', 'Liberation Sans', 'Liberation Serif',
  'Linux Biolinum', 'Linux Libertine', 'Noto Sans', 'Noto Serif',
  'Noto Mono', 'Source Sans Pro', 'Source Serif Pro', 'Source Code Pro',
  'Noto Sans CJK SC', 'Noto Sans CJK TC', 'Noto Serif CJK SC',
  'Noto Serif CJK TC', 'Noto Sans CJK KR', 'Noto Serif CJK KR',
  'Source Han Sans SC', 'WenQuanYi Micro Hei',
  'Ubuntu', 'Ubuntu Mono', 'Ubuntu Condensed',
  'Open Sans', 'Roboto', 'Roboto Condensed', 'Roboto Mono', 'Roboto Slab',
  'Lato', 'Inter', 'Fira Sans', 'Fira Code', 'Fira Mono',
  'Cantarell', 'FreeMono', 'FreeSans', 'FreeSerif',
] as const;

const PROBE_TEXT = 'mmmmmmmmmlli';
const PROBE_SIZE = '72px';
const BASELINES = ['monospace', 'sans-serif', 'serif'] as const;

type Probe = { width: number; ascent: number; descent: number };
let baselines: Probe[] | null = null;
let detectionCtx: CanvasRenderingContext2D | null = null;

function getCtx(): CanvasRenderingContext2D | null {
  if (detectionCtx) return detectionCtx;
  try {
    const canvas = document.createElement('canvas');
    detectionCtx = canvas.getContext('2d');
    return detectionCtx;
  } catch {
    return null;
  }
}

// The line metrics are the first installed family's whatever it has glyphs for, so a font
// without Latin letters shows by them, where its text falls back to the baseline's width.
function measure(ctx: CanvasRenderingContext2D, font: string): Probe {
  ctx.font = font;
  const m = ctx.measureText(PROBE_TEXT);
  return { width: m.width, ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent };
}

function isAvailable(ctx: CanvasRenderingContext2D, family: string): boolean {
  if (!baselines) {
    baselines = BASELINES.map((b) => measure(ctx, `${PROBE_SIZE} ${b}`));
  }
  const escaped = family.replace(/[\\"]/g, '\\$&');
  for (let i = 0; i < BASELINES.length; i++) {
    const w = measure(ctx, `${PROBE_SIZE} "${escaped}", ${BASELINES[i]}`);
    const base = baselines[i];
    if (w.width !== base.width || w.ascent !== base.ascent || w.descent !== base.descent) return true;
  }
  return false;
}

export function detectAvailableFonts(candidates: readonly string[]): string[] {
  const ctx = getCtx();
  if (!ctx) return [];
  baselines = null;
  const found: string[] = [];
  for (const family of candidates) {
    if (isAvailable(ctx, family)) found.push(family);
  }
  return found;
}

// Families the app always renders via bundled @font-face twins, plus CSS generics —
// never flagged as missing. The bundled names must match the @font-face in global.css.
const BUNDLED_FONTS = ['Liberation Serif', 'Times New Roman', 'Calibri', 'Arial', 'Cambria', 'Georgia', 'Courier New', 'Noto Naskh Arabic'];
const GENERIC_FAMILIES = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'];

// Of the given family names, those the browser can't render (so text declaring them is
// silently substituted). Bundled families and generics are excluded; result is deduped.
export async function unavailableFonts(families: Iterable<string>): Promise<string[]> {
  const ctx = getCtx();
  if (!ctx) return [];
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.all(BUNDLED_FONTS.map((f) => loadFont(`12px "${f}"`)));
    } catch { /* measure with whatever loaded */ }
  }
  baselines = null;
  const skip = new Set([...BUNDLED_FONTS, ...GENERIC_FAMILIES].map((f) => f.toLowerCase()));
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const raw of families) {
    const family = raw.trim();
    const key = family.toLowerCase();
    if (!family || seen.has(key) || skip.has(key)) continue;
    seen.add(key);
    if (!isAvailable(ctx, family)) missing.push(family);
  }
  return missing;
}

// One canvas measurement per candidate adds up to a frame-eating task, and the font
// picker remounts on every toolbar expand — so detect once per page load. The bundled
// @font-face twins only load on first use; force them so they measure as available.
let detection: Promise<string[]> | null = null;

export function detectInstalledFonts(): Promise<string[]> {
  detection ??= (async () => {
    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await Promise.all(BUNDLED_FONTS.map((f) => loadFont(`12px "${f}"`)));
      } catch { /* detect with whatever loaded */ }
    }
    return detectAvailableFonts(CANDIDATE_FONTS);
  })();
  return detection;
}

interface LocalFontData { family: string }
interface QueryLocalFontsWindow {
  queryLocalFonts?: () => Promise<LocalFontData[]>;
}

export function supportsLocalFontAccess(): boolean {
  return typeof (window as QueryLocalFontsWindow).queryLocalFonts === 'function';
}

export async function queryLocalFontsIfAllowed(): Promise<string[] | null> {
  const fn = (window as QueryLocalFontsWindow).queryLocalFonts;
  if (!fn) return null;
  try {
    const fonts = await fn();
    const families = new Set<string>();
    for (const f of fonts) families.add(f.family);
    return [...families].sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
}
