<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { type PageMargins } from '../storage/pageMargins';
  import { borderLinePt, borderRing, pictureMarkBox, watermarkBox, type PageBorder, type PageMark, type ZoneEdges } from '../storage/pageDecor';
  import { IDB_SRC, shownSrc } from '../storage/imageStore';
  import { normalizeColor } from '../utils/color';

  // The page's border and watermark, one box per page — the background itself is a
  // custom property on .paper, which already paints the sheet. Geometry is unscaled
  // document px: the layer sits inside .paper, so the zoom transform covers it.
  let { borderAt, markAt, pageBoxes, marginsAt, isLeft = () => false, blankPages = [] }: {
    /** A page's border, the margins it stands at (those of the section it starts with) and
     *  where the page's header and footer band begin, which the border wraps. */
    borderAt: (page: number) => { border: PageBorder | null; margins: PageMargins; zones: ZoneEdges };
    /** A page's watermark, its section's for that kind of page. */
    markAt: (page: number) => PageMark | null;
    /** One box per page (Editor.svelte): a section on its own paper differs in size. */
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    /** The margins of a page's own section. */
    marginsAt: (page: number) => PageMargins;
    /** Whether a page is a left-hand one — its number is even, not its sheet. */
    isLeft?: (page: number) => boolean;
    /** Inserted blank pages: LibreOffice draws neither border nor watermark there (probed). */
    blankPages?: number[];
  } = $props();
  // The four lines where they differ; a black one follows the page's text (editor.css).
  const sidesCss = (b: PageBorder) => (b.sides ? b.sides.map((s, i) => {
    const name = ['top', 'right', 'bottom', 'left'][i];
    return `border-${name}: ${s ? `${borderLinePt(s)}pt ${s.line ?? 'solid'} ${normalizeColor(s.color) === '#000000' ? 'var(--color-auto-line)' : s.color}` : 'none'};`;
  }).join(' ') : `border: ${borderLinePt(b)}pt ${b.line ?? 'solid'} ${b.color};`);
  // A picture still a key (back from the image store after start-up, or on its way in a
  // session) draws nothing rather than a broken picture.
  const srcOf = (mark: PageMark | null) => {
    const src = mark?.picture ? shownSrc(mark.picture.src) : '';
    return src.startsWith(IDB_SRC) ? '' : src;
  };
</script>

<div class="page-decor-layer" aria-hidden="true">
  {#each pageBoxes as box, i}
    {@const p = i + 1}
    {@const blank = blankPages.includes(p)}
    {@const { border, margins, zones } = borderAt(p)}
    {@const shown = blank ? null : markAt(p)}
    {@const markSrc = srcOf(shown)}
    {#if border && !blank}
      {@const ring = borderRing(border, margins, zones, margins.mirrored === true && isLeft(p))}
      <div
        class="page-border"
        data-auto-line={!border.sides && normalizeColor(border.color) === '#000000' ? '' : null}
        style="top: {box.top + ring.top}px; left: {box.left + ring.left}px;
               width: {box.width - ring.left - ring.right}px;
               height: {box.height - ring.top - ring.bottom}px;
               {sidesCss(border)}"
      ></div>
    {/if}
    {#if shown?.picture && markSrc}
      {@const m = marginsAt(p)}
      {@const pic = pictureMarkBox(shown.picture, box, m, m.mirrored === true && isLeft(p))}
      <img class="picture-mark" class:washout={shown.picture.washout} src={markSrc} alt=""
        style="top: {box.top + pic.top}px; left: {box.left + pic.left}px; width: {pic.w}px; height: {pic.h}px;" />
    {/if}
    {#if shown?.watermark}
      {@const m = marginsAt(p)}
      {@const mark = watermarkBox(shown.watermark, box, m, m.mirrored === true && isLeft(p))}
      <div class="watermark" style="top: {box.top}px; left: {box.left}px; width: {box.width}px; height: {box.height}px;">
        <div style="top: {mark.top}px; left: {mark.left}px;">
          <!-- A fontwork shape stretches its text to the box rather than setting it at a
               size, which is what textLength does here. -->
          <svg
            width={mark.w}
            height={mark.h}
            viewBox="0 0 {mark.w} {mark.h}"
            style="transform: rotate({-shown.watermark.angle}deg); opacity: {1 - shown.watermark.transparency / 100};"
            aria-hidden="true"
          >
            <text
              x="0"
              y={mark.h / 2}
              dominant-baseline="central"
              textLength={mark.w}
              lengthAdjust="spacingAndGlyphs"
              font-family="{shown.watermark.font}, sans-serif"
              font-size={mark.h}
              font-weight="700"
              fill={shown.watermark.color}
            >{shown.watermark.text}</text>
          </svg>
        </div>
      </div>
    {/if}
  {/each}
</div>

<style>
  /* Below the body text, like .hf-bg-layer: both word processors draw the watermark
     behind what is written over it. */
  .page-decor-layer {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }

  .page-border,
  .watermark {
    position: absolute;
  }

  .watermark {
    left: 0;
    right: 0;
    overflow: hidden;
  }

.picture-mark {
    position: absolute;
    object-fit: fill;
  }

  /* Word's washout: contrast to 30 %, then lifted towards white. */
  .picture-mark.washout {
    filter: contrast(0.3) brightness(1.55);
  }

  .watermark div {
    position: absolute;
    display: flex;
  }

  .watermark svg {
    overflow: visible;
  }
</style>
