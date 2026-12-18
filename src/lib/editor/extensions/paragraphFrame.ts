// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';

// A DOCX paragraph frame (w:framePr): a letterhead's logo or address block placed on the
// page with text beside it. Kept as the file's attributes, verbatim, and written back;
// the editor draws the paragraph in the flow (docs/architecture/import.md).
export type FramePr = Partial<Record<(typeof FRAME_PR_KEYS)[number], string>>;

// CT_FramePr's attributes, in the schema's order.
export const FRAME_PR_KEYS = ['dropCap', 'lines', 'w', 'h', 'vSpace', 'hSpace', 'wrap', 'hAnchor', 'vAnchor', 'x', 'xAlign', 'y', 'yAlign', 'hRule', 'anchorLock'] as const;

// The stored value with only CT_FramePr's attributes, each a plain token; null for none.
export function normalizeFramePr(v: unknown): FramePr | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out: FramePr = {};
  for (const k of FRAME_PR_KEYS) {
    const s = o[k];
    if ((typeof s === 'string' || typeof s === 'number') && /^[\w.+-]+$/.test(String(s))) out[k] = String(s);
  }
  return Object.keys(out).length ? out : null;
}

// Enter carries the frame on, as a frame is a paragraph property: the paragraphs after it
// with the same attributes share its frame in Word.
export const ParagraphFrame = Extension.create({
  name: 'paragraphFrame',

  addOptions() {
    return { types: ['paragraph', 'heading'] as string[] };
  },

  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        framePr: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const raw = el.getAttribute('data-frame-pr');
            if (!raw) return null;
            try { return normalizeFramePr(JSON.parse(raw)); } catch { return null; }
          },
          renderHTML: (attrs: Record<string, unknown>) => {
            const frame = normalizeFramePr(attrs.framePr);
            return frame ? { 'data-frame-pr': JSON.stringify(frame) } : {};
          },
        },
      },
    }];
  },
});
