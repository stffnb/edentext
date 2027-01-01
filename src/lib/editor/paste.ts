// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { ownNumberings } from './extensions/cellNumbering';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { MarkType, Node as PMNode, Schema } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { isInTable } from '@tiptap/pm/tables';
import { Transform } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { pageRoomExtra } from './extensions/webColumn';
import { inNote } from './extensions/notes';
import { INDENT_MAX_CM } from './extensions/indent';
import { RECORDING } from './extensions/trackChanges';
import { SETTLED } from './yjsMoves';
import { wordLists, wordPictures } from './wordPaste';
import { pastedTables, sheetClasses } from './tablePaste';
import { dropChapterNumbers, ownStyles } from '../export/textExport';
import { HEADING_TAGS, MAX_HEADING_LEVEL } from '../styles/headings';
import { styleSheet } from '../styles/sheet.svelte';
import { singleLineHeight } from '../styles/styleSheet';
import { readPicture } from '../utils/pictureData';
import { luminance, normalizeColor } from '../utils/color';
import { isSymbolFont, symbolFontPieces } from '../utils/symbolFonts';
import { namesStoredKey, storedImagesOf } from '../storage/imageStore';

const LOCAL_IMAGE_SRC = /^(?:data:|idb:)/i;

// A pasted web image must not get as far as a node view: assigning its URL to img.src
// would disclose the reader's IP before the editor has made a deliberate choice to load it.
export function dropRemoteImages(slice: Slice): Slice {
  let dropped = false;
  const clean = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = [];
    fragment.forEach(node => {
      if (node.type.name === 'image') {
        const src = node.attrs.src;
        if (typeof src === 'string' && !LOCAL_IMAGE_SRC.test(src)) { dropped = true; return; }
      }
      nodes.push(node.content.size ? node.copy(clean(node.content)) : node);
    });
    return Fragment.fromArray(nodes);
  };
  const content = clean(slice.content);
  return dropped ? Slice.maxOpen(content) : slice;
}

export const PASTE_NOTICE_EVENT = 'odf-paste-notice';

const HOLDS_CONTENT = 'img, br, hr, table, svg, math, video, canvas, input';
const ALIGNED = `:is(p, ${HEADING_TAGS})[align]`;
const LARGE_DATA = 1_000_000; // characters; a picture past the pixel limit is longer, or costs little
const FETCH_MS = 20_000;
const MAX_PICTURE_BYTES = 32 * 1024 * 1024;

type Size = { width: number; height: number };
/** Where a paste's fetched pictures land: the live view, and the size a picture gets in it. */
// `room`: the width (px) a table has at the caret.
export type PasteTarget = { view: () => EditorView | null; fit?: (src: string) => Promise<Size | null>; room?: () => number };
// `data`: undefined while the fetch runs, null once it failed.
type Pending = { url: string; width: number | null; height: number | null; data?: string | null; size?: Size | null; told?: boolean };

// A picture being fetched stands in the document as this grey square, which carries only
// an id and the alt text: its address stays on the client that pasted it, so no other client
// or file gets it. The id starts with that client's `pasteOwner`, which a session publishes.
const pending = new Map<string, Pending>();
export const pasteOwner = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
const ownerOf = (id: string) => id.slice(1, 9);
// The owners of the other clients in this client's session, who still fill their own squares.
let present: () => string[] = () => [];
export function pastersWith(fn: (() => string[]) | null): void { present = fn ?? (() => []); }
const PENDING_SRC = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2224%22%20height=%2224%22%20id=%22';
const pendingSrc = (id: string) => `${PENDING_SRC}${id}%22%3E%3Crect%20width=%2224%22%20height=%2224%22%20fill=%22%23e5e7eb%22/%3E%3C/svg%3E`;
const pendingId = (src: unknown) => (typeof src === 'string' && src.startsWith(PENDING_SRC) ? src.slice(PENDING_SRC.length).split('%22')[0] : null);
const squareId = (node: PMNode) => (node.type.name === 'image' ? pendingId(node.attrs.src) : null);

// A size the HTML states in px; the square's own size is not the picture's.
function statedPx(img: HTMLImageElement, side: 'width' | 'height'): number | null {
  const px = /^(\d+(?:\.\d+)?)(?:px)?$/.exec((img.getAttribute(side) ?? img.style[side]).trim());
  return px && +px[1] > 0 ? +px[1] : null;
}

// The address a clipboard picture names, if it is one on the web: the clipboard carries no
// page address, so a relative one resolves only against the HTML's own <base>.
function webUrl(src: string, base: string | null): string | null {
  try {
    const url = new URL(src.startsWith('//') && !base ? `https:${src}` : src, base ?? undefined);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
}

// A pasted page's picture as the document keeps one (`readPicture`), its own data or fetched.
async function fetchPicture(url: string): Promise<string | null> {
  const blob = url.startsWith('data:') ? await (await fetch(url)).blob().catch(() => null) : await fetchPictureBlob(url);
  return (blob && await readPicture(blob))?.src ?? null;
}

// One request without cookies or referrer, read up to the size cap; null for anything
// that is no picture, too large, refused (CORS) or too slow.
export async function fetchPictureBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(FETCH_MS) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !res.body || !type.startsWith('image/')) return null;
    const reader = res.body.getReader();
    const parts: BlobPart[] = [];
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > MAX_PICTURE_BYTES) { void reader.cancel(); return null; }
      parts.push(value);
    }
    return new Blob(parts, { type });
  } catch { return null; }
}

