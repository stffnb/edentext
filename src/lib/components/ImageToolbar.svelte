<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { WrapMode } from '../editor/extensions/image';
  import FrameMenus from './toolbar/FrameMenus.svelte';
  import WrapMenu from './toolbar/WrapMenu.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { keepInView } from './toolbar/island';

  let {
    editor,
    tick,
    top,
    left,
    wrap,
    inFront,
    wrapDist = null,
    alt = '',
  }: {
    editor: Editor | null;
    tick: number;
    top: number;
    left: number;
    wrap: WrapMode;
    inFront: boolean;
    wrapDist?: unknown;
    alt?: string;
  } = $props();
</script>

<div
  class="image-toolbar ui-zoom"
  use:keepInView={[left, top]}
  style="top: calc({top}px / var(--zoomed, 1)); left: calc({left}px / var(--zoomed, 1));"
  role="toolbar"
  tabindex="-1"
  aria-label={t().image.wrapToolbar}
  onmousedown={(e) => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); }}
>
  <WrapMenu {editor} kind="picture" {wrap} {inFront} />
  <span class="it-sep"></span>
  <FrameMenus {editor} {tick} kind="picture" {wrap} {wrapDist} {alt} />
</div>

<style>
  .image-toolbar {
    --toolbar-btn-size: 1.7rem;
    position: absolute;
    transform: translateY(calc(-100% - 6px));
    z-index: 150;
    display: flex;
    /* Wider than the window (a large interface size): it wraps rather than running off. */
    flex-wrap: wrap;
    max-width: calc(100vw / var(--zoomed, 1) - 16px);
    align-items: center;
    gap: 1px;
    padding: 3px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  }

  .it-sep {
    width: 1px;
    height: 1.1rem;
    margin: 0 3px;
    background: var(--color-border);
  }
</style>
