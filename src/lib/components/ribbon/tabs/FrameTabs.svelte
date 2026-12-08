<script lang="ts">
  import { captionClicks } from '../menu.svelte';
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import ColorPicker from '../../ColorPicker.svelte';
  import ShapePicker from '../../ShapePicker.svelte';
  import BorderWidthBox from '../../BorderWidthBox.svelte';
  import CaptionDialog from '../../CaptionDialog.svelte';
  import { MIN_SIZE_PX, cropOf, isCropping, wrapGap, type WrapGap, type WrapMode } from '../../../editor/extensions/image';
  import { asOpacity, isLineKind, type StrokeDash } from '../../../utils/shapes';
  import { DRAWN_WARPS, fontworkScale, isDrawnWarp, type TextWarp } from '../../../utils/textWarp';
  import { asLevel, asPictureBorder, asPictureOpacity, asPictureShadow, PICTURE_SHADOW, type PictureBorder } from '../../../utils/pictureLook';
  import { parseDecimal } from '../../../i18n/number';
  import { lengthAttrs, parseLength, withUnit } from '../../../i18n/lengthUnit.svelte';
  import { savePicture } from '../../pictureFile';
  import { CROP_SIDES, GAP_LABEL, GAP_SIDES, ORDERS, ORDER_ICON, ORDER_LABEL, hasWrapGap, pictureCm, flipPicture, frameAnchor, frameFrom, replacePicture, selectedFrame, setFrameAnchor, setFrameFrom, setFrameOffset, shownFrameOffsets, type FrameAnchor, type FrameFrom, resetPictureSize, resetPicture, pictureScale, setPictureScale, rotatePicture, selectedPicture, setPictureRotation, setFrameGap, setFrameWrap, setPictureCrop, setPictureSize, wrapChoice, type WrapChoice, shapeHeadChoices, shapeHeads, setShapeHeads, type HeadChoice } from '../../frameCommands';
  import type { ShapeKind, TextVAlign } from '../../../editor/extensions/textBox';
  import { t } from '../../../i18n/i18n.svelte';

  // Word's Picture Format and Shape Format: the same wrap modes, plus a shape's
  // own fill, outline and kind.
  let { editor, tick, which, wrap, wrapDist = null, inFront = false, alt = '', shapeKind, fillColor, strokeColor, strokeWidthPt, strokeDash = null, textVertical = false, textVAlign = 'top', width = null, height = null, rotation = 0 }: {
    editor: Editor | null;
    tick: number;
    which: 'picture' | 'shape';
    wrap: WrapMode;
    wrapDist?: unknown;
    inFront?: boolean;
    alt?: string;
    shapeKind?: ShapeKind;
    fillColor?: string | null;
    strokeColor?: string | null;
    strokeWidthPt?: number;
    strokeDash?: StrokeDash | null;
    textVertical?: boolean | 'up';
    textVAlign?: TextVAlign;
    width?: number | null;
    height?: number | null;
    rotation?: number;
  } = $props();

  const WRAPS: { key: WrapChoice; icon: 'wrapInline' | 'wrapLeft' | 'wrapRight' | 'wrapTopBottom' | 'wrapBehind' | 'wrapFront'; label: () => string }[] = [
    { key: 'inline', icon: 'wrapInline', label: () => t().image.wrapInline },
    { key: 'left', icon: 'wrapLeft', label: () => t().image.wrapLeft },
    { key: 'right', icon: 'wrapRight', label: () => t().image.wrapRight },
    { key: 'topBottom', icon: 'wrapTopBottom', label: () => t().image.wrapTopBottom },
    { key: 'behind', icon: 'wrapBehind', label: () => t().image.wrapBehind },
    { key: 'front', icon: 'wrapFront', label: () => t().image.wrapFront },
  ];
  const active = $derived(wrapChoice(wrap, inFront));

  const VALIGNS: { key: TextVAlign; icon: 'alignTop' | 'alignMiddle' | 'alignBottom'; label: () => string }[] = [
    { key: 'top', icon: 'alignTop', label: () => t().textBox.vAlignTop },
    { key: 'middle', icon: 'alignMiddle', label: () => t().textBox.vAlignMiddle },
    { key: 'bottom', icon: 'alignBottom', label: () => t().textBox.vAlignBottom },
  ];

  const ORDER_ITEMS = ORDERS.map((key) => ({ key, icon: ORDER_ICON[key], label: ORDER_LABEL[key] }));
  const canOrder = $derived(tick >= 0 && !!editor ? Object.fromEntries(ORDERS.map((o) => [o, editor.can().restackFrame(o)])) : {});

  const gap = $derived(wrapGap(wrapDist));
  const GAPS = GAP_SIDES.map((key) => ({ key, label: GAP_LABEL[key] }));
  const setGap = (side: keyof WrapGap, raw: string) => setFrameGap(editor, which, wrapDist, side, raw);

  // A shape's exact size in cm and its angle; a line may be flat either way.
  const PX_PER_CM = 96 / 2.54;
  const cm = (px: number | null) => (px == null ? null : px / PX_PER_CM);
  const setSize = (side: 'width' | 'height', raw: string) => {
    const v = parseLength(raw);
    if (isNaN(v)) return;
    const min = shapeKind && isLineKind(shapeKind) ? 0 : MIN_SIZE_PX;
    editor?.chain().focus().setTextBoxAttrs({ [side]: Math.round(Math.max(min, Math.min(100 * PX_PER_CM, v * PX_PER_CM)) * 100) / 100 }).run();
  };
  const setRotation = (raw: string) => {
    const v = parseDecimal(raw);
    if (!isNaN(v)) editor?.chain().focus().setTextBoxAttrs({ rotation: ((Math.round(v) % 360) + 360) % 360 }).run();
  };

  let captionOpen = $state(false);

  // The picture's own size and crop, read off the selection on every transaction.
  const pic = $derived(tick >= 0 && which === 'picture' ? selectedPicture(editor) : null);
  const crop = $derived(cropOf(pic?.crop) ?? { l: 0, t: 0, r: 0, b: 0 });
  const percent = (share: number) => Math.round(share * 1000) / 10;
  let keepRatio = $state(true);
  const cropping = $derived(tick >= 0 && !!editor && isCropping(editor.state));
  let replaceInput = $state<HTMLInputElement | null>(null);

  const setWrap = (w: WrapChoice) => setFrameWrap(editor, which, w, wrap);

  // The picture's look (utils/pictureLook.ts): levels and transparency in percent.
  const setPic = (attrs: Record<string, unknown>) => editor?.chain().focus().setImageAttrs(attrs).run();
  const look = $derived({
    border: asPictureBorder(pic?.border), shadow: asPictureShadow(pic?.shadow),
    brightness: asLevel(pic?.brightness) ?? 0, contrast: asLevel(pic?.contrast) ?? 0,
    transparency: Math.round((1 - (asPictureOpacity(pic?.opacity) ?? 1)) * 100),
  });
  const setLevel = (key: 'brightness' | 'contrast' | 'transparency', raw: string) => {
    const v = parseDecimal(raw);
    if (isNaN(v)) return;
    if (key === 'transparency') setPic({ opacity: asPictureOpacity(1 - Math.max(0, Math.min(100, v)) / 100) });
    else setPic({ [key]: asLevel(v) });
  };
  const setBorder = (b: Partial<PictureBorder> | null) =>
    setPic({ border: b ? asPictureBorder({ widthPt: 0.75, color: '#000000', dash: null, ...look.border, ...b }) : null });

  // The frame's anchor and its offsets as it stands, which a frame in the line has none of.
  const place = $derived(tick >= 0 ? selectedFrame(editor) : null);
  const anchor = $derived(place ? frameAnchor(place.node.attrs) : 'char');
  const offsets = $derived(tick >= 0 && place ? shownFrameOffsets(editor) : null);
  const fromFree = $derived(!!offsets && anchor !== 'page' && place?.node.attrs.wrap === 'through');

  // A box's own fill effects and inner margin, read off the box as the selection stands.
  const box = $derived(which === 'shape' && place?.node.type.name === 'textBox' ? place.node.attrs : null);
  const setBox = (attrs: Record<string, unknown>) => editor?.chain().focus().setTextBoxAttrs(attrs).run();
  const textWarp = $derived((box?.textWarp ?? null) as TextWarp | null);
  // An arch or a circle needs a box tall enough to bend in: one flatter than its warp's
  // own proportion grows to it, as both word processors' presets come.
  const warpAttrs = (w: TextWarp | null) => {
    const wide = typeof box?.width === 'number' ? box.width : 0, high = typeof box?.height === 'number' ? box.height : 0;
    const ratio = w === 'textCircle' ? 1 : w && fontworkScale(w) === 'shape' ? 0.5 : 0;
    return { textWarp: w, ...(ratio && high < wide * ratio ? { height: Math.round(wide * ratio) } : {}) };
  };
  const headChoices = $derived(shapeHeadChoices(box));
  const boxTransparency = $derived(Math.round((1 - (asOpacity(box?.fillOpacity) ?? 1)) * 100));
  const setBoxNumber = (key: 'padding' | 'transparency', raw: string) => {
    const v = key === 'padding' ? parseLength(raw) : parseDecimal(raw);
    if (isNaN(v)) return;
    if (key === 'padding') setBox({ paddingCm: Math.round(Math.max(0, Math.min(5, v)) * 1000) / 1000, paddingTopCm: null, paddingBottomCm: null });
    else setBox({ fillOpacity: asOpacity(1 - Math.max(0, Math.min(100, v)) / 100) });
  };
  // A two-colour fill from the box's colour down to white (a white box to light grey);
  // off keeps the colour.
  const toggleGradient = () => {
    const from = (fillColor ?? '#FFFFFF').toUpperCase();
    setBox({ fillGradient: box?.fillGradient ? null
      : { angle: 180, stops: [{ pos: 0, color: from }, { pos: 1, color: from === '#FFFFFF' ? '#D9D9D9' : '#FFFFFF' }] } });
  };