// The picture's own size, held within the view's text width; null where it does not decode.
function naturalSize(src: string, view: EditorView | null): Promise<Size | null> {
  return new Promise((resolve) => {
    const probe = document.createElement('img');
    probe.onload = () => {
      const style = view && !view.isDestroyed ? getComputedStyle(view.dom) : null;
      const room = style ? view!.dom.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + pageRoomExtra(view!.dom) : 0;
      const [w, h] = [probe.naturalWidth || 1, probe.naturalHeight || 1];
      const scale = room > 0 && w > room ? room / w : 1;
      resolve({ width: Math.round(w * scale), height: Math.round(h * scale) });
    };
    probe.onerror = () => resolve(null);
    probe.src = src;
  });
}

const notify = (images: number) => { if (images) window.dispatchEvent(new CustomEvent(PASTE_NOTICE_EVENT, { detail: { images } })); };

// What goes with a picture that left nothing behind: every wrapper it alone filled, up to
// the first one its parent can spare; a table cell and the document stay.
function emptiedRange(doc: PMNode, pos: number): { from: number; to: number } {
  const $pos = doc.resolve(pos);
  let range = { from: pos, to: pos + 1 };
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.content.size !== 1 + 2 * ($pos.depth - d) || /^table(?:Cell|Header)$/.test(node.type.name)) break;
    const index = $pos.index(d - 1);
    if ($pos.node(d - 1).canReplace(index, index + 1)) range = { from: $pos.before(d), to: $pos.after(d) };
  }
  return range;
}

/**
 * Puts every picture whose fetch has ended where its grey square stands: the picture as the
 * editor's own data, or after a failure its alt text, else nothing. Off the undo stack, so
 * undoing the paste takes the pictures with it. Failures, with `more`, go into one notice.
 */
export function fillPastedPictures(view: EditorView | null, more = 0): void {
  if (!view || view.isDestroyed || !pending.size) return notify(more);
  const tr = view.state.tr;
  const failed = settleSquares(tr, (id) => pending.get(id)?.data !== undefined);
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false).setMeta(RECORDING, true));
  notify(more + failed);
}

// Each square `due` names takes its fetched picture, or as a failed fetch its alt text, else
// goes with the wrappers it alone filled. Returns how many failed anew. An entry stays, so a redo
// that brings a square back fills it again.
function settleSquares(tr: Transform, due: (id: string) => boolean): number {
  const hits: { pos: number; node: PMNode; got?: Pending }[] = [];
  tr.doc.descendants((node, pos) => {
    const id = squareId(node);
    if (id && due(id)) hits.push({ pos, node, got: pending.get(id) });
  });
  let failed = 0;
  // Last first, so an earlier position still holds after a removal.
  for (const { pos, node, got } of hits.reverse()) {
    const alt = String(node.attrs.alt ?? '').trim();
    if (got?.data && got.size) {
      const { width, height } = got;
      const ratio = got.size.height / got.size.width;
      const size = width && height ? { width, height }
        : width ? { width, height: Math.round(width * ratio) }
        : height ? { width: Math.round(height / ratio), height } : got.size;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...size, src: got.data });
      continue;
    }
    // A fetch still running counts nowhere: only a file is settled before it ends.
    if (!got || (got.data === null && !got.told)) failed++;
    if (got?.data === null) got.told = true;
    if (alt) tr.replaceWith(pos, pos + 1, node.type.schema.text(alt, node.marks));
    else { const { from, to } = emptiedRange(tr.doc, pos); tr.delete(from, to); }
  }
  return failed;
}

// A square no client present will fill: none here fetches it, and its owner is not in the session.
const orphaned = (gone?: Set<string>) => (id: string) => !pending.has(id)
  && (gone ? gone.has(ownerOf(id)) : !present().includes(ownerOf(id)));

/**
 * Settles the squares whose picture nobody will bring, as a failed fetch: on loading a
 * document, or for the owners `gone` from a session. Off the undo stack, unrecorded.
 */
export function dropOrphanPictures(view: EditorView | null, gone?: Iterable<string>): void {
  if (!view || view.isDestroyed) return;
  const tr = view.state.tr;
  const failed = settleSquares(tr, orphaned(gone && new Set(gone)));
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false).setMeta(RECORDING, true).setMeta(SETTLED, true));
  if (!gone) notify(failed);
}

/**
 * `value` with the squares settled in every document it holds (`type: 'doc'`): all of them
 * for a file, which never shows one; with `orphans`, those no client present will fill.
 */
export function withoutPictureSquares<T>(value: T, schema: Schema, orphans = false): T {
  // Only arrays and plain objects are walked: a font's bytes are no document.
  const plain = (v: unknown): v is object => !!v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
  const holds = (v: unknown): boolean => (Array.isArray(v) ? v.some(holds) : plain(v)
    && (pendingId((v as { attrs?: { src?: unknown } }).attrs?.src) !== null || Object.values(v).some(holds)));
  if (!holds(value)) return value;
  const walk = (v: unknown): unknown => {
    if (!holds(v)) return v;
    if (Array.isArray(v)) return v.map(walk);
    if ((v as { type?: unknown }).type !== 'doc') return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, walk(x)]));
    const tr = new Transform(schema.nodeFromJSON(v));
    settleSquares(tr, orphans ? orphaned() : () => true);
    return tr.doc.toJSON();
  };
  return walk(value) as T;
}

