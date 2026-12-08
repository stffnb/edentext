<script lang="ts">
  import { captionClicks, anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import Icon from '../Icon.svelte';
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import ColorPicker from '../../ColorPicker.svelte';
  import ShapePicker from '../../ShapePicker.svelte';
  import BorderWidthBox from '../../BorderWidthBox.svelte';
  import CaptionDialog from '../../CaptionDialog.svelte';
  import MenuFields from '../../toolbar/MenuFields.svelte';
  import { MIN_SIZE_PX, isCropping, type WrapMode } from '../../../editor/extensions/image';
  import { asOpacity, isLineKind, type StrokeDash } from '../../../utils/shapes';
  import { DRAWN_WARPS, isDrawnWarp, warpBoxAttrs, type TextWarp } from '../../../utils/textWarp';
  import { asLevel, asPictureBorder, asPictureOpacity, asPictureShadow, PICTURE_SHADOW, type PictureBorder } from '../../../utils/pictureLook';
  import { parseDecimal } from '../../../i18n/number';
  import { lengthAttrs, parseLength, withUnit } from '../../../i18n/lengthUnit.svelte';
  import { savePicture } from '../../pictureFile';
  import { LAYER_MENUS, LAYER_ICON, LAYER_LABEL, layerSteps, applyLayerStep, hasWrapGap, pictureCm, flipPicture, positionFields, replacePicture, selectedFrame, resetPicture, pictureScale, setPictureScale, rotatePicture, selectedPicture, setPictureRotation, gapFields, setFrameWrap, cropFields, setPictureSize, WRAP_CHOICES, wrapChoice, wrapIcon, wrapLabel, type WrapChoice, shapeHeadChoices, shapeHeads, setShapeHeads, type HeadChoice } from '../../frameCommands';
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

  <!-- Width over height in the first column, scale over the ratio lock in the second. -->
  <RibbonGroup label={t().image.size}>
    <div class="gap-grid size-grid">
      <label class="field" data-cmd="picture-width">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.width))}</span>
        <input type="number" {...lengthAttrs(pic ? pictureCm(pic.width) : null, 0.6, 200)} disabled={!pic}
          onchange={(e) => setPictureSize(editor, 'width', (e.currentTarget as HTMLInputElement).value, keepRatio)} />
      </label>
      <label class="field" data-cmd="picture-scale">
        <span>{t().image.scale} (%)</span>
        <input type="number" min="1" max="1000" step="5" value={pic ? pictureScale(editor) : null} disabled={!pic}
          onchange={(e) => setPictureScale(editor, (e.currentTarget as HTMLInputElement).value)} />
      </label>
      <label class="field" data-cmd="picture-height">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.height))}</span>
        <input type="number" {...lengthAttrs(pic ? pictureCm(pic.height) : null, 0.6, 200)} disabled={!pic}
          onchange={(e) => setPictureSize(editor, 'height', (e.currentTarget as HTMLInputElement).value, keepRatio)} />
      </label>
      <label class="keep" data-cmd="picture-keepRatio">
        <input type="checkbox" bind:checked={keepRatio} />
        <span>{t().image.keepRatio}</span>
      </label>
    </div>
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
    <!-- Word's column beside the adjustments; saving the picture is in its context menu. -->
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
              <Icon name="zoomReset" size={16} />{t().image.resetPictureSize}
            </button>
          </div>
        {/if}
      </div>
    </div>
    <!-- Not shown, as in Word: the command search clicks it, the context menu has its own. -->
    <button hidden data-cmd="picture-save" disabled={!pic} onclick={() => void savePicture(editor)}>{t().image.savePicture}</button>
    <input bind:this={replaceInput} type="file" accept="image/*" style="display: none" data-cmd="picture-replaceFile"
      onchange={(e) => { const input = e.currentTarget as HTMLInputElement; replacePicture(editor, input.files?.[0]); input.value = ''; }} />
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
        </div>
      {/if}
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
          onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v !== 'other') setBox(warpBoxAttrs(v === 'none' ? null : v as TextWarp, box?.width, box?.height)); }}>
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
  /* Room for a length in pt or mm and a scale in the thousands beside the spin buttons. */
  .size-grid .field input { width: 72px; }
  .size-grid .keep { grid-column: auto; }
  .rb-menu-wrap { position: relative; }
</style>
