// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The binary drawing format's shape numbers (`shapeType`) RTF names a drawing by.
import type { ShapeKind } from './shapes';
import type { TextWarp } from './textWarp';

export const SHAPE_TYPES: Record<ShapeKind, number> = {
  textbox: 202, roundRect: 2, ellipse: 3, triangle: 5, rightTriangle: 6, diamond: 4, pentagon: 56, hexagon: 9, star5: 12,
  trapezoid: 8, parallelogram: 7, rightArrow: 13, leftArrow: 66, upArrow: 68, downArrow: 67, line: 20, lineArrow: 20, lineDoubleArrow: 20,
};

export const WARP_TYPES: TextWarp[] = ['textPlain', 'textStop', 'textTriangle', 'textTriangleInverted', 'textChevron', 'textChevronInverted',
  'textRingInside', 'textRingOutside', 'textArchUp', 'textArchDown', 'textCircle', 'textButton', 'textArchUpPour', 'textArchDownPour',
  'textCirclePour', 'textButtonPour', 'textCurveUp', 'textCurveDown', 'textCascadeUp', 'textCascadeDown', 'textWave1', 'textWave2',
  'textDoubleWave1', 'textWave4', 'textInflate', 'textDeflate', 'textInflateBottom', 'textDeflateBottom', 'textInflateTop', 'textDeflateTop',
  'textDeflateInflate', 'textDeflateInflateDeflate', 'textFadeRight', 'textFadeLeft', 'textFadeUp', 'textFadeDown', 'textSlantUp',
  'textSlantDown', 'textCanUp', 'textCanDown'];

/** The kind of a shape number, a plain rectangle's too; undefined for one the editor does not draw. */
export const kindOfShapeType = (type: number): ShapeKind | undefined =>
  type === 1 ? 'textbox' : (Object.keys(SHAPE_TYPES) as ShapeKind[]).find((k) => SHAPE_TYPES[k] === type);
