// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// WordArt's text warp: DrawingML's `a:prstTxWarp` presets and the LibreOffice fontwork
// type each one opens as (probed, LibreOffice 26.2 converting one DOCX holding all 40).
export const TEXT_WARPS = {
  textPlain: 'fontwork-plain-text', textStop: 'fontwork-stop',
  textTriangle: 'fontwork-triangle-up', textTriangleInverted: 'fontwork-triangle-down',
  textChevron: 'fontwork-chevron-up', textChevronInverted: 'fontwork-chevron-down',
  textRingInside: 'mso-spt142', textRingOutside: 'mso-spt143',
  textArchUp: 'fontwork-arch-up-curve', textArchDown: 'fontwork-arch-down-curve',
  textCircle: 'fontwork-circle-curve', textButton: 'fontwork-open-circle-curve',
  textArchUpPour: 'fontwork-arch-up-pour', textArchDownPour: 'fontwork-arch-down-pour',
  textCirclePour: 'fontwork-circle-pour', textButtonPour: 'fontwork-open-circle-pour',
  textCurveUp: 'fontwork-curve-up', textCurveDown: 'fontwork-curve-down',
  textCanUp: 'mso-spt174', textCanDown: 'mso-spt175',
  textWave1: 'fontwork-wave', textWave2: 'mso-spt157', textDoubleWave1: 'mso-spt158', textWave4: 'mso-spt159',
  textInflate: 'fontwork-inflate', textDeflate: 'mso-spt161',
  textInflateBottom: 'mso-spt162', textDeflateBottom: 'mso-spt163',
  textInflateTop: 'mso-spt164', textDeflateTop: 'mso-spt165',
  textDeflateInflate: 'mso-spt166', textDeflateInflateDeflate: 'mso-spt167',
  textFadeRight: 'fontwork-fade-right', textFadeLeft: 'fontwork-fade-left',
  textFadeUp: 'fontwork-fade-up', textFadeDown: 'fontwork-fade-down',
  textSlantUp: 'fontwork-slant-up', textSlantDown: 'fontwork-slant-down',
  textCascadeUp: 'fontwork-fade-up-and-right', textCascadeDown: 'fontwork-fade-up-and-left',
} as const;
export type TextWarp = keyof typeof TEXT_WARPS;

// The modifiers LibreOffice writes for each warp's default adjust values (same probe):
// without them it draws an arch or a circle from its own defaults, a short arc.
export const FONTWORK_MODIFIERS: Record<TextWarp, string> = {
  textPlain: '10800', textStop: '2700', textTriangle: '10800', textTriangleInverted: '10800', textChevron: '5400', textChevronInverted: '16200',
  textRingInside: '13500', textRingOutside: '13500', textArchUp: '180', textArchDown: '0', textCircle: '-179', textButton: '180',
  textArchUpPour: '180 5400', textArchDownPour: '0 5400', textCirclePour: '-179 5400', textButtonPour: '180 5400', textCurveUp: '9900',
  textCurveDown: '9900', textCanUp: '18500', textCanDown: '3100', textWave1: '1400 10800', textWave2: '1400 10800', textDoubleWave1: '1400 10800',
  textWave4: '1400 10800', textInflate: '2950', textDeflate: '8100', textInflateBottom: '14700', textDeflateBottom: '11500', textInflateTop: '6900',
  textDeflateTop: '10100', textDeflateInflate: '6500', textDeflateInflateDeflate: '6050', textFadeRight: '7200', textFadeLeft: '7200',
  textFadeUp: '7200', textFadeDown: '7200', textSlantUp: '12000', textSlantDown: '12000', textCascadeUp: '9600', textCascadeDown: '9600',
};
// The four LibreOffice scales to the shape rather than along the path. Written with the
// type alone it draws their text along a short arc, so they carry its own path (probed).
export const fontworkScale = (w: TextWarp) => (w in FONTWORK_PATHS ? 'shape' : 'path');
const ARC_EQ = ['10800*cos($0 *(pi/180))', '10800*sin($0 *(pi/180))', '?f0 +10800', '?f1 +10800'];
export const FONTWORK_PATHS: Partial<Record<TextWarp, { path: string; eqs: string[] }>> = {
  textArchUp: { path: 'W 0 0 21600 21600 ?f2 ?f3 ?f4 ?f3 N', eqs: [...ARC_EQ, '21600-?f2 '] },
  textArchDown: { path: 'A 0 0 21600 21600 ?f4 ?f3 ?f2 ?f3 N', eqs: [...ARC_EQ, '21600-?f2 '] },
  textCircle: { path: 'W 0 0 21600 21600 ?f2 ?f3 ?f2 ?f4 N', eqs: [...ARC_EQ, '21600-?f3 '] },
  textButton: { path: 'W 0 0 21600 21600 ?f2 ?f3 ?f4 ?f3 N M 0 10800 L 21600 10800 N A 0 0 21600 21600 ?f2 ?f5 ?f4 ?f5 N', eqs: [...ARC_EQ, '21600-?f2 ', '21600-?f3 '] },
};

