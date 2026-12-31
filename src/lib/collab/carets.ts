// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap';
import { coordsAt } from '../editor/extensions/overlay';
import { drawnZoom } from '../utils/zoom';

// The others' carets and selections, drawn beside the text instead of in it: an element
// inside a word splits its text, and the browser then hyphenates and breaks that word
// differently, so a caret moved lines. Carets sit in a layer after the view, measured each
// frame the view or its size changed; selections are CSS highlights over the text.

export const caretsKey = new PluginKey('collabCarets');

export interface Mark { id: number; anchor: number; head: number }
type Look = (id: number) => { name: string; color: string };

/** Where each other writer's caret and selection are in `state`, from their awareness. */
function marksIn(state: EditorState, awareness: Awareness): Mark[] {
  const y = ySyncPluginKey.getState(state);
  if (!y?.binding || y.binding.invalidContentError || y.snapshot || y.prevSnapshot || !y.binding.mapping.size) return [];
  const max = Math.max(state.doc.content.size - 1, 0);
  const at = (rel: unknown) => {
    try {
      const pos = relativePositionToAbsolutePosition(y.doc, y.type, Y.createRelativePositionFromJSON(rel), y.binding.mapping);
      return pos === null ? null : Math.min(pos, max);
    } catch { return null; }
  };
  const out: Mark[] = [];
  awareness.getStates().forEach((s, id) => {
    if (id === y.doc.clientID || !s?.cursor || !s.user) return;
    const anchor = at(s.cursor.anchor), head = at(s.cursor.head);
    if (anchor !== null && head !== null) out.push({ id, anchor, head });
  });
  return out;
}

// A name shows while its writer moves, types or renames, and fades IDLE_MS after, so a
// label over a line never hides that text for long; the bar itself stays.
const IDLE_MS = 3000;

const highlights = (): HighlightRegistry | null => (typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null);
let views = 0;

/** Draws the carets and selections of `awareness` in every view of the editor. */
export function caretsPlugin(awareness: Awareness, look: Look): Plugin {
  return new Plugin({
    key: caretsKey,
    view(view: EditorView) {
      const tag = `collab-${++views}-`;
      const layer = document.createElement('div');
      layer.className = 'collab-carets';
      const sheet = layer.appendChild(document.createElement('style'));
      const carets = new Map<number, HTMLElement>();
      let named = new Set<string>();
      let frame = 0;
      const stirred = new Map<number, number>();
      const idle = new Map<number, ReturnType<typeof setTimeout>>();
      const own = () => ySyncPluginKey.getState(view.state)?.doc?.clientID;
      const stir = ({ added, updated }: { added: number[]; updated: number[] }) => {
        for (const id of [...added, ...updated]) {
          if (id === own()) continue;
          stirred.set(id, Date.now());
          clearTimeout(idle.get(id));
          idle.set(id, setTimeout(later, IDLE_MS));
        }
      };
      const draw = () => {
        frame = 0;
        if (view.isDestroyed) return;
        const host = view.dom.parentElement;
        if (!host) return;
        if (layer.parentElement !== host || layer.previousElementSibling !== view.dom) view.dom.after(layer);
        const marks = marksIn(view.state, awareness);
        const origin = layer.getBoundingClientRect();
        const scale = drawnZoom(view.dom);
        const reg = highlights();
        const rules: string[] = [];
        const seen = new Set<number>(), shown = new Set<string>();
        for (const m of marks) {
          const who = look(m.id);
          let el = carets.get(m.id);
          if (!el) {
            el = document.createElement('span');
            el.className = 'ProseMirror-yjs-cursor';
            el.dataset.client = String(m.id);
            el.append(document.createElement('div'));
            (el.firstElementChild as HTMLElement).dir = 'auto';
            layer.append(el);
            carets.set(m.id, el);
            if (!stirred.has(m.id)) { stirred.set(m.id, Date.now()); idle.set(m.id, setTimeout(later, IDLE_MS)); }
          }
          el.classList.toggle('idle', Date.now() - (stirred.get(m.id) ?? 0) >= IDLE_MS);
          const label = el.firstElementChild as HTMLElement;
          if (label.textContent !== who.name) label.textContent = who.name;
          el.style.borderColor = label.style.backgroundColor = who.color;
          let c: { left: number; top: number; bottom: number } | null = null;
          try { c = coordsAt(view, m.head); } catch { /* not drawn yet */ }
          el.hidden = !c;
          if (c) {
            el.style.left = `${(c.left - origin.left) / scale}px`;
            el.style.top = `${(c.top - origin.top) / scale}px`;
            el.style.height = `${(c.bottom - c.top) / scale}px`;
            // The label runs the way the caret's paragraph reads, so it stays on the page.
            const at = view.domAtPos(m.head).node;
            const block = at instanceof Element ? at : at.parentElement;
            el.dir = block && getComputedStyle(block).direction === 'rtl' ? 'rtl' : 'ltr';
          }
          seen.add(m.id);
          if (!reg || m.anchor === m.head) continue;
          const range = document.createRange();
          try {
            const from = view.domAtPos(Math.min(m.anchor, m.head)), to = view.domAtPos(Math.max(m.anchor, m.head));
            range.setStart(from.node, from.offset);
            range.setEnd(to.node, to.offset);
          } catch { continue; }
          reg.set(tag + m.id, new Highlight(range));
          shown.add(tag + m.id);
          // The text keeps its effects under the tint, as under every highlight (editor.css, whose
          // rules these mirror: on :root and the text setting --fx-*, or everywhere under the flag).
          const name = `${tag}${m.id}`, all = `:root[data-highlight-shadows] ::highlight(${name})`;
          rules.push(`:root::highlight(${name}), ${all} { background-color: ${who.color}70; }`,
            `:is([data-outline], [data-relief], [data-text-outline], [data-shadow], [data-text-shadow], [data-text-glow], [data-char-style], [data-style])::highlight(${name}), ${all} { color: var(--fx-fill, currentcolor); }`,
            `:root[data-highlight-shadows] ::highlight(${tag}${m.id}) { text-shadow: var(--fx-text-shadow, none); }`);
        }
        for (const [id, el] of carets) if (!seen.has(id)) { el.remove(); carets.delete(id); stirred.delete(id); clearTimeout(idle.get(id)); idle.delete(id); }
        for (const name of named) if (!shown.has(name)) reg?.delete(name);
        named = shown;
        const css = rules.length ? `@media screen {\n${rules.join('\n')}\n}` : '';
        if (sheet.textContent !== css) sheet.textContent = css;
      };
      const later = () => { frame ||= requestAnimationFrame(draw); };
      const sized = new ResizeObserver(later);
      sized.observe(view.dom);
      awareness.on('change', stir);
      awareness.on('change', later);
      later();
      return {
        update: later,
        destroy() {
          cancelAnimationFrame(frame);
          sized.disconnect();
          awareness.off('change', stir);
          awareness.off('change', later);
          for (const t of idle.values()) clearTimeout(t);
          for (const name of named) highlights()?.delete(name);
          layer.remove();
        },
      };
    },
  });
}
