<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  // The soft shadow each sheet casts on the desk. Before .paper and outside it: .paper clips
  // at the sheet's sides, and what copies or prints a page takes .paper alone.
  let { pageBoxes, zoom }: {
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    zoom: number;
  } = $props();
</script>

<div class="page-shadow-layer" aria-hidden="true">
  {#each pageBoxes as box}
    <div class="page-shadow" style="top: {box.top * zoom / 100}px; left: {box.left * zoom / 100}px; height: {box.height * zoom / 100}px; width: {box.width * zoom / 100}px;"></div>
  {/each}
</div>

<style>
  .page-shadow-layer {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }

  .page-shadow {
    position: absolute;
    box-shadow: var(--page-shadow);
  }

  @media print {
    .page-shadow-layer { display: none; }
  }
</style>
