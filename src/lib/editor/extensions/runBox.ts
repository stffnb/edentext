import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode, Mark } from '@tiptap/pm/model';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { blockStyleOf, charStyleText, currentSheet } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { parseBorderAttr } from './tableCellBorders';
import { normalizeTextScale } from './textEffects';
import { normalizeColor } from '../../utils/color';
import type { TextProps } from '../../styles/styleSheet';

// A paragraph or character style's glyph width, raise, superscript, box, highlight,
// underline and strikethrough (TextProps), drawn on its text by inline decorations rather
// than on the block or the style's span: each piece of text gets one box of what the run,
// else its character style, else its paragraph style says, so a run's own value is absolute
// and it can switch a style's off, as in both formats. Under one, the run's own CSS stands
// down (editor.css); a run's own underline or strike mark still draws its own line.

export const runBoxKey = new PluginKey<DecorationSet>('runBox');

type Layer = Pick<TextProps, 'textScale' | 'textPosition' | 'textBorder' | 'textBorderPadding' | 'highlight' | 'vertAlign' | 'underline' | 'strike'>;
const KEYS = ['textScale', 'textPosition', 'textBorder', 'highlight', 'vertAlign', 'underline', 'strike'] as const;
const hasAny = (t: Layer) => KEYS.some((k) => t[k] != null);

// What a piece draws; an empty value draws nothing of its kind.
type Box = { scale: number; pos: number; va: string; sp: boolean; border: string; pad: number; bg: string; lines: string };

function boxOf(marks: readonly Mark[], chr: Layer, para: Layer): Box | null {
  if (!hasAny(chr) && !hasAny(para)) return null;
  const own = marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
  const sub = marks.some((m) => m.type.name === 'subscript'), sup = marks.some((m) => m.type.name === 'superscript');
  const pick = <K extends keyof Layer>(k: K): Layer[K] => chr[k] ?? para[k];
  // Width, raise and superscript are drawn together, as one box can only be placed once.
  const sp = [chr, para].some((l) => l.textScale != null || l.textPosition != null || l.vertAlign != null);
  const scale = (normalizeTextScale(own.textScale ?? pick('textScale')) ?? 100) / 100;
  const pos = Number(own.textPosition ?? pick('textPosition')) || 0;
  const va = sup ? 'superscript' : sub ? 'subscript' : own.textPosition != null ? 'baseline' : pick('vertAlign') ?? 'baseline';
  // A run's own box or highlight (or its 'none') is drawn by its own span or mark.
  const ownBox = own.textBorder != null, ownBg = marks.some((m) => m.type.name === 'highlight');
  const b = ownBox ? null : parseBorderAttr(pick('textBorder') ?? null);
  const border = b && b !== 'none' ? `${b.widthPt}pt ${b.line} ${b.color}` : '';
  const pad = border ? Number(chr.textBorder != null ? chr.textBorderPadding : para.textBorderPadding) || 0 : 0;
  const bg = ownBg ? '' : normalizeColor(pick('highlight')) ?? '';
  // A run's own line mark draws itself; its off attr leaves the style's undrawn.
  const has = (name: string) => marks.some((m) => m.type.name === name);
  const lines = [!has('underline') && own.noUnderline !== true && pick('underline') && 'underline',
    !has('strike') && own.noStrike !== true && pick('strike') && 'line-through'].filter(Boolean).join(' ');
  if (!sp && !border && !bg && !lines) return null;
  return { scale, pos, va, sp, border, pad, bg, lines };
}

const sameEdge = (a: Box | null, b: Box | null) => !!a && !!b && !!a.border && a.border === b.border && a.pad === b.pad;

function attrsOf(b: Box, open: boolean, close: boolean): Record<string, string> {
  const cls = ['rb'];
  const style: string[] = [];
  if (b.sp) {
    cls.push('rb-sp');
    if (b.va !== 'baseline') cls.push(b.va === 'superscript' ? 'rb-sup' : 'rb-sub');
    // A scaled box's own lengths are zoomed with it, so its raise is divided back.
    if (b.scale !== 1) { cls.push('rb-scale'); style.push(`--rb-scale:${b.scale}`); }
    if (b.pos) style.push(`vertical-align:${Math.round((b.pos / b.scale) * 1000) / 1000}pt`);
  }
  if (b.border) {
    style.push(`border:${b.border}`, `padding:${b.pad}pt`);
    // Adjacent pieces in one box draw it as one, as LibreOffice merges a run's borders.
    if (!open) style.push('border-inline-start:none', 'padding-inline-start:0');
    if (!close) style.push('border-inline-end:none', 'padding-inline-end:0');
  }
  if (b.bg) style.push(`background-color:${b.bg}`);
  if (b.lines) style.push(`text-decoration-line:${b.lines}`);
  return { class: cls.join(' '), ...(style.length ? { style: style.join(';') } : {}) };
}

// A scaled box is one inline-block, so it is cut after each word's spaces: the line can
// still break between words.
function words(text: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /\s*\S+\s*|\s+/g;
  for (let m; (m = re.exec(text));) out.push([m.index, m.index + m[0].length]);
  return out;
}

function blockBoxes(block: PmNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  const chars = new Map<string, Layer>();
  const visit = (tb: PmNode, base: number) => {
    const para = blockStyleOf(tb).text as Layer;
    const pieces: { from: number; to: number; box: Box }[] = [];
    tb.forEach((node, off) => {
      if (!node.isText) return;
      const cs = node.marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
      let chr: Layer = {};
      if (typeof cs === 'string' && cs) {
        if (!chars.has(cs)) chars.set(cs, charStyleText(cs) as Layer);
        chr = chars.get(cs)!;
      }
      const box = boxOf(node.marks, chr, para);
      if (!box) return;
      const from = base + off;
      if (box.scale !== 1) for (const [a, b] of words(node.text ?? '')) pieces.push({ from: from + a, to: from + b, box });
      else pieces.push({ from, to: from + node.nodeSize, box });
    });
    pieces.forEach((p, i) => {
      const prev = pieces[i - 1], next = pieces[i + 1];
      const open = !(prev && prev.to === p.from && sameEdge(prev.box, p.box));
      const close = !(next && next.from === p.to && sameEdge(next.box, p.box));
      out.push({ from: p.from, to: p.to, attrs: attrsOf(p.box, open, close), inline: true });
    });
  };
  if (block.isTextblock) visit(block, 1);
  else block.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    visit(node, pos + 2);
    return false;
  });
  return out;
}

// Whether any style of the sheet draws one of these, so a document without one costs nothing.
function anyBoxed(): boolean {
  const s = currentSheet();
  return [...Object.values(s.paragraph), ...Object.values(s.character ?? {})].some((st) => hasAny(st.text as Layer));
}

export const RunBox = Extension.create({
  name: 'runBox',

  addProseMirrorPlugins() {
    let cache = new WeakMap<PmNode, BlockDeco[]>();
    let on = anyBoxed();
    const build = (doc: PmNode) => (on ? DecorationSet.create(doc, blockDecorations(doc, cache, blockBoxes)) : DecorationSet.empty);
    return [new Plugin<DecorationSet>({
      key: runBoxKey,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, old) => {
          if (tr.getMeta(SHEET_CHANGED)) {
            cache = new WeakMap();
            on = anyBoxed();
            return build(tr.doc);
          }
          return tr.docChanged ? build(tr.doc) : old;
        },
      },
      props: { decorations: (state) => runBoxKey.getState(state) },
    })];
  },
});
