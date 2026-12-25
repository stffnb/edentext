<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  // The sheet number beside each page's bottom right corner, as Word for the web shows
  // it. It sits in the scroller's flow right above .paper-scaler, whose size it takes, and CSS
  // finds that one's centred left edge: a label past the scroller's padding is cut, so it
  // never adds a scrollbar, and nothing has to be measured as a scrollbar comes and goes.
  let { pageBoxes, zoom, width, height }: {
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    zoom: number;
    width: number;
    height: number;
  } = $props();
</script>

<div class="page-label-anchor" aria-hidden="true">
<div class="page-label-layer" style:--canvas="{width}px" style:height="{height}px">
  {#each pageBoxes as box, i}
    <span class="page-label" style="top: {Math.round((box.top + box.height) * zoom / 100) - 18}px; --x: {Math.round((box.left + box.width) * zoom / 100) + 8}px;">{i + 1}</span>
  {/each}
</div>
</div>

<style>
  .page-label-anchor {
    position: relative;
    height: 0;
  }

  /* As wide as the scroller's content box or the wider canvas, which overflows at the
     interface's end side, and 1rem of `.editor`'s right padding more. */
  .page-label-layer {
    position: absolute;
    top: 0;
    inset-inline-start: 0;
    box-sizing: content-box;
    width: max(100%, var(--canvas));
    padding-right: 1rem;
    margin-right: -1rem;
    overflow: clip;
    pointer-events: none;
  }

  .page-label {
    position: absolute;
    left: calc(max(0px, (100% - 1rem - var(--canvas)) / 2) + var(--x));
    font-size: 11px;
    line-height: 11px;
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
    user-select: none;
  }

  @media print {
    .page-label-anchor { display: none; }
  }
</style>
