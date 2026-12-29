// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { refusesEdit } from '../../collab/reading.svelte';
import { getMarkRange } from '@tiptap/core';
import LinkBase from '@tiptap/extension-link';
import type { Mark } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { AddMarkStep, ReplaceStep } from '@tiptap/pm/transform';
import { changedRanges } from './spellCheck';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { shortcutKeymap } from '../shortcutKeymap';
import { isLinkStyle } from '../../styles/productStyles';
import { autoCorrect } from '../../storage/autoCorrect.svelte';

// Event the toolbar listens for to open the link dialog (Ctrl/Cmd+K). The extension
// can't reach Svelte state directly, so it dispatches this on window instead.
export const OPEN_LINK_DIALOG_EVENT = 'odf-open-link-dialog';

// A link stands outside the review, so rejecting would leave it on what typing made of
// the text before it: while recording, only what is all new text links by itself.
function tracedLinks(tr: Transaction, trs: readonly Transaction[], state: EditorState): Transaction {
  const fresh = trs.flatMap(changedRanges);
  const isNew = (from: number, to: number) => {
    let all = true;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isInline) return true;
      const start = Math.max(pos, from), end = Math.min(pos + node.nodeSize, to);
      all &&= node.marks.some((m) => m.type.name === 'insertion') || fresh.some((r) => r.from <= start && end <= r.to);
      return false;
    });
    return all;
  };
  const out = state.tr;
  for (const step of tr.steps) if (!(step instanceof AddMarkStep && !isNew(step.from, step.to))) out.step(step);
  return out;
}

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
  HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
}).extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      // A link a file gives no look of its own (Word writes the blue as a character
      // style, so a run without one is drawn like the text around it). ODF has no such
      // link: LibreOffice paints every text:a, styled or not — probed.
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
  // Autolinking reads only typed or pasted text, and its changed-range walk is quadratic
  // in steps: a format or language change across a long document took seconds in it.
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? [];
    for (const p of plugins) {
      const append = p.spec.appendTransaction;
      if (!append || !(p as unknown as { key: string }).key.startsWith('autolink')) continue;
      p.spec.appendTransaction = (trs, oldState, newState) => {
        if (!trs.some((tr) => tr.steps.some((s) => s instanceof ReplaceStep))) return undefined;
        const tr = append(trs, oldState, newState);
        return tr && recordChanges() ? tracedLinks(tr, trs, newState) : tr;
      };
    }
    const open = () => {
      if (!refusesEdit()) window.dispatchEvent(new CustomEvent(OPEN_LINK_DIALOG_EVENT));
      return true;
    };
    return [shortcutKeymap(this.editor, { link: open }), ...plugins];
  },
});
