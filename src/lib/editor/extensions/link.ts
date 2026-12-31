// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { refusesEdit } from '../../collab/reading.svelte';
import { getMarkRange } from '@tiptap/core';
import LinkBase from '@tiptap/extension-link';
import type { Mark, Node as PmNode } from '@tiptap/pm/model';
import { EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { AddMarkStep, RemoveMarkStep, ReplaceStep, type Step } from '@tiptap/pm/transform';
import { changedRanges } from './spellCheck';
import { insertedRanges } from './trackChanges';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { shortcutKeymap } from '../shortcutKeymap';
import { isLinkStyle } from '../../styles/productStyles';
import { autoCorrect } from '../../storage/autoCorrect.svelte';
import { isUndoRedo } from '../undo';
import { isInTable } from './tableSelection';
import { besideStruck } from '../pasteRules';

// Event the toolbar listens for to open the link dialog (Ctrl/Cmd+K). The extension
// can't reach Svelte state directly, so it dispatches this on window instead.
export const OPEN_LINK_DIALOG_EVENT = 'odf-open-link-dialog';

// A link stands outside the review, so rejecting would leave it on what typing made of
// the text before it: while recording, only what is all new text links by itself.
function tracedLinks(tr: Transaction, trs: readonly Transaction[], state: EditorState): Transaction {
  const fresh = insertedRanges(trs);
  const isNew = (from: number, to: number) => {
    let all = true;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isInline) return true;
      const start = Math.max(pos, from), end = Math.min(pos + node.nodeSize, to);
      all &&= node.marks.some((m) => m.type.name === 'insertion') || fresh.some(([a, b]) => a <= start && end <= b);
      return false;
    });
    return all;
  };
  const out = state.tr;
  for (const step of tr.steps) if (!(step instanceof AddMarkStep && !isNew(step.from, step.to))) out.step(step);
  return out;
}

type Append = (trs: readonly Transaction[], was: EditorState, now: EditorState) => Transaction | null | undefined;

