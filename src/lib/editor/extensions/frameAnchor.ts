// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { placeOver } from './overlay';
import { t } from '../../i18n/i18n.svelte';

// The anchor mark of the selected floating picture or text box: an anchor beside the first
// line of the paragraph it is anchored to, in the margin on the paragraph's start side, as
// both word processors draw it. An overlay (no part of the text); editor.css shows it only
// with the formatting marks on.

const ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="2" r="1.3"/><path d="M6 3.3V11M3.5 5h5M1.5 7.5q.5 3.5 4.5 3.5t4.5-3.5"/></svg>';
const FRAMES = new Set(['image', 'textBox', 'frameGroup']);

/** Position of the textblock the selected (or edited) floating frame is anchored in. */
export function frameAnchorAt(state: EditorState): number | null {
  const sel = state.selection;
  let $at = sel.$from;
  let frame = sel instanceof NodeSelection && FRAMES.has(sel.node.type.name) ? sel.node : null;
  // The caret in a text box's text: the box's own anchor.
  for (let d = $at.depth; !frame && d > 0; d--) {
    if ($at.node(d).type.name === 'textBox') { frame = $at.node(d); $at = state.doc.resolve($at.before(d)); }
  }
  if (!frame || !frame.attrs.wrap || frame.attrs.wrap === 'inline' || typeof frame.attrs.anchorPage === 'number') return null;
  return $at.parent.isTextblock && $at.depth > 0 ? $at.before($at.depth) : null;
}

export const frameAnchorKey = new PluginKey('frameAnchor');

export const FrameAnchor = Extension.create({
  name: 'frameAnchor',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: frameAnchorKey,
      view(view: EditorView) {
        const mark = document.createElement('div');
        mark.className = 'frame-anchor-mark';
        mark.innerHTML = ICON;
        const place = () => {
          const at = frameAnchorAt(view.state);
          const block = at == null ? null : view.nodeDOM(at);
          if (!(block instanceof HTMLElement)) { mark.remove(); return; }
          const box = block.getBoundingClientRect();
          const rtl = getComputedStyle(block).direction === 'rtl';
          if (!placeOver(view, mark, { left: rtl ? box.right : box.left, top: box.top, bottom: box.top })) { mark.remove(); return; }
          mark.classList.toggle('rtl', rtl);
          mark.style.height = '';
          mark.title = t().image.anchorMark;
        };
        return { update: place, destroy: () => mark.remove() };
      },
    })];
  },
});
