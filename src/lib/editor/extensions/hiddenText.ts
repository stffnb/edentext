// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { resolveStyle, type StyleSheet } from '../../styles/styleSheet';
import { styleSheet } from '../../styles/sheet.svelte';
import { blockStyleName } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { setShown, shownRun } from '../shownFormat';

// Hidden text (DOCX w:vanish, ODF text:display="none"): a `hidden` attr on the TextStyle
// mark, false where a run shows what its style hides. editor.css takes it out of the
// page unless the formatting marks are shown, where it is drawn with a dotted underline.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    hiddenText: {
      setHiddenText: (on: boolean) => ReturnType;
      toggleHiddenText: () => ReturnType;
    };
  }
}

/** Whether a run's own formatting hides it. */
export const isHiddenRun = (marks: readonly Mark[]): boolean =>
  marks.some((m) => m.type.name === 'textStyle' && m.attrs.hidden === true);

// A mark or block of the editor or of its JSON, as both walks read them.
type Typed = { type: string | { name: string }; attrs?: Record<string, unknown> | null };
const typeName = (n: Typed) => (typeof n.type === 'string' ? n.type : n.type.name);

function styleHides(sheet: StyleSheet, name: unknown, family: 'paragraph' | 'character'): boolean | undefined {
  if (typeof name !== 'string' || !name || (family === 'character' && !sheet.character?.[name])) return undefined;
  const v = resolveStyle(sheet, name, family).text.hidden;
  return typeof v === 'boolean' ? v : undefined;
}

/** Whether a textblock's paragraph style hides its text. */
export function paraHides(block: Typed, sheet: StyleSheet = styleSheet()): boolean {
  return styleHides(sheet, blockStyleName({ type: { name: typeName(block) }, attrs: block.attrs ?? {} }), 'paragraph') === true;
}

/** Whether a run is hidden: its own attr, else its character style, else its paragraph's. */
export function runHidden(marks: readonly Typed[] | undefined, para: boolean, sheet: StyleSheet = styleSheet()): boolean {
  let charStyle: unknown = null;
  for (const m of marks ?? []) {
    const name = typeName(m);
    if (name === 'textStyle' && typeof m.attrs?.hidden === 'boolean') return m.attrs.hidden;
    if (name === 'charStyle') charStyle = m.attrs?.name;
  }
  return styleHides(sheet, charStyle, 'character') ?? para;
}

/** The styles that hide or show, as a key: what hidden text depends on besides the runs. */
export function hidingStyles(sheet: StyleSheet = styleSheet()): string {
  const out: string[] = [];
  for (const family of ['paragraph', 'character'] as const) {
    for (const name of Object.keys(sheet[family] ?? {})) {
      const v = styleHides(sheet, name, family);
      if (v != null) out.push(`${family[0]}${v ? '+' : '-'}${name}`);
    }
  }
  return out.join('|');
}

/** A textblock all of whose content is hidden, or an empty one with a hidden mark (its
 *  own, else its paragraph style's): it takes no line on the page either. */
export function isHiddenBlock(node: PMNode, sheet: StyleSheet = styleSheet()): boolean {
  if (!node.isTextblock) return false;
  const para = paraHides(node, sheet);
  if (!node.childCount) return typeof node.attrs.hiddenMark === 'boolean' ? node.attrs.hiddenMark : para;
  let all = true;
  node.forEach((child) => { all &&= runHidden(child.marks, para, sheet); });
  return all;
}

/** Meta of the transaction marking that hidden text was shown or hidden: find looks again. */
export const HIDDEN_SHOWN = 'hiddenTextShown';

/** Whether the page in which `dom` sits shows hidden text (the formatting marks are on). */
export function hiddenTextShown(dom?: Element | null): boolean {
  if (typeof document === 'undefined') return false;
  const paper = dom ? dom.closest('.paper') : document.querySelector('.paper');
  return !!paper?.classList.contains('show-formatting-marks');
}

const key = new PluginKey<DecorationSet>('hiddenText');

/** A list item all of whose paragraphs hide: it takes no line and shows no label. */
export function isHiddenItem(item: PMNode): boolean {
  let any = false, all = true;
  item.descendants((node) => {
    if (!all || !node.isTextblock) return all;
    any = true;
    all = isHiddenBlock(node);
    return false;
  });
  return any && all;
}

