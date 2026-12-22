<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { cmToPx, type PageMargins } from '../storage/pageMargins';
  import { pictureMarkSize, type PageBorder, type PageDecor } from '../storage/pageDecor';
  import { IDB_SRC, shownSrc } from '../storage/imageStore';
  import { normalizeColor } from '../utils/color';

  // The page's border and watermark, one box per page — the background itself is a
  // custom property on .paper, which already paints the sheet. Geometry is unscaled
  // document px: the layer sits inside .paper, so the zoom transform covers it.
  let { decor, borderAt, pageBoxes, marginsAt, hfInsets = { headerCm: null, footerCm: null }, isLeft = () => false, blankPages = [] }: {
    decor: PageDecor;
    /** A page's border and the margins it stands at: those of the section it starts with. */
    borderAt: (page: number) => { border: PageBorder | null; margins: PageMargins };
    /** One box per page (Editor.svelte): a section on its own paper differs in size. */
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    /** The margins of a page's own section. */
    marginsAt: (page: number) => PageMargins;
    /** Zone edge distances where a header/footer exists — the border wraps the band. */
    hfInsets?: { headerCm: number | null; footerCm: number | null };
    /** Whether a page is a left-hand one — its number is even, not its sheet. */
    isLeft?: (page: number) => boolean;
    /** Inserted blank pages: LibreOffice draws neither border nor watermark there (probed). */
    blankPages?: number[];
  } = $props();
  // A picture still a key (back from the image store after start-up, or on its way in a
  // session) draws nothing rather than a broken picture.
  const markSrc = $derived(decor.picture ? shownSrc(decor.picture.src) : '');

  // The watermark's aspect ratio, measured off LibreOffice's own shape.
  const WATERMARK_RATIO = 4.487;

  // The border rings the text area, grown by its own padding — where ODF's fo:padding
  // and Word's w:space put it. A header/footer band sits inside the border (both word
  // processors wrap it, unless Word's w:bordersDoNotSurround* leave it out), so its edge
  // distance replaces the margin there. A border measured from the page's edge heeds neither.
  const linePt = (b: PageBorder) => (b.line === 'double' ? Math.max(b.widthPt, 2.25) : b.widthPt);
  const inset = (border: PageBorder, m: PageMargins, page: number) => {
    const gap = cmToPx(border.paddingCm);
    if (border.from === 'page') return { top: gap, bottom: gap, left: gap, right: gap };
    // The gap is clear space: the line stands outside it (measured in LibreOffice).
    const pad = gap + (linePt(border) * 96) / 72;
    const swap = m.mirrored === true && isLeft(page);
    return {
      top: cmToPx((border.skipHeader ? null : hfInsets.headerCm) ?? m.top) - pad,
      bottom: cmToPx((border.skipFooter ? null : hfInsets.footerCm) ?? m.bottom) - pad,
      left: cmToPx(swap ? m.right : m.left) - pad,
      right: cmToPx(swap ? m.left : m.right) - pad,
    };
  };

  // The watermark spans its own page's text width, a landscape section's wider one too.
  const markWidthOf = (box: { width: number }, page: number) =>
    box.width - cmToPx(marginsAt(page).left) - cmToPx(marginsAt(page).right);

  // A picture watermark is centred on its page's text area, at its own size or (Auto) as
  // large as fits it — where Word sets it, relative to the margins.
  const pictureBox = (box: { top: number; left: number; width: number; height: number }, page: number) => {
    const m = marginsAt(page);
    const swap = m.mirrored === true && isLeft(page);
    const area = { left: cmToPx(swap ? m.right : m.left), top: cmToPx(m.top) };
    const aw = box.width - cmToPx(m.left) - cmToPx(m.right), ah = box.height - cmToPx(m.top) - cmToPx(m.bottom);
    const pt = pictureMarkSize(decor.picture!, aw * 0.75, ah * 0.75);
    const w = pt.w / 0.75, h = pt.h / 0.75;
    return { left: box.left + area.left + (aw - w) / 2, top: box.top + area.top + (ah - h) / 2, w, h };
  };
</script>

<div class="page-decor-layer" aria-hidden="true">
  {#each pageBoxes as box, i}
    {@const p = i + 1}
    {@const blank = blankPages.includes(p)}
    {@const { border, margins } = borderAt(p)}
    {#if border && !blank}
      {@const ring = inset(border, margins, p)}
      <div
        class="page-border"
        data-auto-line={normalizeColor(border.color) === '#000000' ? '' : null}
        style="top: {box.top + ring.top}px; left: {box.left + ring.left}px;
               width: {box.width - ring.left - ring.right}px;
               height: {box.height - ring.top - ring.bottom}px;
               border: {linePt(border)}pt {border.line ?? 'solid'} {border.color};"
      ></div>
    {/if}
    {#if decor.picture && markSrc && !markSrc.startsWith(IDB_SRC) && !blank}
      {@const pic = pictureBox(box, p)}
      <img class="picture-mark" class:washout={decor.picture.washout} src={markSrc} alt=""
        style="top: {pic.top}px; left: {pic.left}px; width: {pic.w}px; height: {pic.h}px;" />
    {/if}
    {#if decor.watermark && !blank}
      {@const markWidth = markWidthOf(box, p)}
      <div class="watermark" style="top: {box.top}px; left: {box.left}px; width: {box.width}px; height: {box.height}px;">
        <!-- A fontwork shape stretches its text to the box rather than setting it at a
             size, which is what textLength does here — the box is the text width, as
             LibreOffice sizes its own watermark. -->
        <svg
          width={markWidth}
          height={markWidth / WATERMARK_RATIO}
          viewBox="0 0 {markWidth} {markWidth / WATERMARK_RATIO}"
          style="transform: rotate({-decor.watermark.angle}deg); opacity: {1 - decor.watermark.transparency / 100};"
          aria-hidden="true"
        >
          <text
            x="0"
            y={markWidth / WATERMARK_RATIO / 2}
            dominant-baseline="central"
            textLength={markWidth}
            lengthAdjust="spacingAndGlyphs"
            font-family="{decor.watermark.font}, sans-serif"
            font-size={markWidth / WATERMARK_RATIO}
            font-weight="700"
            fill={decor.watermark.color}
          >{decor.watermark.text}</text>
        </svg>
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
    display: flex;
    align-items: center;
    justify-content: center;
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

    .watermark svg {
    overflow: visible;
  }
</style>