// What sentences put around an address: opening marks before it, closing ones after.
const OPENING = /^[\p{Ps}\p{Pi}\p{Pf}"']+/u;
const CLOSING = /[\p{Pe}\p{Pi}\p{Pf}"'.,;:!?…、。，．！？：；]$/u;

/** The address in a word, its punctuation left out; a bracket the address opened stays in it. */
function addressIn(word: string): { start: number; end: number } {
  const start = OPENING.exec(word)?.[0].length ?? 0;
  let end = word.length;
  const count = (c: string) => word.slice(start, end).split(c).length;
  for (; end > start && CLOSING.test(word.slice(start, end)); end--) {
    const pair = { ')': '(', ']': '[' }[word[end - 1]];
    if (pair && count(pair) >= count(word[end - 1])) break;
  }
  return { start, end };
}

// The end of the last frame before `offset`: its text is not the paragraph's.
function framesEnd(parent: PmNode, offset: number): number {
  let end = 0;
  parent.forEach((n, from) => { if (n.isInline && !n.isLeaf && from + n.nodeSize <= offset) end = from + n.nodeSize; });
  return end;
}

// Whether what changed lies in a frame or a paragraph holding one. The library reads both
// texts as one word there; `addressBefore` reads them apart.
const besideFrame = (trs: readonly Transaction[], { doc }: EditorState): boolean => trs.flatMap(changedRanges).some(({ from, to }) => {
  const size = doc.content.size, blocks = [doc.resolve(Math.min(from, size)), doc.resolve(Math.min(to, size))];
  return blocks.some(($p) => {
    for (let d = $p.depth; d > 0; d--) if ($p.node(d).isInline || ($p.node(d).isTextblock && framesEnd($p.node(d), Infinity))) return true;
    return false;
  });
});

// The address the word ending at `at` holds, as typing a space after it alone would link it.
function addressBefore(state: EditorState, at: number, append: Append): { from: number; to: number; mark: Mark } | null {
  const $at = state.doc.resolve(at), { schema } = state;
  if (!$at.parent.isTextblock) return null;
  const word = /\S*$/.exec($at.parent.textBetween(framesEnd($at.parent, $at.parentOffset), $at.parentOffset, undefined, ' '))![0];
  if (!/[.:@]/.test(word)) return null;
  const { start, end } = addressIn(word), from = at - word.length + start, to = at - word.length + end;
  const { link, code } = schema.marks;
  if (from >= to || state.doc.rangeHasMark(from, to, link) || (code && state.doc.rangeHasMark(from, to, code))) return null;
  const alone = EditorState.create({ doc: schema.node('doc', null, schema.node('paragraph', null, schema.text(word.slice(start, end)))) });
  const tr = alone.tr.insertText(' ', 1 + to - from);
  const step = append([tr], alone, alone.apply(tr))?.steps.find((s) => s instanceof AddMarkStep);
  return step && step.from === 1 && step.to === 1 + to - from ? { from, to, mark: step.mark } : null;
}

/** Where a space, a tab or Enter was just typed after a word. */
function wordEnds(trs: readonly Transaction[], state: EditorState): number[] {
  return trs.flatMap(changedRanges).flatMap(({ from, to }) => {
    const $from = state.doc.resolve(from);
    if (!$from.parent.isTextblock) return [];
    if (to > $from.end()) return [$from.end()];
    const typed = state.doc.textBetween(from, to, undefined, ' ');
    return /\s$/.test(typed) ? [to - (/\s+$/.exec(typed)![0].length)] : [];
  });
}

// Where the last typing ended, for a Tab that leaves the cell: a word merely passed, or one
// whose link was undone, is not linked.
const typedKey = new PluginKey<number | null>('linkTyped');
const isRemote = (tr: Transaction) => !!tr.getMeta(ySyncPluginKey);

// The linked runs of the selection, or of the link at the caret, that look like a link by
// their character style. Struck text keeps its link while recording, so its look too.
function styledLinks({ doc, selection, schema }: EditorState): { from: number; to: number; mark: Mark }[] {
  const { link } = schema.marks, out: { from: number; to: number; mark: Mark }[] = [];
  const at = selection.empty ? getMarkRange(selection.$from, link) : undefined;
  for (const [from, to] of at ? [[at.from, at.to]] : selection.ranges.map((r) => [r.$from.pos, r.$to.pos])) {
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isInline || !link.isInSet(node.marks)) return true;
      const mark = node.marks.find((m) => m.type.name === 'charStyle' && isLinkStyle(m.attrs.name));
      if (mark && !(recordChanges() && node.marks.some((m) => m.type.name === 'deletion'))) {
        out.push({ from: Math.max(pos, from), to: Math.min(pos + node.nodeSize, to), mark });
      }
      return true;
    });
  }
  return out;
}

// Whether a step can end the word before it: by white space, by a new block, or by deleting
// what followed. Text put within a line that ends in a letter cannot, nor can a mark.
function endsWord(step: Step): boolean {
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return false;
  if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return true;
  const last = step.slice.content.lastChild;
  return !last?.isText || /[\0-\x20\u180e\s]$/.test(last.text!) || step.slice.content.content.some((n) => !n.isInline);
}

