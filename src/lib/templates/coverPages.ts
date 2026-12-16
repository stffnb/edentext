// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { locale, t } from '../i18n/i18n.svelte';
import { localeTag } from '../utils/dateTime';
import { defaultPicture, formatControlDate } from '../editor/extensions/contentControl';
import { docInfoValue, type DocInfoKind } from '../editor/extensions/docInfoField';
import { P, PLH, T, type N } from './builders';

// Insert ▸ Cover Page: a few designs built from the document's own nodes (styled
// paragraphs, page-placed shapes, fields), so both formats keep them as they are.

// The bookmark naming a cover page; leading `_` is how both word processors hide one.
export const COVER_BOOKMARK = '_CoverPage';

export const COVER_DESIGNS = ['classic', 'banner', 'sidebar', 'minimal', 'framed', 'photo'] as const;
export type CoverDesign = (typeof COVER_DESIGNS)[number];

/** The page a cover is built for, in cm. */
export interface CoverGeometry {
  w: number;
  h: number;
  margins: { top: number; bottom: number; left: number; right: number };
}

export const A4_GEOMETRY: CoverGeometry = { w: 21, h: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };

const NAVY = '#1F3A5F';
const TEAL = '#2E6E73';
const GREY = '#595959';
const ACCENT = '#C8553D';
const SANS = 'Liberation Sans';
const PX_PER_CM = 96 / 2.54;

const run = (attrs: Record<string, unknown>, bold = false): N[] =>
  [{ type: 'textStyle', attrs }, ...(bold ? [{ type: 'bold' }] : [])];
const mark = { type: 'bookmark', attrs: { name: COVER_BOOKMARK } };

// A document property as a live field where it has a value; where it has none a
// placeholder to type over, since an empty field would leave the cover blank.
function prop(kind: DocInfoKind, label: string, marks: N[]): N {
  const value = docInfoValue(kind);
  return value
    ? { type: 'docInfoField', attrs: { kind, text: value }, marks }
    : PLH(label, ...marks);
}

// A date picker holding today, as both formats keep one (a fixed date field DOCX
// keeps only as its text).
function dateControl(marks: N[]): N {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateFormat = defaultPicture();
  const dateLang = localeTag(locale());
  return {
    type: 'contentControl',
    // No placeholder beside the date: a file keeps one or the other, so it would not come back.
    attrs: { kind: 'date', date: iso, dateFormat, dateLang, text: formatControlDate(iso, dateFormat, dateLang) },
    marks,
  };
}

// A filled or outlined rectangle placed from the page's top left corner, behind the text.
function pageRect(g: CoverGeometry, x: number, y: number, w: number, h: number, look: N): N {
  return {
    type: 'textBox',
    attrs: {
      width: Math.round(w * PX_PER_CM), height: Math.round(h * PX_PER_CM), fixedHeight: true,
      wrap: 'through', inFront: false, wrapFromPage: true,
      wrapOffset: x - g.margins.left, wrapOffsetY: y,
      strokeColor: null, fillColor: null, ...look,
    },
    content: [P(null)],
  };
}

