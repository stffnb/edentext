// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { refusesEdit } from '../../collab/reading.svelte';
import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Selection, type Transaction } from '@tiptap/pm/state';
import { atomAttrTr, inlineMargin, parseWrapGap, wrapGapText, type WrapGap } from './image';
import { cmToPx } from '../../storage/pageMargins';
import { astToLatex, parseLatex } from '../../math/latex';
import { mathmlDocument, parseMathml, type FormulaSpacing } from '../../math/mathml';
import { fitWhenPlaced, lowerAccents } from '../../math/engineFit';
import { applyFormulaFonts, formulaFonts, type FormulaFonts } from '../../math/formulaFonts';

// Inline atom for a mathematical formula. It stores only the LaTeX source; the MathML
// the browser typesets, the ODF formula object and the DOCX OMML are all derived from
// it. See docs/architecture/formulas.md.

// Event the toolbar listens for to open the formula dialog on an existing formula
// (double-click); the extension can't reach Svelte state directly.
export const EDIT_FORMULA_EVENT = 'odf-edit-formula';

export interface FormulaAttrs {
  latex: string;
  /** Display formula: its own line, at its paragraph's alignment, as Word's m:oMathPara. */
  display: boolean;
  /** Fractions and limits at full size (true) or small (false); null: as `display`. An ODF
   *  formula object is drawn at full size wherever it stands. */
  displayStyle?: boolean | null;
  /** The alignment the text had where the display formula set its paragraph's (a file's w:jc
   *  under an m:jc): '' none of its own, null the paragraph's is the text's too. */
  textAlign?: string | null;
  /** 'lo': spaced as LibreOffice draws a formula object (an ODF one's), null: as TeX and Word. */
  spacing?: FormulaSpacing;
  /** The box a file stores for the formula, in cm, and how far the bottom of its margin
   *  box hangs below the baseline (null: centred on the character area). Gone once the
   *  source changes. */
  width?: number | null;
  height?: number | null;
  drop?: number | null;
  /** The frame's margins in cm, taken into the line around the box (image.ts wrapGap). */
  wrapDist?: WrapGap | null;
  /** The ODF formula object's own fonts for letters, numbers and text (null: the math font). */
  fonts?: FormulaFonts | null;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    formula: {
      insertFormula: (attrs: FormulaAttrs) => ReturnType;
      updateFormula: (pos: number, attrs: FormulaAttrs) => ReturnType;
    };
  }
}

// The <math> markup for a formula, built from our own AST — never from foreign XML,
// so setting it as innerHTML can't smuggle in scripted annotation-xml.
// `fonts`: the object's settings, whose base size and bracket scaling change the layout too.
export function formulaMathml(latex: string, display: boolean, displayStyle: boolean | null = null, spacing: FormulaSpacing = null, fonts: FormulaFonts | null = null): string {
  return mathmlDocument(parseLatex(latex), display, undefined, undefined, displayStyle, spacing, fonts && { base: fonts.size, scaleAll: fonts.scaleAll });
}

/** The formula alone in a block whose alignment is the formula's, not the text's. */
function placingFormula(block: PMNode): PMNode | null {
  const only = block.childCount === 1 ? block.child(0) : null;
  return only?.type.name === 'formula' && only.attrs.display && only.attrs.textAlign != null ? only : null;
}

/** Enter beside a display formula: the block without it is aligned as the text was before. */
export function textAlignAfterSplit(tr: Transaction, before: PMNode): void {
  const formula = placingFormula(before);
  if (!formula) return;
  const { $from } = tr.selection;
  const $empty = $from.parent.childCount ? Selection.findFrom(tr.doc.resolve($from.before()), -1, true)?.$from : $from;
  if (!$empty || $empty.parent.childCount || $empty.parent.attrs.textAlign !== before.attrs.textAlign) return;
  tr.setNodeAttribute($empty.before(), 'textAlign', formula.attrs.textAlign || null);
}

