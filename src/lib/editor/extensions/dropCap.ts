// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import { blockDecorations, type BlockDeco } from '../blockDecorations';

// A drop cap (initial): the block's first letters, or its first word (`length` 0), sunk
// over `lines` lines with `distance` cm to the text beside them, optionally in a character
// style. ODF style:drop-cap, DOCX a w:framePr w:dropCap paragraph of its own.
export type DropCap = { lines: number; length: number; distance: number; style: string | null };

export const DROP_CAP_DEFAULT: DropCap = { lines: 3, length: 1, distance: 0, style: null };
export const MAX_DROP_LINES = 10;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dropCap: {
      setDropCap: (value: Partial<DropCap> | null) => ReturnType;
    };
  }
}

// The stored value, clamped; null for no drop cap.
export function normalizeDropCap(v: unknown): DropCap | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const lines = Math.round(Number(o.lines));
  if (!(lines >= 2)) return null;
  const length = Math.max(0, Math.min(99, Math.round(Number(o.length) || 0)));
  const distance = Math.max(0, Math.min(10, Number(o.distance) || 0));
  const style = typeof o.style === 'string' && o.style ? o.style : null;
  return { lines: Math.min(MAX_DROP_LINES, lines), length, distance: Math.round(distance * 1000) / 1000, style };
}

// The letters of `text` as a reader counts them: an emoji with its skin tone, a letter
// with its accent are one (a cap cutting one in two draws both halves broken).
export function letters(text: string): string[] {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (g) => g.segment);
}

// How many characters of `text` the cap takes: its length, or the first word.
export function dropCapChars(text: string, cap: DropCap): number {
  // `length` counts letters, the result UTF-16 units: an astral letter is two of them.
  if (cap.length > 0) return letters(text).slice(0, cap.length).join('').length;
  const m = /^\s*\S+/u.exec(text);
  return m ? m[0].length : 0;
}

/** The letters' size and place as both word processors' files state it, in pt: `line` is one line
 *  of a block set at `pt` with that line height. */
export function dropCapSize(cap: DropCap, pt: number, lineHeight: unknown): { capPt: number; position: number; line: number } {
  const exact = typeof lineHeight === 'string' && /pt$/.test(lineHeight) ? parseFloat(lineHeight) : NaN;
  const factor = Number(lineHeight);
  // The letters' cap height reaches from the first line's cap top to the last line's baseline.
  const line = Number.isFinite(exact) ? exact : pt * 1.15 * (Number.isFinite(factor) && factor > 0 ? factor : 1);
  const capPt = Math.round(((cap.lines - 1) * line + 0.66 * pt) / 0.66 * 2) / 2;
  // In a line of exact height the baseline sits a descent above its foot; the text's
  // last line has its own about 0.8 of a line down.
  return { capPt, position: Math.round((0.2 * line - 0.216 * capPt) * 2) / 2, line };
}

// The text the cap stands over, from the block's leading text nodes.
function leadingText(block: PMNode): string {
  let text = '';
  for (let i = 0; i < block.childCount; i++) {
    const c = block.child(i);
    if (!c.isText) break;
    text += c.text;
  }
  return text;
}

function capDecos(block: PMNode, offset: number, out: BlockDeco[]): void {
  const cap = normalizeDropCap(block.attrs.dropCap);
  if (!cap) return;
  const n = dropCapChars(leadingText(block), cap);
  if (!n) return;
  const attrs: Record<string, string> = { class: 'drop-cap' };
  if (cap.style) attrs['data-char-style'] = cap.style;
  out.push({ from: offset + 1, to: offset + 1 + n, attrs, inline: true });
}

export const DropCapExtension = Extension.create({
  name: 'dropCap',

  addOptions() {
    return { types: ['paragraph', 'heading'] as string[] };
  },

  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        dropCap: {
          default: null,
          // The block Enter opens below starts without one, as in both word processors.
          keepOnSplit: false,
          parseHTML: (el: HTMLElement) => {
            const raw = el.getAttribute('data-drop-cap');
            if (!raw) return null;
            try { return normalizeDropCap(JSON.parse(raw)); } catch { return null; }
          },
          renderHTML: (attrs: Record<string, unknown>) => {
            const cap = normalizeDropCap(attrs.dropCap);
            if (!cap) return {};
            return {
              'data-drop-cap': JSON.stringify(cap),
              style: `--dc-lines: ${cap.lines}; --dc-dist: ${cap.distance}cm`,
            };
          },
        },
      },
    }];
  },

  addCommands() {
    return {
      setDropCap: (value) => ({ commands, editor }) => {
        const types = this.options.types as string[];
        if (value === null) return types.map((t) => commands.updateAttributes(t, { dropCap: null })).some(Boolean);
        const $from = editor.state.selection.$from;
        const base = normalizeDropCap($from.parent.attrs.dropCap) ?? DROP_CAP_DEFAULT;
        const next = normalizeDropCap({ ...base, ...value });
        return types.map((t) => commands.updateAttributes(t, { dropCap: next })).some(Boolean);
      },
    };
  },

  // The cap's letters are wrapped in a float sized to the lines (editor.css), so the
  // block's own layout, which pagination measures, already holds it.
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>('dropCap');
    let cache = new WeakMap<PMNode, BlockDeco[]>();
    const of = (top: PMNode): BlockDeco[] => {
      const out: BlockDeco[] = [];
      if (top.isTextblock) capDecos(top, 0, out);
      else top.descendants((n, pos) => { if (n.isTextblock) { capDecos(n, pos + 1, out); return false; } return true; });
      return out;
    };
    const build = (doc: PMNode) => DecorationSet.create(doc, blockDecorations(doc, cache, of));
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => { cache = new WeakMap(); return build(state.doc); },
        apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old),
      },
      props: {
        decorations: (state) => key.getState(state),
        // The browser deletes nothing across the cap's float (probed in Chromium): Backspace
        // and Delete take the letter beside the caret themselves, a whole one.
        handleKeyDown: (view, event) => {
          const back = event.key === 'Backspace';
          if ((!back && event.key !== 'Delete') || event.ctrlKey || event.metaKey || event.altKey) return false;
          const { selection } = view.state;
          const cap = normalizeDropCap(selection.$from.parent.attrs.dropCap);
          if (!selection.empty || !cap) return false;
          const lead = leadingText(selection.$from.parent);
          const n = dropCapChars(lead, cap), off = selection.$from.parentOffset;
          if (back ? off === 0 || off > n : off >= n) return false;
          const size = back ? letters(lead.slice(0, off)).at(-1)!.length : letters(lead.slice(off))[0].length;
          const from = back ? selection.from - size : selection.from;
          view.dispatch(view.state.tr.delete(from, from + size).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