/**
 * A copy or cut naming pictures by their image-store key, as a zone opened while start-up
 * was still reading them back does, goes to the clipboard with the stored pictures in their
 * place. The HTML part is a promise, so the write starts inside the gesture, as WebKit
 * requires. Outside a session only: a session's keys wait for theirs (`collab/pictures.ts`).
 */
export function clipStoredPictures(view: EditorView, e: Event, cut: boolean): boolean {
  const slice = view.state.selection.content();
  // Node by node, so a large copy with no key (nearly every one) costs no JSON.
  let keyed = false;
  slice.content.descendants((n) => { keyed ||= namesStoredKey(n.attrs); return !keyed; });
  if (!keyed || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  const json = slice.toJSON();
  const { schema } = view.state, { text } = view.serializeForClipboard(slice);
  const html = storedImagesOf(json).then(({ put }) =>
    new Blob([view.serializeForClipboard(Slice.fromJSON(schema, put(json))).dom.innerHTML], { type: 'text/html' }));
  try {
    navigator.clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': new Blob([text], { type: 'text/plain' }) })]).catch(() => {});
  } catch { return false; }
  e.preventDefault();
  if (cut && view.editable) view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
  return true;
}

/** A copy leaves the editor without grey squares: each is its alt text, else nothing. */
export function copiedWithoutSquares(slice: Slice): Slice {
  let found = false;
  const clean = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = [];
    fragment.forEach((node) => {
      if (squareId(node)) {
        found = true;
        const alt = String(node.attrs.alt ?? '').trim();
        if (alt) nodes.push(node.type.schema.text(alt, node.marks));
        return;
      }
      nodes.push(node.content.size ? node.copy(clean(node.content)) : node);
    });
    return Fragment.fromArray(nodes);
  };
  const content = clean(slice.content);
  return found ? new Slice(content, slice.openStart, slice.openEnd) : slice;
}

/** Whether `doc` still holds a square whose picture is on its way. */
export const holdsPictureSquare = (doc: PMNode): boolean => {
  let found = false;
  doc.descendants((node) => { found ||= squareId(node) !== null; return !found; });
  return found;
};

// HTML's `size` steps as the point sizes browsers give them.
const FONT_SIZE_PT = [8, 10, 12, 13.5, 18, 24, 36];

/** `<font face color size>` (what LibreOffice's clipboard HTML carries a run's font and
 *  colour in) as the span the schema reads. True = any was there. */