export const Formula = Node.create({
  name: 'formula',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  // Dragged to another place as a picture is; its view's own selectNode never sets that.
  draggable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        // null where absent, so a MathML rule's own attrs stand.
        parseHTML: (el) => el.getAttribute('data-formula'),
        renderHTML: (attrs) => ({ 'data-formula': attrs.latex }),
      },
      display: {
        default: false,
        parseHTML: (el) => (el.hasAttribute('data-display') ? el.getAttribute('data-display') === 'true' : null),
        renderHTML: (attrs) => ({ 'data-display': attrs.display ? 'true' : 'false' }),
      },
      displayStyle: {
        default: null,
        parseHTML: (el) => ({ true: true, false: false } as Record<string, boolean>)[el.getAttribute('data-display-style') ?? ''] ?? null,
        renderHTML: (attrs) => (attrs.displayStyle == null ? {} : { 'data-display-style': String(attrs.displayStyle) }),
      },
      textAlign: {
        default: null,
        parseHTML: (el) => { const v = el.getAttribute('data-text-align'); return v != null && /^(left|center|right|justify)?$/.test(v) ? v : null; },
        renderHTML: (attrs) => (attrs.textAlign == null ? {} : { 'data-text-align': String(attrs.textAlign) }),
      },
      spacing: {
        default: null,
        parseHTML: (el) => (el.getAttribute('data-spacing') === 'lo' ? 'lo' : null),
        renderHTML: (attrs) => (attrs.spacing === 'lo' ? { 'data-spacing': 'lo' } : {}),
      },
      ...Object.fromEntries((['width', 'height', 'drop'] as const).map((name) => [name, {
        default: null,
        parseHTML: (el: HTMLElement) => { const v = parseFloat(el.getAttribute(`data-box-${name}`) ?? ''); return Number.isFinite(v) ? v : null; },
        renderHTML: (attrs: Record<string, unknown>) => (attrs[name] == null ? {} : { [`data-box-${name}`]: String(attrs[name]) }),
      }])),
      wrapDist: {
        default: null,
        parseHTML: (el: HTMLElement) => parseWrapGap(el.getAttribute('data-wrap-dist')),
        renderHTML: (attrs: Record<string, unknown>) => (attrs.wrapDist == null ? {} : { 'data-wrap-dist': wrapGapText(attrs.wrapDist) }),
      },
      fonts: {
        default: null,
        parseHTML: (el: HTMLElement) => { try { return formulaFonts(JSON.parse(el.getAttribute('data-fonts') ?? 'null')); } catch { return null; } },
        renderHTML: (attrs: Record<string, unknown>) => { const f = formulaFonts(attrs.fonts); return f ? { 'data-fonts': JSON.stringify(f) } : {}; },
      },
    };
  },

  // MathML too (the HTML and EPUB exports', a web page's): its LaTeX annotation, else its markup.
  parseHTML() {
    return [{ tag: 'span[data-formula]' }, {
      tag: 'math',
      getAttrs: (el: HTMLElement) => {
        const m = parseMathml(el);
        return { latex: m.latex ?? astToLatex(m.ast), display: m.display, displayStyle: m.displayStyle, spacing: m.spacing };
      },
    }];
  },

  // The HTML face carries the source, so copy/paste between documents round-trips.
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'formula' }), String(node.attrs.latex ?? '')];
  },

  renderText({ node }) {
    return String(node.attrs.latex ?? '');
  },

  addCommands() {
    return {
      insertFormula: (attrs) => ({ commands, state, tr }) => {
        // A display formula opening an empty paragraph centers it, as both word processors do.
        const { $from, empty } = state.selection;
        const lone = attrs.display && empty && $from.parent.content.size === 0 && 'textAlign' in $from.parent.attrs;
        const textAlign = lone ? $from.parent.attrs.textAlign ?? '' : null;
        // Adopt the cursor's marks so the formula sits in the run's font, as the
        // date/time field does.
        const marks = (state.storedMarks ?? state.selection.$to.marks())
          .map((m) => ({ type: m.type.name, attrs: m.attrs }));
        return commands.insertContent({
          type: this.name,
          attrs: { ...attrs, textAlign },
          ...(marks.length ? { marks } : {}),
        }) && (!lone || !!tr.setNodeAttribute(tr.selection.$from.before(), 'textAlign', 'center'));
      },
      updateFormula: (pos, attrs) => ({ state, dispatch }) => {
        const node = state.doc.nodeAt(pos);
        if (!node || node.type.name !== this.name) return false;
        if (!dispatch) return true;
        // The stored box is the old source's: a changed formula is typeset at its own size.
        const box = attrs.latex === node.attrs.latex ? {} : { width: null, height: null, drop: null };
        const $pos = state.doc.resolve(pos);
        const lone = $pos.depth > 0 && $pos.parent.childCount === 1 && 'textAlign' in $pos.parent.attrs;
        // Its own line centres it; back in the text, the paragraph is aligned as it was.
        const centers = lone && attrs.display && !node.attrs.display;
        const back = lone && !attrs.display && placingFormula($pos.parent);
        const textAlign = centers ? $pos.parent.attrs.textAlign ?? '' : attrs.display ? node.attrs.textAlign : null;
        const tr = atomAttrTr(state, pos, { ...node.attrs, ...box, ...attrs, textAlign }, node.marks);
        if (centers) tr.setNodeAttribute($pos.before(), 'textAlign', 'center');
        else if (back) tr.setNodeAttribute($pos.before(), 'textAlign', node.attrs.textAlign || null);
        dispatch(tr);
        return true;
      },
    };
  },

  addNodeView() {
    return ({ node, getPos }) => new FormulaView(node as PMNode, getPos as () => number);
  },
});

