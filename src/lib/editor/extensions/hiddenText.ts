import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';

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

/** A textblock all of whose content is hidden, or an empty one with a hidden mark: it
 *  takes no line on the page either. */
export function isHiddenBlock(node: PMNode): boolean {
  if (!node.isTextblock) return false;
  if (!node.childCount) return node.attrs.hiddenMark === true;
  let all = true;
  node.forEach((child) => { all &&= isHiddenRun(child.marks); });
  return all;
}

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

function hiddenBlocks(block: PMNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  if (block.isTextblock) {
    if (isHiddenBlock(block)) out.push({ from: 0, to: block.nodeSize, attrs: { class: 'pm-hidden-block' } });
    return out;
  }
  block.descendants((node, pos) => {
    if (node.type.name === 'listItem' && isHiddenItem(node)) out.push({ from: pos + 1, to: pos + 1 + node.nodeSize, attrs: { class: 'pm-hidden-item' } });
    if (!node.isTextblock) return true;
    if (isHiddenBlock(node)) out.push({ from: pos + 1, to: pos + 1 + node.nodeSize, attrs: { class: 'pm-hidden-block' } });
    return false;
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
      setHiddenText: (on) => ({ chain }) =>
        chain().setMark('textStyle', { hidden: on || null }).removeEmptyTextStyle().run(),
      toggleHiddenText: () => ({ editor, commands }) =>
        commands.setHiddenText(editor.getAttributes('textStyle').hidden !== true),
    };
  },

  addProseMirrorPlugins() {
    const cache = new WeakMap<PMNode, BlockDeco[]>();
    const build = (doc: PMNode) => {
      const decos = blockDecorations(doc, cache, hiddenBlocks);
      return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
    };
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old),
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
