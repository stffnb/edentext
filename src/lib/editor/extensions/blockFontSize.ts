// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, commands as core, getMarkType } from '@tiptap/core';
import { fontPairDeclarations, naturalLineDeclarations, resolveStyle } from '../../styles/styleSheet';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { changedRanges } from '../changedRanges';
import { isUndoRedo } from '../undo';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { markSizeOf, withoutMarkSize, type MarkJson } from '../../utils/markRun';
import { emptiedBlocks, emptyMarkTransaction, markEmptyPieces } from '../emptyMark';
import { plainPaste } from '../plainPaste';
import { blockFontSize } from '../../utils/fontSize';
import { ASIAN_SCRIPT_RE } from '../../utils/script';
import { blockStyleName, charStyleText } from './paragraphStyle';
import { styleSheet } from '../../styles/sheet.svelte';

const markLineKey = new PluginKey<DecorationSet>('markLine');

type Attrs = Record<string, unknown>;
// What a block's attrs lend its text; a run that differs names its own.
const LENT = ['fontSize', 'fontFamily', 'fontFamilyAsian', 'lang', 'langAsian'] as const;

// Two blocks joined (Backspace, Delete, a selection across them): the block keeps the upper
// one's attrs, its paragraph mark is the lower one's, as in Word (its font attrs where it had
// no markRun), and the text of both keeps the font its own block lent it.
function joinedBlocks(trs: readonly Transaction[], state: EditorState): Transaction | null {
  const joins: { pos: number; below: number; upper: Attrs; lower: Attrs }[] = [];
  trs.forEach((t, k) => {
    if (!t.docChanged || t.getMeta(ySyncPluginKey) || isUndoRedo(t)) return;
    t.steps.forEach((step, i) => {
      if (!(step instanceof ReplaceStep) || step.to <= step.from) return;
      const doc = t.docs[i];
      const $a = doc.resolve(step.from), $b = doc.resolve(step.to);
      if (!$a.parent.isTextblock || !$b.parent.isTextblock || $a.sameParent($b)) return;
      const upper = $a.parent.attrs, lower = $b.parent.attrs;
      if (!upper.markRun && !lower.markRun && LENT.every((key) => (upper[key] ?? null) === (lower[key] ?? null))) return;
      let pos = t.mapping.slice(i + 1).map(step.from, -1), below = t.mapping.slice(i).map(step.to, 1);
      for (const later of trs.slice(k + 1)) { pos = later.mapping.map(pos, -1); below = later.mapping.map(below, 1); }
      joins.push({ pos, below, upper, lower });
    });
  });
  if (!joins.length) return null;
  const tr = state.tr;
  for (const { pos, below, upper, lower } of joins) {
    const $at = tr.doc.resolve(Math.min(pos, tr.doc.content.size));
    if (!$at.parent.isTextblock || !$at.depth) continue;
    const attrs: Attrs = { ...$at.parent.attrs };
    if (upper.markRun || lower.markRun) attrs.markRun = (lower.markRun as MarkJson[] | null) ?? fontAsMarkRun(lower, upper);
    if (below >= pos && below <= $at.end()) keepLent(tr, $at.start(), pos, below, $at.end(), upper, lower, attrs);
    if (JSON.stringify(attrs) !== JSON.stringify($at.parent.attrs)) tr.setNodeMarkup($at.before(), undefined, attrs);
  }
  return tr.docChanged ? tr : null;
}

// The joined block's `attrs` lend only what suits both texts, the smaller size (the lines'
// strut) where they differ; a run that showed something else now names it.
function keepLent(tr: Transaction, start: number, pos: number, below: number, end: number, upper: Attrs, lower: Attrs, attrs: Attrs): void {
  if (below === end) return;
  const styled = blockFontSize({ type: tr.doc.resolve(pos).parent.type, attrs: { ...attrs, fontSize: null } });
  for (const key of LENT) {
    const own = upper[key] ?? null, other = lower[key] ?? null;
    if (own === other || (attrs[key] ?? null) !== own) continue;
    if (pos === start) attrs[key] = other;
    else if (key !== 'fontSize') attrs[key] = null;
    else if (own && parseFloat(String(own)) > parseFloat(String(other ?? styled))) attrs[key] = other;
    const shown = (v: unknown) => v ?? (key === 'fontSize' ? styled : null);
    for (const [from, to, v] of [[start, pos, shown(own)], [below, end, shown(other)]] as const) {
      if (v != null && v !== shown(attrs[key])) nameOnRuns(tr, from, to, key, v);
    }
  }
}

