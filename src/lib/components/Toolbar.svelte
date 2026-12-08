<script lang="ts">
  import ReadGate from './ReadGate.svelte';
  import type { Editor } from '@tiptap/core';
  import HistoryButton from './HistoryButton.svelte';
  import AlignButton from './AlignButton.svelte';
  import Icon from './ribbon/Icon.svelte';
  import { checklistActive } from '../editor/extensions/checklist';
  import { orderedTypesFor, type OrderedListType } from '../utils/orderedListTypes';
  import { BULLET_TYPES } from '../utils/bulletListTypes';
  import CharGrid from './CharGrid.svelte';
  import { pickPictureBullet } from './pickPictureBullet';
  import { effectiveOrderedTypeAt, inChapterHeading } from '../editor/extensions/orderedList';
  import { outlineIsEmpty } from '../styles/outlineNumbering';
  import { listStyleNameAt, numberingAt } from '../editor/extensions/listStyle';
  import { askNumberingValue, askNumberFormat, orderedListAt } from '../editor/numberingValue';
  import { sampleDir } from '../utils/orderedListTypes';
  import { listLevelMarker, type ListStyle } from '../styles/listStyles';
  import { isInHeaderCell } from '../editor/extensions/tableHeaderRow';
  import { cellRegionText } from '../editor/extensions/tableStyle';
  import { blockStyleName } from '../editor/extensions/paragraphStyle';
  import { activeCharacterStyle } from '../editor/extensions/characterStyle';
  import { DEFAULT_STYLE, headingStyleName, resolveStyle, visibleStyles, type StyleFamily } from '../styles/styleSheet';
  import { MAX_HEADING_LEVEL } from '../styles/headings';
  import { showAllStyles, styleSheet, toggleAllStyles } from '../styles/sheet.svelte';
  import { styleLabel, t } from '../i18n/i18n.svelte';
  import { withShortcut } from '../i18n/shortcut';
  import { shortcutHint, type ShortcutId } from '../editor/shortcuts';
  import ColorPicker from './ColorPicker.svelte';
  import FontPicker from './toolbar/FontPicker.svelte';
  import SizePicker from './toolbar/SizePicker.svelte';
  import IslandMenu from './toolbar/IslandMenu.svelte';
  import { clickOutside, closeMenu, isMenuOpen, toggleMenu } from './ribbon/menu.svelte';
  import { uniformMarkColor } from '../utils/selectionFormat';
  import { LINE_STYLES, setLineStyle, setUnderlineColor } from './formatCommands';

  // Bullet-marker tooltip by char, with the char itself as fallback.
  function bulletName(char: string): string {
    return (t().toolbar.bullets as Record<string, string>)[char] ?? char;
  }

  // The style manager is mounted once in App.svelte; the gallery only asks for it.
  let { editor, tick, onManageStyles, scripts = { cjk: false, cyrillic: false } }: {
    editor: Editor | null;
    tick: number;
    onManageStyles?: (family: StyleFamily) => void;
    scripts?: { cjk: boolean; cyrillic: boolean };
  } = $props();

  // The document's named paragraph styles (LibreOffice model): the gallery lists the
  // registry, assigning one only sets the style — hard formatting stays, as in Word/LO.
  let sheet = $derived(styleSheet());
  // Character styles apply to the selected run, not the block (LibreOffice's second family).
  let charStyles = $derived(Object.values(sheet.character ?? {}));
  let currentCharStyle = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    return activeCharacterStyle(editor.state as never);
  });

  function applyCharStyle(name: string) {
    closeMenu();
    if (!editor) return;
    // Clicking the active one removes it, like a toggle.
    if (currentCharStyle === name) editor.chain().focus().unsetCharacterStyle().run();
    else editor.chain().focus().setCharacterStyle(name).run();
  }


  // Menu entries preview their own style, clamped so the list stays compact.
  function previewSize(name: string): string {
    const pt = resolveStyle(sheet, name).text.fontSizePt ?? 12;
    return `${Math.min(1.35, Math.max(0.85, pt / 20))}rem`;
  }

  let stylesOpen = $derived(isMenuOpen('styles'));

  // $derived re-evaluates whenever `tick` changes (i.e. on every TipTap transaction)
  let isHeading    = $derived(tick >= 0 && !!editor?.isActive('heading'));

  // The style assigned to the cursor's block (headings without one fall back to their level).
  let currentStyle = $derived.by<string>(() => {
    if (tick < 0 || !editor) return DEFAULT_STYLE;
    return blockStyleName(editor.state.selection.$from.parent as never);
  });

  let galleryStyles = $derived(visibleStyles(sheet, showAllStyles(), currentStyle));

  // Only the styles the Shortcuts extension binds carry a hint.
  function styleShortcut(name: string): string | undefined {
    if (name === DEFAULT_STYLE) return shortcutHint('styleStandard');
    const level = sheet.paragraph[name]?.outlineLevel;
    // The keys apply the built-in heading styles, not any style at that level.
    if (!level || level > MAX_HEADING_LEVEL || name !== headingStyleName(level)) return undefined;
    return shortcutHint(`heading${level}` as ShortcutId);
  }

  function applyStyle(name: string) {
    closeMenu();
    if (!editor) return;
    const level = sheet.paragraph[name]?.outlineLevel;
    // The header/footer schema has no heading node.
    if (level && !editor.schema.nodes.heading) return;
    editor.commands.setParagraphStyle(name);
  }

  // Header-row cells render bold by default (CSS), like headings — so the Bold button
  // toggles the fontWeight:'normal' override there too (keeps header bold editable).
  // A table style's regions render the same way, so they count as well.
  let inHeaderCell = $derived(
    tick >= 0 && !!editor
      && (isInHeaderCell(editor.state) || cellRegionText(editor.state, sheet.table).bold === true),
  );
  let boldByDefault = $derived(isHeading || inHeaderCell);
  // fontWeight:'normal' is set explicitly to override the default boldness
  let hasNormalWeight = $derived(tick >= 0 && !!editor?.isActive('textStyle', { fontWeight: 'normal' }));
  // Bold = explicit bold mark, OR a bold-by-default context that hasn't been un-bolded
  let isBold       = $derived(tick >= 0 && (!!editor?.isActive('bold') || (boldByDefault && !hasNormalWeight)));
  let isItalic     = $derived(tick >= 0 && !!editor?.isActive('italic'));
  let isUnderline  = $derived(tick >= 0 && !!editor?.isActive('underline'));
  let underlineColor = $derived(isUnderline ? ((editor!.getAttributes('underline').lineColor as string | null) ?? null) : null);
  let isStrike     = $derived(tick >= 0 && !!editor?.isActive('strike'));
  let isBulletList = $derived(tick >= 0 && !!editor?.isActive('bulletList'));
  let isChecklist = $derived(tick >= 0 && !!editor && checklistActive(editor.state));
  let canChecklist = $derived(tick >= 0 && !!editor && editor.can().toggleChecklist());
  // A note takes no list, nor a table selected whole.
  let canList = $derived(tick >= 0 && editor ? { bullet: editor.can().toggleBulletList(), ordered: editor.can().toggleOrderedList() } : { bullet: false, ordered: false });
  // On a heading the button stands for the chapter numbering it switches.
  let isOrderedList = $derived(tick >= 0 && !!editor
    && (editor.isActive('orderedList') || (inChapterHeading(editor.state) && !outlineIsEmpty(sheet.outline))));

  // Effective numbering at the cursor's list level — explicit attr, inherited
  // multilevel chain, or the depth default (null when not in an ordered list).
  let currentOrderedType = $derived.by<OrderedListType | null>(() => {
    if (tick < 0 || !editor || !editor.isActive('orderedList')) return null;
    return effectiveOrderedTypeAt(editor.state);
  });

  let olMenuOpen = $derived(isMenuOpen('numbering'));
  let blMenuOpen = $derived(isMenuOpen('bullets'));

  // Named list styles, split by their first level's kind so each dropdown lists its own.
  let bulletListStyles = $derived(Object.values(sheet.list ?? {}).filter((s) => s.levels[0]?.kind === 'bullet'));
  let orderedListStyles = $derived(Object.values(sheet.list ?? {}).filter((s) => s.levels[0]?.kind !== 'bullet'));
  let currentListStyle = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    return listStyleNameAt(editor.state as never);
  });

  // The style's level-1 marker as the menu preview.
  function listStylePreview(s: ListStyle): string {
    return s.multilevel ? '1.1.' : listLevelMarker(s, 1);
  }

  // Assign a named list style (clicking the active one clears it); creates the list
  // first if the selection isn't in one.
  function applyListStyle(s: ListStyle, kind: 'bulletList' | 'orderedList') {
    if (!editor) return;
    closeMenu();
    const chain = editor.chain().focus();
    if (!editor.isActive('bulletList') && !editor.isActive('orderedList')) {
      if (kind === 'bulletList') chain.toggleBulletList();
      else chain.toggleOrderedList();
    }
    chain.setListStyle(currentListStyle === s.name ? null : s.name).run();
  }

  function manageListStyles() {
    closeMenu();
    onManageStyles?.('list');
  }

  // Marker char of the innermost bullet list at the cursor (null = default cycle
  // or not in a bullet list).
  let hasBulletImage = $derived(tick >= 0 && !!editor?.isActive('bulletList') && !!editor.getAttributes('bulletList').bulletImage);
  let currentBulletChar = $derived.by<string | null>(() => {
    if (tick < 0 || !editor || !editor.isActive('bulletList')) return null;
    return (editor.getAttributes('bulletList').bulletChar ?? null) as string | null;
  });

  // Toggle a plain bullet list — the split button's main half.
  function toggleBulletList() {
    closeMenu();
    editor?.chain().focus().toggleBulletList().run();
  }

  // Apply a marker char to the innermost list level (null = default); creates the
  // list first if the selection isn't in one.
  let moreBullets = $state(false);
  function applyBulletChar(char: string | null) {
    if (!editor) return;
    closeMenu();
    const chain = editor.chain().focus();
    if (!editor.isActive('bulletList')) chain.toggleBulletList();
    chain.setBulletChar(char).run();
  }

  // Toggle a plain (decimal) ordered list — the split button's main half.
  function toggleOrderedList() {
    closeMenu();
    editor?.chain().focus().toggleOrderedList().run();
  }

  // Apply a numbering style; creates the list first if the selection isn't in one.
  function applyOrderedType(key: OrderedListType) {
    if (!editor) return;
    closeMenu();
    const chain = editor.chain().focus();
    if (!editor.isActive('orderedList')) chain.toggleOrderedList();
    chain.setOrderedListType(key).run();
  }

  // Font colour lives on the textStyle mark, highlight on its own mark.
  let fontColor = $derived(tick >= 0 && editor ? uniformMarkColor(editor.state, 'textStyle') : null);
  let highlight = $derived(tick >= 0 && editor ? uniformMarkColor(editor.state, 'highlight') : null);