function fontTags(doc: Document): boolean {
  const fonts = Array.from(doc.querySelectorAll('font'));
  for (const font of fonts) {
    const span = doc.createElement('span');
    const face = font.getAttribute('face');
    const color = font.getAttribute('color');
    const size = Number(font.getAttribute('size'));
    if (face) span.style.fontFamily = face.split(',').map((f) => (/^["'].*["']$|^[\w-]+$/.test(f.trim()) ? f.trim() : `"${f.trim()}"`)).join(', ');
    if (color) span.style.color = color;
    if (size >= 1 && size <= 7) span.style.fontSize = `${FONT_SIZE_PT[size - 1]}pt`;
    // Its own style attribute (LibreOffice writes the exact size there) wins over the attributes.
    span.style.cssText += font.style.cssText;
    span.append(...Array.from(font.childNodes));
    font.replaceWith(span);
  }
  return fonts.length > 0;
}

/** Text set in Wingdings, Symbol and the like as the characters it draws, each keeping its
 *  font and code (`symbol` mark), as an opened file's. True = any was there. */
function symbolRuns(doc: Document): boolean {
  const STYLED = '[style*="font-family" i]';
  const runs = Array.from(doc.querySelectorAll<HTMLElement>(STYLED)).filter((el) => isSymbolFont(el.style.fontFamily));
  const texts = runs.map((el) => {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const own: Text[] = [];
    while (walker.nextNode()) if (walker.currentNode.parentElement?.closest(STYLED) === el) own.push(walker.currentNode as Text);
    return own;
  });
  runs.forEach((el, i) => {
    const font = el.style.fontFamily;
    el.style.removeProperty('font-family');
    for (const node of texts[i]) {
      node.replaceWith(...symbolFontPieces(node.data, font).map(({ text, symbol }) => {
        if (!symbol && !text.trim()) return doc.createTextNode(text);
        const span = doc.createElement('span');
        span.textContent = text;
        if (symbol) {
          span.dataset.symbol = symbol.char;
          span.dataset.symbolFont = symbol.font;
        } else span.style.fontFamily = font;
        return span;
      }));
    }
  });
  return runs.length > 0;
}

const CM_PER = { px: 2.54 / 96, pt: 2.54 / 72, pc: 2.54 / 6, in: 2.54, cm: 1, mm: 0.1, em: 12 * 2.54 / 72, rem: 12 * 2.54 / 72 } as Record<string, number>;
const cssCm = (value: string): number => {
  const m = /^(-?[\d.]+)(px|pt|pc|in|cm|mm|em|rem)$/i.exec(value.trim());
  return m ? Number(m[1]) * CM_PER[m[2].toLowerCase()] : 0;
};
const QUOTE_CM = 1;
const DEFAULT_HIGHLIGHT = '#FFFF00';
const MONO = `'Liberation Mono', 'Courier New', monospace`;
// The browser's own names for the system's font: none a document can name.
const SYSTEM_MONO = /^\s*["']?(?:ui-)?monospace\b/i;
const TEXT_BLOCKS = `p, ${HEADING_TAGS}, pre`;
const INLINE = 'span, a, b, strong, i, em, u, s, strike, sub, sup, code, kbd, samp, tt, font';

/** A web page's block layout and inline code as the schema reads them: a block's
 *  `margin-left`/`text-indent` as its indent, a quote's blocks in the Quotations style (1 cm
 *  further per nested quote), `pre` and inline code in the monospaced font. True = any. */
function webBlocks(doc: Document): boolean {
  let changed = textContainers(doc);
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(TEXT_BLOCKS))) {
    // A list item's margin is its level's, which the list already gives it.
    if (el.closest('li')) continue;
    let quotes = 0;
    for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) if (up.tagName === 'BLOCKQUOTE') quotes++;
    // A right-to-left block's start is its right side (the HTML export writes it so).
    const own = cssCm(el.closest('[dir]')?.getAttribute('dir') === 'rtl' ? el.style.marginRight : el.style.marginLeft);
    const styled = quotes > 0 && el.tagName === 'P' && !el.hasAttribute('data-style');
    if (styled) el.setAttribute('data-style', 'Quotations');
    if (!el.hasAttribute('data-indent') && (quotes || own > 0)) {
      const cm = Math.round(Math.min(INDENT_MAX_CM, quotes * QUOTE_CM + Math.max(0, own)) * 1000) / 1000;
      if (!styled || cm !== QUOTE_CM) el.setAttribute('data-indent', String(cm));
      changed = true;
    }
    const first = cssCm(el.style.textIndent);
    if (first && !el.hasAttribute('data-indent-first')) {
      el.setAttribute('data-indent-first', String(Math.round(Math.max(-INDENT_MAX_CM, Math.min(INDENT_MAX_CM, first)) * 1000) / 1000));
      changed = true;
    }
  }
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('pre, code, kbd, samp, tt'))) {
    if ((el.style.fontFamily && !SYSTEM_MONO.test(el.style.fontFamily)) || el.closest('pre') !== el && el.closest('pre')) continue;
    el.style.fontFamily = '';
    const span = doc.createElement('span');
    span.style.fontFamily = MONO;
    span.append(...Array.from(el.childNodes));
    el.append(span);
    changed = true;
  }
  return changed;
}

/** Line breaks standing between blocks are the empty paragraphs there (Google Docs writes one
 *  so); in a paragraph of its own each would be two lines. */
function blankLines(doc: Document): boolean {
  let changed = false;
  const isBlock = (n: Element | null) => !!n?.matches(BLOCK_CHILD);
  const beside = (n: Node, side: 'previousSibling' | 'nextSibling') => {
    let to = n[side];
    while (to?.nodeType === Node.COMMENT_NODE || (to?.nodeType === Node.TEXT_NODE && !to.textContent!.trim())) to = to[side];
    return to instanceof Element ? to : null;
  };
  for (const br of Array.from(doc.querySelectorAll('br'))) {
    if (br.closest('pre') || !isBlock(beside(br, 'previousSibling'))) continue;
    let next = beside(br, 'nextSibling');
    while (next?.tagName === 'BR') next = beside(next, 'nextSibling');
    if (!isBlock(next)) continue;
    br.replaceWith(doc.createElement('p'));
    changed = true;
  }
  return changed;
}

/** Excel states like columns in one `col span`; the table reads a `col` for each. */
function columnSpans(doc: Document): boolean {
  const spans = Array.from(doc.querySelectorAll('col')).filter((c) => c.span > 1);
  for (const col of spans) {
    const count = Math.min(col.span, 1000);
    col.removeAttribute('span');
    for (let i = 1; i < count; i++) col.after(col.cloneNode());
  }
  return spans.length > 0;
}

// What a block or cell states for its text: the schema reads a run's look off its spans.
const RUN_PROPS = ['color', 'font-weight', 'font-style', 'font-family', 'font-size', 'text-decoration'];
function onRuns(el: Element, css: string): void {
  let span: HTMLElement | null = null;
  for (const node of Array.from(el.childNodes)) {
    // A link has a colour of its own; a block inside passes the look on to its runs.
    const deeper = node instanceof Element && (node.matches('a, table') || node.querySelector('a') || !node.matches(INLINE));
    if (deeper || (node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.ELEMENT_NODE)) {
      span = null;
      if (deeper && !node.matches('a, table, br, img, svg, math')) onRuns(node, css);
      continue;
    }
    if (!span) {
      if (!node.textContent?.trim()) continue;
      span = el.ownerDocument.createElement('span');
      span.style.cssText = css;
      node.before(span);
    }
    span.append(node);
  }
}