function nameOnRuns(tr: Transaction, from: number, to: number, key: typeof LENT[number], value: unknown): void {
  const type = tr.doc.type.schema.marks.textStyle;
  const asian = key === 'fontFamilyAsian' || key === 'langAsian';
  tr.doc.nodesBetween(from, to, (node, at) => {
    if (!node.isInline) return true;
    if (NO_TEXT.has(node.type.name) || (asian && node.isText && !ASIAN_SCRIPT_RE.test(node.text!))) return false;
    const own = type.isInSet(node.marks)?.attrs;
    const style = node.marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
    const named = typeof style === 'string' && style ? charStyleText(style) as Attrs : {};
    if (own?.[key] != null || named[key === 'fontSize' ? 'fontSizePt' : key] != null) return false;
    tr.addMark(Math.max(at, from), Math.min(at + node.nodeSize, to), type.create({ ...own, [key]: value }));
    return false;
  });
}
const NO_TEXT = new Set(['hardBreak', 'image', 'textBox', 'formula', 'indexEntry']);

// A block's own font attrs as a mark beside another block's, null where they agree.
function fontAsMarkRun(own: Record<string, unknown>, block: Record<string, unknown>): MarkJson[] | null {
  const attrs: Record<string, unknown> = {};
  for (const k of ['fontSize', 'fontFamily', 'fontFamilyAsian']) if (own[k] != null && own[k] !== block[k]) attrs[k] = own[k];
  return Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : null;
}

// Both word processors set a line by its own runs, so a block whose text all names its size
// or font takes the smallest size, or the one font, as its strut (the importers' rule:
// `smallestRunStrut`, `applyUniformRunFont`); text that then loses the name frees the block.
type Strut = { fontSize: string | null; fontFamily: string | null; text: boolean };
function strutOf(block: PMNode): Strut {
  const type = block.type.schema.marks.textStyle;
  let size: string | null | undefined, family: string | null | undefined, text = false;
  block.forEach((node) => {
    if (NO_TEXT.has(node.type.name)) return;
    const own = type.isInSet(node.marks)?.attrs, font = (own?.fontFamily as string | null) ?? null;
    family = family === undefined || family === font ? font : null;
    // A note's anchor wears its note class's look and carries no mark of its own.
    if (node.type.name === 'noteRef') return;
    const pt = (own?.fontSize as string | null) ?? null;
    size = size === null || !pt ? null : size === undefined || parseFloat(pt) < parseFloat(size) ? pt : size;
    text ||= node.isText;
  });
  return { fontSize: size ?? null, fontFamily: family ?? null, text };
}

function followRuns(trs: readonly Transaction[], old: EditorState, state: EditorState, recording: boolean): Transaction | null {
  if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(ySyncPluginKey) || t.getMeta(SETTLED) === 'rejected' || isUndoRedo(t) || t.getMeta('addToHistory') === false)) return null;
  let from = Infinity, to = -Infinity;
  for (const t of trs) {
    if (from <= to) { from = t.mapping.map(from, -1); to = t.mapping.map(to, 1); }
    for (const r of changedRanges(t)) { from = Math.min(from, r.from); to = Math.max(to, r.to); }
  }
  if (from > to) return null;
  const settled = trs.some((t) => t.getMeta(SETTLED));
  const tr = state.tr, back = new Mapping(trs.flatMap((t) => t.mapping.maps)).invert();
  state.doc.nodesBetween(Math.max(0, from), Math.min(to, state.doc.content.size), (node, pos) => {
    if (!node.isTextblock || !('fontSize' in node.attrs)) return true;
    const now = strutOf(node);
    // A closing line break's line is the mark's, which the block's size may stand for.
    if (!now.text || node.lastChild?.type.name === 'hardBreak') return true;
    const before = old.doc.resolve(Math.min(back.map(pos + 1), old.doc.content.size)).parent;
    const then = before.isTextblock ? strutOf(before) : null, was = then && before.textContent === node.textContent ? then : null;
    const attrs: Attrs = { ...node.attrs }, held = node.attrs.revFont as RevFont | null;
    if (now.fontSize) {
      if (parseFloat(now.fontSize) !== parseFloat(blockFontSize(node))) attrs.fontSize = now.fontSize;
    } else if (was?.fontSize && was.fontSize === node.attrs.fontSize) attrs.fontSize = held?.fontSize ?? null;
    if (now.fontFamily) {
      if (now.fontFamily !== (node.attrs.fontFamily ?? resolveStyle(styleSheet(), blockStyleName(node)).text.fontFamily)) attrs.fontFamily = now.fontFamily;
    } else if (was?.fontFamily && was.fontFamily === node.attrs.fontFamily && hasPlainFont(node)) attrs.fontFamily = held?.fontFamily ?? null;
    const lent = FONT_KEYS.filter((key) => recording && !settled && now[key] && !then?.[key] && node.attrs[key] === now[key]);
    if (lent.length || FONT_KEYS.some((key) => attrs[key] !== node.attrs[key])) tr.setNodeMarkup(pos, undefined, attrs);
    for (const key of lent) keepFont(tr, pos, node.attrs, key);
    return true;
  });
  if (!tr.docChanged) return null;
  return state.storedMarks ? tr.setStoredMarks(state.storedMarks) : tr;
}