// Hyperlink mark. Round-trips to ODF <text:a xlink:href> (odf-kit's native run path
// and export/odt.ts applyRuns; import/odt.ts convertInline). openOnClick is off so a
// click just places the cursor — Ctrl/Cmd+click opens the URL (Editor.svelte).
export const Link = LinkBase.configure({
  openOnClick: false,
  autolink: true,
  // LibreOffice's AutoCorrect ▸ URL recognition, switchable in its dialog.
  shouldAutoLink: () => autoCorrect().urls,
  linkOnPaste: true,
  defaultProtocol: 'https',
  // A stored target that is no text is none; its check would throw while drawing.
  isAllowedUri: (url, ctx) => (typeof (url as unknown) === 'string' || url == null) && ctx.defaultValidate(url),
  HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
}).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      // A link a file gives no look of its own (Word writes the blue as a character
      // style, so a run without one is drawn like the text around it). ODF has no such
      // link: LibreOffice paints every text:a, styled or not (probed), so an attribute of ours says it.
      plain: {
        default: false,
        parseHTML: (el: HTMLElement) => el.hasAttribute('data-plain'),
        renderHTML: (attrs: Record<string, unknown>) => (attrs.plain ? { 'data-plain': '' } : {}),
      },
      // The frame a file opens the target in and DOCX's place in it: kept, not acted on.
      ...Object.fromEntries((['frame', 'location'] as const).map((name) => [name, {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute(`data-link-${name}`),
        renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [`data-link-${name}`]: String(attrs[name]) } : {}),
      }])),
    };
  },
  // A link's look in a file is a character style beside it, which goes with the link; it
  // goes second, so that a recorded change strikes the text with both.
  addCommands() {
    const base = this.parent?.() ?? {};
    return {
      ...base,
      unsetLink: () => (props) => {
        const styled = styledLinks(props.state);
        if (!base.unsetLink?.()(props)) return false;
        if (props.dispatch) for (const { from, to, mark } of styled) props.tr.removeMark(from, to, mark);
        return true;
      },
    };
  },
  addPasteRules() {
    return besideStruck(this.parent?.());
  },
  // Autolinking reads only typed or pasted text that ends a word, and its changed-range walk is
  // quadratic in steps: a format change or undoing Replace All in a long document took long in it.
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
    let leaveCell: (view: { state: EditorState; dispatch: (tr: Transaction) => void }) => void = () => {};
    for (const p of plugins) {
      const append = p.spec.appendTransaction;
      if (!append || !(p as unknown as { key: string }).key.startsWith('autolink')) continue;
      p.spec.appendTransaction = (trs, oldState, newState) => {
        if (!trs.some((tr) => tr.steps.some((s) => s instanceof ReplaceStep))) return undefined;
        let tr = besideFrame(trs, newState) || !trs.some((t) => t.steps.some(endsWord)) ? undefined : append(trs, oldState, newState);
        if (autoCorrect().urls && !trs.some((t) => t.getMeta('preventAutolink') || isUndoRedo(t) || isRemote(t))) {
          for (const at of wordEnds(trs, newState)) {
            const found = addressBefore(tr ? newState.apply(tr) : newState, at, append);
            if (found) tr = (tr ?? newState.tr).addMark(found.from, found.to, found.mark);
          }
        }
        return tr && recordChanges() ? tracedLinks(tr, trs, newState) : tr;
      };
      leaveCell = ({ state, dispatch }) => {
        const at = typedKey.getState(state);
        if (!autoCorrect().urls || at == null || !state.selection.empty || state.selection.head !== at || !isInTable(state)) return;
        const found = addressBefore(state, at, append);
        if (!found) return;
        const tr = state.tr.addMark(found.from, found.to, found.mark);
        dispatch(recordChanges() ? tracedLinks(tr, [], state) : tr);
      };
    }
    const typed = new Plugin<number | null>({
      key: typedKey,
      state: {
        init: () => null,
        apply(tr, at) {
          if (isUndoRedo(tr)) return null;
          if (tr.docChanged && !isRemote(tr)) return tr.selection.empty ? tr.selection.head : null;
          const mapped = at === null ? null : tr.mapping.map(at);
          return mapped === tr.selection.head ? mapped : null;
        },
      },
      props: {
        handleKeyDown(view, e) {
          if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) leaveCell(view);
          return false;
        },
      },
    });
    const open = () => {
      if (!refusesEdit()) window.dispatchEvent(new CustomEvent(OPEN_LINK_DIALOG_EVENT));
      return true;
    };
    return [shortcutKeymap(this.editor, { link: open }), typed, ...plugins];
  },
});
