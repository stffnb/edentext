<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { checklistActive } from '../../../editor/extensions/checklist';
  import { runShortcut } from '../../shortcutList';
  import type { Editor } from '@tiptap/core';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import ReadGate from '../../ReadGate.svelte';
  import DictationButton from '../../DictationButton.svelte';
  import Icon from '../Icon.svelte';
  import FontFamilyBox from '../controls/FontFamilyBox.svelte';
  import FontSizeBox from '../controls/FontSizeBox.svelte';
  import SortMenu from '../controls/SortMenu.svelte';
  import StyleGallery from '../controls/StyleGallery.svelte';
  import ColorPicker from '../../ColorPicker.svelte';
  import ParagraphBorderPicker from '../../ParagraphBorderPicker.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { formatDecimal } from '../../../i18n/number';
  import { hasAsianLanguage, shownAlign, shownDir, shownFill, shownPara } from '../../../utils/selectionFormat';
  import { stepFontSize } from '../../../editor/extensions/shortcuts';

  import { clipboardCommand } from '../../../editor/contextMenuItems';
  import { readClipboard } from '../../../editor/readClipboard';
  import { painterClick, painting } from '../../../editor/formatPainter.svelte';
  import { clipboardPaneOpen, setClipboardPaneOpen } from '../../../editor/clipboardHistory.svelte';
  import { LINE_STYLES, canChangeIndent, changeIndent as stepIndent, setLineStyle as applyLineStyle, setUnderlineColor, setUnderlineKind } from '../../formatCommands';
  import { BULLET_TYPES } from '../../../utils/bulletListTypes';
  import CharGrid from '../../CharGrid.svelte';
  import { pickPictureBullet } from '../../pickPictureBullet';
  import { orderedTypesFor, sampleDir, type OrderedListType } from '../../../utils/orderedListTypes';
  import { chapterNumbered, effectiveOrderedTypeAt, inChapterHeading } from '../../../editor/extensions/orderedList';
  import { listShows, listStyleNameAt, numberingAt } from '../../../editor/extensions/listStyle';
  import { askNumberingValue, askNumberFormat, orderedListAt } from '../../../editor/numberingValue';
  import { listLevelMarker, type ListStyle } from '../../../styles/listStyles';
  import { formatActive, shownColor, type FormatKind } from '../../../editor/styleToggle';
  import { shownEffect, shownLineShapes, shownRun, shownUnderline } from '../../../editor/shownFormat';
  import { hasRtlBlock } from '../../../editor/extensions/textDirection';
  import { bodyEditor } from '../../../editor/zoneReview';
  import { styleSheet } from '../../../styles/sheet.svelte';
  import { OPEN_CHARACTER_DIALOG_EVENT, type LineStyle } from '../../../editor/extensions/textEffects';
  import { CASE_CHANGES, applyCase, type CaseChange } from '../../../editor/changeCase';
  import TextEffectsMenu from '../../toolbar/TextEffectsMenu.svelte';
  import TextEffectsIcon from '../../toolbar/TextEffectsIcon.svelte';
  import type { StyleFamily } from '../../../styles/styleSheet';
  import { styleLabel, t, uiRtl } from '../../../i18n/i18n.svelte';
  import { withShortcut } from '../../../i18n/shortcut';
  import { shortcutHint, type ShortcutId } from '../../../editor/shortcuts';

  let { editor, tick, showFormattingMarks = $bindable(false), onManageStyles, onFind, onParagraphDialog, asianDocument = false, rtlDocument = false, scripts = { cjk: false, cyrillic: false } }: {
    editor: Editor | null;
    tick: number;
    asianDocument?: boolean;
    /** The document's language or one of its pages runs right to left. */
    rtlDocument?: boolean;
    scripts?: { cjk: boolean; cyrillic: boolean };
    showFormattingMarks?: boolean;
    onManageStyles?: (family: StyleFamily) => void;
    onFind?: (mode: 'find' | 'replace') => void;
    onParagraphDialog?: () => void;
  } = $props();

  let sheet = $derived(styleSheet());

  let hasSelection = $derived(tick >= 0 && !!editor && !editor.state.selection.empty);

  // What the text shows, its styles included (styleToggle.ts): the toggles take a style's off.
  const shown = (kind: FormatKind) => tick >= 0 && !!editor && formatActive(editor.state, kind);
  let isBold = $derived(shown('bold'));
  let isItalic = $derived(shown('italic'));
  let isUnderline = $derived(shown('underline'));
  let line = $derived(tick >= 0 && editor ? shownUnderline(editor.state) : null);
  let underlineColor = $derived(line?.color ?? null);
  let isStrike = $derived(shown('strike'));
  // The line shapes the menus mark, open menus only: each reads every run of the selection.
  let shapes = $derived(tick >= 0 && editor && (isMenuOpen('underline') || isMenuOpen('strike'))
    ? { underline: shownLineShapes(editor.state, 'underline'), strike: shownLineShapes(editor.state, 'strike') } : null);
  let asianSelection = $derived(tick >= 0 && !!editor && hasAsianLanguage(editor.state));
  let emphasis = $derived(tick >= 0 && editor ? shownRun(editor.state, 'emphasis') || null : null);
  let hasEffect = $derived(tick >= 0 && !!editor && shownEffect(editor.state));
  let isSuper = $derived(shown('superscript'));
  let isSub = $derived(shown('subscript'));
  let isBulletList = $derived(tick >= 0 && !!editor && listShows(editor.state, 'bullet'));
  // On a heading the button stands for the chapter numbering it switches.
  let isOrderedList = $derived(tick >= 0 && !!editor
    && (listShows(editor.state, 'number') || chapterNumbered(editor.state, sheet.outline)));
  let align = $derived(tick >= 0 && editor ? shownAlign(editor.view) : '');
  let canSetNumbering = $derived(tick >= 0 && !!editor && !!numberingAt(editor.state));
  // What the selection takes (a note has no alignment and no list, a selected table no list).
  let can = $derived(tick >= 0 && editor ? {
    bullet: editor.can().toggleBulletList(), ordered: editor.can().toggleOrderedList(),
    less: canChangeIndent(editor, -1), more: canChangeIndent(editor, 1),
    align: Object.fromEntries((['left', 'center', 'right', 'justify'] as const).map((a) => [a, editor.can().setTextAlign(a)])),
  } : null);
  let dir = $derived(tick >= 0 && editor ? shownDir(editor.view) : '');
  // Text Direction shows where something runs right to left; elsewhere it stays in the DOM
  // for the command search and pinned buttons. An open menu keeps it until it closes.
  let offersDir = $derived(uiRtl() || rtlDocument || isMenuOpen('textDir')
    || (tick >= 0 && [editor, bodyEditor()].some((e) => !!e && hasRtlBlock(e.state.doc))));
  let isChecklist = $derived(tick >= 0 && !!editor && checklistActive(editor.state));
  let canChecklist = $derived(tick >= 0 && !!editor && editor.can().toggleChecklist());

  // What the text shows, its styles included.
  let fontColor = $derived(tick >= 0 && editor ? shownColor(editor.state, 'color') : null);
  let highlight = $derived(tick >= 0 && editor ? shownColor(editor.state, 'highlight') : null);
  let paraShade = $derived(tick >= 0 && editor ? shownFill(shownPara(editor.view, 'backgroundColor', null)) : null);
  let lineHeight = $derived(tick >= 0 && editor ? shownPara(editor.view, 'lineHeight', '1') : '1');

  function paste(plainOnly: boolean) {
    closeMenu();
    if (editor) void readClipboard(editor, plainOnly);
  }

  // Sub- and superscript are mutually exclusive, so each clears the other.
  const toggleSuper = () => editor?.chain().focus().unsetSubscript().toggleSuperscript().run();
  const toggleSub = () => editor?.chain().focus().unsetSuperscript().toggleSubscript().run();

  function setCase(mode: CaseChange) {
    closeMenu();
    if (editor) applyCase(editor, mode);
  }

  function setLineStyle(mark: 'underline' | 'strike', style: LineStyle) {
    closeMenu();
    if (editor) applyLineStyle(editor, mark, style);
  }

  function changeIndent(dir: 1 | -1) {
    if (editor) stepIndent(editor, dir);
  }

  const LINE_HEIGHTS = ['1', '1.15', '1.5', '2', '2.5', '3'];
  const LH_SHORTCUTS: Record<string, ShortcutId | undefined> = {
    '1': 'lineHeight1', '1.5': 'lineHeight15', '2': 'lineHeight2',
  };

  function lineHeightLabel(v: string): string {
    if (v === '1') return t().toolbarExpanded.lineSingle;
    if (v === '2') return t().toolbarExpanded.lineDouble;
    return formatDecimal(Number(v));
  }

  let hasBulletImage = $derived(tick >= 0 && !!editor?.isActive('bulletList') && !!editor.getAttributes('bulletList').bulletImage);
  let currentBulletChar = $derived.by<string | null>(() => {
    if (tick < 0 || !editor || !editor.isActive('bulletList')) return null;
    return (editor.getAttributes('bulletList').bulletChar ?? null) as string | null;
  });

  let currentOrderedType = $derived.by<OrderedListType | null>(() => {
    if (tick < 0 || !editor || !editor.isActive('orderedList')) return null;
    return effectiveOrderedTypeAt(editor.state);
  });

  // Both markers create the list first when the selection isn't in one.
  let moreBullets = $state(false);
  function applyBulletChar(char: string | null) {
    closeMenu();
    if (!editor) return;
    const chain = editor.chain().focus();
    if (!listShows(editor.state, 'bullet')) chain.toggleBulletList();
    chain.setBulletChar(char).run();
  }

  function applyOrderedType(key: OrderedListType) {
    closeMenu();
    if (!editor) return;
    const chain = editor.chain().focus();
    if (!listShows(editor.state, 'number') && !inChapterHeading(editor.state)) chain.toggleOrderedList();
    chain.setOrderedListType(key).run();
  }

  function bulletName(char: string): string {
    return (t().toolbar.bullets as Record<string, string>)[char] ?? char;
  }

  // Named list styles, split by their first level's kind (same split as Toolbar.svelte).
  let bulletListStyles = $derived(Object.values(sheet.list ?? {}).filter((s) => s.levels[0]?.kind === 'bullet'));
  let orderedListStyles = $derived(Object.values(sheet.list ?? {}).filter((s) => s.levels[0]?.kind !== 'bullet'));
  let currentListStyle = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    return listStyleNameAt(editor.state as never);
  });

  function listStylePreview(s: ListStyle): string {
    return s.multilevel ? '1.1.' : listLevelMarker(s, 1);
  }

  function applyListStyle(s: ListStyle, kind: 'bulletList' | 'orderedList') {
    closeMenu();
    if (!editor) return;
    const chain = editor.chain().focus();
    if (!editor.isActive('bulletList') && !editor.isActive('orderedList')) {
      if (kind === 'bulletList') chain.toggleBulletList();
      else if (!chapterNumbered(editor.state, sheet.outline)) chain.toggleOrderedList();
    }
    chain.setListStyle(currentListStyle === s.name ? null : s.name).run();
  }