// What the marks of a block were before recorded text took them along (`revFont`), which no
// change of the review lists: rejecting that text gives them back.
const FONT_KEYS = ['fontSize', 'fontFamily'] as const;
const HELD = [...FONT_KEYS, 'fontFamilyAsian', 'lang', 'langAsian', 'markRun'] as const;
type RevFont = { [K in typeof HELD[number]]?: unknown };
const SETTLED = 'blockFontSettled';
const TYPED = ['insertion', 'deletion'], PENDING = [...TYPED, 'formatChange'];
const changes = (block: PMNode, kinds = PENDING) => block.children.reduce((n, c) => n + c.marks.filter((m) => kinds.includes(m.type.name)).length, 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// A record of the block's own holds all its attrs, these with them.
function keepFont(tr: Transaction, pos: number, before: Attrs, key: typeof HELD[number]): void {
  const { revFont, revFormat } = tr.doc.nodeAt(pos)!.attrs;
  if (!(revFormat as { old?: unknown } | null)?.old && !(key in (revFont ?? {}))) tr.setNodeAttribute(pos, 'revFont', { ...revFont, [key]: before[key] ?? null });
}

// `tr` sets the marks of blocks as a consequence of an edit, moving nothing; unrecorded,
// that stays.
function holdFonts(tr: Transaction | null, trs: readonly Transaction[], recording: boolean): Transaction | null {
  if (!tr || trs.some((t) => t.getMeta(SETTLED))) return tr;
  const { storedMarks, storedMarksSet } = tr;
  const blocks = new Set(tr.steps.flatMap((step) => (step instanceof ReplaceAroundStep ? [step.from] : [])));
  for (const pos of blocks) {
    const before = tr.docs[0].nodeAt(pos), now = tr.doc.nodeAt(pos);
    if (!before?.isTextblock || !now?.isTextblock || !('revFont' in now.attrs) || !(recording || now.attrs.revFont)) continue;
    const strut: Attrs = strutOf(now);
    for (const key of HELD) {
      if (same(before.attrs[key], now.attrs[key])) continue;
      const held = tr.doc.nodeAt(pos)!.attrs.revFont as RevFont | null;
      if (recording && !(held && key in held)) keepFont(tr, pos, before.attrs, key);
      else if (held && key in held && (!recording || (!strut[key] && same(held[key], now.attrs[key]) && !changes(now, TYPED)))) {
        const { [key]: _back, ...rest } = held;
        tr.setNodeAttribute(pos, 'revFont', Object.keys(rest).length ? rest : null);
      }
    }
  }
  return storedMarksSet ? tr.setStoredMarks(storedMarks) : tr;
}

// As `blockFormat` writes them: no key for what is not set.
const withKey = (attrs: Attrs, key: string, value: unknown): Attrs => {
  const { [key]: _was, ...rest } = attrs;
  return value == null ? rest : { ...rest, [key]: value };
};

/** Settles the marks of the blocks whose changes a review took from `doc` to `tr.doc`. */
export function settleFonts(tr: Transaction, doc: PMNode, map: (pos: number) => number, accept: boolean): void {
  tr.setMeta(SETTLED, accept ? 'accepted' : 'rejected');
  doc.descendants((before, pos) => {
    if (!before.isTextblock || !('revFont' in before.attrs)) return true;
    const held = before.attrs.revFont as RevFont | null, count = changes(before);
    if (!count && !held) return true;
    // By its content: a format put back rebuilds the block around it.
    const $in = tr.doc.resolve(map(pos + 1)), now = $in.parent;
    if ($in.parentOffset || !now.isTextblock || !('revFont' in now.attrs)) return true;
    const at = $in.before();
    const left = changes(now), strut: Attrs = strutOf(now), then: Attrs = strutOf(before), text = now.content.size > 0;
    if (!accept && (count || !text)) for (const key of HELD) {
      const run = (FONT_KEYS as readonly string[]).includes(key);
      let value = now.attrs[key];
      if (held && key in held) { if (!left || (run && !strut[key])) value = held[key]; }
      else if (run && text && strut[key] !== then[key]) {
        if (strut[key]) value = key === 'fontSize' && parseFloat(String(strut[key])) === parseFloat(blockFontSize(now)) ? value : strut[key];
        else if (then[key] === value) value = null;
      }
      if (!same(value, now.attrs[key])) tr.setNodeAttribute(at, key, value ?? null);
      // A record the block took since holds what it had followed the text to.
      const format = tr.doc.nodeAt(at)!.attrs.revFormat as { old?: { attrs: Attrs } } | null;
      if (held && key in held && format?.old && same(format.old.attrs[key], now.attrs[key]) && !same(value, now.attrs[key])) {
        tr.setNodeAttribute(at, 'revFormat', { ...format, old: { ...format.old, attrs: withKey(format.old.attrs, key, value) } });
      }
    }
    if (now.attrs.revFont && (!left || (accept && left < count))) tr.setNodeAttribute(at, 'revFont', null);
    return true;
  });
}

// Text that shows the block's font, since it names none.
function hasPlainFont(block: PMNode): boolean {
  const type = block.type.schema.marks.textStyle;
  let found = false;
  block.forEach((node) => { found ||= node.isText && !type.isInSet(node.marks)?.attrs.fontFamily; });
  return found;
}

// Font of the paragraph mark (Word's w:pPr/w:rPr, ODF the paragraph's own text
// properties): the block's CSS strut, so it sets every line's minimum height and what
// text typed into an empty one looks like. Size is a CSS length; null = style default.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockFontSize: {
      setBlockFontSize: (size: string | null) => ReturnType;
    };
  }
}

