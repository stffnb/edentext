<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { coordsAt } from '../editor/extensions/overlay';
  import { pageBreakKey } from '../editor/extensions/pageBreaks';
  import { drawnZoom } from '../utils/zoom';

  // Draft view's automatic page breaks: a dotted line across the sheet where Print Layout
  // starts a page by the flow (pageBreaks.ts reports the positions, mapped through edits).
  // Drawn over the text, so no line moves.
  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  let tops = $state<number[]>([]);
  let host = $state<HTMLElement | null>(null);
  let scheduled = false;

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; measure(); });
  };

  $effect(() => {
    void tick;
    schedule();
  });

  // A font arriving or a picture loading moves lines without a transaction.
  $effect(() => {
    const dom = editor?.view.dom;
    if (!dom) return;
    const ro = new ResizeObserver(schedule);
    ro.observe(dom);
    return () => ro.disconnect();
  });

  function measure(): void {
    const view = editor?.view;
    if (!view || !host?.isConnected) { tops = []; return; }
    const breaks = pageBreakKey.getState(view.state)?.draftBreaks ?? [];
    if (!breaks.length) { tops = []; return; }
    const dom = view.dom as HTMLElement;
    const rect = dom.getBoundingClientRect();
    const scale = drawnZoom(dom);
    // Measured in the body's own view, drawn from the top of this pane's sheet: a split
    // pane shows the same text, its .tiptap above the sheet's top by draft's strip.
    const own = host.parentElement?.querySelector<HTMLElement>('.tiptap-host > .tiptap') ?? dom;
    const shift = (own.getBoundingClientRect().top - host.getBoundingClientRect().top) / scale;
    const doc = view.state.doc;
    const seen = new Set<number>();
    const out: number[] = [];
    for (const pos of breaks) {
      if (pos < 0 || pos > doc.content.size) continue;
      let top: number | null = null;
      try {
        if (doc.resolve(pos).parent.inlineContent) top = coordsAt(view, pos, 1).top;
        else {
          const el = view.nodeDOM(pos);
          if (el instanceof HTMLElement) top = el.getBoundingClientRect().top;
        }
      } catch { continue; }
      if (top === null) continue;
      const y = Math.round((top - rect.top) / scale + shift);
      // The cells of one broken row each report the row's page start.
      if (seen.has(y)) continue;
      seen.add(y);
      out.push(y);
    }
    tops = out;
  }
</script>

<div class="draft-break-layer" bind:this={host} aria-hidden="true">
  {#each tops as top (top)}
    <div class="draft-break" style="top: {top}px;"></div>
  {/each}
</div>

<style>
  .draft-break-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .draft-break {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    border-top: 1px dotted var(--color-text-muted, #888);
    transform: translateY(-1px);
  }
</style>