/** A formula's face on its span: the typeset <math>, in the box a file stored for it
 *  (the node view's, and the static print page's). */
export function renderFormula(dom: HTMLElement, attrs: Record<string, unknown>): void {
  const style = (attrs.displayStyle ?? null) as boolean | null;
  // LibreOffice draws its object at the base size (12pt unless set), whatever the paragraph's.
  const own = formulaFonts(attrs.fonts);
  const fonts = attrs.spacing === 'lo' && !own?.size ? { ...own, size: 12 } : own;
  dom.innerHTML = formulaMathml(attrs.latex as string, !!attrs.display, style, attrs.spacing === 'lo' ? 'lo' : null, fonts);
  applyFormulaFonts(dom, fonts);
  lowerAccents(dom);
  // A stored box sets the line as the file's own layout did; the formula is centred in it.
  const { width, height, drop } = attrs as unknown as FormulaAttrs;
  const sized = !!width && !!height;
  dom.classList.toggle('formula-sized', sized);
  dom.classList.toggle('formula-mid', sized && drop == null);
  const margin = inlineMargin(attrs.wrapDist);
  if (!sized) dom.setAttribute('style', margin && `margin:${margin}`);
  // Centred on the character area the box only adds what it is taller than the line
  // (editor.css); with a drop its bottom hangs that far below the baseline.
  else dom.style.cssText = `width:${cmToPx(width!)}px;` + (drop == null ? `--fh:${cmToPx(height!)}px`
    : `height:${cmToPx(height!)}px;vertical-align:calc(${-cmToPx(drop)}px - var(--fx, 0px))`) + (margin && `;margin:${margin}`);
  fitWhenPlaced(dom, `${attrs.display ? 1 : 0}${style == null ? '' : +style}${sized ? `${width}x${height}` : ''}${fonts ? JSON.stringify(fonts) : ''}|${attrs.latex}`);
}

// Node view: the typeset <math>. Double-click reopens the dialog on this formula.
class FormulaView {
  dom: HTMLElement;
  private node: PMNode;

  constructor(node: PMNode, getPos: () => number) {
    this.node = node;
    this.dom = document.createElement('span');
    this.dom.className = 'formula';
    this.dom.setAttribute('data-formula', (node.attrs.latex as string) ?? '');
    if (node.attrs.display) this.dom.setAttribute('data-display', 'true');
    this.render();
    this.dom.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (refusesEdit()) return;
      window.dispatchEvent(new CustomEvent(EDIT_FORMULA_EVENT, {
        detail: { pos: getPos(), latex: this.node.attrs.latex, display: this.node.attrs.display, displayStyle: this.node.attrs.displayStyle, spacing: this.node.attrs.spacing, fonts: formulaFonts(this.node.attrs.fonts) },
      }));
    });
  }

  private render() {
    renderFormula(this.dom, this.node.attrs);
  }

  update(node: PMNode) {
    if (node.type.name !== 'formula') return false;
    if ((['latex', 'display', 'displayStyle', 'spacing', 'width', 'height', 'drop', 'wrapDist'] as const).some((k) => node.attrs[k] !== this.node.attrs[k])
      || JSON.stringify(node.attrs.fonts) !== JSON.stringify(this.node.attrs.fonts)) {
      this.node = node;
      this.dom.setAttribute('data-formula', (node.attrs.latex as string) ?? '');
      if (node.attrs.display) this.dom.setAttribute('data-display', 'true');
      else this.dom.removeAttribute('data-display');
      this.render();
    }
    this.node = node;
    return true;
  }

  selectNode() { this.dom.classList.add('selected'); }
  deselectNode() { this.dom.classList.remove('selected'); }
  stopEvent() { return false; }
  ignoreMutation() { return true; }
}