const CSS_SIZE = /^(?=.*[1-9])\d*\.?\d+[a-z%]+$/i;

export const BlockFontSize = Extension.create({
  name: 'blockFontSize',

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const v = element.getAttribute('data-block-font-size') ?? '';
              return CSS_SIZE.test(v) ? v : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const size = String(attributes.fontSize ?? '');
              if (!CSS_SIZE.test(size)) return {};
              return {
                'data-block-font-size': size,
                style: `font-size: ${size}`,
              };
            },
          },
          fontFamily: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-block-font-family') || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.fontFamily) return {};
              const family = String(attributes.fontFamily);
              // Single spacing is this family's natural line height; the paragraph's own
              // spacing factor multiplies it (editor.css).
              return {
                'data-block-font-family': family,
                style: [...fontPairDeclarations(family, attributes.fontFamilyAsian as string | null), ...naturalLineDeclarations(family, true)].join('; '),
              };
            },
          },
          // The mark's own formatting where the block has text (markRun.ts): marks as a run
          // carries them, beyond the attrs above. Its size sets a line holding only the mark,
          // the one past a closing line break (the `pm-mark-line` widget below).
          markRun: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              try {
                const v = JSON.parse(element.getAttribute('data-mark-run') ?? 'null');
                return Array.isArray(v) && v.length ? v : null;
              } catch { return null; }
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const run = attributes.markRun as MarkJson[] | null;
              if (!Array.isArray(run) || !run.length) return {};
              return { 'data-mark-run': JSON.stringify(run) };
            },
          },
          revFont: { default: null, rendered: false },
          fontFamilyAsian: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-block-font-family-asian') || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.fontFamilyAsian) return {};
              const family = String(attributes.fontFamilyAsian);
              // With a western font too, that attribute renders the pair.
              return attributes.fontFamily
                ? { 'data-block-font-family-asian': family }
                : { 'data-block-font-family-asian': family, style: fontPairDeclarations(null, family).join('; ') };
            },
          },
        },
      },
    ];
  },

  // A line holding only a mark of its own size, after a closing line break, is set by the
  // mark: a zero-width widget in that size there (no CSS reaches the caret line's BR's
  // height). Found per top-level block, cached by node.
  addProseMirrorPlugins() {
    const cache = new WeakMap<PMNode, [number, string][]>();
    const ends = (block: PMNode): [number, string][] => {
      const out: [number, string][] = [];
      const visit = (n: PMNode, at: number) => {
        const size = markSizeOf(n.attrs.markRun as MarkJson[] | null);
        if (size && n.lastChild?.type.name === 'hardBreak') out.push([at + n.nodeSize - 1, size]);
      };
      if (block.isTextblock) visit(block, 0);
      else block.descendants((n, pos) => { if (n.isTextblock) { visit(n, pos + 1); return false; } return true; });
      return out;
    };
    const widgets = (block: PMNode, pos: number, decos: Decoration[]) => {
      let own = cache.get(block);
      if (!own) cache.set(block, (own = ends(block)));
      for (const [at, size] of own) {
        decos.push(Decoration.widget(pos + at, () => {
          const span = document.createElement('span');
          span.className = 'pm-mark-line';
          span.style.fontSize = size;
          span.textContent = '​';
          return span;
        }, { side: -1, marks: [], key: `mark-line-${size}` }));
      }
    };
    const build = (doc: PMNode) => {
      const decos: Decoration[] = [];
      doc.forEach((block, pos) => widgets(block, pos, decos));
      return DecorationSet.create(doc, decos);
    };
    // An edit reads again only the top-level blocks it touched, so a key in a long
    // document walks one block, not all of them.
    const update = (tr: Transaction, set: DecorationSet) => {
      const doc = tr.doc;
      const [range] = changedRanges(tr);
      if (!range) return build(doc);
      const size = doc.content.size;
      const $from = doc.resolve(Math.max(0, Math.min(range.from, size)));
      const $to = doc.resolve(Math.max(0, Math.min(range.to, size)));
      const from = $from.depth ? $from.before(1) : $from.pos, to = $to.depth ? $to.after(1) : $to.pos;
      const decos: Decoration[] = [];
      doc.nodesBetween(from, to, (block, pos) => { widgets(block, pos, decos); return false; });
      const mapped = set.map(tr.mapping, doc);
      return mapped.remove(mapped.find(from, to)).add(doc, decos);
    };
    const recorder = this.editor.extensionManager.extensions.find((e) => e.name === 'trackChanges');
    const recording = () => !!recorder?.options.recording();
    return [new Plugin({
      key: markLineKey,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, set) => (tr.docChanged ? update(tr, set) : set),
      },
      props: { decorations: (state) => markLineKey.getState(state) },
      appendTransaction: (trs, _old, state) => holdFonts(joinedBlocks(trs, state), trs, recording()),
    }), new Plugin({
      // After a join's own marks, and before the caret takes its block's.
      appendTransaction: (trs, _old, state) => trs.some((t) => t.getMeta(SETTLED) === 'rejected') ? null : holdFonts(emptiedBlocks(trs, state), trs, recording()),
    }), new Plugin({
      // Its own plugin, so a join appended above does not hide the caret's move from it.
      // It answers a shared doc's redraw too, which drops the caret's stored marks.
      appendTransaction: (trs, old, state) => holdFonts(emptyMarkTransaction(trs, old, state), trs, recording()),
    }), new Plugin({
      appendTransaction: (trs, old, state) => holdFonts(followRuns(trs, old, state, recording()), trs, recording()),
    }), plainPaste(this.editor)];
  },

  addCommands() {
    return {
      // Over a range, a mark set or taken off reaches the paragraph marks of the empty blocks
      // in it (emptyMark.ts), which hold no text for the mark to land on.
      setMark: (typeOrName, attributes = {}) => (props) => {
        const done = core.setMark(typeOrName, attributes)(props);
        if (!props.dispatch || props.tr.selection.empty) return done;
        const type = getMarkType(typeOrName, props.state.schema);
        const marked = markEmptyPieces(props.tr, (marks, $pos) =>
          ($pos.parent.type.allowsMarkType(type) ? type.create({ ...type.isInSet(marks)?.attrs, ...attributes }).addToSet(marks) : marks));
        return done || marked > 0;
      },
      unsetMark: (typeOrName, options) => (props) => {
        const done = core.unsetMark(typeOrName, options)(props);
        if (props.dispatch && !props.tr.selection.empty) {
          const type = getMarkType(typeOrName, props.state.schema);
          markEmptyPieces(props.tr, (marks) => type.removeFromSet(marks));
        }
        return done;
      },
      // A size set over the whole block reaches its mark too, as a selection holding it does.
      setBlockFontSize: (size: string | null) => ({ tr, dispatch }) => {
        let found = false;
        for (const { $from, $to } of tr.selection.ranges) {
          tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
            if (!this.options.types.includes(node.type.name)) return;
            found = true;
            if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, fontSize: size, markRun: withoutMarkSize(node.attrs.markRun) });
          });
        }
        return found;
      },
    };
  },
});
