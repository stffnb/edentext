// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Vertical text for html2canvas, which knows no writing-mode and drew the letters upright over
// one another: in the page copy each vertical block's text is laid out level, as long and as
// wide as it was, and the whole is turned by a transform, which html2canvas does draw.

const vertical = (mode: string) => /^(vertical|sideways)-/.test(mode);
// What stands upright in vertical text: pictures, formulas (their writing-mode is always
// horizontal) and frames, whose own text runs vertically again.
const ATOM = 'math, img, svg, canvas, .image-node, .textbox-node';
const SIDES = [['block-start', 'top'], ['inline-end', 'right'], ['block-end', 'bottom'], ['inline-start', 'left']] as const;

// Characters vertical text sets upright (UAX #50, U and Tu); the rest lies on its side.
const UPRIGHT = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Bopomofo}\p{sc=Yi}\p{Extended_Pictographic}\u3001\u3002\u3003\u3012\u3013\u3200-\u33ff\uff01-\uff07\uff0a-\uff0c\uff0e-\uff19\uff1f-\uff3a\uff3c\uff3e\uff40-\uff5a]/u;
// Those of them that sit in the cell's upper right corner there, not its lower left (Tu).
const CORNER = /[\u3001\u3002\uff0c\uff0e]/;

type Css = [string, string][];
const put = (el: HTMLElement | SVGElement, css: Css) => { for (const [k, v] of css) el.style.setProperty(k, v, 'important'); };

/** The rect as it lay before the turn: x along the line, y across the lines. */
export const levelRect = (r: DOMRect, turn: number) => (turn > 0
  ? new DOMRect(r.top, -r.right, r.height, r.width) : new DOMRect(-r.bottom, r.left, r.height, r.width));

// The parts of `el` that follow its lines: all but what is inside an upright part.
function flowParts(el: Element, parts: HTMLElement[] = [], atoms: (HTMLElement | SVGElement)[] = []) {
  for (const kid of Array.from(el.children) as HTMLElement[]) {
    if (kid.matches(ATOM)) atoms.push(kid);
    else { parts.push(kid); flowParts(kid, parts, atoms); }
  }
  return { parts, atoms };
}

// A box's logical sizes and spacing, as the level box has them.
function levelCss(el: HTMLElement): Css {
  const cs = getComputedStyle(el), get = (p: string) => cs.getPropertyValue(p);
  if (cs.display === 'none' || cs.display === 'contents') return [];
  const css: Css = [];
  for (const [from, to] of SIDES) {
    css.push([`margin-${to}`, get(`margin-${from}`)], [`padding-${to}`, get(`padding-${from}`)]);
    for (const k of ['width', 'style', 'color']) css.push([`border-${to}-${k}`, get(`border-${from}-${k}`)]);
  }
  if (cs.display !== 'inline') css.push(['width', get('inline-size')], ['height', get('block-size')], ['min-width', '0'], ['min-height', '0'], ['max-width', 'none']);
  // What stands moved within its cell or box (editor.css) is moved along and across its level lines.
  if (cs.position === 'relative' && vertical(cs.writingMode)) {
    const up = cs.writingMode === 'sideways-lr', x = parseFloat(cs.left) || 0, y = parseFloat(cs.top) || 0;
    css.push(['left', `${up ? -y : y}px`], ['top', `${up ? x : -x}px`], ['right', 'auto'], ['bottom', 'auto']);
  }
  return css;
}

