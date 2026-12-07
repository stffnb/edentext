<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import IslandMenu from './IslandMenu.svelte';
  import CaptionDialog from '../CaptionDialog.svelte';
  import Icon from '../ribbon/Icon.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { formatLength, unitSymbol } from '../../i18n/lengthUnit.svelte';
  import { savePicture } from '../pictureFile';
  import { CROP_SIDES, GAP_LABEL, GAP_SIDES, ORDERS, ORDER_ICON, ORDER_LABEL, flipPicture, hasWrapGap, pictureCm, rotatePicture, setPictureRotation, replacePicture, resetPictureSize, resetPicture, pictureScale, setPictureScale, selectedPicture, setFrameGap, setPictureCrop, setPictureSize, type FrameKind, frameAnchor, frameFrom, selectedFrame, setFrameAnchor, setFrameFrom, setFrameOffset, shownFrameOffsets, type FrameAnchor, type FrameFrom } from '../frameCommands';
  import { cropOf, wrapGap, type WrapMode } from '../../editor/extensions/image';
  import { t } from '../../i18n/i18n.svelte';
  import { formatDecimal } from '../../i18n/number';

  // What the ribbon's picture and shape tabs add to the floating frame toolbars: the
  // stacking order, the gap to the text, the alt text and a caption.
  let { editor, tick, kind, wrap, wrapDist = null, alt = '' }: {
    editor: Editor | null;
    tick: number;
    kind: FrameKind;
    wrap: WrapMode;
    wrapDist?: unknown;
    alt?: string;
  } = $props();

  const canOrder = $derived(tick >= 0 && !!editor ? Object.fromEntries(ORDERS.map((o) => [o, editor.can().restackFrame(o)])) : {});
  const gap = $derived(wrapGap(wrapDist));
  let captionOpen = $state(false);

  const pic = $derived(tick >= 0 && kind === 'picture' ? selectedPicture(editor) : null);
  const crop = $derived(cropOf(pic?.crop) ?? { l: 0, t: 0, r: 0, b: 0 });
  let keepRatio = $state(true);
  let replaceInput = $state<HTMLInputElement | null>(null);

  // The anchor and the offsets, as the ribbon's Position group sets them.
  const place = $derived(tick >= 0 ? selectedFrame(editor) : null);
  const anchor = $derived(place ? frameAnchor(place.node.attrs) : 'char');
  const offsets = $derived(tick >= 0 && place ? shownFrameOffsets(editor) : null);
  const fromFree = $derived(!!offsets && anchor !== 'page' && place?.node.attrs.wrap === 'through');
</script>

