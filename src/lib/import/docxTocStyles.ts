// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The "toc 1"… styles our DOCX export makes up for a contents without level styles. They
// carry a mark of what they say, so they are told from a document's own on reopening.
import { W, wVal } from './docxStyles';
import { fc } from './docxTableAreas';

/** One made-up level style: its page number's stop and its indent, as the file writes them. */
export type TocLevelStyle = { level: number; pos: string; leader: string; left: string };

/** The w:rsid of the made-up styles: what they say, and which other toc levels the document
 *  defines. A word processor keeps it until a style is changed, and changes it then. */
export function tocStylesMark(made: TocLevelStyle[], others: number[]): string {
  const levels = [...made].sort((a, b) => a.level - b.level).map((s) => [s.level, s.pos, s.leader, s.left].join(':'));
  let hash = 0x811c9dc5;
  for (const c of `${levels.join(' ')}|${[...others].sort().join(' ')}`) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return `00${(hash & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
}

const attr = (el: Element | null, name: string): string => el?.getAttributeNS(W, name) ?? '';
const childNames = (el: Element | null): string[] => Array.from(el?.children ?? [], (c) => c.localName);

// A style element as one the export makes up, or null where it says anything more. LibreOffice
// saves one unchanged with w:start, an empty w:rPr and a cleared default stop.
function madeUp(el: Element, level: number, defaultId: string | null): TocLevelStyle | null {
  const ppr = fc(el, 'pPr'), tabs = Array.from(fc(ppr, 'tabs')?.children ?? []).filter((t) => wVal(t) !== 'clear'), tab = tabs[0] ?? null, ind = fc(ppr, 'ind');
  const onDefault = (name: string) => { const ref = fc(el, name); return !!ref && wVal(ref) === defaultId; };
  if (!onDefault('basedOn') || !onDefault('next')
    || childNames(el).some((n) => !['name', 'basedOn', 'next', 'uiPriority', 'unhideWhenUsed', 'rsid', 'pPr', 'rPr'].includes(n))
    || childNames(fc(el, 'rPr')).length
    || childNames(ppr).some((n) => n !== 'tabs' && n !== 'ind') || tabs.length > 1
    || (tab && wVal(tab) !== 'right')
    || Array.from(ind?.attributes ?? []).some((a) => !['left', 'start'].includes(a.localName))) return null;
  const leader = attr(tab, 'leader');
  return { level, pos: attr(tab, 'pos'), leader: leader === 'none' ? '' : leader, left: attr(ind, 'left') || attr(ind, 'start') };
}

/** Takes the unchanged made-up styles out of a file: their rows say themselves what the
 *  style said, which is how a contents without level styles reads. */
export function dropMadeUpTocStyles(stylesDoc: Document, docDoc: Document): void {
  const all = Array.from(stylesDoc.getElementsByTagNameNS(W, 'style')).filter((s) => attr(s, 'type') === 'paragraph');
  const isDefault = (s: Element) => /^(1|true|on)$/.test(attr(s, 'default'));
  const defaultId = all.filter(isDefault).map((s) => attr(s, 'styleId'))[0] ?? null;
  const tocs = all.flatMap((el) => {
    const level = Number(/^toc ([1-9])$/i.exec(attr(fc(el, 'name'), 'val'))?.[1]);
    return level ? [{ el, level, mark: attr(fc(el, 'rsid'), 'val').toUpperCase(), said: madeUp(el, level, defaultId) }] : [];
  });
  const made = [...new Set(tocs.map((t) => t.mark))].filter(Boolean).map((mark) => tocs.filter((t) => t.mark === mark))
    .find((set) => set.every((t) => t.said)
      && tocStylesMark(set.map((t) => t.said!), tocs.filter((t) => !set.includes(t)).map((t) => t.level)) === set[0].mark);
  if (!made) return;
  const byId = new Map(made.map((t) => [attr(t.el, 'styleId'), t]));
  // A style built on one of them needs it.
  if (all.some((s) => !byId.has(attr(s, 'styleId')) && ['basedOn', 'next'].some((n) => byId.has(attr(fc(s, n), 'val'))))) return;
  for (const { el } of made) el.remove();
  for (const p of Array.from(docDoc.getElementsByTagNameNS(W, 'p'))) {
    const ppr = fc(p, 'pPr'), ref = fc(ppr, 'pStyle'), style = byId.get(attr(ref, 'val'));
    if (!ppr || !ref || !style) continue;
    ref.remove();
    const { pos, left } = style.said!, own = fc(style.el, 'pPr');
    const tabs = fc(ppr, 'tabs'), ind = fc(ppr, 'ind');
    if (pos && !tabs) ppr.append(docDoc.importNode(fc(own, 'tabs')!, true));
    else if (pos && !Array.from(tabs!.children).some((t) => /^(right|end|clear)$/.test(wVal(t) ?? ''))) {
      tabs!.append(...Array.from(fc(own, 'tabs')!.children, (t) => docDoc.importNode(t, true)));
    }
    if (left && !ind) ppr.append(docDoc.importNode(fc(own, 'ind')!, true));
    else if (left && !['left', 'start'].some((n) => ind!.hasAttributeNS(W, n))) ind!.setAttributeNS(W, 'w:left', left);
  }
}