// A collapsed textblock, else each run a style hides (its own attr draws itself), or
// that its own `false` shows inside a hiding style (editor.css; styleSheet.ts hides the
// style's elements only where nothing in them shows).
function textblockDecos(node: PMNode, at: number, out: BlockDeco[]): void {
  if (isHiddenBlock(node)) {
    out.push({ from: at, to: at + node.nodeSize, attrs: { class: 'pm-hidden-block' } });
    return;
  }
  const para = paraHides(node);
  node.forEach((child, offset) => {
    if (child.marks.some((m) => m.type.name === 'textStyle' && m.attrs.hidden != null)) return;
    if (runHidden(child.marks, para)) out.push({ from: at + 1 + offset, to: at + 1 + offset + child.nodeSize, attrs: { class: 'pm-hidden' }, inline: true });
  });
}

function hiddenBlocks(block: PMNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  if (block.isTextblock) textblockDecos(block, 0, out);
  block.descendants((node, pos) => {
    if (node.type.name === 'listItem' && isHiddenItem(node)) out.push({ from: pos + 1, to: pos + 1 + node.nodeSize, attrs: { class: 'pm-hidden-item' } });
    if (node.isTextblock) textblockDecos(node, pos + 1, out);
    // Into a textblock too: a text box stands inline in its anchor's paragraph.
    return true;
  });
  return out;
}

export const HiddenText = Extension.create({
  name: 'hiddenText',

  addGlobalAttributes() {
    return [{
      // The paragraph mark's own hidden flag (DOCX w:pPr/w:rPr/w:vanish, w:specVanish).
      types: ['paragraph', 'heading'],
      attributes: {
        hiddenMark: {
          default: null,
          keepOnSplit: false,
          parseHTML: (el) => {
            const v = el.getAttribute('data-hidden-mark');
            return v === 'true' ? true : v === 'false' ? false : null;
          },
          renderHTML: (attrs) => (typeof attrs.hiddenMark === 'boolean' ? { 'data-hidden-mark': String(attrs.hiddenMark) } : {}),
        },
      },
    }, {
      types: ['textStyle'],
      attributes: {
        hidden: {
          default: null,
          parseHTML: (el) => {
            const v = el.getAttribute('data-hidden');
            if (v === 'true' || (el as HTMLElement).style.display === 'none') return true;
            return v === 'false' ? false : null;
          },
          // The inert style is what TextStyle's parse rule asks of a span, so a copy keeps it.
          renderHTML: (attrs) => (typeof attrs.hidden === 'boolean'
            ? { 'data-hidden': String(attrs.hidden), style: `--hidden: ${attrs.hidden ? 1 : 0}` } : {}),
        },
      },
    }];
  },

  addCommands() {
    return {
      // As the text shows it: showing what a style hides writes the run's hidden false.
      setHiddenText: (on) => ({ chain }) => chain().command(setShown({ hidden: on })).run(),
      toggleHiddenText: () => ({ state, commands }) => commands.setHiddenText(shownRun(state, 'hidden') !== true),
    };
  },

  addProseMirrorPlugins() {
    // Cached per block node, and afresh whenever the styles that hide change.
    let cache = new WeakMap<PMNode, BlockDeco[]>(), styles = hidingStyles();
    const build = (doc: PMNode) => {
      const decos = blockDecorations(doc, cache, hiddenBlocks);
      return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
    };
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, old) => {
          if (tr.getMeta(SHEET_CHANGED) && hidingStyles() !== styles) {
            styles = hidingStyles();
            cache = new WeakMap();
            return build(tr.doc);
          }
          return tr.docChanged ? build(tr.doc) : old;
        },
      },
      props: {
        decorations: (state) => key.getState(state),
        // Typed next to hidden text that is not shown, a letter would inherit the run's
        // formatting and vanish as it is typed: it goes in without the hidden attr.
        handleTextInput(view: EditorView, from: number, to: number, text: string) {
          const { state } = view;
          const marks = state.storedMarks ?? state.doc.resolve(from).marks();
          if (!isHiddenRun(marks) || hiddenTextShown(view.dom)) return false;
          const kept = marks.flatMap((m) => {
            if (m.type.name !== 'textStyle') return [m];
            const attrs = { ...m.attrs, hidden: null };
            return Object.values(attrs).some((v) => v != null) ? [m.type.create(attrs)] : [];
          });
          view.dispatch(state.tr.replaceWith(from, to, state.schema.text(text, kept)).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