// Where each line but the first begins, as [text, offset], in the blocks of text under `el`.
type Breaks = Map<Text, number[]>;
function lineBreaks(el: HTMLElement, turn: number): Map<HTMLElement, Breaks> {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => (
    n.parentElement!.closest(ATOM) && !n.parentElement!.closest(ATOM)!.contains(el) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  const out = new Map<HTMLElement, Breaks>(), range = document.createRange();
  let block: HTMLElement | null = null, last: DOMRect | null = null;
  for (let n; (n = walker.nextNode() as Text | null);) {
    let up = n.parentElement!;
    while (up !== el && getComputedStyle(up).display.startsWith('inline')) up = up.parentElement!;
    if (up !== block) { block = up; last = null; out.set(up, new Map()); }
    for (let i = 0; i < n.length; i++) {
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const own = range.getBoundingClientRect(), r = turn ? levelRect(own, turn) : own;
      if (!r.width || !r.height) continue;
      if (last && Math.min(last.bottom, r.bottom) - Math.max(last.top, r.top) < Math.min(last.height, r.height) / 2) {
        const at = out.get(up)!;
        at.set(n, [...(at.get(n) ?? []), i]);
      }
      last = r;
    }
  }
  return out;
}

// A block whose lines came out otherwise (the two ways round measure a letter apart by a
// fraction of a pixel) breaks where the page breaks it.
function pinBreaks(block: HTMLElement, breaks: Breaks): void {
  const cs = getComputedStyle(block);
  put(block, [['white-space', 'pre'], ...(cs.textAlign === 'justify' ? [['text-align-last', 'justify']] as Css : [])]);
  for (const [text, at] of breaks) for (const i of [...at].reverse()) text.splitText(i).before(document.createElement('br'));
}
const sameBreaks = (a: Breaks, b: Breaks | undefined) => {
  const key = (m?: Breaks) => [...(m ?? [])].map(([t, at]) => at.map((i) => `${i} ${t.data.slice(i, i + 8)}`).join()).join('|');
  return key(a) === key(b);
};

// Each upright character gets a turn back about its middle. An inline box takes no transform
// in the browser, so the lines stay; html2canvas applies it all the same.
function standUpright(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n; (n = walker.nextNode());) if (UPRIGHT.test((n as Text).data) && !n.parentElement!.closest('math, svg')) texts.push(n as Text);
  for (const text of texts) {
    const out = document.createDocumentFragment();
    let plain = '';
    for (const ch of text.data) {
      if (!UPRIGHT.test(ch)) { plain += ch; continue; }
      if (plain) out.append(plain);
      plain = '';
      const span = document.createElement('span');
      span.dataset.upright = CORNER.test(ch) ? 'corner' : '';
      span.textContent = ch;
      out.append(span);
    }
    if (plain) out.append(plain);
    text.replaceWith(out);
  }
}

/** Lays every vertical block under `root` out level; the returned function then turns them,
 *  once whatever measures the copy's boxes is done. */
