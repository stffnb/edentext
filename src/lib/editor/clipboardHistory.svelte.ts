// What was copied or cut in this tab, newest first, for the clipboard pane. Memory only:
// copied text can be private, so it is never stored, synced or sent to a session.
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Slice } from '@tiptap/pm/model';
import { Extension } from '@tiptap/core';

export const CLIPBOARD_HISTORY_MAX = 24;

export type ClipKind = 'text' | 'picture' | 'table' | 'mixed';
export type ClipItem = {
  id: number;
  /** The editor's own clipboard HTML (with its slice data), pasted as a paste of it would be. */
  html: string;
  text: string;
  kind: ClipKind;
  /** The first picture's `data:` address, for a thumbnail. */
  thumb: string | null;
};

let items = $state<ClipItem[]>([]);
let nextId = 1;

export function clipboardHistory(): ClipItem[] { return items; }

function kindOf(html: string, text: string): ClipKind {
  if (/<table[\s>]/i.test(html)) return 'table';
  if (/<img[\s>]/i.test(html)) return text.trim() ? 'mixed' : 'picture';
  return 'text';
}

/** Adds a copy at the top; the same copy again moves up instead of standing twice. */
export function recordClip(html: string, text: string): void {
  if (!html && !text.trim()) return;
  const thumb = /<img[^>]*\ssrc="(data:image\/[^"]+)"/i.exec(html)?.[1] ?? null;
  const item: ClipItem = { id: nextId++, html, text, kind: kindOf(html, text), thumb };
  items = [item, ...items.filter((i) => i.html !== html || i.text !== text)].slice(0, CLIPBOARD_HISTORY_MAX);
}

export function removeClip(id: number): void { items = items.filter((i) => i.id !== id); }
export function clearClips(): void { items = []; }

/** Pastes an item at the caret through the view's own paste path, as Ctrl+V would. */
export function pasteClip(view: EditorView, item: ClipItem): void {
  view.focus();
  if (item.html) view.pasteHTML(item.html);
  else view.pasteText(item.text);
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
          const data = (e as ClipboardEvent).clipboardData;
          const html = data?.getData('text/html') ?? '', text = data?.getData('text/plain') ?? '';
          if (html || text) { recordClip(html, text); return; }
          if (!slice) return;
          try {
            const out = view.serializeForClipboard(slice);
            recordClip(out.dom.innerHTML, out.text);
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