// A dark page's light text would vanish on the sheet, which does not take the page's ground.
function readable(el: Element, color: string): boolean {
  const ground = normalizeColor(el.closest<HTMLElement>('td, th')?.style.backgroundColor);
  const [a, b] = [color, ground?.startsWith('#') ? ground : '#FFFFFF'].map((c) => luminance(c) + 0.05);
  return Math.max(a, b) / Math.min(a, b) >= 2;
}

/** A block's own colour (a web page's heading) and a cell's own text look (a spreadsheet's)
 *  on their runs. Black is what text shows anyway. True = any. */
function blockLooks(doc: Document): boolean {
  let changed = false;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(`${TEXT_BLOCKS}, li, div, blockquote, td, th`)).reverse()) {
    const props = el.matches('td, th') ? RUN_PROPS : ['color'];
    const css = props.map((name) => [name, el.style.getPropertyValue(name)])
      .filter(([name, value]) => {
        const color = name === 'color' ? normalizeColor(value) : null;
        return value && (name !== 'color' || (color?.startsWith('#') && color !== '#000000' && readable(el, color)));
      })
      .map(([name, value]) => `${name}: ${value}`).join('; ');
    for (const name of props) el.style.removeProperty(name);
    if (!css) continue;
    onRuns(el, css);
    changed = true;
  }
  return changed;
}

/** A block's stated line spacing. A percentage counts from the font's own line, as word
 *  processors write it, a bare number from its size; a length is a least height, unless
 *  Word calls it exact. True = any. */
function lineSpacings(doc: Document): boolean {
  let changed = false;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(`${TEXT_BLOCKS}, div`))) {
    const value = el.style.lineHeight;
    if (!value || el.hasAttribute('data-line-height')) continue;
    const factor = /^[\d.]+%$/.test(value) ? parseFloat(value) / 100
      : /^[\d.]+(r?em)?$/.test(value) ? parseFloat(value) / singleLineHeight(el.style.fontFamily.split(',')[0].replace(/["']/g, '').trim()) : null;
    let out: string | null = null;
    if (factor != null) {
      const rounded = Math.round(factor * 100) / 100;
      // A page's single spacing is any number round the font's own line.
      if (rounded >= 0.5 && rounded <= 5 && Math.abs(rounded - 1) > (value.endsWith('%') ? 0 : 0.06)) out = String(rounded);
    } else {
      const pt = Math.round((cssCm(value) * 72 / 2.54) * 10) / 10;
      const exact = /mso-line-height-rule:\s*exactly/i.test(el.getAttribute('style') ?? '');
      if (pt >= 1 && pt <= 1584) out = `${exact ? '' : 'min:'}${pt}pt`;
    }
    if (!out) continue;
    el.setAttribute('data-line-height', out);
    changed = true;
  }
  return changed;
}

// Takes `el` out, with the wrappers it alone filled.
function removeWithWrappers(el: Element): void {
  let parent = el.parentElement;
  el.remove();
  // A cell stays: the table's grid counts on it.
  while (parent && parent.tagName !== 'BODY' && !/^(?:TD|TH)$/.test(parent.tagName)
    && !parent.textContent?.trim() && !parent.querySelector(HOLDS_CONTENT)) {
    const up: HTMLElement | null = parent.parentElement;
    parent.remove();
    parent = up;
  }
}

const CONTROLS = 'button, select, datalist, [hidden]';

/** Whether text stands on this side of `el` in its own line, past inline wrappers and other controls. */
function textBeside(el: Element, side: 'previousSibling' | 'nextSibling'): boolean {
  const ends = `${BLOCK_CHILD}, td, th, br`;
  for (let at: Element | null = el; at && !at.matches(`body, ${ends}`); at = at.parentElement) {
    for (let n = at[side]; n; n = n[side]) {
      if (n instanceof Element) {
        if (n.matches(ends) || n.querySelector(ends)) return false;
        if (n.matches(CONTROLS)) continue;
      }
      if (n.nodeType !== Node.COMMENT_NODE && n.textContent?.trim()) return true;
    }
  }
  return false;
}

/** A web page's controls and hidden parts are not its text, unless nothing else was copied.
 *  A button that is a word of a sentence, all there is of a heading (a fold's title) or a
 *  card of blocks stays, and so do the pictures in any other. */
function pageControls(doc: Document): boolean {
  const drop = Array.from(doc.querySelectorAll<HTMLElement>(CONTROLS)).filter((el) => {
    if (!el.textContent?.trim()) return false;
    if (el.tagName !== 'BUTTON' || el.hasAttribute('hidden')) return true;
    if (el.querySelector(BLOCK_CHILD)) return false;
    const heading = el.closest(HEADING_TAGS);
    if (heading) {
      const rest = heading.cloneNode(true) as Element;
      rest.querySelectorAll('button').forEach((b) => b.remove());
      if (!rest.textContent?.trim()) return false;
    }
    return !(textBeside(el, 'nextSibling') && (el.closest('p') || textBeside(el, 'previousSibling')));
  });
  if (!drop.length) return false;
  const rest = doc.body.cloneNode(true) as Element;
  rest.querySelectorAll(CONTROLS).forEach((el) => el.remove());
  if (!rest.textContent?.trim() && !rest.querySelector(HOLDS_CONTENT)) return false;
  for (const el of drop) {
    if (!el.hasAttribute('hidden')) el.before(...Array.from(el.querySelectorAll('img')));
    removeWithWrappers(el);
  }
  return true;
}

// A `div` holding only text and runs is a paragraph, and so is a quote's loose text: a web
// page's quote or indent (a mail's quoted reply) often sits on one, which the schema reads
// as a bare paragraph without its look.
const BLOCK_CHILD = `p, div, ${HEADING_TAGS}, pre, ul, ol, li, table, blockquote, hr, figure, section, article`;
function textContainers(doc: Document): boolean {
  let changed = false;
  for (const quote of Array.from(doc.querySelectorAll('blockquote'))) {
    let run: ChildNode[] = [];
    const wrap = () => {
      if (run.some((n) => n.textContent?.trim() || (n as Element).tagName === 'IMG')) {
        const p = doc.createElement('p');
        run[0].before(p);
        p.append(...run);
        changed = true;
      }
      run = [];
    };
    for (const n of Array.from(quote.childNodes)) {
      if (n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(BLOCK_CHILD)) wrap();
      else run.push(n);
    }
    wrap();
  }
  for (const div of Array.from(doc.querySelectorAll<HTMLElement>('div')).reverse()) {
    // A note is a block of the schema's own, text alone like a web page's div.
    if (div.querySelector(BLOCK_CHILD) || !div.textContent?.trim() || div.matches('[data-note-id]')) continue;
    const p = doc.createElement('p');
    for (const { name, value } of Array.from(div.attributes)) p.setAttribute(name, value);
    p.append(...Array.from(div.childNodes));
    div.replaceWith(p);
    changed = true;
  }
  return changed;
}

/** A heading written without an element of its level (HTML ends at h6): a block with the
 *  heading role and its level, Word's `MsoHeading7`–`9` paragraphs. */
function headingBlocks(doc: Document): boolean {
  let changed = false;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('div[role="heading"][aria-level], p[role="heading"][aria-level], p[class^="MsoHeading"]'))) {
    const level = Number(el.getAttribute('aria-level') ?? /^MsoHeading(\d)\b/.exec(el.className)?.[1]);
    if (!Number.isInteger(level) || level < 1 || level > MAX_HEADING_LEVEL || el.querySelector(BLOCK_CHILD)) continue;
    const h = doc.createElement(`h${level}`);
    for (const { name, value } of Array.from(el.attributes)) if (name !== 'role' && name !== 'aria-level') h.setAttribute(name, value);
    h.append(...Array.from(el.childNodes));
    el.replaceWith(h);
    changed = true;
  }
  return changed;
}

