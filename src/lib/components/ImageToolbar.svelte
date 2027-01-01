<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { WrapMode } from '../editor/extensions/image';
  import FrameMenus from './toolbar/FrameMenus.svelte';
  import WrapMenu from './toolbar/WrapMenu.svelte';
  import IslandButton from './toolbar/IslandButton.svelte';
  import IslandMenu from './toolbar/IslandMenu.svelte';
  import MenuFields from './toolbar/MenuFields.svelte';
  import { cropFields, flipPicture, rotatePicture, selectedPicture } from './frameCommands';
  import { isCropping } from '../editor/extensions/image';
  import { t } from '../i18n/i18n.svelte';
  import { keepEditorFocus, keepInView, type Span } from './toolbar/island';

  let {
    editor,
    tick,
    top,
    frame,
    left,
    placed = false,
    wrap,
    inFront,
    wrapDist = null,
    alt = '',
  }: {
    editor: Editor | null;
    tick: number;
    top: number;
    frame?: Span;
    left: number;
    /** `left` and `top` are its own corner, found in view already (a phone). */
    placed?: boolean;
    wrap: WrapMode;
    inFront: boolean;
    wrapDist?: unknown;
    alt?: string;
  } = $props();

  const pic = $derived(tick >= 0 ? selectedPicture(editor) : null);
  const cropping = $derived(tick >= 0 && !!editor && isCropping(editor.state));
</script>

<div
  class="image-toolbar ui-zoom"
  class:placed
  use:keepInView={{ left, top, frame, placed }}
  style:top="calc({top}px / var(--zoomed, 1))"
  style:left="calc({left}px / var(--zoomed, 1))"
  role="toolbar"
  tabindex="-1"
  aria-label={t().image.wrapToolbar}
  onmousedown={(e) => keepEditorFocus(e)}
>
  <WrapMenu {editor} kind="picture" {wrap} {inFront} {wrapDist} />
  <span class="it-sep"></span>
  <IslandMenu id="picture-crop" icon="crop" cmd="picture-cropMode" caretCmd="cropMenu" title={`${t().image.cropMode}: ${t().image.cropModeHint}`}
    caretTitle={`${t().image.crop} (%)`} active={cropping} onclick={() => editor?.chain().focus().toggleCropMode().run()}>
    <div class="im-label">{t().image.crop} (%)</div>
    <MenuFields island fields={cropFields(editor, pic)} disabled={!pic} />
  </IslandMenu>
  <IslandButton icon="rotateLeft" cmd="picture-rotateLeft" title={t().image.rotateLeft} onclick={() => rotatePicture(editor, -90)} />
  <IslandButton icon="rotateRight" cmd="picture-rotateRight" title={t().image.rotateRight} onclick={() => rotatePicture(editor, 90)} />
  <IslandButton icon="flipHorizontal" cmd="picture-flipHorizontal" title={t().image.flipHorizontal} active={!!pic?.flipH} onclick={() => flipPicture(editor, 'flipH')} />
  <IslandButton icon="flipVertical" cmd="picture-flipVertical" title={t().image.flipVertical} active={!!pic?.flipV} onclick={() => flipPicture(editor, 'flipV')} />
  <span class="it-sep"></span>
  <FrameMenus {editor} {tick} kind="picture" {alt} />
</div>

<style>
  .image-toolbar {
    --toolbar-btn-size: 1.7rem;
    position: absolute;
    transform: translateY(calc(-100% - 6px));
    z-index: 150;
    display: flex;
    /* One row, moved in from the window's edge (keepInView); wider than the window (a
       large interface size) it wraps rather than running off. */
    width: max-content;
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
  .image-toolbar.placed { transform: none; }

  .it-sep {
    width: 1px;
    height: 1.1rem;
    margin: 0 3px;
    background: var(--color-border);
  }
</style>
