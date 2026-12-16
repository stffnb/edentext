<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import IslandMenu from './IslandMenu.svelte';
  import CaptionDialog from '../CaptionDialog.svelte';
  import Icon from '../ribbon/Icon.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { formatLength, unitSymbol } from '../../i18n/lengthUnit.svelte';
  import { savePicture } from '../pictureFile';
  import { ORDERS, ORDER_ICON, ORDER_LABEL, pictureCm, setPictureRotation, replacePicture, resetPicture, pictureScale, setPictureScale, selectedPicture, setPictureSize, type FrameKind, positionFields, openAltText } from '../frameCommands';
  import MenuFields from './MenuFields.svelte';
  import { t } from '../../i18n/i18n.svelte';
  import { formatDecimal } from '../../i18n/number';

  // What the ribbon's picture and shape tabs add to the floating frame toolbars: the
  // stacking order, the position, the alt text and a caption.
  let { editor, tick, kind, alt = '' }: {
    editor: Editor | null;
    tick: number;
    kind: FrameKind;
    alt?: string;
  } = $props();

  const canOrder = $derived(tick >= 0 && !!editor ? Object.fromEntries(ORDERS.map((o) => [o, editor.can().restackFrame(o)])) : {});
  let captionOpen = $state(false);

  const pic = $derived(tick >= 0 && kind === 'picture' ? selectedPicture(editor) : null);
  let keepRatio = $state(true);
  let replaceInput = $state<HTMLInputElement | null>(null);
</script>

<IslandMenu id={`${kind}-order`} icon="orderFront" cmd="orderMenu" title={t().ribbon.groups.arrange}>
  {#each ORDERS as o}
    <button data-cmd={`order-${o}`} disabled={!canOrder[o]} onclick={() => { closeMenu(); editor?.chain().focus().restackFrame(o).run(); }}>
      <Icon name={ORDER_ICON[o]} size={16} />{ORDER_LABEL[o]()}
    </button>
  {/each}
</IslandMenu>

<IslandMenu id={`${kind}-position`} icon="anchor" cmd="positionMenu" title={t().image.position} minWidth={220}>
  <MenuFields island fields={tick >= 0 ? positionFields(editor, kind) : []} />
</IslandMenu>

{#if kind === 'picture'}
  <!-- Filled in from the file name on insert; here it can be written. -->
  <IslandMenu id="picture-alt" content={altIcon} cmd="altTextMenu" title={t().ribbon.altText} minWidth={240}>
    <label class="im-field alt" data-cmd="altText">
      <span>{t().ribbon.altText}</span>
      <input type="text" value={alt} placeholder={t().ribbon.altTextHint}
        onchange={(e) => editor?.chain().focus().setImageAttrs({ alt: e.currentTarget.value }).run()} />
    </label>
    <button onclick={() => { closeMenu(); openAltText(); }}><Icon name="accessibility" size={16} />{t().contextMenu.editAltText}</button>
  </IslandMenu>
{/if}

<button class="frame-btn" title={t().caption.title} aria-label={t().ribbon.insertCaption} disabled={!editor} onclick={() => (captionOpen = true)}>
  <Icon name="caption" size={18} />
</button>

<!-- Last: size, replace, reset, save and the angle, less often wanted than the rest. -->
{#if kind === 'picture'}
  <IslandMenu id="picture-size" icon="more" cmd="pictureSizeMenu" title={t().image.moreOptions} minWidth={220}>
    <div class="im-label">{t().image.size} ({unitSymbol()})</div>
    <div class="im-grid">
      {#each ['width', 'height'] as const as side}
        <label class="im-field" data-cmd={`picture-${side}`}>
          <span>{t().image[side]}</span>
          <input type="text" inputmode="decimal" value={formatLength(pic ? pictureCm(pic[side]) : null)} onchange={(e) => setPictureSize(editor, side, e.currentTarget.value, keepRatio)} />
        </label>
      {/each}
      <label class="im-field" data-cmd="picture-scale">
        <span>{t().image.scale} (%)</span>
        <input type="text" inputmode="decimal" value={pic ? formatDecimal(pictureScale(editor) ?? 100) : ''} onchange={(e) => setPictureScale(editor, e.currentTarget.value)} />
      </label>
    </div>
    <label class="im-check"><input type="checkbox" bind:checked={keepRatio} />{t().image.keepRatio}</label>
    <button data-cmd="picture-originalSize" onclick={() => { closeMenu(); resetPicture(editor, true); }}><Icon name="originalSize" size={16} />{t().image.resetPictureSize}</button>
    <button data-cmd="picture-replace" onclick={() => { closeMenu(); replaceInput?.click(); }}><Icon name="image" size={16} />{t().image.replacePicture}</button>
    <button data-cmd="picture-reset" onclick={() => { closeMenu(); resetPicture(editor); }}><Icon name="update" size={16} />{t().image.resetPicture}</button>
    <button data-cmd="picture-save" onclick={() => { closeMenu(); void savePicture(editor); }}><Icon name="save" size={16} />{t().image.savePicture}</button>
    <div class="im-label">{t().image.rotate}</div>
    <div class="im-grid">
      <label class="im-field" data-cmd="picture-rotation">
        <span>{t().textBox.angle}</span>
        <input type="text" inputmode="decimal" value={formatDecimal((pic?.rotation as number) || 0)} onchange={(e) => setPictureRotation(editor, e.currentTarget.value)} />
      </label>
    </div>
  </IslandMenu>
  <input bind:this={replaceInput} type="file" accept="image/*" style="display: none"
    onchange={(e) => { replacePicture(editor, e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
{/if}

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet altIcon()}<span class="alt-glyph">Alt</span>{/snippet}

<style>
  .alt { padding: 4px 6px; }
  .im-check { display: flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 0.8rem; }

  .alt-glyph {
    font-family: var(--font-sans);
    font-size: 0.68rem;
    font-weight: 600;
  }

  .frame-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.7rem;
    height: 1.7rem;
    padding: 0;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
  }

  .frame-btn:hover:not(:disabled) { background: var(--color-btn-hover); }
  .frame-btn:disabled { opacity: 0.5; cursor: default; }
</style>