/** The warps the editor draws and offers; any other is kept for the round trip only. */
export const DRAWN_WARPS = ['textArchUp', 'textArchDown', 'textCircle', 'textWave1', 'textSlantUp', 'textSlantDown', 'textCurveUp', 'textCurveDown'] as const;
export type DrawnWarp = (typeof DRAWN_WARPS)[number];

export const asTextWarp = (v: unknown): TextWarp | null =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(TEXT_WARPS, v) ? v as TextWarp : null;
export const isDrawnWarp = (v: unknown): v is DrawnWarp => (DRAWN_WARPS as readonly unknown[]).includes(v);
export function warpFromOdf(type: string): TextWarp | null {
  return (Object.keys(TEXT_WARPS) as TextWarp[]).find((k) => TEXT_WARPS[k] === type) ?? null;
}

/** The baseline a drawn warp sets its text along, in the box's own px; `fs` the font size. */
export function warpPath(warp: DrawnWarp, w: number, h: number, fs: number): string {
  const r = (v: number) => Math.round(v * 10) / 10;
  const cx = w / 2, cy = h / 2, p = Math.min(fs * 0.3, w / 8);
  // An arch and a circle set the glyphs inside the ellipse, so their tops reach the box.
  const rx = Math.max(1, w / 2 - fs * 0.9), ry = Math.max(1, h / 2 - fs * 0.9);
  switch (warp) {
    case 'textArchUp': return `M ${r(cx - rx)} ${r(cy)} A ${r(rx)} ${r(ry)} 0 0 1 ${r(cx + rx)} ${r(cy)}`;
    case 'textArchDown': {
      const bx = Math.max(1, w / 2 - p), by = Math.max(1, h / 2 - fs * 0.3);
      return `M ${r(cx - bx)} ${r(cy)} A ${r(bx)} ${r(by)} 0 0 0 ${r(cx + bx)} ${r(cy)}`;
    }
    case 'textCircle': return `M ${r(cx - rx)} ${r(cy)} A ${r(rx)} ${r(ry)} 0 1 1 ${r(cx + rx)} ${r(cy)} A ${r(rx)} ${r(ry)} 0 1 1 ${r(cx - rx)} ${r(cy)}`;
    case 'textWave1': {
      const a = Math.max(0, h / 2 - fs) * 0.6, y = cy + fs * 0.35, x0 = p, x1 = w - p, l = x1 - x0;
      return `M ${r(x0)} ${r(y)} C ${r(x0 + l / 6)} ${r(y - a)} ${r(x0 + l / 3)} ${r(y - a)} ${r(x0 + l / 2)} ${r(y)}`
        + ` S ${r(x0 + (5 * l) / 6)} ${r(y + a)} ${r(x1)} ${r(y)}`;
    }
    case 'textSlantUp': return `M ${r(p)} ${r(h - p)} L ${r(w - p)} ${r(Math.min(h - p, p + fs))}`;
    case 'textSlantDown': return `M ${r(p)} ${r(Math.min(h - p, p + fs))} L ${r(w - p)} ${r(h - p)}`;
    case 'textCurveUp': return `M ${r(p)} ${r(h - p)} Q ${r(w * 0.6)} ${r(h - p)} ${r(w - p)} ${r(Math.min(h - p, p + fs))}`;
    case 'textCurveDown': return `M ${r(p)} ${r(Math.min(h - p, p + fs))} Q ${r(w * 0.4)} ${r(h - p)} ${r(w - p)} ${r(h - p)}`;
  }
}

/** The attrs that set `warp`: an arch or a circle grows a box flatter than its own proportion
 *  (half its width, a circle all of it), as both word processors' presets come. */
export function warpBoxAttrs(warp: TextWarp | null, width: unknown, height: unknown): { textWarp: TextWarp | null; height?: number } {
  const wide = typeof width === 'number' ? width : 0, high = typeof height === 'number' ? height : 0;
  const ratio = warp === 'textCircle' ? 1 : warp && fontworkScale(warp) === 'shape' ? 0.5 : 0;
  return { textWarp: warp, ...(ratio && high < wide * ratio ? { height: Math.round(wide * ratio) } : {}) };
}