</script>

<div class="toolbar">
  {#if editor}
  <ReadGate>
    <div class="toolbar-group">
      <button
        class:active={isBold}
        onclick={() => {
          if (boldByDefault) {
            if (hasNormalWeight) {
              // Restore the default (heading / header-row) bold
              editor?.chain().focus().unsetFontWeight().run();
            } else {
              // Override the default bold with explicit font-weight: normal
              editor?.chain().focus().setFontWeight('normal').run();
            }
          } else {
            editor?.chain().focus().toggleBold().run();
          }
        }}
        title={`${t().toolbar.bold} (${withShortcut('Ctrl+B')})`}
        data-cmd="bold"
      >
        <strong>{t().toolbar.glyphs.bold}</strong>
      </button>
      <button
        class:active={isItalic}
        onclick={() => editor?.chain().focus().toggleItalic().run()}
        title={`${t().toolbar.italic} (${withShortcut('Ctrl+I')})`}
        data-cmd="italic"
      >
        <em>{t().toolbar.glyphs.italic}</em>
      </button>
      <!-- The chevron holds the line styles, as the ribbon's split button does. -->
      {#snippet lineStyles(mark: 'underline' | 'strike')}
        {#each LINE_STYLES as style}
          <button onclick={() => { closeMenu(); if (editor) setLineStyle(editor, mark, style); }}>
            <span style="text-decoration: {mark === 'underline' ? 'underline' : 'line-through'}; text-decoration-style: {style}; text-underline-offset: 3px">{t().ribbon.lineStyles[style]}</span>
          </button>
        {/each}
      {/snippet}
      <IslandMenu id="underline" cmd="underline" caretCmd="underlineMenu" content={underlineGlyph} title={`${t().toolbar.underline} (${withShortcut('Ctrl+U')})`}
        active={isUnderline} onclick={() => editor?.chain().focus().toggleUnderline().run()}>
        {@render lineStyles('underline')}
        <div class="line-color" data-cmd="underlineColor">
          <span>{t().characterDialog.underlineColor}</span>
          <ColorPicker {editor} currentColor={underlineColor} defaultColor={underlineColor || '#000000'} title={t().characterDialog.underlineColor} chevronTitle={t().characterDialog.underlineColor}
            onApply={(c) => { closeMenu(); if (editor) setUnderlineColor(editor, c); }} onClear={() => { closeMenu(); if (editor) setUnderlineColor(editor, null); }} />
        </div>
      </IslandMenu>
      <IslandMenu id="strike" cmd="strike" content={strikeGlyph} title={`${t().toolbar.strikethrough} (${withShortcut('Ctrl+Shift+S')})`}
        active={isStrike} onclick={() => editor?.chain().focus().toggleStrike().run()}>
        {@render lineStyles('strike')}
      </IslandMenu>
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <FontPicker {editor} {tick} />
      <SizePicker {editor} {tick} />
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <span class="cmd" data-cmd="fontColor"><ColorPicker
        {editor}
        currentColor={fontColor}
        defaultColor="#C00000"
        title={t().toolbarExpanded.fontColor}
        chevronTitle={t().toolbarExpanded.chooseFontColor}
        onOpen={closeMenu}
        onApply={(c, r) => editor?.chain().focus().setTextSelection(r).setColor(c).run()}
        onClear={(r) => editor?.chain().focus().setTextSelection(r).unsetColor().run()}
      >
        {#snippet icon()}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <text x="8" y="14" text-anchor="middle" font-size="15" font-family="sans-serif" fill="currentColor">A</text>
          </svg>
        {/snippet}
      </ColorPicker></span>
      <span class="cmd" data-cmd="highlight"><ColorPicker
        {editor}
        currentColor={highlight}
        defaultColor="#FFFF00"
        title={t().toolbarExpanded.highlightColor}
        chevronTitle={t().toolbarExpanded.chooseHighlightColor}
        clearLabel={t().toolbarExpanded.noColor}
        onOpen={closeMenu}
        onApply={(c, r) => editor?.chain().focus().setTextSelection(r).setHighlight({ color: c }).run()}
        onClear={(r) => editor?.chain().focus().setTextSelection(r).unsetHighlight().run()}
      >
        {#snippet icon()}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>
            <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" opacity="0.3"/>
          </svg>
        {/snippet}
      </ColorPicker></span>
      <button
        onclick={() => editor?.commands.clearDirectFormatting()}
        title={`${t().toolbarExpanded.clearFormatting} (${shortcutHint('clearFormatting')})`}
        data-cmd="clearFormatting"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <text x="0" y="12" font-size="12" font-family="var(--font-serif, serif)" font-weight="700" font-style="italic" fill="currentColor">A</text>
          <line x1="0.5" y1="14.2" x2="7.5" y2="14.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          <g transform="rotate(35 10 6)">
            <rect x="6.5" y="3.4" width="9" height="4.4" rx="1.3" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.4"/>
            <line x1="9.7" y1="3.4" x2="9.7" y2="7.8" stroke="currentColor" stroke-width="1.2"/>
          </g>
        </svg>
      </button>
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <div class="ol-picker" use:clickOutside={'styles'}>
        <button
          class="style-button"
          data-cmd="styleGallery"
          onclick={() => toggleMenu('styles')}
          title={t().toolbar.styles.title}
          aria-haspopup="menu"
          aria-expanded={stylesOpen}
        >
          <span class="style-current">{styleLabel(currentStyle)}</span>
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
            <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        {#if stylesOpen}
          <div class="ol-dropdown style-dropdown" role="menu">
            <div class="menu-scroll">
              <div class="ol-section-label">{t().toolbar.styles.title}</div>
              {#each galleryStyles as s}
                {@const preview = resolveStyle(sheet, s.name)}
                <button
                  class="ol-option style-option"
                  data-cmd={`style-${s.name}`}
                  class:active={currentStyle === s.name}
                  onclick={() => applyStyle(s.name)}
                  role="menuitemradio"
                  aria-checked={currentStyle === s.name}
                  title={styleShortcut(s.name)}
                  style="font-size: {previewSize(s.name)}; font-weight: {preview.text.bold ? 600 : 400}; font-style: {preview.text.italic ? 'italic' : 'normal'}"
                >
                  {styleLabel(s.name)}
                </button>
              {/each}
              <button
                class="ol-option style-option show-all"
                class:active={showAllStyles()}
                onclick={toggleAllStyles}
                aria-pressed={showAllStyles()}
              >
                {t().styles.showAll}
              </button>
              {#if charStyles.length}
                <div class="ol-section-label char-label">{t().styles.characterStyles}</div>
                {#each charStyles as c}
                  {@const preview = resolveStyle(sheet, c.name, 'character')}
                  <button
                    class="ol-option style-option"
                    class:active={currentCharStyle === c.name}
                    onclick={() => applyCharStyle(c.name)}
                    role="menuitemradio"
                    aria-checked={currentCharStyle === c.name}
                    style="font-weight: {preview.text.bold ? 600 : 400}; font-style: {preview.text.italic ? 'italic' : 'normal'}; font-family: {preview.text.fontFamily ?? 'inherit'}"
                  >
                    {styleLabel(c.name)}
                  </button>
                {/each}
              {/if}
            </div>
            <button class="ol-option manage" onclick={() => { closeMenu(); onManageStyles?.('paragraph'); }}>
              <!-- Sliders, as on the Tools button: this opens a settings surface -->
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2 4.5h8M13 4.5h1M2 11.5h1M6 11.5h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                <circle cx="11.5" cy="4.5" r="1.6" stroke="currentColor" stroke-width="1.4"/>
                <circle cx="4.5" cy="11.5" r="1.6" stroke="currentColor" stroke-width="1.4"/>
              </svg>
              {t().styles.manage}
            </button>
          </div>
        {/if}
      </div>
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <div class="ol-picker" use:clickOutside={'bullets'}>
        <div class="ol-split">
          <button
            class="ol-main"
            class:active={isBulletList}
            data-cmd="bulletList"
            disabled={!canList.bullet}
            onclick={toggleBulletList}
            title={t().toolbar.bulletList}
          >
            <svg class="icon-flip" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle class="tint-f tint-blue" cx="2" cy="4" r="1.5" fill="currentColor"/>
              <circle class="tint-f tint-blue" cx="2" cy="8" r="1.5" fill="currentColor"/>
              <circle class="tint-f tint-blue" cx="2" cy="12" r="1.5" fill="currentColor"/>
              <line x1="5.5" y1="4" x2="15" y2="4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="5.5" y1="8" x2="15" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="5.5" y1="12" x2="15" y2="12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
          <button
            class="ol-chevron"
            class:active={isBulletList}
            data-cmd="bulletsMenu"
            onclick={() => toggleMenu('bullets')}
            title={t().toolbar.bulletSymbol}
            aria-haspopup="menu"
            aria-expanded={blMenuOpen}
          >
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
              <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
        {#if blMenuOpen}
          <div class="ol-dropdown bl-dropdown" role="menu">
            <div class="ol-section-label">{t().toolbar.bulletSymbol}</div>
            <button
              class="ol-option"
              class:active={isBulletList && currentBulletChar === null && !hasBulletImage}
              onclick={() => applyBulletChar(null)}
              role="menuitemradio"
              aria-checked={isBulletList && currentBulletChar === null && !hasBulletImage}
            >
              <span class="ol-option-preview">•</span>
              <span class="ol-option-label">{t().toolbar.bulletDefault}</span>
            </button>
            <div class="bl-grid">
              {#each BULLET_TYPES as b}
                <button
                  class="bl-tile"
                  class:active={currentBulletChar === b.char}
                  onclick={() => applyBulletChar(b.char)}
                  title={bulletName(b.char)}
                  role="menuitemradio"
                  aria-checked={currentBulletChar === b.char}
                >{b.char}</button>
              {/each}
              {#if currentBulletChar && !BULLET_TYPES.some((b) => b.char === currentBulletChar)}
                <button class="bl-tile active" role="menuitemradio" aria-checked="true" onclick={() => applyBulletChar(currentBulletChar)}>{currentBulletChar}</button>
              {/if}
            </div>
            <button class="ol-option" aria-expanded={moreBullets} onclick={() => (moreBullets = !moreBullets)}>
              <span class="ol-option-preview">Ω</span>
              <span class="ol-option-label">{t().toolbar.moreBullets}</span>
            </button>
            {#if moreBullets}<div class="bl-more"><CharGrid onPick={(c) => { moreBullets = false; applyBulletChar(c); }} /></div>{/if}
            <button class="ol-option" class:active={hasBulletImage} onclick={() => { closeMenu(); if (editor) pickPictureBullet(editor); }}>
              <span class="ol-option-preview">▣</span>
              <span class="ol-option-label">{t().toolbar.pictureBullet}</span>
            </button>
            <button
              class="ol-option"
              class:active={isChecklist}
              data-cmd="checklist"
              disabled={!canChecklist}
              onclick={() => { closeMenu(); editor?.chain().focus().toggleChecklist().run(); }}
              role="menuitemcheckbox"
              aria-checked={isChecklist}
            >
              <span class="ol-option-preview"><Icon name="checklist" size={14} /></span>
              <span class="ol-option-label">{t().toolbar.checklist}</span>
            </button>
            {#if bulletListStyles.length}
              <div class="ol-section-label">{t().styles.listStyles}</div>
              {#each bulletListStyles as s (s.name)}
                <button
                  class="ol-option"
                  class:active={currentListStyle === s.name}
                  onclick={() => applyListStyle(s, 'bulletList')}
                  role="menuitemradio"
                  aria-checked={currentListStyle === s.name}
                >
                  <span class="ol-option-preview">{listStylePreview(s)}</span>
                  <span class="ol-option-label">{styleLabel(s.name)}</span>
                </button>
              {/each}
            {/if}
            <button class="ol-option" onclick={manageListStyles} role="menuitem">
              <span class="ol-option-label">{t().styles.manageListStyles}</span>
            </button>
          </div>
        {/if}
      </div>
      <div class="ol-picker" use:clickOutside={'numbering'}>
        <div class="ol-split">
          <button
            class="ol-main"
            class:active={isOrderedList}
            data-cmd="orderedList"
            disabled={!canList.ordered}
            onclick={toggleOrderedList}
            title={t().toolbar.orderedList}
          >
            <svg class="icon-flip" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <text class="icon-keep tint-f tint-blue" x="0" y="5.5" font-size="5" font-weight="bold" font-family="sans-serif" fill="currentColor">1.</text>
              <text class="icon-keep tint-f tint-blue" x="0" y="9.5" font-size="5" font-weight="bold" font-family="sans-serif" fill="currentColor">2.</text>
              <text class="icon-keep tint-f tint-blue" x="0" y="13.5" font-size="5" font-weight="bold" font-family="sans-serif" fill="currentColor">3.</text>
              <line x1="5.5" y1="4" x2="15" y2="4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="5.5" y1="8" x2="15" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="5.5" y1="12" x2="15" y2="12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
          <button
            class="ol-chevron"
            data-cmd="numberingMenu"
            class:active={isOrderedList}
            onclick={() => toggleMenu('numbering')}
            title={t().toolbar.numberingStyle}
            aria-haspopup="menu"
            aria-expanded={olMenuOpen}
          >
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
              <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
        {#if olMenuOpen}
          <div class="ol-dropdown" role="menu">
            <div class="ol-section-label">{t().toolbar.numbering}</div>
            {#each orderedTypesFor(scripts, currentOrderedType) as o}
              <button
                class="ol-option"
                class:active={currentOrderedType === o.key}
                onclick={() => applyOrderedType(o.key)}
                title={o.label}
                role="menuitemradio"
                aria-checked={currentOrderedType === o.key}
              >
                <span class="ol-option-preview" dir={sampleDir(o)}>{o.preview}</span>
                <span class="ol-option-label" dir={sampleDir(o)}>{o.label}</span>
              </button>
            {/each}
            {#if orderedListStyles.length}
              <div class="ol-section-label">{t().styles.listStyles}</div>
              {#each orderedListStyles as s (s.name)}
                <button
                  class="ol-option"
                  class:active={currentListStyle === s.name}
                  onclick={() => applyListStyle(s, 'orderedList')}
                  role="menuitemradio"
                  aria-checked={currentListStyle === s.name}
                >
                  <span class="ol-option-preview">{listStylePreview(s)}</span>
                  <span class="ol-option-label">{styleLabel(s.name)}</span>
                </button>
              {/each}
            {/if}
            <button class="ol-option" data-cmd="setNumberingValue" disabled={!(tick >= 0 && editor && numberingAt(editor.state))} onclick={() => { closeMenu(); if (editor) void askNumberingValue(editor); }} role="menuitem">
              <span class="ol-option-label">{t().contextMenu.setNumberingValue}</span>
            </button>
            <button class="ol-option" data-cmd="numberFormat" disabled={!(tick >= 0 && editor && orderedListAt(editor.state))} onclick={() => { closeMenu(); if (editor) void askNumberFormat(editor); }} role="menuitem">
              <span class="ol-option-label">{t().contextMenu.numberFormat}</span>
            </button>
            <button class="ol-option" onclick={manageListStyles} role="menuitem">
              <span class="ol-option-label">{t().styles.manageListStyles}</span>
            </button>
          </div>
        {/if}
      </div>
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <AlignButton {editor} {tick} />
    </div>

    <div class="toolbar-separator"></div>

    <div class="toolbar-group">
      <HistoryButton {editor} {tick} direction="undo" />
      <HistoryButton {editor} {tick} direction="redo" />
    </div>
  </ReadGate>
  {/if}
</div>

{#snippet underlineGlyph()}<u>{t().toolbar.glyphs.underline}</u>{/snippet}
{#snippet strikeGlyph()}<s>ab</s>{/snippet}

<style>
  .line-color { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 8px; border-top: 1px solid var(--w-border); margin-top: 2px; }
  /* Sits inside the header island (which paints the frosted background). Not a
     stacking context: its dropdowns (z:200) must join the header's context so they
     paint above the island scrollbar (z:1) while it stays above the island surface. */
  .toolbar {
    display: flex;
    align-items: center;
    gap: 0.125rem;
    padding: 0.5rem 1rem;
    background: transparent;
  }

  .toolbar-group {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  /* Marks a reused picker for the command search without adding a box around it. */
  .cmd { display: contents; }

  .toolbar-separator {
    width: 1px;
    height: 1.2rem;
    background: var(--color-border);
    margin: 0 0.3rem;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--toolbar-btn-size);
    height: var(--toolbar-btn-size);
    padding: 0 0.3rem;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 0.85rem;
    font-family: var(--font-sans);
    cursor: pointer;
    transition: background 0.15s;
  }

  button:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  button.active {
    background: var(--color-primary);
    color: white;
  }

  button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* Plain toolbar buttons gain a primary outline on hover (split buttons handle
     their own; menu items keep border:none so border-color is a no-op). */
  .toolbar-group > button {
    border: 1px solid transparent;
    transition: background 0.15s, border-color 0.15s;
  }

  .toolbar-group > button:hover:not(:disabled) {
    border-color: var(--color-primary);
  }

  /* Style gallery: a combobox-style button showing the block's current style. */
  .style-button {
    justify-content: space-between;
    gap: 0.4rem;
    min-width: 8.5rem;
    padding: 0 0.45rem;
    border: 1px solid var(--color-border);
  }

  .style-button:hover:not(:disabled) {
    border-color: var(--color-primary);
  }

  .style-current {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .style-option {
    line-height: 1.2;
  }

  /* The gallery lists every registered style, so it scrolls inside itself like the
     font picker instead of growing past the viewport. The panel itself never
     scrolls, so an overscroll bounce can't drag its background off the frame. */
  .style-dropdown {
    max-height: 360px;
    overflow: hidden;
  }

  .show-all {
    font-size: 0.8rem;
    color: var(--color-text-muted);
  }

  /* Sits below the scrolling gallery (margins cancel the dropdown's padding) so it
     is reachable without scrolling to the last style. */
  /* Qualified with .ol-option: that rule sits further down the sheet, so at equal
     specificity its width/padding/hover would win over this one's. */
  .ol-option.manage {
    flex-shrink: 0;
    /* auto, so the negative margins bleed the row to both panel edges instead of
       pushing a 100%-wide box 4px past the right one. */
    width: auto;
    margin: 2px -2px -2px;
    padding: 0.45rem 0.6rem;
    gap: 0.45rem;
    background: color-mix(in srgb, var(--color-primary) 8%, var(--color-surface));
    border-top: 1px solid var(--color-border);
    border-radius: 0;
    font-weight: 600;
    white-space: nowrap;
    /* Mixed toward the text color so it stays legible on the dark surfaces too. */
    color: color-mix(in srgb, var(--color-primary) 55%, var(--color-text));
  }

  .manage svg {
    flex-shrink: 0;
  }

  .ol-option.manage:hover {
    background: color-mix(in srgb, var(--color-primary) 16%, var(--color-surface));
  }

  /* Ordered-list split button: main toggle + chevron that opens the numbering
     style menu, rendered as one joined control. */
  .ol-picker {
    position: relative;
  }

  .ol-split {
    display: inline-flex;
    align-items: stretch;
    height: var(--toolbar-btn-size);
    border: 1px solid transparent;
    border-radius: var(--radius);
    overflow: hidden;
    transition: border-color 0.15s;
  }

  .ol-split:hover {
    border-color: var(--color-primary);
  }

  .ol-split:hover .ol-chevron {
    border-inline-start-color: var(--color-border);
  }

  .ol-main {
    min-width: unset;
    height: 100%;
    padding-block: 0;
    padding-inline: 0.3rem 0.2rem;
    border-radius: 0;
  }

  .ol-chevron {
    min-width: unset;
    width: 1rem;
    height: 100%;
    padding: 0;
    border-inline-start: 1px solid transparent;
    border-radius: 0;
    transition: background 0.15s, border-color 0.15s;
  }

  .ol-dropdown {
    position: absolute;
    top: calc(100% + 3px);
    inset-inline-start: 0;
    min-width: 170px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    z-index: 200;
    padding: 2px;
    display: flex;
    flex-direction: column;
    /* The toolbar sits at the top of the window; a long menu scrolls inside the rest. */
    max-height: calc(100vh / var(--zoomed, 1) - 7rem);
    overflow-y: auto;
  }

  /* Ruled and pinned like the font list's headings. */
  .ol-section-label {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 0.3rem 0.6rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-text-muted);
    font-family: var(--font-sans);
    user-select: none;
  }

  .ol-section-label:not(:first-child) {
    margin-top: 6px;
  }

  /* Its divider above already sets the section off. */
  .ol-section-label.char-label {
    position: static;
    margin-top: 2px;
    border-top: 1px solid var(--color-border);
    border-bottom: none;
  }

  .ol-option {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: unset;
    height: auto;
    padding: 0.35rem 0.6rem;
    border-radius: calc(var(--radius) - 2px);
    justify-content: flex-start;
    text-align: start;
  }

  .ol-option:hover {
    background: var(--color-btn-hover);
  }

  .ol-option.active {
    background: var(--color-primary);
    color: white;
  }

  .ol-option-preview {
    display: inline-flex;
    justify-content: center;
    min-width: 1.6rem;
    font-family: var(--font-serif, serif);
    font-size: 0.9rem;
  }

  .ol-option-label {
    font-size: 0.8rem;
    color: var(--color-text-muted);
  }

  .ol-option.active .ol-option-label {
    color: white;
  }

  /* Bullet-symbol picker: the curated chars as a compact tile grid. */
  .bl-dropdown {
    min-width: 130px;
  }

  /* The symbol table inside the bullet menu: its own width, scrolling within. */
  .bl-more { width: 300px; padding: 4px 6px; }
  .bl-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
    padding: 2px;
  }

  .bl-tile {
    min-width: unset;
    height: 1.9rem;
    padding: 0;
    border-radius: calc(var(--radius) - 2px);
    /* Same symbol shim the list markers use, so tiles preview the real glyphs. */
    font-family: 'EdenText Symbols', var(--font-serif, serif);
    font-size: 1rem;
  }

  .bl-tile:hover {
    background: var(--color-btn-hover);
  }

  .bl-tile.active {
    background: var(--color-primary);
    color: white;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  button.active:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
