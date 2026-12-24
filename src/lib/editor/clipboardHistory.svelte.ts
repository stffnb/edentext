// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// How copies and cuts get into the clipboard pane's history (storage/clips.svelte.ts) and
// back into the text.
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Slice } from '@tiptap/pm/model';
import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { recordClip, type ClipItem } from '../storage/clips.svelte';
import { loadDocProtected } from '../storage/documentName';
import { closeGroup } from './undo';

/** Pastes an item at the caret through the view's own paste path, as Ctrl+V would: one undo step. */
export function pasteClip(view: EditorView, item: ClipItem): Promise<void> { return pasteClips(view, [item]); }

/** Pastes the items in the order given, each after the one before, as one undo step. Each
 *  goes through the view's own paste; every transaction meanwhile (recording's replays a
 *  microtask later too) carries one composition, which both undo backends keep in one step. */
export async function pasteClips(view: EditorView, list: ClipItem[]): Promise<void> {
  if (!list.length) return;
  view.focus();
  closeStep(view);
  const group = {};
  const own = Object.hasOwn(view, 'dispatch');
  const dispatch = view.dispatch;
  view.dispatch = (tr) => dispatch.call(view, tr.docChanged ? tr.setMeta('composition', group) : tr);
  try {
    for (const item of list) {
      if (view.isDestroyed) return;
      if (item.html) view.pasteHTML(item.html);
      else view.pasteText(item.text);
      await new Promise<void>((done) => queueMicrotask(done));
    }
  } finally {
    if (own) view.dispatch = dispatch;
    else delete (view as { dispatch?: unknown }).dispatch;
  }
  if (!view.isDestroyed) closeStep(view);
}

// Ends the running undo step in the view's history (a zone keeps one of its own) and the body's.
function closeStep(view: EditorView): void {
  const tr = view.state.tr;
  closeHistory(tr);
  closeGroup(tr);
  view.dispatch(tr);
}

/** Every copy and cut in a view (body, zone, split panes) lands in the history: what the
 *  event put on the clipboard (a column copy is text alone), else, where a handler writes
 *  it later (`clipStoredPictures`), the selection taken before the cut removed it. */
export const ClipboardHistory = Extension.create({
  name: 'clipboardHistory',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('clipboardHistory'),
      view(view) {
        let before: Slice | null = null;
        const snap = () => { before = view.state.selection.empty ? null : view.state.selection.content(); };
        // Registered after the view's own listeners, so this runs once they filled the clipboard.
        const take = (e: Event) => {
          const slice = before;
          before = null;
          // A synthetic event's stand-in clipboard may lack getData: then the slice is taken.
          const data = (e as ClipboardEvent).clipboardData;
          const read = (type: string) => (typeof data?.getData === 'function' ? data.getData(type) : '');
          const html = read('text/html'), text = read('text/plain');
          if (html || text) { recordClip(html, text, loadDocProtected()); return; }
          if (!slice) return;
          try {
            const out = view.serializeForClipboard(slice);
            recordClip(out.dom.innerHTML, out.text, loadDocProtected());
          } catch { /* the copy itself goes on */ }
        };
        const events = ['copy', 'cut'] as const;
        for (const ev of events) { view.dom.addEventListener(ev, snap, true); view.dom.addEventListener(ev, take); }
        return { destroy() { for (const ev of events) { view.dom.removeEventListener(ev, snap, true); view.dom.removeEventListener(ev, take); } } };
      },
    })];
  },
});

let paneOpen = $state(false);
export function clipboardPaneOpen(): boolean { return paneOpen; }
export function setClipboardPaneOpen(on: boolean): void { paneOpen = on; }