</script>

<RibbonGroup label={t().ribbon.groups.arrange}>
  {#each WRAPS as w}
    <RibbonButton variant="big" icon={w.icon} cmd={`wrap-${w.key}`} label={w.label()} title={w.label()} active={active === w.key} onclick={() => setWrap(w.key)} />
  {/each}
  {#each [ORDER_ITEMS.slice(0, 2), ORDER_ITEMS.slice(2)] as col}
    <div class="rb-col">
      {#each col as o}
        <RibbonButton variant="small" icon={o.icon} cmd={`order-${o.key}`} label={o.label()} title={o.label()} disabled={!canOrder[o.key]} onclick={() => editor?.chain().focus().restackFrame(o.key).run()} />
      {/each}
    </div>
  {/each}
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().image.position}>
  <div class="gap-grid">
    <label class="field" data-cmd="frameAnchor">
      <span>{t().image.anchor}</span>
      <select value={place ? frameAnchor(place.node.attrs) : 'char'} disabled={!place}
        onchange={(e) => setFrameAnchor(editor, (e.currentTarget as HTMLSelectElement).value as FrameAnchor)}>
        <option value="char">{t().image.anchorChar}</option>
        <option value="paragraph">{t().image.anchorPara}</option>
        {#if which === 'picture'}<option value="page">{t().image.anchorPage}</option>{/if}
      </select>
    </label>
    <!-- A float stands in its text's flow, which places it below its anchor's line whatever a page offset says. -->
    <label class="field" data-cmd="framePos-from" title={fromFree ? undefined : t().image.posFromNeedsFree}>
      <span>{t().image.posFrom}</span>
      <select value={place ? frameFrom(place.node.attrs) : 'paragraph'} disabled={!fromFree}
        onchange={(e) => setFrameFrom(editor, (e.currentTarget as HTMLSelectElement).value as FrameFrom)}>
        <option value="paragraph">{t().image.fromParagraph}</option>
        <option value="margin">{t().image.fromMargin}</option>
        <option value="page">{t().image.fromPage}</option>
      </select>
    </label>
    {#each [['wrapOffset', 'posHorizontal', 'x'], ['wrapOffsetY', 'posVertical', 'y']] as const as [key, label, axis]}
      <label class="field" data-cmd={`framePos-${axis}`}>
        <span>{withUnit(t().toolbarExpanded.hfField(t().image[label]))}</span>
        <input type="number" {...lengthAttrs(offsets ? offsets[axis] : null, -100, 100)} disabled={!offsets}
          onchange={(e) => setFrameOffset(editor, key, (e.currentTarget as HTMLInputElement).value)} />
      </label>
    {/each}
  </div>
</RibbonGroup>

<!-- Ahead of the gap, caption and alt text: a narrow window scrolls those out first. -->
{#if which === 'picture'}
  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.size}>
    <div class="gap-grid">
      {#each ['width', 'height'] as const as side}
        <label class="field" data-cmd={`picture-${side}`}>
          <span>{withUnit(t().toolbarExpanded.hfField(t().image[side]))}</span>
          <input type="number" {...lengthAttrs(pic ? pictureCm(pic[side]) : null, 0.6, 200)} disabled={!pic}
            onchange={(e) => setPictureSize(editor, side, (e.currentTarget as HTMLInputElement).value, keepRatio)} />
        </label>
      {/each}
      <label class="field" data-cmd="picture-scale">
        <span>{t().image.scale} (%)</span>
        <input type="number" min="1" max="1000" step="5" value={pic ? pictureScale(editor) : null} disabled={!pic}
          onchange={(e) => setPictureScale(editor, (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="keep" data-cmd="picture-keepRatio">
        <input type="checkbox" bind:checked={keepRatio} />
        <span>{t().image.keepRatio}</span>
      </label>
    </div>
    <div class="rb-col">
      <RibbonButton variant="small" icon="zoomReset" cmd="picture-originalSize" label={t().image.originalSize} title={t().image.originalSize} disabled={!pic} onclick={() => resetPictureSize(editor)} />
      <RibbonButton variant="small" icon="image" cmd="picture-replace" label={t().image.replacePicture} title={t().image.replacePicture} disabled={!pic} onclick={() => replaceInput?.click()} />
      <RibbonButton variant="small" icon="update" cmd="picture-reset" label={t().image.resetPicture} title={t().image.resetPicture} disabled={!pic} onclick={() => resetPicture(editor)} />
      <RibbonButton variant="small" icon="save" cmd="picture-save" label={t().image.savePicture} title={t().image.savePicture} disabled={!pic} onclick={() => void savePicture(editor)} />
    </div>
    <input bind:this={replaceInput} type="file" accept="image/*" style="display: none" data-cmd="picture-replaceFile"
      onchange={(e) => { const input = e.currentTarget as HTMLInputElement; replacePicture(editor, input.files?.[0]); input.value = ''; }} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.adjust}>
    <div class="gap-grid">
      {#each ['brightness', 'contrast', 'transparency'] as const as key}
        <label class="field" data-cmd={`picture-${key}`}>
          <span>{t().image[key]}</span>
          <input type="number" min={key === 'transparency' ? 0 : -100} max="100" step="5" value={look[key]} disabled={!pic}
            onchange={(e) => setLevel(key, (e.currentTarget as HTMLInputElement).value)} />
        </label>
      {/each}
      <label class="field" data-cmd="picture-colorMode">
        <span>{t().image.colorMode}</span>
        <select value={pic?.colorMode ?? 'auto'} disabled={!pic}
          onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setPic({ colorMode: v === 'auto' ? null : v }); }}>
          {#each ['auto', 'greyscale', 'mono', 'watermark'] as const as m}<option value={m}>{t().image.colorModes[m]}</option>{/each}
        </select>
      </label>
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.pictureStyle}>
    <div class="rb-captioned" data-cmd="picture-borderColor" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={look.border?.color ?? null}
        defaultColor="#000000"
        title={t().textBox.borderColor}
        chevronTitle={t().textBox.borderColor}
        clearLabel={t().textBox.noBorder}
        onApply={(c) => setBorder({ color: c })}
        onClear={() => setBorder(null)}
        icon={pictureStrokeIcon}
      />
      <span class="rb-caption">{t().textBox.borderColor}</span>
    </div>
    <div class="rb-col">
      <div class="field" data-cmd="picture-borderWidth">
        <span>{t().textBox.borderWidth}</span>
        <BorderWidthBox value={String(look.border?.widthPt ?? 0.75)} presets={[0.75, 1.5, 3, 6]} none={false} style="flex: none; width: 72px; height: 24px"
          onChange={(w) => setBorder({ widthPt: Number(w) })} />
      </div>
      <label class="field" data-cmd="picture-borderDash">
        <span>{t().textBox.borderDash}</span>
        <select value={look.border?.dash ?? 'solid'} disabled={!look.border}
          onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setBorder({ dash: v === 'solid' ? null : v as StrokeDash }); }}>
          {#each ['solid', 'dot', 'dash', 'dashDot'] as const as d}<option value={d}>{t().textBox.dashes[d]}</option>{/each}
        </select>
      </label>
    </div>
    <RibbonButton variant="big" icon="shadow" cmd="picture-shadow" label={t().image.shadow} title={t().image.shadow} active={!!look.shadow} pressed={!!look.shadow} disabled={!pic}
      onclick={() => setPic({ shadow: look.shadow ? null : PICTURE_SHADOW })} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.rotate}>
    <div class="rb-col">
      <RibbonButton variant="small" icon="rotateRight" cmd="picture-rotateRight" label={t().image.rotateRight} title={t().image.rotateRight} disabled={!pic} onclick={() => rotatePicture(editor, 90)} />
      <RibbonButton variant="small" icon="rotateLeft" cmd="picture-rotateLeft" label={t().image.rotateLeft} title={t().image.rotateLeft} disabled={!pic} onclick={() => rotatePicture(editor, -90)} />
    </div>
    <div class="rb-col">
      <RibbonButton variant="small" icon="flipVertical" cmd="picture-flipVertical" label={t().image.flipVertical} title={t().image.flipVertical} active={!!pic?.flipV} disabled={!pic} onclick={() => flipPicture(editor, 'flipV')} />
      <RibbonButton variant="small" icon="flipHorizontal" cmd="picture-flipHorizontal" label={t().image.flipHorizontal} title={t().image.flipHorizontal} active={!!pic?.flipH} disabled={!pic} onclick={() => flipPicture(editor, 'flipH')} />
    </div>
    <div class="gap-grid">
      <label class="field" data-cmd="picture-rotation">
        <span>{t().textBox.angle}</span>
        <input type="number" min="-360" max="360" step="1" value={(pic?.rotation as number) || 0} disabled={!pic}
          onchange={(e) => setPictureRotation(editor, (e.currentTarget as HTMLInputElement).value)} />
      </label>
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={`${t().image.crop} (%)`}>
    <RibbonButton variant="big" icon="crop" cmd="picture-cropMode" label={t().image.cropMode} title={t().image.cropModeHint} pressed={cropping} active={cropping} disabled={!pic}
      onclick={() => editor?.chain().focus().toggleCropMode().run()} />
    <div class="gap-grid">
      {#each CROP_SIDES as [key, name]}
        <label class="field" data-cmd={`crop-${name}`}>
          <span>{GAP_LABEL[name]()}</span>
          <input type="number" min="0" max="90" step="1" value={percent(crop[key])} disabled={!pic}
            onchange={(e) => setPictureCrop(editor, key, (e.currentTarget as HTMLInputElement).value)} />
        </label>
      {/each}
    </div>
  </RibbonGroup>
{/if}

<div class="ribbon-sep"></div>

<RibbonGroup label={t().image.wrapGap}>
  <div class="gap-grid">
    {#each [0, 2, 1, 3] as i}
      {@const side = GAPS[i]}
      <label class="field" data-cmd={`wrapGap-${side.key}`} title={hasWrapGap(wrap) ? undefined : t().image.wrapGapNeedsWrap}>
        <span>{withUnit(t().toolbarExpanded.hfField(side.label()))}</span>
        <input
          type="number"
          {...lengthAttrs(gap[side.key], 0, 10)}
          disabled={!hasWrapGap(wrap)}
          onchange={(e) => setGap(side.key, (e.currentTarget as HTMLInputElement).value)}
        />
      </label>
    {/each}
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<!-- Also in the References tab, where both products keep it — but that is a tab away
     from the object it captions, and this one only shows while that object is selected. -->
<RibbonGroup label={t().ribbon.groups.captions}>
  <RibbonButton
    variant="big"
    icon="caption"
    label={t().ribbon.insertCaption}
    title={t().caption.title}
    disabled={!editor}
    onclick={() => (captionOpen = true)}
  />
</RibbonGroup>

<div class="ribbon-sep"></div>

<!-- A picture's is filled in from the file name on insert; a box or shape starts without. -->
<RibbonGroup label={t().ribbon.groups.accessibility}>
  {#if which === 'picture'}
    <label class="field alt" data-cmd="altText">{@render altField()}</label>
  {:else}
    <label class="field alt" data-cmd="shapeAltText">{@render altField()}</label>
  {/if}
</RibbonGroup>

{#if which === 'shape'}
  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.shapeStyles}>
    <div class="rb-captioned" data-cmd="shape" use:captionClicks>
      <ShapePicker
        value={shapeKind ?? 'textbox'}
        onPick={(k) => editor?.chain().focus().setTextBoxAttrs({ shapeKind: k }).run()}
      />
      <span class="rb-caption">{t().textBox.shape}</span>
    </div>
    <div class="rb-captioned" data-cmd="fillColor" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={fillColor ?? null}
        defaultColor="#4472C4"
        title={t().textBox.fillColor}
        chevronTitle={t().textBox.fillColor}
        clearLabel={t().textBox.noFill}
        onApply={(c) => editor?.chain().focus().setTextBoxAttrs({ fillColor: c }).run()}
        onClear={() => editor?.chain().focus().setTextBoxAttrs({ fillColor: null }).run()}
        icon={fillIcon}
      />
      <span class="rb-caption">{t().textBox.fillColor}</span>
    </div>
    <div class="rb-captioned" data-cmd="borderColor" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={strokeColor ?? null}
        defaultColor="#2F5496"
        title={t().textBox.borderColor}
        chevronTitle={t().textBox.borderColor}
        clearLabel={t().textBox.noBorder}
        onApply={(c) => editor?.chain().focus().setTextBoxAttrs({ strokeColor: c }).run()}
        onClear={() => editor?.chain().focus().setTextBoxAttrs({ strokeColor: null }).run()}
        icon={strokeIcon}
      />
      <span class="rb-caption">{t().textBox.borderColor}</span>
    </div>
    <!-- Not a label: a click on the list's caret would also focus the field. -->
    <div class="field" data-cmd="borderWidth">
      <span>{t().textBox.borderWidth}</span>
      <BorderWidthBox value={String(strokeWidthPt ?? 1)} presets={[0.5, 1, 2.25]} none={false} style="flex: none; width: 72px; height: 24px"
        onChange={(w) => editor?.chain().focus().setTextBoxAttrs({ strokeWidthPt: Number(w) }).run()} />
    </div>
    <label class="field" data-cmd="borderDash">
      <span>{t().textBox.borderDash}</span>
      <select value={strokeDash ?? 'solid'}
        onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; editor?.chain().focus().setTextBoxAttrs({ strokeDash: v === 'solid' ? null : v as StrokeDash }).run(); }}>
        {#each ['solid', 'dot', 'dash', 'dashDot'] as const as d}<option value={d}>{t().textBox.dashes[d]}</option>{/each}
      </select>
    </label>
  <RibbonButton variant="big" icon="gradient" cmd="shapeGradient" label={t().textBox.gradient} title={t().textBox.gradient} active={!!box?.fillGradient} pressed={!!box?.fillGradient} disabled={!box || !fillColor}
      onclick={toggleGradient} />
    <div class="gap-grid">
      <label class="field" data-cmd="shapeTransparency">
        <span>{t().image.transparency}</span>
        <input type="number" min="0" max="100" step="5" value={boxTransparency} disabled={!box || !fillColor}
          onchange={(e) => setBoxNumber('transparency', (e.currentTarget as HTMLInputElement).value)} />
      </label>
    </div>
    <RibbonButton variant="big" icon="shadow" cmd="shapeShadow" label={t().image.shadow} title={t().image.shadow} active={!!box?.shadow} pressed={!!box?.shadow} disabled={!box}
      onclick={() => setBox({ shadow: box?.shadow ? null : PICTURE_SHADOW })} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.text}>
    <RibbonButton
      variant="big"
      icon="textDirection"
      cmd="verticalText"
      label={t().textBox.verticalText}
      title={t().textBox.verticalText}
      active={textVertical === true}
      onclick={() => editor?.chain().focus().setTextBoxAttrs({ textVertical: textVertical !== true }).run()}
    />
    <RibbonButton
      variant="big"
      icon="textDirectionUp"
      cmd="verticalTextUp"
      label={t().textBox.verticalTextUp}
      title={t().textBox.verticalTextUp}
      active={textVertical === 'up'}
      onclick={() => editor?.chain().focus().setTextBoxAttrs({ textVertical: textVertical === 'up' ? false : 'up' }).run()}
    />
    <div class="gap-grid">
      <label class="field" data-cmd="shapePadding">
        <span>{withUnit(t().toolbarExpanded.hfField(t().textBox.padding))}</span>
        <input type="number" {...lengthAttrs(box ? Number(box.paddingCm) : null, 0, 5)} disabled={!box}
          onchange={(e) => setBoxNumber('padding', (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="field" data-cmd="textWarp">
        <span>{t().textBox.textWarp}</span>
        <select value={textWarp ?? 'none'} disabled={!box || (!!shapeKind && isLineKind(shapeKind))}
          onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v !== 'other') setBox(warpAttrs(v === 'none' ? null : v as TextWarp)); }}>
          {#each ['none', ...DRAWN_WARPS] as const as w}<option value={w}>{t().textBox.textWarps[w]}</option>{/each}
          {#if textWarp && !isDrawnWarp(textWarp)}<option value={textWarp}>{t().textBox.textWarps.other}</option>{/if}
        </select>
      </label>
      <label class="keep" data-cmd="shapeGrow">
        <input type="checkbox" checked={!box?.fixedHeight} disabled={!box || (!!shapeKind && isLineKind(shapeKind))}
          onchange={(e) => setBox({ fixedHeight: !(e.currentTarget as HTMLInputElement).checked })} />
        <span>{t().textBox.growWithText}</span>
      </label>
    </div>
    {#each VALIGNS as v}
      <RibbonButton
        cmd={`textAlign-${v.icon.slice(5)}`}
        icon={v.icon}
        title={v.label()}
        active={textVAlign === v.key}
        onclick={() => editor?.chain().focus().setTextBoxAttrs({ textVAlign: v.key }).run()}
      />
    {/each}
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.size}>
    <div class="gap-grid">
      <label class="field" data-cmd="shapeWidth">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.width))}</span>
        <input type="number" {...lengthAttrs(cm(width), 0, 100)} onchange={(e) => setSize('width', (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="field" data-cmd="shapeRotation">
        <span>{t().textBox.angle}</span>
        <input type="number" min="-360" max="360" step="1" value={rotation} disabled={!!shapeKind && isLineKind(shapeKind)} onchange={(e) => setRotation((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="field" data-cmd="shapeHeight">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.height))}</span>
        <input type="number" {...lengthAttrs(cm(height), 0, 100)} onchange={(e) => setSize('height', (e.currentTarget as HTMLInputElement).value)} />
      </label>
    </div>
    <div class="rb-col">
      {#each [['flipVertical', 'flipV'], ['flipHorizontal', 'flipH']] as const as [key, attr]}
        <RibbonButton variant="small" icon={key} cmd={`shape-${key}`} label={t().image[key]}
          title={box && isLineKind(box.shapeKind as ShapeKind) ? t().image[key] : t().textBox.flipLinesOnly}
          active={!!box?.[attr]} disabled={!box || !isLineKind(box.shapeKind as ShapeKind)}
          onclick={() => setBox({ [attr]: !box?.[attr] })} />
      {/each}
    </div>
    {#if headChoices.length}
      <label class="field" data-cmd="shapeArrows">
        <span>{t().textBox.arrowHeads}</span>
        <select value={box ? shapeHeads(box) : 'none'}
          onchange={(e) => box && setShapeHeads(editor, box, (e.currentTarget as HTMLSelectElement).value as HeadChoice)}>
          {#each headChoices as h}<option value={h}>{t().textBox.heads[h]}</option>{/each}
        </select>
      </label>
    {/if}
  </RibbonGroup>
{/if}

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet altField()}
    <span>{t().ribbon.altText}</span>
    <input
      type="text"
      value={alt}
      placeholder={t().ribbon.altTextHint}
      onchange={(e) => {
        const value = (e.currentTarget as HTMLInputElement).value.trim();
        if (which === 'picture') editor?.chain().focus().updateAttributes('image', { alt: value }).run();
        else editor?.chain().focus().setTextBoxAttrs({ alt: value }).run();
      }}
    />
{/snippet}
{#snippet fillIcon()}<span class="swatch" style="background: {fillColor ?? 'transparent'}"></span>{/snippet}
{#snippet pictureStrokeIcon()}<span class="swatch outline" style="border-color: {look.border?.color ?? 'currentColor'}"></span>{/snippet}
{#snippet strokeIcon()}<span class="swatch outline" style="border-color: {strokeColor ?? 'currentColor'}"></span>{/snippet}

<style>
  .swatch {
    width: 24px;
    height: 24px;
    border: 1px solid var(--w-border-strong);
    border-radius: 2px;
  }

  .swatch.outline { background: transparent; border-width: 2px; }

  .field {
    font-family: var(--w-font);
    font-size: 12px;
    color: var(--w-text);
    white-space: nowrap;
  }

  .field {
    display: flex;
    align-items: center;
    align-self: center;
    gap: 6px;
    color: var(--w-text-dim);
  }

  .field input {
    width: 52px;
    height: 24px;
    border: 1px solid var(--w-border-strong);
    border-radius: 3px;
    background: var(--w-surface);
    padding: 0 5px;
    color: var(--w-text);
    font: inherit;
    text-align: right;
  }

  .field input:focus, .field select:focus { outline: none; border-color: var(--w-accent); }
  .field select { height: 24px; border: 1px solid var(--w-border-strong); border-radius: 3px; background: var(--w-surface); color: var(--w-text); font: inherit; }

  .alt input { width: 150px; text-align: start; }
  .keep { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  /* One grid, so both columns' boxes share their rows and line up on each column's right edge. */
  .gap-grid { display: grid; grid-template-columns: auto auto; align-content: center; gap: 3px 12px; }
  .gap-grid .field > span { flex: 1; }
  .gap-grid .field input { width: 54px; height: 22px; padding: 0 1px 0 4px; }
  .gap-grid .field input::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }
  .field input:disabled { opacity: 0.5; }
</style>
