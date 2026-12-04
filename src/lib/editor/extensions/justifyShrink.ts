import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isPaginating, isSplitPane } from './pageBreaks';

// LibreOffice's JustifyLinesWithShrinking (on for a DOCX in compatibilityMode 15): a justified
// line may take the next words by shrinking its spaces to 75%, when that deviates less than
// expanding them would (portxt.cxx, expansion weighted 1/1.7). CSS only expands, so such a
// line gets a negative word-spacing that lets it hold them; justification then fills it.

export const justifyShrinkKey = new PluginKey<DecorationSet>('justifyShrink');

// The lines' choice, in px: `words` natural widths, `spaces[i]` what follows word i (0 after a
// hyphen a line may break at), `blanks[i]` its count of spaces, `widths[k]` what line k holds.
// Returns each line's first word and how much each of its spaces shrinks.
export interface ShrinkLine { start: number; shrink: number }
export function shrinkBreaks(words: number[], spaces: number[], blanks: number[], widths: number[], shrinking = true): ShrinkLine[] {
  const out: ShrinkLine[] = [];
  const EPS = 0.05;
  for (let a = 0; a < words.length;) {
    const avail = widths[Math.min(out.length, widths.length - 1)];
    const fill = (limit: number) => {
      let b = a + 1;
      let w = words[a];
      while (b < words.length && w + spaces[b - 1] + words[b] <= limit + EPS) { w += spaces[b - 1] + words[b]; b++; }
      return { b, w };
    };
    const nat = fill(avail);
    const line = { start: a, shrink: 0 };
    const count = (b: number) => blanks.slice(a, b - 1).reduce((x, y) => x + y, 0);
    const real = count(nat.b);
    if (shrinking && nat.b < words.length && real > 0) {
      const at = blanks.findIndex((x, i) => i >= a && x > 0);
      const s = spaces[at] / blanks[at];
      const ext = fill(avail + (real + 1) * s * 0.25);
      const n = count(ext.b);
      const over = ext.w - avail;
      if (ext.b > nat.b && over > 0) {
        const normal = s + (avail - nat.w) / real;
        const z0 = s / (s - over / n);
        const z1 = 1 + (normal - s) / 1.7 / s;
        if (z1 >= z0) { out.push({ start: a, shrink: over / n }); a = ext.b; continue; }
      }
    }
    out.push(line);
    a = nat.b;
  }
  return out;
}

let canvas: CanvasRenderingContext2D | null = null;
const spaceCache = new Map<string, number>();
function spaceWidth(el: Element): number {
  const cs = getComputedStyle(el);
  const font = cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  let w = spaceCache.get(font);
  canvas ??= document.createElement('canvas').getContext('2d');
  if (w == null && canvas) { canvas.font = font; w = canvas.measureText(' ').width; spaceCache.set(font, w); }
  return (w ?? 0) + (parseFloat(cs.letterSpacing) || 0);
}

type Span = [from: number, to: number, px: number];
type Word = { from: number; to: number; blanks: number };

// The words of a block (runs between plain spaces or after a hyphen between letters, an
// inline atom inside one), or null where the model does not hold: a tab or a line break.
function wordsOf(node: PmNode, pos: number): Word[] | null {
  const out: Word[] = [];
  let cur: Word | null = null;
  let ok = true;
  node.forEach((child, offset) => {
    const at = pos + 1 + offset;
    if (!child.isText) {
      if (child.type.name === 'hardBreak' || child.type.name === 'tab') ok = false;
      // A picture or a text box stands beside the text, not in a word.
      if (child.type.name === 'image' || child.type.name === 'textBox') { if (cur) out.push(cur); cur = null; return; }
      if (cur) cur.to = at + child.nodeSize; else cur = { from: at, to: at + child.nodeSize, blanks: 0 };
      return;
    }
    const text = child.text ?? '';
    if (text.includes('\t')) ok = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ') { if (cur) { out.push(cur); cur = null; } if (out.length) out[out.length - 1].blanks++; continue; }
      if (cur) cur.to = at + i + 1; else cur = { from: at + i, to: at + i + 1, blanks: 0 };
      if (text[i] === '-' && /\p{L}/u.test(text[i - 1] ?? '') && /\p{L}/u.test(text[i + 1] ?? '')) { out.push(cur); cur = null; }
    }
  });
  if (cur) out.push(cur);
  return ok ? out : null;
}

function rectOf(view: EditorView, from: number, to: number): DOMRect[] {
  const a = view.domAtPos(from, 1);
  const b = view.domAtPos(to, -1);
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return Array.from(r.getClientRects()).filter((x) => x.width > 0 || x.height > 0);
}