</script>

<RibbonGroup label={t().ribbon.groups.clipboard} reads launcherCmd="clipboardHistory" launcherTitle={t().clipboardHistory.openHint} onLauncher={() => setClipboardPaneOpen(!clipboardPaneOpen())}>
  <ReadGate><div class="rb-menu-wrap" use:clickOutside={'paste'}>
    <RibbonButton
      variant="big"
      icon="paste"
      cmd="paste"
      label={t().contextMenu.paste}
      title={`${t().contextMenu.paste} (${withShortcut('Ctrl+V')})`}
      disabled={!editor}
      caret
      active={isMenuOpen('paste')}
      onclick={() => toggleMenu('paste')}
    />
    {#if isMenuOpen('paste')}
      <!-- Word offers a third, Merge Formatting. The engine reads the clipboard
           either as HTML or as text, so there is no third thing to offer. -->
      <div class="ribbon-menu" use:anchored role="menu">
        <button onclick={() => paste(false)}>
          {t().contextMenu.paste}<span class="menu-key">{withShortcut('Ctrl+V')}</span>
        </button>
        <button data-cmd="pastePlain" onclick={() => paste(true)}>
          {t().contextMenu.pasteWithoutFormatting}<span class="menu-key">{shortcutHint('pastePlain')}</span>
        </button>
        <button onclick={() => { closeMenu(); setClipboardPaneOpen(true); }}>{t().clipboardHistory.open}…</button>
      </div>
    {/if}
  </div></ReadGate>
  <div class="rb-col">
    <ReadGate><RibbonButton variant="small" icon="cut" cmd="cut" label={t().contextMenu.cut} title={`${t().contextMenu.cut} (${withShortcut('Ctrl+X')})`} disabled={!hasSelection} onclick={() => editor && clipboardCommand(editor, 'cut')} /></ReadGate>
    <RibbonButton variant="small" icon="copy" cmd="copy" label={t().contextMenu.copy} title={`${t().contextMenu.copy} (${withShortcut('Ctrl+C')})`} disabled={!hasSelection} onclick={() => editor && clipboardCommand(editor, 'copy')} />
    <ReadGate><RibbonButton variant="small" icon="formatPainter" cmd="formatPainter" label={t().toolbarExpanded.formatPainterShort} title={`${t().toolbarExpanded.formatPainter} – ${t().toolbarExpanded.formatPainterHint}`} disabled={!editor?.isEditable} active={painting()} pressed={painting()} onclick={(e) => painterClick(editor?.state, e)} /></ReadGate>
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.font} onLauncher={() => window.dispatchEvent(new Event(OPEN_CHARACTER_DIALOG_EVENT))} launcherTitle={`${t().characterDialog.title} (${shortcutHint('characterDialog')})`}>
  <div class="rb-rows">
    <div class="rb-row">
      <span class="rb-cmd" data-cmd="fontFamily"><FontFamilyBox {editor} {tick} /></span>
      <span class="rb-cmd" data-cmd="fontSize"><FontSizeBox {editor} {tick} /></span>
      <RibbonButton cmd="growFont" title={t().toolbarExpanded.growFont} content={growIcon} onclick={() => editor && stepFontSize(editor, 1)} />
      <RibbonButton cmd="shrinkFont" title={t().toolbarExpanded.shrinkFont} content={shrinkIcon} onclick={() => editor && stepFontSize(editor, -1)} />
      <div class="rb-menu-wrap" use:clickOutside={'case'}>
        <RibbonButton cmd="changeCase" icon="changeCase" title={`${t().ribbon.case.title} (${shortcutHint('changeCase')})`} active={isMenuOpen('case')} caret onclick={() => toggleMenu('case')} />
        {#if isMenuOpen('case')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each CASE_CHANGES as c}
              <button data-cmd={`case-${c}`} onclick={() => setCase(c)}>{t().ribbon.case[c]}</button>
            {/each}
          </div>
        {/if}
      </div>
      <div class="rb-menu-wrap" use:clickOutside={'textEffects'}>
        <RibbonButton cmd="textEffects" content={effectsIcon} title={t().ribbon.textEffects.title} active={hasEffect || isMenuOpen('textEffects')} caret onclick={() => toggleMenu('textEffects')} />
        {#if isMenuOpen('textEffects')}
          <div class="ribbon-menu" use:anchored role="menu">
            <!-- Emphasis marks are East Asian typography: offered for an Asian document, UI or selection, or text already carrying one. -->
            <TextEffectsMenu {editor} {tick} onDone={closeMenu} emphasis={asianDocument || asianSelection || !!emphasis} />
          </div>
        {/if}
      </div>
    </div>
    <div class="rb-row">
      <RibbonButton cmd="bold" content={boldIcon} title={`${t().toolbar.bold} (${withShortcut('Ctrl+B')})`} active={isBold} onclick={() => editor?.chain().focus().toggleBold().run()} />
      <RibbonButton cmd="italic" content={italicIcon} title={`${t().toolbar.italic} (${withShortcut('Ctrl+I')})`} active={isItalic} onclick={() => editor?.chain().focus().toggleItalic().run()} />
      <div class="rb-menu-wrap" use:clickOutside={'underline'}>
        <RibbonButton cmd="underline" content={underlineIcon} title={`${t().toolbar.underline} (${withShortcut('Ctrl+U')})`} active={isUnderline} caret caretCmd="underlineMenu" caretActive={isMenuOpen('underline')} onclick={() => editor?.chain().focus().toggleUnderline().run()} onCaret={() => toggleMenu('underline')} />
        {#if isMenuOpen('underline')}
          <div class="ribbon-menu line-menu" use:anchored role="menu">
            {#each LINE_STYLES as s}
              {@const on = shapes ? shapes.underline[s] : false}
              <button role="menuitemcheckbox" data-line-style={s} aria-checked={on ?? 'mixed'} onclick={() => setLineStyle('underline', s)}>
                <span class="menu-check">{on ? '✓' : on === null ? '–' : ''}</span><span class="line-sample" style="text-decoration: underline; text-decoration-style: {s}">{t().ribbon.lineStyles[s]}</span>
              </button>
            {/each}
            <hr />
            {#each [['lineBold', 'bold', t().characterDialog.thickLine], ['lineWords', 'words', t().characterDialog.wordsOnly]] as const as [kind, field, label]}
              {@const on = line?.[field] ?? null}
              <button role="menuitemcheckbox" aria-checked={on ?? 'mixed'} onclick={() => { closeMenu(); if (editor) setUnderlineKind(editor, kind, on !== true); }}>
                <span class="menu-check">{on ? '✓' : on === null ? '–' : ''}</span>{label}
              </button>
            {/each}
            <div class="line-color" data-cmd="underlineColor">
              <span>{t().characterDialog.underlineColor}</span>
              <ColorPicker {editor} currentColor={underlineColor} defaultColor={underlineColor || '#000000'} title={t().characterDialog.underlineColor} chevronTitle={t().characterDialog.underlineColor}
                onApply={(c) => { closeMenu(); if (editor) setUnderlineColor(editor, c); }} onClear={() => { closeMenu(); if (editor) setUnderlineColor(editor, null); }} />
            </div>
          </div>
        {/if}
      </div>
      <div class="rb-menu-wrap" use:clickOutside={'strike'}>
        <RibbonButton cmd="strike" content={strikeIcon} title={`${t().toolbar.strikethrough} (${withShortcut('Ctrl+Shift+S')})`} active={isStrike} caret caretActive={isMenuOpen('strike')} onclick={() => editor?.chain().focus().toggleStrike().run()} onCaret={() => toggleMenu('strike')} />
        {#if isMenuOpen('strike')}
          <div class="ribbon-menu line-menu" use:anchored role="menu">
            {#each LINE_STYLES as s}
              {@const on = shapes ? shapes.strike[s] : false}
              <button role="menuitemcheckbox" data-line-style={s} aria-checked={on ?? 'mixed'} onclick={() => setLineStyle('strike', s)}>
                <span class="menu-check">{on ? '✓' : on === null ? '–' : ''}</span><span class="line-sample" style="text-decoration: line-through; text-decoration-style: {s}">{t().ribbon.lineStyles[s]}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <RibbonButton cmd="subscript" content={subIcon} title={`${t().toolbarExpanded.subscript} (${shortcutHint('subscript')})`} active={isSub} onclick={toggleSub} />
      <RibbonButton cmd="superscript" content={superIcon} title={`${t().toolbarExpanded.superscript} (${shortcutHint('superscript')})`} active={isSuper} onclick={toggleSuper} />
      <span class="rb-mini-sep"></span>
      <span class="rb-cmd" data-cmd="highlight"><ColorPicker
        {editor}
        currentColor={highlight}
        defaultColor="#FFFF00"
        title={t().toolbarExpanded.highlightColor}
        chevronTitle={t().toolbarExpanded.chooseHighlightColor}
        clearLabel={t().toolbarExpanded.noColor}
        onApply={(c, r) => editor?.chain().focus().setTextSelection(r).setHighlight({ color: c }).run()}
        onClear={(r) => editor?.chain().focus().setTextSelection(r).unsetHighlight().run()}
        icon={highlightIcon}
      /></span>
      <span class="rb-cmd" data-cmd="fontColor"><ColorPicker
        {editor}
        currentColor={fontColor}
        defaultColor="#C00000"
        title={t().toolbarExpanded.fontColor}
        chevronTitle={t().toolbarExpanded.chooseFontColor}
        onApply={(c, r) => editor?.chain().focus().setTextSelection(r).setColor(c).run()}
        onClear={(r) => editor?.chain().focus().setTextSelection(r).unsetColor().run()}
        icon={fontColorIcon}
      /></span>
      <RibbonButton cmd="clearFormatting" icon="clearFormat" title={`${t().toolbarExpanded.clearFormatting} (${shortcutHint('clearFormatting')})`} onclick={() => editor?.commands.clearDirectFormatting()} />
    </div>
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.paragraph} onLauncher={onParagraphDialog} launcherTitle={t().paragraphDialog.title}>
  <div class="rb-rows">
    <div class="rb-row">
      <div class="rb-menu-wrap" use:clickOutside={'bullets'}>
        <RibbonButton cmd="bulletList" caretCmd="bulletsMenu" icon="bulletList" title={t().toolbar.bulletList} active={isBulletList} disabled={!can?.bullet} caret caretActive={isMenuOpen('bullets')} onclick={() => editor?.chain().focus().toggleBulletList().run()} onCaret={() => toggleMenu('bullets')} />
        {#if isMenuOpen('bullets')}
          <div class="ribbon-menu bullet-menu" use:anchored role="menu">
            <div class="rb-menu-label">{t().toolbar.bulletSymbol}</div>
            <button class:selected={isBulletList && currentBulletChar === null && !hasBulletImage} onclick={() => applyBulletChar(null)}>
              <span class="marker">•</span>{t().toolbar.bulletDefault}
            </button>
            <div class="bullet-grid">
              {#each BULLET_TYPES as b}
                <button class="bullet-tile" class:selected={currentBulletChar === b.char} title={bulletName(b.char)} onclick={() => applyBulletChar(b.char)}>{b.char}</button>
              {/each}
              {#if currentBulletChar && !BULLET_TYPES.some((b) => b.char === currentBulletChar)}
                <button class="bullet-tile selected" onclick={() => applyBulletChar(currentBulletChar)}>{currentBulletChar}</button>
              {/if}
            </div>
            <button aria-expanded={moreBullets} onclick={() => (moreBullets = !moreBullets)}><span class="marker">Ω</span>{t().toolbar.moreBullets}</button>
            {#if moreBullets}<div class="bullet-more"><CharGrid onPick={(c) => { moreBullets = false; applyBulletChar(c); }} /></div>{/if}
            <button class:selected={hasBulletImage} onclick={() => { closeMenu(); if (editor) pickPictureBullet(editor); }}><span class="marker">▣</span>{t().toolbar.pictureBullet}</button>
            <button data-cmd="checklist" class:selected={isChecklist} disabled={!canChecklist} onclick={() => { closeMenu(); editor?.chain().focus().toggleChecklist().run(); }}><span class="marker"><Icon name="checklist" size={14} /></span>{t().toolbar.checklist}</button>
            {#if bulletListStyles.length}
              <div class="rb-menu-label">{t().styles.listStyles}</div>
              {#each bulletListStyles as s (s.name)}
                <button data-style={s.name} data-family="list" class:selected={currentListStyle === s.name} onclick={() => applyListStyle(s, 'bulletList')}>
                  <span class="marker">{listStylePreview(s)}</span>{styleLabel(s.name)}
                </button>
              {/each}
            {/if}
            <button onclick={() => { closeMenu(); onManageStyles?.('list'); }}>{t().styles.manageListStyles}</button>
          </div>
        {/if}
      </div>
      <div class="rb-menu-wrap" use:clickOutside={'numbering'}>
        <RibbonButton cmd="orderedList" caretCmd="numberingMenu" icon="orderedList" title={t().toolbar.orderedList} active={isOrderedList} disabled={!can?.ordered} caret caretActive={isMenuOpen('numbering')} onclick={() => editor?.chain().focus().toggleOrderedList().run()} onCaret={() => toggleMenu('numbering')} />
        {#if isMenuOpen('numbering')}
          <div class="ribbon-menu" use:anchored role="menu">
            <div class="rb-menu-label">{t().toolbar.numbering}</div>
            {#each orderedTypesFor(scripts, currentOrderedType) as o}
              <button class:selected={currentOrderedType === o.key} onclick={() => applyOrderedType(o.key)}>
                <span class="marker" dir={sampleDir(o)}>{o.preview}</span><span dir={sampleDir(o)}>{o.label}</span>
              </button>
            {/each}
            {#if orderedListStyles.length}
              <div class="rb-menu-label">{t().styles.listStyles}</div>
              {#each orderedListStyles as s (s.name)}
                <button data-style={s.name} data-family="list" class:selected={currentListStyle === s.name} onclick={() => applyListStyle(s, 'orderedList')}>
                  <span class="marker">{listStylePreview(s)}</span>{styleLabel(s.name)}
                </button>
              {/each}
            {/if}
            <button data-cmd="setNumberingValue" disabled={!canSetNumbering} onclick={() => { closeMenu(); if (editor) void askNumberingValue(editor); }}>{t().contextMenu.setNumberingValue}</button>
            <button data-cmd="numberFormat" disabled={!(tick >= 0 && editor && orderedListAt(editor.state))} onclick={() => { closeMenu(); if (editor) void askNumberFormat(editor); }}>{t().contextMenu.numberFormat}</button>
            <button onclick={() => { closeMenu(); onManageStyles?.('list'); }}>{t().styles.manageListStyles}</button>
          </div>
        {/if}
      </div>
      <span class="rb-mini-sep"></span>
      <RibbonButton cmd="indentLess" icon="indentLess" title={t().toolbarExpanded.decreaseIndent} disabled={!can?.less} onclick={() => changeIndent(-1)} />
      <RibbonButton cmd="indentMore" icon="indentMore" title={t().toolbarExpanded.increaseIndent} disabled={!can?.more} onclick={() => changeIndent(1)} />
      {#if offersDir}<span class="rb-mini-sep"></span>{/if}
      <div class="rb-menu-wrap" class:away={!offersDir} use:clickOutside={'textDir'}>
        <RibbonButton cmd="textDir" icon={dir === 'rtl' ? 'paraRtl' : 'paraLtr'} title={t().paragraphDialog.textDirection} caret active={isMenuOpen('textDir')} onclick={() => toggleMenu('textDir')} />
        {#if isMenuOpen('textDir')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each (['ltr', 'rtl'] as const) as d}
              <button data-cmd={`textDir-${d}`} class:selected={dir === d} onclick={() => { closeMenu(); editor?.chain().focus().setTextDirection(d).run(); }}>
                <Icon name={d === 'rtl' ? 'paraRtl' : 'paraLtr'} size={16} />
                {d === 'rtl' ? t().paragraphDialog.dirRtl : t().paragraphDialog.dirLtr}
                <span class="menu-key">{shortcutHint(d === 'rtl' ? 'textDirRtl' : 'textDirLtr')}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <span class="rb-mini-sep"></span>
      <RibbonButton cmd="formattingMarks" icon="pilcrow" title={`${t().toolbarExpanded.formattingMarks} (${shortcutHint('formattingMarks')})`} active={showFormattingMarks} onclick={() => (showFormattingMarks = !showFormattingMarks)} />
      <SortMenu {editor} {tick} />
    </div>
    <div class="rb-row">
      {#each (['left', 'center', 'right', 'justify'] as const) as a}
        <RibbonButton
          cmd={`align-${a}`}
          icon={a === 'left' ? 'alignLeft' : a === 'center' ? 'alignCenter' : a === 'right' ? 'alignRight' : 'alignJustify'}
          title={`${t().align.alignTo(t().align[a])} (${shortcutHint(`align${a[0].toUpperCase()}${a.slice(1)}` as ShortcutId)})`}
          active={align === a}
          disabled={!can?.align[a]}
          onclick={() => editor?.chain().focus().setTextAlign(a).run()}
        />
      {/each}
      <div class="rb-menu-wrap" use:clickOutside={'lineHeight'}>
        <RibbonButton cmd="lineSpacing" icon="lineSpacing" title={t().toolbarExpanded.lineSpacing} caret active={isMenuOpen('lineHeight')} onclick={() => toggleMenu('lineHeight')} />
        {#if isMenuOpen('lineHeight')}
          <div class="ribbon-menu" use:anchored role="menu">
            {#each LINE_HEIGHTS as h}
              <button class:selected={lineHeight === h} onclick={() => { closeMenu(); editor?.chain().focus().setLineHeight(h).run(); }}>
                {lineHeightLabel(h)}
                {#if LH_SHORTCUTS[h]}<span class="menu-key">{shortcutHint(LH_SHORTCUTS[h]!)}</span>{/if}
              </button>
            {/each}
            <hr />
            <button data-cmd="lineSpacingOptions" onclick={() => { closeMenu(); onParagraphDialog?.(); }}>{t().toolbarExpanded.lineSpacingOptions}</button>
          </div>
        {/if}
      </div>
      <span class="rb-mini-sep"></span>
      <span class="rb-cmd" data-cmd="paragraphShading"><ColorPicker
        {editor}
        currentColor={paraShade}
        defaultColor="#D9D9D9"
        title={t().toolbarExpanded.paragraphShading}
        chevronTitle={t().toolbarExpanded.chooseParagraphShading}
        clearLabel={t().toolbarExpanded.noColor}
        onApply={(c, r) => editor?.chain().focus().setTextSelection(r).setParagraphBackground(c).run()}
        onClear={(r) => editor?.chain().focus().setTextSelection(r).setParagraphBackground(null).run()}
        icon={shadingIcon}
      /></span>
      <span class="rb-cmd" data-cmd="paragraphBorders"><ParagraphBorderPicker {editor} {tick} /></span>
    </div>
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().toolbar.styles.title} grow>
  <StyleGallery {editor} {tick} {onManageStyles} />
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.editing} reads>
  <div class="rb-col">
    <RibbonButton variant="small" icon="find" cmd="find" label={t().ribbon.find} title={`${t().ribbon.find} (${shortcutHint('find')})`} onclick={() => onFind?.('find')} />
    <ReadGate><RibbonButton variant="small" icon="replace" cmd="replace" label={t().ribbon.replace} title={`${t().ribbon.replace} (${shortcutHint('replace')})`} onclick={() => onFind?.('replace')} /></ReadGate>
    <RibbonButton variant="small" icon="pageNumber" cmd="goToPage" label={t().keys.goToPage} title={`${t().keys.goToPage} (${shortcutHint('goToPage')})`} onclick={() => runShortcut('goToPage')} />
  </div>
  <ReadGate><DictationButton variant="ribbon" cmd="dictate" disabled={!editor} /></ReadGate>
</RibbonGroup>

{#snippet boldIcon()}<span class="glyph" style="font-weight: 800">{t().toolbar.glyphs.bold}</span>{/snippet}
{#snippet italicIcon()}<span class="glyph" style="font-style: italic; font-family: serif">{t().toolbar.glyphs.italic}</span>{/snippet}
{#snippet underlineIcon()}<span class="glyph" style="text-decoration: underline">{t().toolbar.glyphs.underline}</span>{/snippet}
{#snippet effectsIcon()}<TextEffectsIcon />{/snippet}
{#snippet strikeIcon()}<span class="glyph" style="text-decoration: line-through">ab</span>{/snippet}
{#snippet subIcon()}<span class="glyph">X<span class="glyph-script down">2</span></span>{/snippet}
{#snippet superIcon()}<span class="glyph">X<span class="glyph-script up">2</span></span>{/snippet}
{#snippet growIcon()}<span class="glyph">A<span class="glyph-sup">▲</span></span>{/snippet}
{#snippet shrinkIcon()}<span class="glyph glyph-small">A<span class="glyph-sup">▼</span></span>{/snippet}
{#snippet fontColorIcon()}<span class="glyph">A</span>{/snippet}
{#snippet highlightIcon()}<Icon name="highlighter" size={16} />{/snippet}
{#snippet shadingIcon()}<Icon name="shading" size={16} />{/snippet}

<style>
  /* Two stacked rows of controls inside one group, Word's usual density. */
  .rb-rows {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    height: 100%;
  }

  .rb-row {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .rb-col {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .rb-menu-wrap { position: relative; }
  .away { display: none; }

  .glyph {
    display: inline-flex;
    align-items: baseline;
    font-family: var(--w-font);
    font-size: 15px;
    line-height: 1;
  }

  .glyph-small { font-size: 12px; }
  .glyph-sup { font-size: 7px; margin-left: 1px; }

  /* The digit rides a relative offset, not vertical-align, which a flex item
     ignores: baseline alignment keeps the X on the row's baseline and the box
     the same 15px as B, I, U and S, so all six letters sit on one line. */
  .glyph-script { position: relative; font-size: 9px; margin-left: 0.5px; }
  .glyph-script.up { top: -4.5px; }
  .glyph-script.down { top: 2px; }

  .line-menu button { padding: 5px 12px; }
  .line-sample { text-underline-offset: 3px; }
  .line-color { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 8px; border-top: 1px solid var(--w-border, #ddd); margin-top: 2px; }

  .bullet-menu { min-width: 150px; }

  /* The symbol table inside the bullet menu: its own width, scrolling within. */
  .bullet-more { width: 300px; padding: 4px 6px; }
  .bullet-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
    padding: 2px;
  }

  /* The same symbol shim the list markers use, so the tiles preview real glyphs. */
  .bullet-grid .bullet-tile {
    justify-content: center;
    width: auto;
    height: 30px;
    padding: 0;
    font-family: 'EdenText Symbols', var(--font-serif, serif);
    font-size: 15px;
  }

  .marker {
    display: inline-flex;
    justify-content: center;
    min-width: 1.7rem;
    font-family: var(--font-serif, serif);
  }
</style>
