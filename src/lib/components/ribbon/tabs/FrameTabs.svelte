<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { captionClicks, anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import Icon from '../Icon.svelte';
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import ColorPicker from '../../ColorPicker.svelte';
  import ShapePicker from '../../ShapePicker.svelte';
  import CaptionDialog from '../../CaptionDialog.svelte';
  import MenuFields from '../../toolbar/MenuFields.svelte';
  import { MIN_SIZE_PX, isCropping, type WrapMode } from '../../../editor/extensions/image';
  import { asOpacity, isLineKind, type StrokeDash } from '../../../utils/shapes';
  import { DRAWN_WARPS, isDrawnWarp, warpBoxAttrs, type TextWarp } from '../../../utils/textWarp';
  import { withoutDuotone } from '../../../utils/docxDrawing';
  import { asLevel, asPictureBorder, asPictureOpacity, asPictureShadow, PICTURE_SHADOW, type PictureBorder } from '../../../utils/pictureLook';
  import { parseDecimal } from '../../../i18n/number';
  import { lengthAttrs, parseLength, withUnit } from '../../../i18n/lengthUnit.svelte';
  import { savePicture } from '../../pictureFile';
  import { LAYER_MENUS, LAYER_ICON, LAYER_LABEL, layerSteps, applyLayerStep, hasWrapGap, pictureCm, flipPicture, positionFields, replacePicture, selectedFrame, resetPicture, pictureScale, setPictureScale, rotatePicture, selectedPicture, setPictureRotation, gapFields, setFrameWrap, cropFields, setPictureSize, WRAP_CHOICES, wrapChoice, wrapIcon, wrapLabel, type WrapChoice, shapeHeadChoices, shapeHeads, setShapeHeads, type HeadChoice, openAltText, type MenuField } from '../../frameCommands';
  import type { ShapeKind, TextVAlign } from '../../../editor/extensions/textBox';
  import { locale, t } from '../../../i18n/i18n.svelte';
  import { featureOn } from '../../../features';
  import { localeTag } from '../../../utils/dateTime';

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

  const active = $derived(wrapChoice(wrap, inFront));

  const VALIGNS: { key: TextVAlign; icon: 'alignTop' | 'alignMiddle' | 'alignBottom'; label: () => string }[] = [
    { key: 'top', icon: 'alignTop', label: () => t().textBox.vAlignTop },
    { key: 'middle', icon: 'alignMiddle', label: () => t().textBox.vAlignMiddle },
    { key: 'bottom', icon: 'alignBottom', label: () => t().textBox.vAlignBottom },
  ];

  const steps = $derived(tick >= 0 ? layerSteps(editor) : null);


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
  const altTitle = $derived(alt ? `${t().ribbon.altText}: ${alt}` : t().ribbon.altText);

  // The picture's own size and crop, read off the selection on every transaction.
  const pic = $derived(tick >= 0 && which === 'picture' ? selectedPicture(editor) : null);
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
  const colorMode = $derived((['greyscale', 'mono', 'watermark'] as const).find((m) => m === pic?.colorMode) ?? 'auto');
  const percent = (n: number) => new Intl.NumberFormat(localeTag(locale()), { style: 'percent' }).format(n / 100);
  // The border's weight and dashes under the Picture Border palette; a weight alone draws a black line.
  const borderFields = $derived<MenuField[]>([
    { cmd: 'picture-borderWidth', label: `${t().textBox.borderWidth} (pt)`, value: look.border?.widthPt ?? 0.75, step: 0.25, min: 0.25, max: 20,
      set: (raw) => { const v = parseDecimal(raw); if (v > 0) setBorder({ widthPt: Math.min(20, v) }); } },
    { cmd: 'picture-borderDash', label: t().textBox.borderDash, value: look.border?.dash ?? 'solid', disabled: !look.border,
      options: (['solid', 'dot', 'dash', 'dashDot'] as const).map((d) => [d, t().textBox.dashes[d]]),
      set: (v) => setBorder({ dash: v === 'solid' ? null : v as StrokeDash }) },
  ]);

  // The selected frame, for the Position menu and a box's own attrs.
  const place = $derived(tick >= 0 ? selectedFrame(editor) : null);

  // A box's own fill effects and inner margin, read off the box as the selection stands.
  const box = $derived(which === 'shape' && place?.node.type.name === 'textBox' ? place.node.attrs : null);
  const setBox = (attrs: Record<string, unknown>) => editor?.chain().focus().setTextBoxAttrs(attrs).run();
  const textWarp = $derived((box?.textWarp ?? null) as TextWarp | null);
  const headChoices = $derived(shapeHeadChoices(box));
  const boxTransparency = $derived(Math.round((1 - (asOpacity(box?.fillOpacity) ?? 1)) * 100));
  const setBoxNumber = (key: 'padding' | 'transparency', raw: string) => {
    const v = key === 'padding' ? parseLength(raw) : parseDecimal(raw);
    if (isNaN(v)) return;
    if (key === 'padding') setBox({ paddingCm: Math.round(Math.max(0, Math.min(5, v)) * 1000) / 1000, paddingTopCm: null, paddingBottomCm: null });
    else setBox({ fillOpacity: asOpacity(1 - Math.max(0, Math.min(100, v)) / 100) });
  };
  // The outline's weight and dashes under the Shape Outline palette.
  const outlineFields = $derived<MenuField[]>([
    { cmd: 'borderWidth', label: `${t().textBox.borderWidth} (pt)`, value: strokeWidthPt ?? 1, step: 0.25, min: 0.05, max: 9,
      set: (raw) => { const v = parseDecimal(raw); if (v > 0) editor?.chain().focus().setTextBoxAttrs({ strokeWidthPt: Math.min(9, Math.max(0.05, v)) }).run(); } },
    { cmd: 'borderDash', label: t().textBox.borderDash, value: strokeDash ?? 'solid',
      options: (['solid', 'dot', 'dash', 'dashDot'] as const).map((d) => [d, t().textBox.dashes[d]]),
      set: (v) => editor?.chain().focus().setTextBoxAttrs({ strokeDash: v === 'solid' ? null : v as StrokeDash }).run() },
  ]);
  const isLine = $derived(!!shapeKind && isLineKind(shapeKind));
  const directionIcon = $derived(textVertical === true ? 'textDirection' : textVertical === 'up' ? 'textDirectionUp' : 'textDirectionNone');
  const DIRECTIONS = [
    { value: false, icon: 'textDirectionNone', cmd: undefined, label: () => t().table.textFlowNone },
    { value: true, icon: 'textDirection', cmd: 'verticalText', label: () => t().textBox.verticalText },
    { value: 'up', icon: 'textDirectionUp', cmd: 'verticalTextUp', label: () => t().textBox.verticalTextUp },
  ] as const;
  // A two-colour fill from the box's colour down to white (a white box to light grey);
  // off keeps the colour.
  const toggleGradient = () => {
    const from = (fillColor ?? '#FFFFFF').toUpperCase();
    setBox({ fillGradient: box?.fillGradient ? null
      : { angle: 180, stops: [{ pos: 0, color: from }, { pos: 1, color: from === '#FFFFFF' ? '#D9D9D9' : '#FFFFFF' }] } });
  };
</script>

<RibbonGroup label={t().ribbon.groups.arrange}>
  <!-- One dropdown for the wrap modes, as Word's Wrap Text: its icon is the current mode's. -->
  <div class="rb-menu-wrap" use:clickOutside={'wrapMenu'}>
    <RibbonButton variant="big" icon={wrapIcon(active)} cmd="wrapMenu" label={t().contextMenu.wrapText} title={`${t().contextMenu.wrapText}: ${wrapLabel(which, active)}`}
      disabled={!editor} caret active={isMenuOpen('wrapMenu')} onclick={() => toggleMenu('wrapMenu')} />
    {#if isMenuOpen('wrapMenu')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each WRAP_CHOICES as w (w)}
          <button role="menuitemradio" aria-checked={active === w} class:selected={active === w} data-cmd={`wrap-${w}`}
            onclick={() => { closeMenu(); setWrap(w); }}>
            <Icon name={wrapIcon(w)} size={16} />{wrapLabel(which, w)}
          </button>
        {/each}
        <hr />
        <div class="rb-menu-label">{t().image.wrapGap}</div>
        <MenuFields fields={gapFields(editor, which, wrapDist)} disabled={!hasWrapGap(wrap)} hint={t().image.wrapGapNeedsWrap} />
      </div>
    {/if}
  </div>
  <!-- Two splits, as Word's: the button takes one step, its menu the layer's end and the text. -->
  {#each ['forward', 'backward'] as const as dir (dir)}
    {@const menu = `layerMenu-${dir}`}
    <div class="rb-menu-wrap" use:clickOutside={menu}>
      <RibbonButton variant="big" icon={LAYER_ICON[dir]} cmd={`order-${dir}`} label={LAYER_LABEL[dir]()} title={LAYER_LABEL[dir]()}
        disabled={!steps?.[dir]} caretDisabled={!editor} onclick={() => applyLayerStep(editor, which, dir)}
        caret caretPrimary caretCmd={`layerMenu-${dir}`} caretTitle={LAYER_LABEL[dir]()} caretActive={isMenuOpen(menu)} onCaret={() => toggleMenu(menu)} />
      {#if isMenuOpen(menu)}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each LAYER_MENUS[dir] as step (step)}
            <button role="menuitem" data-cmd={step === dir ? undefined : `order-${step}`} disabled={!steps?.[step]}
              onclick={() => { closeMenu(); applyLayerStep(editor, which, step); }}>
              <Icon name={LAYER_ICON[step]} size={16} />{LAYER_LABEL[step]()}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
  <!-- Anchor, reference and offsets: rarely set, so a menu keeps them out of the strip. -->
  <div class="rb-menu-wrap" use:clickOutside={'positionMenu'}>
    <RibbonButton variant="big" icon="anchor" cmd="positionMenu" label={t().image.position} title={t().image.position}
      disabled={!place} caret active={isMenuOpen('positionMenu')} onclick={() => toggleMenu('positionMenu')} />
    {#if isMenuOpen('positionMenu')}
      <div class="ribbon-menu" use:anchored role="menu">
        <MenuFields fields={tick >= 0 ? positionFields(editor, which) : []} />
      </div>
    {/if}
  </div>
</RibbonGroup>

<!-- Ahead of the gap, caption and alt text: a narrow window scrolls those out first. -->
{#if which === 'picture'}
  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.crop}>
    <!-- Split: the button crops with the handles, its menu takes each side in percent. -->
    <div class="rb-menu-wrap" use:clickOutside={'cropMenu'}>
      <RibbonButton variant="big" icon="crop" cmd="picture-cropMode" label={t().image.cropMode} title={t().image.cropModeHint} pressed={cropping} active={cropping} disabled={!pic}
        onclick={() => editor?.chain().focus().toggleCropMode().run()}
        caret caretCmd="cropMenu" caretTitle={`${t().image.crop} (%)`} caretActive={isMenuOpen('cropMenu')} onCaret={() => toggleMenu('cropMenu')} />
      {#if isMenuOpen('cropMenu')}
        <div class="ribbon-menu" use:anchored role="menu">
          <div class="rb-menu-label">{t().image.crop} (%)</div>
          <MenuFields fields={cropFields(editor, pic)} disabled={!pic} />
        </div>
      {/if}
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <!-- Width over height; the scale and the ratio lock, set less often, in a menu below. -->
  <RibbonGroup label={t().image.size}>
    <div class="gap-grid size-grid">
      <label class="field" data-cmd="picture-width">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.width))}</span>
        <input type="number" {...lengthAttrs(pic ? pictureCm(pic.width) : null, 0.6, 200)} disabled={!pic}
          onchange={(e) => setPictureSize(editor, 'width', (e.currentTarget as HTMLInputElement).value, keepRatio)} />
      </label>
      <label class="field" data-cmd="picture-height">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.height))}</span>
        <input type="number" {...lengthAttrs(pic ? pictureCm(pic.height) : null, 0.6, 200)} disabled={!pic}
          onchange={(e) => setPictureSize(editor, 'height', (e.currentTarget as HTMLInputElement).value, keepRatio)} />
      </label>
      <div class="rb-menu-wrap" use:clickOutside={'pictureSizeMore'}>
        <RibbonButton variant="small" icon="more" cmd="pictureSizeMore" label={t().image.sizeOptions} title={t().image.sizeOptions}
          disabled={!pic} caret active={isMenuOpen('pictureSizeMore')} onclick={() => toggleMenu('pictureSizeMore')} />
        {#if isMenuOpen('pictureSizeMore')}
          <div class="ribbon-menu" use:anchored role="menu">
            <MenuFields stacked disabled={!pic} fields={[{ cmd: 'picture-scale', label: `${t().image.scale} (%)`, value: (pic && pictureScale(editor)) ?? '',
              step: 5, min: 1, max: 1000, set: (raw) => setPictureScale(editor, raw) }]} />
            <button role="menuitemcheckbox" aria-checked={keepRatio} data-cmd="picture-keepRatio" onclick={() => (keepRatio = !keepRatio)}>
              <span class="menu-check">{keepRatio ? '✓' : ''}</span>{t().image.keepRatio}
            </button>
          </div>
        {/if}
      </div>
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <!-- Word's three dropdowns: brightness and contrast, the colour mode, the transparency. -->
  <RibbonGroup label={t().image.adjust}>
    <div class="rb-menu-wrap" use:clickOutside={'pictureCorrections'}>
      <RibbonButton variant="big" icon="pictureCorrections" cmd="pictureCorrections" label={t().image.corrections} title={t().image.corrections}
        disabled={!pic} caret active={isMenuOpen('pictureCorrections')} onclick={() => toggleMenu('pictureCorrections')} />
      {#if isMenuOpen('pictureCorrections')}
        <div class="ribbon-menu" use:anchored role="menu">
          <MenuFields stacked disabled={!pic} fields={(['brightness', 'contrast'] as const).map((key) => ({ cmd: `picture-${key}`, label: t().image[key],
            value: look[key], step: 5, min: -100, max: 100, set: (raw: string) => setLevel(key, raw) }))} />
        </div>
      {/if}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'pictureColorMenu'}>
      <RibbonButton variant="big" icon="pictureColor" cmd="picture-colorMode" label={t().image.colorMode} title={`${t().image.colorMode}: ${t().image.colorModes[colorMode]}`}
        disabled={!pic} caret active={isMenuOpen('pictureColorMenu')} onclick={() => toggleMenu('pictureColorMenu')} />
      {#if isMenuOpen('pictureColorMenu')}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each ['auto', 'greyscale', 'mono', 'watermark'] as const as m (m)}
            <button role="menuitemradio" aria-checked={colorMode === m} onclick={() => { closeMenu(); setPic({ colorMode: m === 'auto' ? null : m, ...(pic?.docxDrawing ? { docxDrawing: withoutDuotone(pic.docxDrawing) } : {}) }); }}>
              <span class="menu-check">{colorMode === m ? '✓' : ''}</span>{t().image.colorModes[m]}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'pictureTransparency'}>
      <RibbonButton variant="big" icon="pictureTransparency" cmd="pictureTransparency" label={t().image.transparencyMenu} title={`${t().image.transparencyMenu}: ${percent(look.transparency)}`}
        disabled={!pic} caret active={isMenuOpen('pictureTransparency')} onclick={() => toggleMenu('pictureTransparency')} />
      {#if isMenuOpen('pictureTransparency')}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each [0, 15, 30, 50, 65, 80] as n (n)}
            <button role="menuitemradio" aria-checked={look.transparency === n} onclick={() => { closeMenu(); setLevel('transparency', String(n)); }}>
              <span class="menu-check">{look.transparency === n ? '✓' : ''}</span>{percent(n)}
            </button>
          {/each}
          <hr />
          <MenuFields stacked disabled={!pic} fields={[{ cmd: 'picture-transparency', label: t().image.transparency, value: look.transparency,
            step: 5, min: 0, max: 100, set: (raw) => setLevel('transparency', raw) }]} />
        </div>
      {/if}
    </div>
    <!-- Word's column beside the adjustments, with saving the picture as a file below. -->
    <div class="rb-col">
      <RibbonButton variant="small" icon="image" cmd="picture-replace" label={t().image.replacePicture} title={t().image.replacePicture} disabled={!pic} onclick={() => replaceInput?.click()} />
      <div class="rb-menu-wrap" use:clickOutside={'pictureResetMenu'}>
        <RibbonButton variant="small" icon="update" cmd="picture-reset" label={t().image.resetPicture} title={t().image.resetPicture} disabled={!pic} onclick={() => resetPicture(editor)}
          caret caretCmd="pictureResetMenu" caretTitle={t().image.resetPicture} caretActive={isMenuOpen('pictureResetMenu')} onCaret={() => toggleMenu('pictureResetMenu')} />
        {#if isMenuOpen('pictureResetMenu')}
          <div class="ribbon-menu" use:anchored role="menu">
            <button role="menuitem" disabled={!pic} onclick={() => { closeMenu(); resetPicture(editor); }}>
              <Icon name="update" size={16} />{t().image.resetPicture}
            </button>
            <button role="menuitem" data-cmd="picture-originalSize" disabled={!pic} onclick={() => { closeMenu(); resetPicture(editor, true); }}>
              <Icon name="originalSize" size={16} />{t().image.resetPictureSize}
            </button>
          </div>
        {/if}
      </div>
      <RibbonButton variant="small" icon="save" cmd="picture-save" label={t().image.savePicture} title={t().image.savePicture} disabled={!pic} onclick={() => void savePicture(editor)} />
    </div>
    <input bind:this={replaceInput} type="file" accept="image/*" style="display: none" data-cmd="picture-replaceFile"
      onchange={(e) => { const input = e.currentTarget as HTMLInputElement; replacePicture(editor, input.files?.[0]); input.value = ''; }} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.pictureStyle}>
    <!-- Word's Picture Border: the colours, then the weight and the dashes under them. -->
    <div class="rb-captioned" data-cmd="picture-borderColor" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={look.border?.color ?? null}
        defaultColor="#000000"
        title={t().image.pictureBorder}
        chevronTitle={t().image.pictureBorder}
        clearLabel={t().textBox.noBorder}
        disabled={!pic}
        onApply={(c) => setBorder({ color: c })}
        onClear={() => setBorder(null)}
        icon={pictureStrokeIcon}
        extra={borderSettings}
      />
      <span class="rb-caption">{t().image.pictureBorder}</span>
    </div>
    <RibbonButton variant="big" icon="shadow" cmd="picture-shadow" label={t().image.shadow} title={t().image.shadow} active={!!look.shadow} pressed={!!look.shadow} disabled={!pic}
      onclick={() => setPic({ shadow: look.shadow ? null : PICTURE_SHADOW })} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().image.rotate}>
    <!-- Split: the button turns right a quarter, its menu either way. -->
    <div class="rb-menu-wrap" use:clickOutside={'rotateMenu'}>
      <RibbonButton variant="big" icon="rotateRight" cmd="picture-rotateRight" label={t().image.rotate} title={t().image.rotateRight} disabled={!pic} onclick={() => rotatePicture(editor, 90)}
        caret caretPrimary caretCmd="rotateMenu" caretTitle={t().image.rotate} caretActive={isMenuOpen('rotateMenu')} onCaret={() => toggleMenu('rotateMenu')} />
      {#if isMenuOpen('rotateMenu')}
        <div class="ribbon-menu" use:anchored role="menu">
          <button role="menuitem" disabled={!pic} onclick={() => { closeMenu(); rotatePicture(editor, 90); }}>
            <Icon name="rotateRight" size={16} />{t().image.rotateRight}
          </button>
          <button role="menuitem" data-cmd="picture-rotateLeft" disabled={!pic} onclick={() => { closeMenu(); rotatePicture(editor, -90); }}>
            <Icon name="rotateLeft" size={16} />{t().image.rotateLeft}
          </button>
          <hr />
          <MenuFields fields={[{ cmd: 'picture-rotation', label: t().textBox.angle, value: (pic?.rotation as number) || 0, step: 1, min: -360, max: 360, set: (raw) => setPictureRotation(editor, raw) }]} disabled={!pic} />
        </div>
      {/if}
    </div>
    <div class="rb-col">
      <RibbonButton variant="small" icon="flipVertical" cmd="picture-flipVertical" label={t().image.flipVertical} title={t().image.flipVertical} active={!!pic?.flipV} disabled={!pic} onclick={() => flipPicture(editor, 'flipV')} />
      <RibbonButton variant="small" icon="flipHorizontal" cmd="picture-flipHorizontal" label={t().image.flipHorizontal} title={t().image.flipHorizontal} active={!!pic?.flipH} disabled={!pic} onclick={() => flipPicture(editor, 'flipH')} />
    </div>
  </RibbonGroup>

{/if}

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
    <RibbonButton variant="big" icon="accessibility" cmd="altText" label={t().ribbon.altText} title={altTitle} disabled={!editor} onclick={() => openAltText()} />
  {:else}
    <RibbonButton variant="big" icon="accessibility" cmd="shapeAltText" label={t().ribbon.altText} title={altTitle} disabled={!editor} onclick={() => openAltText()} />
  {/if}
</RibbonGroup>

{#if which === 'shape'}
  <div class="ribbon-sep"></div>

  <!-- Word's Shape Fill and Shape Outline: each a colour split with its settings under the palette. -->
  <RibbonGroup label={t().ribbon.groups.shapeStyles}>
    {#if featureOn('shapes')}
      <div class="rb-captioned" data-cmd="shape" use:captionClicks>
        <ShapePicker
          value={shapeKind ?? 'textbox'}
          onPick={(k) => editor?.chain().focus().setTextBoxAttrs({ shapeKind: k }).run()}
        />
        <span class="rb-caption">{t().textBox.shape}</span>
      </div>
    {/if}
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
        extra={fillSettings}
      />
      <span class="rb-caption">{t().textBox.fillColor}</span>
    </div>
    <div class="rb-captioned" data-cmd="borderColor" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={strokeColor ?? null}
        defaultColor="#2F5496"
        title={t().textBox.shapeOutline}
        chevronTitle={t().textBox.shapeOutline}
        clearLabel={t().textBox.noOutline}
        onApply={(c) => editor?.chain().focus().setTextBoxAttrs({ strokeColor: c }).run()}
        onClear={() => editor?.chain().focus().setTextBoxAttrs({ strokeColor: null }).run()}
        icon={strokeIcon}
        extra={outlineSettings}
      />
      <span class="rb-caption">{t().textBox.shapeOutline}</span>
    </div>
    <RibbonButton variant="big" icon="shadow" cmd="shapeShadow" label={t().image.shadow} title={t().image.shadow} active={!!box?.shadow} pressed={!!box?.shadow} disabled={!box}
      onclick={() => setBox({ shadow: box?.shadow ? null : PICTURE_SHADOW })} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <!-- Word's Text group: three dropdowns stacked; the inner margin rides the alignment's. -->
  <RibbonGroup label={t().ribbon.groups.text}>
    <div class="rb-col">
      <div class="rb-menu-wrap" use:clickOutside={'shapeTextDirection'}>
        <RibbonButton variant="small" icon={directionIcon} cmd="shapeTextDirection" label={t().table.textFlow} title={t().table.textFlow}
          disabled={!editor} caret active={isMenuOpen('shapeTextDirection')} onclick={() => toggleMenu('shapeTextDirection')} />
        {#if isMenuOpen('shapeTextDirection')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each DIRECTIONS as d (d.icon)}
              <button role="menuitemradio" aria-checked={textVertical === d.value} class:selected={textVertical === d.value} data-cmd={d.cmd}
                onclick={() => { closeMenu(); editor?.chain().focus().setTextBoxAttrs({ textVertical: d.value }).run(); }}>
                <Icon name={d.icon} size={16} />{d.label()}
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <div class="rb-menu-wrap" use:clickOutside={'shapeAlignText'}>
        <RibbonButton variant="small" icon={VALIGNS.find((v) => v.key === textVAlign)?.icon ?? 'alignTop'} cmd="shapeAlignText" label={t().textBox.alignText} title={t().textBox.alignText}
          disabled={!editor} caret active={isMenuOpen('shapeAlignText')} onclick={() => toggleMenu('shapeAlignText')} />
        {#if isMenuOpen('shapeAlignText')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each VALIGNS as v (v.key)}
              <button role="menuitemradio" aria-checked={textVAlign === v.key} class:selected={textVAlign === v.key} data-cmd={`textAlign-${v.icon.slice(5)}`}
                onclick={() => { closeMenu(); editor?.chain().focus().setTextBoxAttrs({ textVAlign: v.key }).run(); }}>
                <Icon name={v.icon} size={16} />{v.label()}
              </button>
            {/each}
            <hr />
            <MenuFields stacked disabled={!box} fields={[{ cmd: 'shapePadding', label: withUnit(t().toolbarExpanded.hfField(t().textBox.padding)),
              ...lengthAttrs(box ? Number(box.paddingCm) : null, 0, 5), set: (raw) => setBoxNumber('padding', raw) }]} />
            <button role="menuitemcheckbox" aria-checked={!box?.fixedHeight} data-cmd="shapeGrow" disabled={!box || isLine}
              onclick={() => setBox({ fixedHeight: !box?.fixedHeight })}>
              <span class="menu-check">{box && !box.fixedHeight ? '✓' : ''}</span>{t().textBox.growWithText}
            </button>
          </div>
        {/if}
      </div>
      {#if featureOn('wordArt')}
      <div class="rb-menu-wrap" use:clickOutside={'textWarp'}>
        <RibbonButton variant="small" icon="textWarp" cmd="textWarp" label={t().textBox.textWarp}
          title={`${t().textBox.textWarp}: ${t().textBox.textWarps[textWarp ? (isDrawnWarp(textWarp) ? textWarp : 'other') : 'none']}`}
          disabled={!box || isLine} caret active={isMenuOpen('textWarp')} onclick={() => toggleMenu('textWarp')} />
        {#if isMenuOpen('textWarp')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each ['none', ...DRAWN_WARPS] as const as w (w)}
              {@const on = (textWarp ?? 'none') === w}
              <button role="menuitemradio" aria-checked={on} class:selected={on}
                onclick={() => { closeMenu(); setBox(warpBoxAttrs(w === 'none' ? null : w, box?.width, box?.height)); }}>
                <span class="menu-check">{on ? '✓' : ''}</span>{t().textBox.textWarps[w]}
              </button>
            {/each}
            {#if textWarp && !isDrawnWarp(textWarp)}
              <button role="menuitemradio" aria-checked="true" class="selected" disabled>
                <span class="menu-check">✓</span>{t().textBox.textWarps.other}
              </button>
            {/if}
          </div>
        {/if}
      </div>
      {/if}
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <!-- Width over height, as in Picture Format; the angle, the mirroring and a line's arrows in a menu below. -->
  <RibbonGroup label={t().ribbon.size}>
    <div class="gap-grid size-grid">
      <label class="field" data-cmd="shapeWidth">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.width))}</span>
        <input type="number" {...lengthAttrs(cm(width), 0, 100)} onchange={(e) => setSize('width', (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="field" data-cmd="shapeHeight">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.height))}</span>
        <input type="number" {...lengthAttrs(cm(height), 0, 100)} onchange={(e) => setSize('height', (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <div class="rb-menu-wrap" use:clickOutside={'shapeSizeMore'}>
        <RibbonButton variant="small" icon="more" cmd="shapeSizeMore" label={t().image.sizeOptions} title={t().image.sizeOptions}
          disabled={!box} caret active={isMenuOpen('shapeSizeMore')} onclick={() => toggleMenu('shapeSizeMore')} />
        {#if isMenuOpen('shapeSizeMore')}
          <div class="ribbon-menu" use:anchored role="menu">
            <MenuFields stacked fields={[
              { cmd: 'shapeRotation', label: t().textBox.angle, value: rotation, step: 1, min: -360, max: 360, disabled: isLine, set: setRotation },
              ...(box && headChoices.length ? [{ cmd: 'shapeArrows', label: t().textBox.arrowHeads, value: shapeHeads(box),
                options: headChoices.map((h): [string, string] => [h, t().textBox.heads[h]]), set: (v: string) => setShapeHeads(editor, box, v as HeadChoice) }] : []),
            ]} />
            <hr />
            {#each [['flipVertical', 'flipV'], ['flipHorizontal', 'flipH']] as const as [key, attr] (key)}
              <button role="menuitemcheckbox" aria-checked={!!box?.[attr]} class:selected={!!box?.[attr]} data-cmd={`shapeFlip-${key}`} disabled={!box || !isLine}
                title={isLine ? t().image[key] : t().textBox.flipLinesOnly} onclick={() => setBox({ [attr]: !box?.[attr] })}>
                <Icon name={key} size={16} />{t().image[key]}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </RibbonGroup>
{/if}

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet fillIcon()}<span class="swatch" style="background: {fillColor ?? 'transparent'}"></span>{/snippet}
{#snippet borderSettings()}<MenuFields stacked fields={borderFields} disabled={!pic} />{/snippet}
{#snippet pictureStrokeIcon()}<span class="swatch outline" style="border-color: {look.border?.color ?? 'currentColor'}"></span>{/snippet}
{#snippet fillSettings()}
  <MenuFields stacked disabled={!box || !fillColor} fields={[{ cmd: 'shapeTransparency', label: t().image.transparency, value: boxTransparency,
    step: 5, min: 0, max: 100, set: (raw) => setBoxNumber('transparency', raw) }]} />
  <label class="keep extra-check" data-cmd="shapeGradient">
    <input type="checkbox" checked={!!box?.fillGradient} disabled={!box || !fillColor} onchange={toggleGradient} />
    <span>{t().textBox.gradient}</span>
  </label>
{/snippet}
{#snippet outlineSettings()}<MenuFields stacked fields={outlineFields} />{/snippet}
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

  .field input:focus { outline: none; border-color: var(--w-accent); }

  .keep { display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  /* One grid, so both columns' boxes share their rows and line up on each column's right edge. */
  .gap-grid { display: grid; grid-template-columns: auto auto; align-content: center; gap: 3px 12px; }
  .gap-grid .field > span { flex: 1; }
  .gap-grid .field input { width: 54px; height: 22px; padding: 0 1px 0 4px; }
  .gap-grid .field input::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }
  .field input:disabled { opacity: 0.5; }
  .size-grid { grid-template-columns: auto; row-gap: 2px; }
  /* Room for a length in pt or mm beside the spin buttons; three rows fit the band. */
  .size-grid .field input { width: 72px; height: 21px; }
  .size-grid .rb-menu-wrap { justify-self: start; }
  .rb-menu-wrap { position: relative; }
  .extra-check { padding: 2px 10px 4px; }
  .extra-check:has(:disabled) { opacity: 0.5; }
</style>