<IslandMenu id={`${kind}-order`} icon="orderFront" cmd="orderMenu" title={t().ribbon.groups.arrange}>
  {#each ORDERS as o}
    <button data-cmd={`order-${o}`} disabled={!canOrder[o]} onclick={() => { closeMenu(); editor?.chain().focus().restackFrame(o).run(); }}>
      <Icon name={ORDER_ICON[o]} size={16} />{ORDER_LABEL[o]()}
    </button>
  {/each}
</IslandMenu>

<IslandMenu id={`${kind}-gap`} icon="margins" title={hasWrapGap(wrap) ? t().image.wrapGap : t().image.wrapGapNeedsWrap} disabled={!hasWrapGap(wrap)} minWidth={200}>
  <div class="im-label">{t().image.wrapGap} ({unitSymbol()})</div>
  <div class="im-grid">
    {#each GAP_SIDES as side}
      <label class="im-field" data-cmd={`wrapGap-${side}`}>
        <span>{GAP_LABEL[side]()}</span>
        <input type="text" inputmode="decimal" value={formatLength(gap[side])} onchange={(e) => setFrameGap(editor, kind, wrapDist, side, e.currentTarget.value)} />
      </label>
    {/each}
  </div>
</IslandMenu>

<IslandMenu id={`${kind}-position`} icon="anchor" cmd="framePositionMenu" title={t().image.position} minWidth={220}>
  <label class="im-field im-wide" data-cmd="frameAnchor">
    <span>{t().image.anchor}</span>
    <select value={anchor} disabled={!place}
      onchange={(e) => setFrameAnchor(editor, e.currentTarget.value as FrameAnchor)}>
      <option value="char">{t().image.anchorChar}</option>
      <option value="paragraph">{t().image.anchorPara}</option>
      {#if kind === 'picture'}<option value="page">{t().image.anchorPage}</option>{/if}
    </select>
  </label>
  <label class="im-field im-wide" data-cmd="framePos-from" title={fromFree ? undefined : t().image.posFromNeedsFree}>
    <span>{t().image.posFrom}</span>
    <select value={place ? frameFrom(place.node.attrs) : 'paragraph'} disabled={!fromFree}
      onchange={(e) => setFrameFrom(editor, e.currentTarget.value as FrameFrom)}>
      <option value="paragraph">{t().image.fromParagraph}</option>
      <option value="margin">{t().image.fromMargin}</option>
      <option value="page">{t().image.fromPage}</option>
    </select>
  </label>
  <div class="im-grid">
    {#each [['wrapOffset', 'posHorizontal', 'x'], ['wrapOffsetY', 'posVertical', 'y']] as const as [key, label, axis]}
      <label class="im-field" data-cmd={`framePos-${axis}`}>
        <span>{t().image[label]} ({unitSymbol()})</span>
        <input type="text" inputmode="decimal" value={offsets ? formatLength(offsets[axis]) : ''} disabled={!offsets}
          onchange={(e) => setFrameOffset(editor, key, e.currentTarget.value)} />
      </label>
    {/each}
  </div>
</IslandMenu>

{#if kind === 'picture'}
  <IslandMenu id="picture-size" icon="zoomReset" cmd="pictureSizeMenu" title={t().image.size} minWidth={220}>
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
    <div class="im-label">{t().image.crop} (%)</div>
    <div class="im-grid">
      {#each CROP_SIDES as [key, name]}
        <label class="im-field" data-cmd={`crop-${name}`}>
          <span>{GAP_LABEL[name]()}</span>
          <input type="text" inputmode="decimal" value={formatDecimal(Math.round(crop[key] * 1000) / 10)} onchange={(e) => setPictureCrop(editor, key, e.currentTarget.value)} />
        </label>
      {/each}
    </div>
    <button data-cmd="picture-originalSize" onclick={() => { closeMenu(); resetPictureSize(editor); }}><Icon name="zoomReset" size={16} />{t().image.originalSize}</button>
    <button data-cmd="picture-replace" onclick={() => { closeMenu(); replaceInput?.click(); }}><Icon name="image" size={16} />{t().image.replacePicture}</button>
    <button data-cmd="picture-reset" onclick={() => { closeMenu(); resetPicture(editor); }}><Icon name="update" size={16} />{t().image.resetPicture}</button>
    <button data-cmd="picture-save" onclick={() => { closeMenu(); void savePicture(editor); }}><Icon name="save" size={16} />{t().image.savePicture}</button>
    <button data-cmd="picture-cropMode" title={t().image.cropModeHint} onclick={() => { closeMenu(); editor?.chain().focus().toggleCropMode().run(); }}><Icon name="crop" size={16} />{t().image.cropMode}</button>
    <div class="im-label">{t().image.rotate}</div>
    <button data-cmd="picture-rotateRight" onclick={() => rotatePicture(editor, 90)}><Icon name="rotateRight" size={16} />{t().image.rotateRight}</button>
    <button data-cmd="picture-rotateLeft" onclick={() => rotatePicture(editor, -90)}><Icon name="rotateLeft" size={16} />{t().image.rotateLeft}</button>
    <button data-cmd="picture-flipVertical" onclick={() => flipPicture(editor, 'flipV')}><Icon name="flipVertical" size={16} />{t().image.flipVertical}</button>
    <button data-cmd="picture-flipHorizontal" onclick={() => flipPicture(editor, 'flipH')}><Icon name="flipHorizontal" size={16} />{t().image.flipHorizontal}</button>
    <div class="im-grid">
      <label class="im-field" data-cmd="picture-rotation">
        <span>{t().textBox.angle}</span>
        <input type="text" inputmode="decimal" value={formatDecimal((pic?.rotation as number) || 0)} onchange={(e) => setPictureRotation(editor, e.currentTarget.value)} />
      </label>
    </div>
  </IslandMenu>
  <input bind:this={replaceInput} type="file" accept="image/*" style="display: none"
    onchange={(e) => { replacePicture(editor, e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
  <!-- Filled in from the file name on insert; here it can be written. -->
  <IslandMenu id="picture-alt" content={altIcon} cmd="altTextMenu" title={t().ribbon.altText} minWidth={240}>
    <label class="im-field alt" data-cmd="altText">
      <span>{t().ribbon.altText}</span>
      <input type="text" value={alt} placeholder={t().ribbon.altTextHint}
        onchange={(e) => editor?.chain().focus().updateAttributes('image', { alt: e.currentTarget.value }).run()} />
    </label>
  </IslandMenu>
{/if}

<button class="frame-btn" title={t().caption.title} aria-label={t().ribbon.insertCaption} disabled={!editor} onclick={() => (captionOpen = true)}>
  <Icon name="caption" size={18} />
</button>

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet altIcon()}<span class="alt-glyph">Alt</span>{/snippet}

<style>
  .alt { padding: 4px 6px; }
  .im-wide { padding: 4px 6px; }
  .im-wide select { height: 1.6rem; font: inherit; font-size: 0.8rem; }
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