export function levelTurned(root: HTMLElement): () => void {
  const still = document.createElement('style');
  still.textContent = '[data-pdf-export] * { transform: none !important; }';
  document.head.append(still);
  const turns: (() => void)[] = [];
  try {
    const all = Array.from(root.querySelectorAll<HTMLElement>('.tiptap *')).filter((el) => {
      if (el instanceof SVGElement || el.closest('math') || !vertical(getComputedStyle(el).writingMode)) return false;
      const up = el.parentElement!;
      return !vertical(getComputedStyle(up).writingMode) || el.matches('.textbox-content');
    });
    // A header repeated over a cell's empty rest is level already and stays out of its text.
    const heads = all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-rest-head]'), (head) => ({ el, head })));
    for (const { head } of heads) head.remove();
    // Everything is measured before the first box changes.
    const blocks = all.map((el) => {
      const cs = getComputedStyle(el), box = el.getBoundingClientRect(), px = (p: string) => parseFloat(cs.getPropertyValue(p)) || 0;
      const turn = cs.writingMode === 'sideways-lr' ? -90 : 90;
      const left = box.left + el.clientLeft + px('padding-left'), top = box.top + el.clientTop + px('padding-top');
      const w = el.clientWidth - px('padding-left') - px('padding-right'), h = el.clientHeight - px('padding-top') - px('padding-bottom');
      // Where the lines begin across the block: a cell or box may set them in its middle or end.
      const first = Array.from(el.children).find((k) => { const c = getComputedStyle(k); return c.display !== 'none' && !c.display.startsWith('inline') && c.position !== 'absolute' && c.float === 'none'; });
      let start = 0;
      if (first) {
        const r = first.getBoundingClientRect(), gap = parseFloat(getComputedStyle(first).getPropertyValue('margin-block-start')) || 0;
        start = (turn > 0 ? left + w - r.right : r.left - left) - gap;
      }
      const { parts, atoms } = flowParts(el);
      return {
        el, turn, w, h, start, breaks: lineBreaks(el, turn), box, cell: cs.display === 'table-cell', mixed: cs.writingMode.startsWith('vertical') && cs.textOrientation !== 'sideways',
        parts: parts.map((p) => [p, levelCss(p)] as const),
        atoms: atoms.map((a) => { const r = a.getBoundingClientRect(); return { a, w: r.width, h: r.height, css: a instanceof HTMLElement ? levelCss(a).filter(([k]) => k.startsWith('margin')) : [] }; }),
      };
    });
    for (const { el, turn, w, h, start, box, cell, mixed, parts, atoms } of blocks) {
      for (const [p, css] of parts) put(p, css);
      for (const { a, w: aw, h: ah, css } of atoms) {
        if (getComputedStyle(a).position === 'absolute' || !aw || !ah) continue;
        const slot = document.createElement('span');
        put(slot, [['display', 'inline-block'], ['position', 'relative'], ['width', `${ah}px`], ['height', `${aw}px`], ['vertical-align', turn > 0 ? 'middle' : 'baseline'], ...css]);
        a.replaceWith(slot);
        const hold = slot.appendChild(document.createElement('span'));
        put(hold, [['position', 'absolute'], ['display', 'block'], ['width', `${aw}px`], ['height', `${ah}px`], ['left', `${(ah - aw) / 2}px`], ['top', `${(aw - ah) / 2}px`], ['line-height', '0']]);
        hold.append(a);
        put(a, [['margin', '0']]);
        turns.push(() => { hold.style.transform = `rotate(${-turn}deg)`; });
      }
      el.removeAttribute('data-text-flow');
      // Its place in the part a page shows it in is in the measured lines now, not a margin of the box.
      el.removeAttribute('data-row-part');
      put(el, [['writing-mode', 'horizontal-tb'], ['text-orientation', 'mixed'], ...(cell ? [['vertical-align', 'top'], ['overflow', 'hidden']] as Css
        : [['box-sizing', 'border-box'], ['width', `${box.width}px`], ['height', `${box.height}px`], ['min-height', '0']] as Css)]);
      const place = document.createElement('div'), level = document.createElement('div');
      put(place, [['position', 'relative'], ['width', `${w}px`], ['height', `${h}px`]]);
      put(level, [['position', 'absolute'], ['left', '0'], ['top', '0'], ['box-sizing', 'border-box'], ['width', `${h}px`], ['height', `${w}px`], ['padding-top', `${Math.max(0, start)}px`]]);
      level.dataset.turned = String(turn);
      level.append(...Array.from(el.childNodes));
      place.append(level);
      el.append(place);
      turns.push(() => {
        level.style.transformOrigin = '0 0';
        level.style.transform = turn > 0 ? `translate(${w}px, 0) rotate(90deg)` : `translate(0, ${h}px) rotate(-90deg)`;
      });
    }
    for (const { el, head } of heads) { el.style.overflow = 'visible'; el.append(head); }
    const after = blocks.map(({ el }) => lineBreaks(el, 0));
    blocks.forEach(({ el, breaks, mixed }, i) => {
      for (const [block, at] of breaks) if (!sameBreaks(at, after[i].get(block))) pinBreaks(block, at);
      if (mixed) standUpright(el);
    });
    const upright = Array.from(root.querySelectorAll<HTMLElement>('[data-upright]')).map((span) => {
      const r = span.getBoundingClientRect(), em = parseFloat(getComputedStyle(span).fontSize);
      return { span, x: r.width / 2, y: r.height / 2, shift: span.dataset.upright ? em * 0.55 : 0 };
    });
    turns.push(() => {
      for (const { span, x, y, shift } of upright) {
        span.style.transformOrigin = `${x}px ${y}px`;
        span.style.transform = `rotate(-90deg)${shift ? ` translate(${shift}px, ${-shift}px)` : ''}`;
      }
    });
  } finally {
    still.remove();
  }
  return () => turns.forEach((turn) => turn());
}
