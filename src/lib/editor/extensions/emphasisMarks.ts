import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { headingStyleName, resolveStyle, type StyleSheet } from '../../styles/styleSheet';
import { styleSheet } from '../../styles/sheet.svelte';
import { blockStyleName } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { changedRanges } from '../changedRanges';
import { isEmphasis } from './textEffects';

// Emphasis marks (textEffects.ts) on the page: CSS text-emphasis grows a line by an amount of
// each engine's own (Chromium +4.5pt, WebKit +6.9pt at 12pt), so in the editor every marked
// character is an `em-ch` span drawing its mark and the line's extra height itself (editor.css).

const key = new PluginKey<DecorationSet>('emphasisMarks');

// No mark on a space, punctuation or a control character, as CSS draws none there.
const BARE = /^[\p{Z}\p{P}\p{C}\s]*$/u;
const graphemes = (s: string) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (g) => g.segment);

function styleEmphasis(sheet: StyleSheet, name: unknown, family: 'paragraph' | 'character'): unknown {
  if (typeof name !== 'string' || !name || (family === 'character' && !sheet.character?.[name])) return undefined;
  return resolveStyle(sheet, name, family).text.emphasis;
}

/** The styles that set emphasis marks, as a key: what the spans depend on besides the runs. */
function emphasisStyles(sheet: StyleSheet = styleSheet()): string {
  const out: string[] = [];
  for (const family of ['paragraph', 'character'] as const) {
    for (const name of Object.keys(sheet[family] ?? {})) {
      const v = styleEmphasis(sheet, name, family);
      if (v != null) out.push(`${family[0]}${String(v)}${name}`);
    }
  }
  return out.join('|');
}

// A run's own emphasis, else its character style's, else its paragraph style's; the cascade
// in the CSS decides what is drawn, so a span here too many only costs an element.
function textblockDecos(node: PMNode, at: number, out: BlockDeco[], sheet: StyleSheet): void {
  let para: unknown;
  let paraRead = false;
  node.forEach((child, offset) => {
    if (!child.isText || !child.text) return;
    let e: unknown = child.marks.find((m) => m.type.name === 'textStyle')?.attrs.emphasis;
    if (e == null) e = styleEmphasis(sheet, child.marks.find((m) => m.type.name === 'charStyle')?.attrs.name, 'character');
    if (e == null) {
      if (!paraRead) { para = styleEmphasis(sheet, blockStyleName(node), 'paragraph'); paraRead = true; }
      e = para;
    }
    if (!isEmphasis(e)) return;
    let pos = at + 1 + offset;
    for (const g of graphemes(child.text)) {
      if (!BARE.test(g)) out.push({ from: pos, to: pos + g.length, attrs: { class: 'em-ch' }, inline: true });
      pos += g.length;
    }
  });
}

function emphasisBlocks(block: PMNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  const sheet = styleSheet();
  if (block.isTextblock) textblockDecos(block, 0, out, sheet);
  else block.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    textblockDecos(node, pos + 1, out, sheet);
    return false;
  });
  return out;
}

export const EmphasisMarks = Extension.create({
  name: 'emphasisMarks',

  addProseMirrorPlugins() {
    // Cached per block node, and afresh whenever the styles that set marks change.
    let cache = new WeakMap<PMNode, BlockDeco[]>(), styles = emphasisStyles();
    const build = (doc: PMNode) => {
      const decos = blockDecorations(doc, cache, emphasisBlocks);
      return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
    };
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, old) => {
          if (tr.getMeta(SHEET_CHANGED) && emphasisStyles() !== styles) {
            styles = emphasisStyles();
            cache = new WeakMap();
            return build(tr.doc);
          }
          if (!tr.docChanged) return old;
          // A step that maps no positions (a block's style set in place) may change any block.
          if (!tr.steps.every((s) => s instanceof ReplaceStep || s instanceof ReplaceAroundStep || s instanceof AddMarkStep || s instanceof RemoveMarkStep)) return build(tr.doc);
          // A span per character makes a whole rebuild cost milliseconds a key in a long
          // document, so only the top-level blocks an edit touched are drawn again.
          let set = old.map(tr.mapping, tr.doc);
          for (const { from, to } of changedRanges(tr)) {
            tr.doc.nodesBetween(from, Math.min(to, tr.doc.content.size), (block, pos) => {
              const end = pos + block.nodeSize;
              set = set.remove(set.find(pos, end));
              let own = cache.get(block);
              if (!own) cache.set(block, (own = emphasisBlocks(block)));
              if (own.length) set = set.add(tr.doc, own.map((d) => (d.inline ? Decoration.inline : Decoration.node)(pos + d.from, pos + d.to, d.attrs)));
              return false;
            });
          }
          return set;
        },
      },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});

/** How far above its glyphs the line box of a text node starts for marks over it (editor.css's
 *  `em-ch::before`), in CSS px of the element: pagination measures lines by their glyphs. The
 *  spans of one run share it, so `memo` keeps it per run element. */
export function emphasisReach(text: Node, memo?: Map<Element, number>): number {
  const el = text.parentElement;
  if (!el?.classList.contains('em-ch')) return 0;
  const run = el.parentElement ?? el;
  const known = memo?.get(run);
  if (known !== undefined) return known;
  const box = getComputedStyle(el, '::before');
  const reach = box.content === 'none' || box.verticalAlign !== 'bottom' ? 0
    : Math.max(0, (parseFloat(box.lineHeight) || 0) - (parseFloat(getComputedStyle(el).lineHeight) || 0));
  memo?.set(run, reach);
  return reach;
}

const BLOCK = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
/** The same `em-ch` spans in static HTML of the document (the vector print), read from what the
 *  marks and styles rendered: a run's own value (`--em-mark`), its character style's, its block's. */
export function wrapEmphasis(host: HTMLElement, sheet: StyleSheet = styleSheet()): void {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const marked: Text[] = [];
  const blockOf = new Map<Element, unknown>();
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    const block = t.parentElement?.closest(BLOCK);
    if (!block || !t.data || BARE.test(t.data)) continue;
    let e: unknown;
    for (let el = t.parentElement; el && el !== block && e == null; el = el.parentElement) {
      const own = el.style.getPropertyValue('--em-mark').trim();
      if (own) e = own !== 'none';
    }
    if (e == null) {
      const name = t.parentElement?.closest('[data-char-style]');
      if (name && block.contains(name)) e = styleEmphasis(sheet, name.getAttribute('data-char-style'), 'character');
    }
    if (e == null) {
      if (!blockOf.has(block)) {
        const level = /^H(\d+)$/.exec(block.tagName)?.[1];
        const name = block.getAttribute('data-style') || (level ? headingStyleName(+level) : 'Standard');
        blockOf.set(block, styleEmphasis(sheet, name, 'paragraph'));
      }
      e = blockOf.get(block);
    }
    if (e === true || isEmphasis(e)) marked.push(t);
  }
  for (const t of marked) {
    const frag = document.createDocumentFragment();
    for (const g of graphemes(t.data)) {
      if (BARE.test(g)) { frag.append(g); continue; }
      const span = document.createElement('span');
      span.className = 'em-ch';
      span.textContent = g;
      frag.append(span);
    }
    t.replaceWith(frag);
  }
}