/** The document keeps no opacity: a translucent colour becomes what it shows on white. The
 *  browser's own parser gives every notation as `rgba()`. */
function opaqueColors(doc: Document): boolean {
  let changed = false;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[style]'))) {
    for (const prop of ['backgroundColor', 'color'] as const) {
      const m = /^rgba\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)\s*\)$/.exec(el.style[prop]);
      const alpha = Number(m?.[4]);
      if (!m || !(alpha > 0 && alpha < 1)) continue;
      el.style[prop] = `rgb(${m.slice(1, 4).map((c) => Math.round(Number(c) * alpha + 255 * (1 - alpha))).join(', ')})`;
      changed = true;
    }
  }
  return changed;
}

/** A run's background colour (a web page's or Word's highlight) as the highlight mark; a
 *  bare `<mark>` is the default yellow it shows. */
function highlightRuns(doc: Document): boolean {
  let changed = false;
  for (const mark of Array.from(doc.querySelectorAll<HTMLElement>('mark'))) {
    // White is the page's own colour, no highlight: the mark goes.
    if (normalizeColor(mark.getAttribute('data-color') || mark.style.backgroundColor) === '#FFFFFF') {
      mark.replaceWith(...Array.from(mark.childNodes));
      changed = true;
      continue;
    }
    if (mark.getAttribute('data-color') || normalizeColor(mark.style.backgroundColor)?.startsWith('#')) continue;
    mark.setAttribute('data-color', DEFAULT_HIGHLIGHT);
    changed = true;
  }
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(INLINE))) {
    const color = normalizeColor(el.style.backgroundColor);
    // Only a colour: a keyword (`initial`, `inherit`, `transparent`) is no highlight.
    if (!color?.startsWith('#') || el.closest('mark')) continue;
    if (color === '#FFFFFF') { el.style.backgroundColor = ''; changed = true; continue; }
    const mark = doc.createElement('mark');
    mark.setAttribute('data-color', color);
    mark.append(...Array.from(el.childNodes));
    el.append(mark);
    el.style.backgroundColor = '';
    changed = true;
  }
  return changed;
}

// A run's `font-weight: 400`/`font-style: normal` where nothing around it is bold or italic
// says nothing (Google Docs writes them on every run); kept, they would turn into a mark.
const BOLD_TAGS = `b, strong, th, ${HEADING_TAGS}`;
const ITALIC_TAGS = 'i, em, cite, var, dfn, address';
function plainWeights(doc: Document): boolean {
  let changed = false;
  const around = (el: HTMLElement, prop: 'fontWeight' | 'fontStyle', tags: string, on: RegExp) => {
    for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) {
      const own = up.style[prop];
      if (own) { if (on.test(own)) return true; if (up.matches(tags)) continue; return false; }
      if (up.matches(tags)) return true;
    }
    return false;
  };
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[style]'))) {
    if (/^(normal|400)$/.test(el.style.fontWeight) && !el.matches(BOLD_TAGS) && !around(el, 'fontWeight', BOLD_TAGS, /^(bold(er)?|[5-9]\d{2,})$/)) {
      el.style.fontWeight = ''; changed = true;
    }
    if (el.style.fontStyle === 'normal' && !el.matches(ITALIC_TAGS) && !around(el, 'fontStyle', ITALIC_TAGS, /^(italic|oblique)/)) {
      el.style.fontStyle = ''; changed = true;
    }
  }
  return changed;
}

