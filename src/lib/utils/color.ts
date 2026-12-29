// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// CSS colors EdenText can import and export without turning foreign text into CSS syntax.
const NAMED_COLOR = /^[a-zA-Z]+$/;
const HEX_COLOR = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*(\d+(?:\.\d+)?)\s*)?\)$/i;

// A font colour as CSS: `auto` (Word's w:color auto, ODF's use-window-font-color) is the
// page's text colour, which it stays even under a coloured style.
export const AUTO_COLOR = 'auto';
export function cssColor(input: unknown): string | undefined {
  const c = normalizeColor(input);
  return c === AUTO_COLOR ? 'var(--color-page-text)' : c;
}

// Neither format keeps a run's or a fill's opacity: a translucent colour is what it shows on white.
const onPage = (channels: number[], alpha: number): string => {
  const a = Math.min(1, alpha);
  return `#${channels.map((n) => Math.round(Math.min(n, 255) * a + 255 * (1 - a)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

export function normalizeColor(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const s = input.trim();
  if (!s) return undefined;
  const hex = s.match(HEX_COLOR);
  if (hex) {
    const h = hex[1];
    // A fully transparent colour is none at all.
    if ((h.length === 4 && h[3] === '0') || (h.length === 8 && h.slice(6) === '00')) return 'transparent';
    if (h.length === 4) return onPage([0, 1, 2].map((i) => parseInt(h[i], 16) * 17), parseInt(h[3], 16) / 15);
    if (h.length === 3) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toUpperCase();
    if (h.length === 6) return `#${h}`.toUpperCase();
    return onPage([0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)), parseInt(h.slice(6), 16) / 255);
  }
  const rgb = s.match(RGB_COLOR);
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number);
    if (channels.some(n => !Number.isFinite(n) || n < 0)) return undefined;
    if (rgb[4] != null && Number(rgb[4]) === 0) return 'transparent';
    return onPage(channels, rgb[4] == null ? 1 : Number(rgb[4]));
  }
  // Identifier-only color names cannot introduce declarations or URLs. CSS's own names
  // become hex, as neither ODF nor DOCX reads one; others (`auto`) pass through.
  if (!NAMED_COLOR.test(s)) return undefined;
  const name = s.toLowerCase();
  return CSS_NAMES.get(name) ?? name;
}

/** WCAG relative luminance of a `#RRGGBB` colour. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// The allBlack theme's sheet and text (global.css), the other themes' sheet.
const DARK_SHEET = '#161B22', LIGHT_INK = '#E6EDF3', WHITE_SHEET = '#FFFFFF';

/** The class naming the automatic text colour that reads on a fill (several: a gradient's
 *  stops), black or light, drawn by editor.css; '' for no fill. A see-through fill that asks
 *  for another colour on the white sheet than on the allBlack one names both. */
export function inkClass(fill: unknown, opacity = 1): string {
  const stops = (Array.isArray(fill) ? fill : [fill]).map(normalizeColor).filter((c) => c?.startsWith('#')) as string[];
  if (!stops.length || !opacity) return '';
  const own = stops.reduce((sum, c) => sum + luminance(c), 0) / stops.length * opacity;
  const on = (sheet: string) => {
    const l = own + luminance(sheet) * (1 - opacity);
    return (l + 0.05) / 0.05 >= (luminance(LIGHT_INK) + 0.05) / (l + 0.05) ? 'ink-dark' : 'ink-light';
  };
  const dark = on(DARK_SHEET), white = on(WHITE_SHEET);
  return white === dark ? dark : `${dark} white-sheet-${white}`;
}