// One block's shrunk lines as spans relative to the block, or [] where the block's own
// layout does not follow the greedy model (a float beside it, a list label in the line).
function measureBlock(view: EditorView, node: PmNode, pos: number, el: HTMLElement, scale: number, hasOwn: boolean): Span[] {
  const words = wordsOf(node, pos);
  if (!words || words.length < 2) return [];
  const rects: { left: number; right: number }[] = [];
  for (const w of words) {
    const rs = rectOf(view, w.from, w.to);
    if (!rs.length) return [];
    // An inline atom brings its own box beside its text's; a word on two lines is out.
    if (rs.some((r, i) => i > 0 && r.right < rs[i - 1].left + 1 && r.top > rs[i - 1].top)) return [];
    rects.push({ left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) });
  }
  const spaces = words.map((w) => {
    if (!w.blanks) return 0;
    const d = view.domAtPos(w.to, 1);
    const host = d.node.nodeType === 3 ? d.node.parentElement : (d.node as Element);
    return host ? spaceWidth(host) * w.blanks : 0;
  });
  const widths = rects.map((r) => (r.right - r.left) / scale);
  const cs = getComputedStyle(el);
  const content = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const indent = parseFloat(cs.textIndent) || 0;
  const avail = [content - indent, content];
  const actual: number[] = [0];
  for (let i = 1; i < rects.length; i++) if (rects[i].left < rects[i - 1].right - 1) actual.push(i);
  const blanks = words.map((w) => w.blanks);
  if (!hasOwn) {
    const greedy = shrinkBreaks(widths, spaces, blanks, avail, false).map((l) => l.start);
    if (greedy.join() !== actual.join()) return [];
  }
  const lines = shrinkBreaks(widths, spaces, blanks, avail);
  const out: Span[] = [];
  lines.forEach((l, k) => {
    if (!l.shrink) return;
    const end = k + 1 < lines.length ? lines[k + 1].start - 1 : words.length - 1;
    out.push([words[l.start].from - pos, words[end].to - pos, Math.round((l.shrink + 0.02) * 100) / 100]);
  });
  return out;
}

export const JustifyShrink = Extension.create({
  name: 'justifyShrink',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let forced = 0;
    let seenForced = 0;
    // A block's spans hold while the block and the layout widths do.
    let cache = new WeakMap<PmNode, Span[]>();
    // What the edits since the last pass touched, in `dirtyDoc`; outside it the mapped set
    // still holds. `full` re-walks the whole document (a forced recalc, the first pass).
    let dirty: { from: number; to: number } | null = null;
    let dirtyDoc: PmNode | null = null;
    let full = true;
    return [
      new Plugin<DecorationSet>({
        key: justifyShrinkKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(justifyShrinkKey) as DecorationSet | undefined;
            if (next) return next;
            if (tr.getMeta(FORCE_PAGE_RECALC) && !tr.getMeta(LAYOUT_ANSWER)) forced++;
            if (!tr.docChanged) return old;
            const mapping = decoMapping(tr);
            let from = dirty ? mapping.map(dirty.from, -1) : Infinity;
            let to = dirty ? mapping.map(dirty.to, 1) : -Infinity;
            mapping.maps.forEach((m, i) => m.forEach((_a, _b, s, e) => {
              const rest = mapping.slice(i + 1);
              from = Math.min(from, rest.map(s, -1));
              to = Math.max(to, rest.map(e, 1));
            }));
            dirty = { from, to };
            dirtyDoc = tr.doc;
            return old.map(mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => justifyShrinkKey.getState(state),
        },
        view(view) {
          if (isSplitPane(view) || !view.editable) return {};
          const calculate = () => {
            rafId = null;
            const paper = view.dom.closest('.paper');
            const on = !!paper?.hasAttribute('data-justify-shrink');
            const live = justifyShrinkKey.getState(view.state) ?? DecorationSet.empty;
            if (!on) {
              full = true;
              if (live !== DecorationSet.empty && live.find().length) {
                view.dispatch(view.state.tr.setMeta(justifyShrinkKey, DecorationSet.empty).setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true).setMeta('addToHistory', false));
              }
              return;
            }
            const dom = view.dom as HTMLElement;
            const scale = dom.offsetWidth ? dom.getBoundingClientRect().width / dom.offsetWidth : 1;
            if (!scale) return;
            const doc = view.state.doc;
            // Whole top-level blocks around what changed: the spans a block yields are its own.
            let from = 0, to = doc.content.size;
            if (!full && dirtyDoc === doc) {
              if (!dirty) return;
              const $a = doc.resolve(Math.max(0, Math.min(dirty.from, to)));
              const $b = doc.resolve(Math.max(0, Math.min(dirty.to, to)));
              from = $a.depth ? $a.before(1) : $a.pos;
              to = $b.depth ? $b.after(1) : $b.pos;
            }
            const decos: Decoration[] = [];
            try {
              doc.nodesBetween(from, to, (node, pos) => {
                if (!node.isTextblock) return true;
                let spans = cache.get(node);
                if (!spans) {
                  const el = view.nodeDOM(pos);
                  if (!(el instanceof HTMLElement)) return false;
                  const cs = getComputedStyle(el);
                  if (cs.textAlign !== 'justify' || cs.direction === 'rtl') return false;
                  spans = measureBlock(view, node, pos, el, scale, live.find(pos, pos + node.nodeSize).length > 0);
                  cache.set(node, spans);
                }
                for (const [f, t, px] of spans) decos.push(Decoration.inline(pos + f, pos + t, { style: `word-spacing:-${px}px` }, { px }));
                return false;
              });
            } catch { return; }
            full = false;
            dirty = null;
            const was = live.find(from, to);
            const same = was.length === decos.length && was.every((d, i) => d.from === decos[i].from && d.to === decos[i].to && d.spec.px === decos[i].spec.px);
            if (same) return;
            const tr = view.state.tr.setMeta(justifyShrinkKey, live.remove(was).add(doc, decos)).setMeta('addToHistory', false);
            // A pass still to come measures these spans anyway: an edit's waits for a pause in
            // the typing, and forcing one would cost a whole pass a keystroke.
            if (!isPaginating(view)) tr.setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true);
            view.dispatch(tr);
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          schedule();
          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced) return;
              if (forced !== seenForced) { cache = new WeakMap(); full = true; }
              seenForced = forced;
              schedule();
            },
            destroy() {
              if (rafId !== null) cancelAnimationFrame(rafId);
            },
          };
        },
      }),
    ];
  },
});