/**
 * Clipboard HTML ready for the schema. A web picture becomes a grey square while `target`'s
 * client fetches it once; with no target, or no address to fetch, its alt text stands in
 * and the wrappers it alone filled go. Failures ride `PASTE_NOTICE_EVENT`, once per paste.
 * Word's lists and pictures are first put in a browser's shape (`wordPaste.ts`).
 */
export function localPastedHtml(html: string, target?: PasteTarget): string {
  if (!/<img\b|\balign=|mso-list:|<font\b|data-pm-style|<blockquote|<pre\b|<code\b|<kbd\b|<samp\b|<tt\b|<mark\b|margin-left|margin-right|text-indent|background|rgba|font-weight|font-style|symbol|wingdings|webdings|<br\b|<col\b|data-chapter-number|role=["']?heading|MsoHeading|line-height|color:|<t[dh]\b|<button\b|<select\b|<datalist\b|\shidden\b/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.querySelector('base[href]')?.getAttribute('href') ?? null;
  const lists = wordLists(doc);
  // The editor's own copy carries every style it had; the rest reads foreign markup.
  const own = ownStyles(doc);
  const at = target?.view()?.state;
  const inTable = !!at && isInTable(at);
  const foreign = own ? [] : [pageControls(doc), headingBlocks(doc), sheetClasses(doc), lineSpacings(doc), columnSpans(doc), pastedTables(doc, target?.room, inTable), fontTags(doc), blockLooks(doc), symbolRuns(doc), opaqueColors(doc), highlightRuns(doc),
    webBlocks(doc), blankLines(doc), plainWeights(doc)];
  // A target numbering its headings itself draws the number that came along as text.
  const numbered = !!target && dropChapterNumbers(doc, styleSheet().outline);
  const restyled = own || numbered || foreign.includes(true);
  let dropped = 0;
  const ids: string[] = [];
  const imgs = Array.from(doc.querySelectorAll('img'));
  const recovered = wordPictures(imgs);
  for (const img of imgs) {
    const src = img.getAttribute('src')?.trim() ?? '';
    // Another program's large picture is resampled like a file; the editor's own copy is not.
    const large = !!target && !own && src.length > LARGE_DATA && /^data:image\/(?:png|jpe?g|webp|bmp);base64,/i.test(src);
    if (LOCAL_IMAGE_SRC.test(src) && !large) continue;
    const url = large ? src : target ? webUrl(src, base) : null;
    if (url) {
      const id = `p${pasteOwner}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      pending.set(id, { url, width: statedPx(img, 'width'), height: statedPx(img, 'height') });
      ids.push(id);
      const got = pending.get(id)!;
      img.setAttribute('src', pendingSrc(id));
      // Both sides stated, so the node view has no size of the square's to write back.
      img.setAttribute('width', String(got.width ?? got.height ?? 24));
      img.setAttribute('height', String(got.height ?? got.width ?? 24));
      for (const name of ['srcset', 'sizes', 'loading']) img.removeAttribute(name);
      continue;
    }
    dropped++;
    const alt = img.getAttribute('alt')?.trim();
    if (alt) { img.replaceWith(doc.createTextNode(alt)); continue; }
    removeWithWrappers(img);
  }
  // The alignment attribute a web page still writes is the block's alignment.
  const aligned = Array.from(doc.querySelectorAll<HTMLElement>(ALIGNED)).filter((el) => !el.style.textAlign
    && /^(?:left|center|right|justify)$/i.test(el.getAttribute('align') ?? ''));
  for (const el of aligned) el.style.textAlign = el.getAttribute('align')!.toLowerCase();
  if (!dropped && !aligned.length && !ids.length && !lists && !recovered && !restyled) return html;
  if (!ids.length) notify(dropped);
  else void Promise.all(ids.map(async (id) => {
    const data = await fetchPicture(pending.get(id)!.url);
    const size = data ? await (target!.fit ?? ((src) => naturalSize(src, target!.view())))(data) : null;
    return { id, size, data: size ? data : null };
  })).then((all) => {
    // Set together: one step fills the whole paste.
    for (const { id, size, data } of all) Object.assign(pending.get(id)!, { size, data });
    fillPastedPictures(target!.view(), dropped);
  });
  return doc.body.innerHTML;
}

// Fitting foreign HTML into this schema. ProseMirror's own fitting reaches for a text box
// wherever blocks don't fit — it is the one inline node that holds them — and drops what
// it cannot place at all; both are wrong for a paste from a web page.

/**
 * Spill the blocks of the boxes the paste invented (one per block that didn't fit the
 * caret's line). Every real box carries a size — the insert command and both importers
 * set one — so a bare one is that wrapper. Left in, a paste into a box would be dropped
 * whole: a box inside a box never enters the document.
 */
export function unwrapPastedBoxes(slice: Slice): Slice {
  const out: PMNode[] = [];
  let wrapped = false;
  slice.content.forEach(node => {
    const bare = node.type.name === 'textBox' && node.attrs.width === null && node.attrs.height === null;
    wrapped ||= bare;
    if (bare) node.content.forEach(child => out.push(child));
    else out.push(node);
  });
  return wrapped ? Slice.maxOpen(Fragment.fromArray(out)) : slice;
}

/**
 * Everything the slice says, as inline content with a line break per block — for the
 * targets that hold no blocks at all: a header/footer zone and a note body. Pasted blocks
 * would otherwise be wrapped in a box neither file keeps, or be dropped from the second
 * block on. Both importers write a zone's paragraphs as the same breaks.
 */
export function flattenToInline(slice: Slice, schema: Schema): Slice {
  const br = schema.nodes.hardBreak;
  const out: PMNode[] = [];
  const walk = (frag: Fragment) => frag.forEach(node => {
    // A box holds blocks itself, so it is walked into rather than kept.
    if (node.isInline && node.type.name !== 'textBox') return void out.push(node);
    // One break per text block, empty ones included — the blank line they are; a list, a
    // table or a box only holds those blocks and adds no break of its own.
    if (node.isTextblock && out.length && br) out.push(br.create());
    walk(node.content);
  });
  walk(slice.content);
  return new Slice(Fragment.fromArray(out), 0, 0);
}

/**
 * A web editor's copy can join every word with a no-break space; a block with no ordinary
 * space left could only break inside a word. Such a block gets plain spaces back, while a
 * block with ordinary spaces keeps its no-break ones as meant ("10 ms").
 */
export function plainPastedSpaces(slice: Slice): Slice {
  let changed = false;
  const clean = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = [];
    fragment.forEach(node => {
      const text = node.isTextblock ? node.textContent : '';
      if (text.includes(' ') && !text.includes(' ')) {
        changed = true;
        const inline: PMNode[] = [];
        node.content.forEach(n => inline.push(n.isText ? n.type.schema.text(n.text!.replace(/ /g, ' '), n.marks) : n));
        nodes.push(node.copy(Fragment.fromArray(inline)));
      } else nodes.push(node.content.size && !node.isTextblock ? node.copy(clean(node.content)) : node);
    });
    return Fragment.fromArray(nodes);
  };
  const content = clean(slice.content);
  return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
}

// Pasted or inserted text takes the page setup of the section it lands in, as in a word processor: a
// section marker without its setup would hand every section after it another one's.
// The page it began on is the section's too.
export function withoutSections(frag: Fragment): Fragment {
  return Fragment.fromArray(frag.content.map((node) =>
    node.attrs.sectionBreak ? node.type.create({ ...node.attrs, sectionBreak: null, breakBefore: null }, node.content, node.marks)
      : node.isTextblock || node.isLeaf ? node : node.copy(withoutSections(node.content))));
}

/** Every fitting fix a slice from outside gets before it lands at `state`'s selection.
 *  `sections`: its section markers are meant (the assistant's HTML), not copied along. */
export function fitPastedSlice(raw: Slice, state: EditorState, sections = false): Slice {
  const pasted = ownNumberings(plainPastedSpaces(new Slice(sections ? raw.content : withoutSections(raw.content), raw.openStart, raw.openEnd)));
  const slice = inNote(state) ? flattenToInline(pasted, state.schema) : unwrapPastedBoxes(pasted);
  const localImages = dropRemoteImages(slice);
  const textStyleType = state.schema.marks.textStyle;
  if (!textStyleType) return localImages;
  const cursorMarks = state.storedMarks ?? state.selection.$head.marks();
  // Only an explicit font at the caret is carried over, each half of the pair on
  // its own: with none, the pasted text inherits the paragraph's style, as it does
  // in both word processors.
  const attrs = cursorMarks.find(m => m.type === textStyleType)?.attrs ?? {};
  const fonts = Object.fromEntries(['fontFamily', 'fontFamilyAsian'].filter((k) => attrs[k]).map((k) => [k, attrs[k] as string]));
  if (!Object.keys(fonts).length) return localImages;
  return new Slice(applyFontToFragment(localImages.content, textStyleType, fonts), localImages.openStart, localImages.openEnd);
}

function applyFontToFragment(frag: Fragment, textStyleType: MarkType, fonts: Record<string, string>): Fragment {
  const nodes: PMNode[] = [];
  frag.forEach((node: PMNode) => {
    if (node.isText) {
      const existingTS = node.marks.find(m => m.type === textStyleType);
      const missing = Object.entries(fonts).filter(([k]) => !existingTS?.attrs[k]);
      if (!missing.length) {
        nodes.push(node);
      } else {
        const newAttrs = { ...(existingTS?.attrs ?? {}), ...Object.fromEntries(missing) };
        const otherMarks = node.marks.filter(m => m.type !== textStyleType);
        nodes.push(node.mark(textStyleType.create(newAttrs).addToSet(otherMarks)));
      }
    } else {
      nodes.push(node.copy(applyFontToFragment(node.content, textStyleType, fonts)));
    }
  });
  return Fragment.fromArray(nodes);
}