/** The cover's blocks, in the UI language, sized for the page. */
export function buildCover(design: CoverDesign, g: CoverGeometry = A4_GEOMETRY): N[] {
  const L = t().coverPage.fields;
  const bodyH = g.h - g.margins.top - g.margins.bottom;
  // Vertical space in pt, scaled so a design fits a short (landscape) page too.
  const v = (pt: number) => Math.round(pt * Math.min(1, bodyH / 25.7) * 10) / 10;
  const centre = (attrs: N = {}) => ({ textAlign: 'center', ...attrs });
  const sans = (size: number, color: string) => ({ fontFamily: SANS, fontSize: `${size}pt`, color });
  switch (design) {
    case 'classic': return [
      P(centre({ spaceBefore: v(150) }), withMark(prop('title', L.title, run({ fontSize: '30pt', color: NAVY }, true)))),
      P(centre({ indent: 5, indentRight: 5, borderBottom: `1.5pt solid ${NAVY}`, borderPadding: 4 })),
      P(centre({ spaceBefore: v(14) }), prop('subject', L.subtitle, run({ fontSize: '16pt', color: GREY }))),
      P(centre({ spaceBefore: v(220) }), prop('author', L.author, run({ fontSize: '13pt' }))),
      P(centre({ spaceBefore: v(4) }), PLH(L.organisation, ...run({ fontSize: '12pt', color: GREY }))),
      P(centre({ spaceBefore: v(4) }), dateControl(run({ fontSize: '12pt', color: GREY }))),
    ];
    case 'banner': return [
      P({ spaceBefore: v(70) }, pageRect(g, 0, 0, g.w, Math.min(11, g.h * 0.37), { fillColor: NAVY }),
        withMark(prop('title', L.title, run(sans(32, '#FFFFFF'), true)))),
      P({ spaceBefore: v(10) }, prop('subject', L.subtitle, run(sans(16, '#D9E2EC')))),
      P({ spaceBefore: v(150) }, PLH(L.summary, ...run({ color: GREY }))),
      P({ spaceBefore: v(170) }, prop('author', L.author, run(sans(12, NAVY), true))),
      P(null, PLH(L.organisation, ...run(sans(11, GREY))), T(' · ', ...run(sans(11, GREY))), dateControl(run(sans(11, GREY)))),
    ];
    case 'sidebar': {
      const bar = Math.min(6, g.w * 0.28);
      // On the 0.01 cm grid every stored indent uses (see clampIndent in indent.ts).
      const indent = Math.round(Math.max(0, bar + 1 - g.margins.left) * 100) / 100;
      return [
        P({ indent, spaceBefore: v(20) }, pageRect(g, 0, 0, bar, g.h, { fillColor: TEAL }),
          PLH(L.organisation, ...run(sans(11, TEAL), true))),
        P({ indent, spaceBefore: v(260) }, withMark(prop('title', L.title, run(sans(30, '#222222'), true)))),
        P({ indent, spaceBefore: v(8) }, prop('subject', L.subtitle, run(sans(15, TEAL)))),
        P({ indent, spaceBefore: v(170) }, prop('author', L.author, run(sans(12, '#222222')))),
        P({ indent }, dateControl(run(sans(11, GREY)))),
      ];
    }
    case 'minimal': {
      const rule = { borderLeft: `3pt solid ${ACCENT}`, borderPadding: 8 };
      return [
        P({ ...rule, spaceBefore: v(360) }, withMark(prop('title', L.title, run(sans(28, '#222222'), true)))),
        P(rule, prop('subject', L.subtitle, run(sans(14, GREY)))),
        P({ spaceBefore: v(150) }, prop('author', L.author, run(sans(11, '#222222'))), T('   ', ...run(sans(11, GREY))), dateControl(run(sans(11, GREY)))),
      ];
    }
    case 'framed': {
      const inset = Math.min(1.2, g.margins.left * 0.6, g.margins.top * 0.6);
      return [
        P(centre({ spaceBefore: v(30) }), pageRect(g, inset, inset, g.w - 2 * inset, g.h - 2 * inset, { strokeColor: NAVY, strokeWidthPt: 1.5 }),
          PLH(L.organisation, ...run({ fontSize: '12pt', color: GREY }))),
        P(centre({ spaceBefore: v(200) }), withMark(prop('title', L.title, run({ fontSize: '32pt', color: NAVY })))),
        P(centre({ spaceBefore: v(12) }), prop('subject', L.subtitle, run({ fontSize: '15pt', color: GREY }))),
        P(centre({ spaceBefore: v(210) }), prop('author', L.author, run({ fontSize: '13pt' }))),
        P(centre(), dateControl(run({ fontSize: '12pt', color: GREY }))),
      ];
    }
    case 'photo': {
      const w = g.w - g.margins.left - g.margins.right;
      const h = Math.min(11, bodyH * 0.42);
      const picture: N = {
        type: 'textBox',
        attrs: { width: Math.round(w * PX_PER_CM), height: Math.round(h * PX_PER_CM), fixedHeight: true, fillColor: '#E7EAEE', strokeColor: null, textVAlign: 'middle' },
        content: [P({ textAlign: 'center' }, PLH(L.picture, ...run(sans(12, GREY))))],
      };
      return [
        P(null, picture),
        P({ spaceBefore: v(36) }, withMark(prop('title', L.title, run(sans(30, NAVY), true)))),
        P({ spaceBefore: v(6), borderBottom: `1pt solid ${ACCENT}`, borderPadding: 6 }, prop('subject', L.subtitle, run(sans(15, GREY)))),
        P({ spaceBefore: v(14) }, PLH(L.summary, ...run({ color: GREY }))),
        P({ spaceBefore: v(120) }, prop('author', L.author, run(sans(11, NAVY), true)), T(' · ', ...run(sans(11, GREY))), dateControl(run(sans(11, GREY)))),
      ];
    }
  }
}

// The cover's bookmark rides its title, the one part every design has.
function withMark(node: N): N {
  return { ...node, marks: [...((node.marks as N[] | undefined) ?? []), mark] };
}