const CSS_NAMES = new Map(('aliceblue:F0F8FF antiquewhite:FAEBD7 aqua:00FFFF aquamarine:7FFFD4 azure:F0FFFF '
  + 'beige:F5F5DC bisque:FFE4C4 black:000000 blanchedalmond:FFEBCD blue:0000FF blueviolet:8A2BE2 brown:A52A2A '
  + 'burlywood:DEB887 cadetblue:5F9EA0 chartreuse:7FFF00 chocolate:D2691E coral:FF7F50 cornflowerblue:6495ED '
  + 'cornsilk:FFF8DC crimson:DC143C cyan:00FFFF darkblue:00008B darkcyan:008B8B darkgoldenrod:B8860B '
  + 'darkgray:A9A9A9 darkgrey:A9A9A9 darkgreen:006400 darkkhaki:BDB76B darkmagenta:8B008B darkolivegreen:556B2F '
  + 'darkorange:FF8C00 darkorchid:9932CC darkred:8B0000 darksalmon:E9967A darkseagreen:8FBC8F '
  + 'darkslateblue:483D8B darkslategray:2F4F4F darkslategrey:2F4F4F darkturquoise:00CED1 darkviolet:9400D3 '
  + 'deeppink:FF1493 deepskyblue:00BFFF dimgray:696969 dimgrey:696969 dodgerblue:1E90FF firebrick:B22222 '
  + 'floralwhite:FFFAF0 forestgreen:228B22 fuchsia:FF00FF gainsboro:DCDCDC ghostwhite:F8F8FF gold:FFD700 '
  + 'goldenrod:DAA520 gray:808080 grey:808080 green:008000 greenyellow:ADFF2F honeydew:F0FFF0 hotpink:FF69B4 '
  + 'indianred:CD5C5C indigo:4B0082 ivory:FFFFF0 khaki:F0E68C lavender:E6E6FA lavenderblush:FFF0F5 '
  + 'lawngreen:7CFC00 lemonchiffon:FFFACD lightblue:ADD8E6 lightcoral:F08080 lightcyan:E0FFFF '
  + 'lightgoldenrodyellow:FAFAD2 lightgray:D3D3D3 lightgrey:D3D3D3 lightgreen:90EE90 lightpink:FFB6C1 '
  + 'lightsalmon:FFA07A lightseagreen:20B2AA lightskyblue:87CEFA lightslategray:778899 lightslategrey:778899 '
  + 'lightsteelblue:B0C4DE lightyellow:FFFFE0 lime:00FF00 limegreen:32CD32 linen:FAF0E6 magenta:FF00FF '
  + 'maroon:800000 mediumaquamarine:66CDAA mediumblue:0000CD mediumorchid:BA55D3 mediumpurple:9370DB '
  + 'mediumseagreen:3CB371 mediumslateblue:7B68EE mediumspringgreen:00FA9A mediumturquoise:48D1CC '
  + 'mediumvioletred:C71585 midnightblue:191970 mintcream:F5FFFA mistyrose:FFE4E1 moccasin:FFE4B5 '
  + 'navajowhite:FFDEAD navy:000080 oldlace:FDF5E6 olive:808000 olivedrab:6B8E23 orange:FFA500 '
  + 'orangered:FF4500 orchid:DA70D6 palegoldenrod:EEE8AA palegreen:98FB98 paleturquoise:AFEEEE '
  + 'palevioletred:DB7093 papayawhip:FFEFD5 peachpuff:FFDAB9 peru:CD853F pink:FFC0CB plum:DDA0DD '
  + 'powderblue:B0E0E6 purple:800080 rebeccapurple:663399 red:FF0000 rosybrown:BC8F8F royalblue:4169E1 '
  + 'saddlebrown:8B4513 salmon:FA8072 sandybrown:F4A460 seagreen:2E8B57 seashell:FFF5EE sienna:A0522D '
  + 'silver:C0C0C0 skyblue:87CEEB slateblue:6A5ACD slategray:708090 slategrey:708090 snow:FFFAFA '
  + 'springgreen:00FF7F steelblue:4682B4 tan:D2B48C teal:008080 thistle:D8BFD8 tomato:FF6347 '
  + 'turquoise:40E0D0 violet:EE82EE wheat:F5DEB3 white:FFFFFF whitesmoke:F5F5F5 yellow:FFFF00 '
  + 'yellowgreen:9ACD32').split(' ').map((p) => { const [k, v] = p.split(':'); return [k, `#${v}`] as [string, string]; }));
