// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { StyleSheet, TextProps } from '../styles/styleSheet';
import { normalizeDropCap } from '../editor/extensions/dropCap';
import { asEmbeddedObject, keptSmartArt, oleObjectFor } from '../utils/embeddedObject';
import { asChartData } from '../utils/chartData';
import { featuresBeyondDocx } from '../utils/fontFeatures';

// What a save format cannot carry of a document, so the app can say so once. Each
// feature is one rule: the formats that lose it and the run formatting or node that shows it.
export type FormatLoss = 'textEffects' | 'charts' | 'objects' | 'smartArt' | 'fontFeatures' | 'hiddenParagraphs' | 'boxDropCaps' | 'boxWrap' | 'pageVAlign';
// With VBA macros a DOCX document is a .docm.
const DOCX = ['docx', 'dotx', 'docm', 'dotm'], ODT = ['odt', 'ott'];
type Attrs = Record<string, unknown>;
type Section = { vAlign?: string | null };
type Json = { type?: string; attrs?: Attrs; marks?: { type: string; attrs?: Attrs }[]; content?: Json[] };

// A chart kept from one format (utils/embeddedObject.ts) goes to the other as its picture,
// unless its table is known (utils/chartData.ts): then the other format gets a chart built from it.
const keptChart = (format: 'docx' | 'odt') => (n: Json) => {
  const o = n.type === 'image' ? asEmbeddedObject(n.attrs?.object) : null;
  return o?.kind === 'chart' && o.format === format && !asChartData(n.attrs?.chart);
};
// An embedded object goes back into its own format only, behind an uncropped picture.
const lostObject = (format: 'docx' | 'odt') => (n: Json) => n.type === 'image' && asEmbeddedObject(n.attrs?.object)?.kind === 'ole' && !oleObjectFor(n.attrs, format);

// Word's drawing group holds pictures, charts and shapes, no embedded object.
const groupsObject = (n: Json) => n.type === 'frameGroup' && !!n.content?.some((c) => c.type === 'image' && !!oleObjectFor(c.attrs, 'docx'));

const hasDropCap = (n: Json): boolean => !!normalizeDropCap(n.attrs?.dropCap) || !!n.content?.some(hasDropCap);

// Pictures (charts too) and groups standing out of the line in a box's own text; its table cells keep
// them. A line of pictures alone goes out as one group (docx.ts boxPictureRow), where those in front or behind stay.
const hasWrap = (n: Json): boolean => {
  if (n.type === 'table' || n.type === 'textBox') return false;
  const row = (n.content?.length ?? 0) > 1 && n.content!.every((c) => c.type === 'image' && !oleObjectFor(c.attrs, 'docx'));
  return !!n.content?.some((c) => c.type === 'image' || c.type === 'frameGroup'
    ? !!c.attrs?.wrap && c.attrs.wrap !== 'inline' && !(row && c.attrs.wrap === 'through') : hasWrap(c));
};

// RTF puts no shape into a shape's text: every picture there goes into the line, in a table too.
const hasWrapRtf = (n: Json): boolean => !!n.content?.some((c) => ((c.type === 'image' || c.type === 'frameGroup') && !!c.attrs?.wrap && c.attrs.wrap !== 'inline') || (c.type !== 'textBox' && hasWrapRtf(c)));

const RULES: { key: FormatLoss; formats: string[]; text?: (a: Attrs | TextProps) => boolean; node?: (n: Json) => boolean; section?: (s: Section) => boolean }[] = [
  // ODF has a plain shadow at most (textEffects.ts effectsToOdf).
  { key: 'textEffects', formats: ODT, text: (a) => !!(a.textOutline || a.textShadow || a.textGlow || a.textFxRaw) },
  { key: 'charts', formats: ODT, node: keptChart('docx') },
  { key: 'charts', formats: DOCX, node: keptChart('odt') },
  { key: 'objects', formats: ODT, node: lostObject('odt') },
  { key: 'objects', formats: DOCX, node: (n) => lostObject('docx')(n) || groupsObject(n) },
  // A SmartArt kept from DOCX goes to ODF as the group of shapes it shows.
  { key: 'smartArt', formats: ODT, node: (n) => n.type === 'frameGroup' && !!keptSmartArt(n as never) },
  // w14 has ligatures, figures, stylistic sets and contextual alternates only.
  { key: 'fontFeatures', formats: DOCX, text: (a) => featuresBeyondDocx((a as Attrs).fontFeatures).length > 0 },
  // DOCX has no paragraph a condition hides (userFields.ts).
  { key: 'hiddenParagraphs', formats: DOCX, node: (n) => n.type === 'hiddenParagraph' },
  // Word's drop cap is a frame (w:framePr), which a text box cannot hold.
  { key: 'boxDropCaps', formats: DOCX, node: (n) => n.type === 'textBox' && hasDropCap(n) },
  // A box's text holds pictures in its lines only (docx.ts txbxImageXml).
  { key: 'boxWrap', formats: DOCX, node: (n) => n.type === 'textBox' && !!n.content?.some(hasWrap) },
  { key: 'boxWrap', formats: ['rtf'], node: (n) => n.type === 'textBox' && hasWrapRtf(n) },
  // ODF aligns text vertically in cells and frames, not on the page.
  { key: 'pageVAlign', formats: ODT, section: (s) => !!s.vAlign && s.vAlign !== 'top' },
];

/** The features of `doc`, its header and footer `zones`, its styles and its `sections` that a file of
 *  `format` drops, in rule order. */
export function formatLosses(doc: Json, format: string, sheet?: StyleSheet, zones: (Json | null | undefined)[] = [], sections: Section[] = []): FormatLoss[] {
  const rules = RULES.filter((r) => r.formats.includes(format));
  const keys = [...new Set(rules.map((r) => r.key))];
  const found = new Set<FormatLoss>();
  const styles = sheet ? [...Object.values(sheet.paragraph), ...Object.values(sheet.character)] : [];
  for (const r of rules) if (r.text && styles.some((s) => r.text!(s.text))) found.add(r.key);
  for (const r of rules) if (r.section && sections.some(r.section)) found.add(r.key);
  const walk = (n: Json) => {
    for (const r of rules) if (r.node?.(n)) found.add(r.key);
    for (const m of n.marks ?? []) for (const r of rules) if (m.type === 'textStyle' && m.attrs && r.text?.(m.attrs)) found.add(r.key);
    if (found.size < keys.length) n.content?.forEach(walk);
  };
  for (const part of [doc, ...zones]) if (part) walk(part);
  return keys.filter((k) => found.has(k));
}
