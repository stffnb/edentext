<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { OPEN_PARAGRAPH_DIALOG_EVENT } from '../../editor/extensions/paragraphStyle';
  import type { Editor } from '@tiptap/core';
  import { NodeSelection } from '@tiptap/pm/state';
  import Icon from './Icon.svelte';
  import RibbonMenu from './RibbonMenu.svelte';
  import HistoryButton from '../HistoryButton.svelte';
  import ReadGate from '../ReadGate.svelte';
  import RibbonButton from './RibbonButton.svelte';
  import RibbonGroup from './RibbonGroup.svelte';
  import RibbonScroll from './RibbonScroll.svelte';
  import HomeTab from './tabs/HomeTab.svelte';
  import InsertTab from './tabs/InsertTab.svelte';
  import LayoutTab from './tabs/LayoutTab.svelte';
  import ReferencesTab from './tabs/ReferencesTab.svelte';
  import ReviewTab from './tabs/ReviewTab.svelte';
  import ViewTab from './tabs/ViewTab.svelte';
  import TableTabs from './tabs/TableTabs.svelte';
  import HeaderFooterTab from './tabs/HeaderFooterTab.svelte';
  import FrameTabs from './tabs/FrameTabs.svelte';
  import UiLanguagePicker from '../UiLanguagePicker.svelte';
  import { OPEN_TABS_DIALOG_EVENT } from '../../editor/extensions/tabStops';
  import CommandSearch from './CommandSearch.svelte';
  import { runShortcut } from '../shortcutList';
  import QuickAccessBar from './QuickAccessBar.svelte';
  import FavoritesTab from './tabs/FavoritesTab.svelte';
  import CustomizeCommandsDialog from './CustomizeCommandsDialog.svelte';
  import ContextMenu from '../ContextMenu.svelte';
  import { commandStates } from './commandStates.svelte';
  import { BAR_POSITIONS, MAX_COMMANDS, allOf, canPin, isFull, withGroupCommand, withoutGroupCommand, type BarPosition } from './commandLists';
  import { barItem } from './pinEntries';
  import AutoTextCategoryMenu from './AutoTextCategoryMenu.svelte';
  import { autoTextFolders } from '../../storage/autoText.svelte';
  import { folderLabel } from '../../storage/folders';
  import { folderCommand, folderOfCommand } from '../../storage/autoTextCategories';
  import { quickAccess, changeQuickAccess } from '../../storage/quickAccess.svelte';
  import { favorites, changeFavorites } from '../../storage/favorites.svelte';
  import { restrictionMode } from '../../storage/editRestriction.svelte';
  import type { MenuEntry } from '../../editor/contextMenuItems';
  import type { ZoomFit } from '../../utils/zoom';
  import { clickOutside, isMenuOpen, openMenu, pinPanels, toggleMenu, closeMenu, showMenu, lendAnchor } from './menu.svelte';
  import { CONTEXTUAL, FAVORITES, OPEN_BACKUP_EVENT, OPEN_CUSTOMIZE_EVENT, RIBBON_COMMANDS, TABS, actOnCommand, commandTarget, searchableCommands, styleCommands, tabOf, type CustomTarget, type RibbonCommand, type Tab } from './commands';
  import { contextualTabs, inTextBox } from './contextTabs';
  import { visibleStyles } from '../../styles/styleSheet';
  import { showAllStyles, styleSheet } from '../../styles/sheet.svelte';
  import { onDestroy, tick as settled, untrack } from 'svelte';
  import { onRestored } from '../../storage/prefs';
  import { locale, t } from '../../i18n/i18n.svelte';
  import { featureOn } from '../../features';
  import { shortcutHint, type ShortcutId } from '../../editor/shortcuts';
  import { findTextBox } from '../../editor/extensions/textBox';
  import { OPEN_FRAME_PROPERTIES_EVENT, type FrameKind } from '../frameCommands';
  import { loadRibbonCollapsed, saveRibbonCollapsed, type ThemeMode, type ViewMode } from '../../storage/theme';
  import type { StyleFamily } from '../../styles/styleSheet';
  import { DEFAULT_MARGINS, type PageMargins } from '../../storage/pageMargins';
  import type { Orientation } from '../../storage/pageOrientation';
  import type { PageFormat } from '../../storage/pageFormat';
  import type { StrokeDash } from '../../utils/shapes';
  import { DEFAULT_HF_DISTANCES, type HfDistances, type HfSet, type HfZone } from '../../storage/headerFooter';
  import { isAsianTag, isRtlTag, numberingScripts, tagForLanguage, type DocumentLanguage } from '../../storage/documentLanguage';
  import { DEFAULT_PAGE_NUMBERING, type PageNumbering } from '../../storage/pageNumbering';
  import { EMPTY_PAGE_DECOR, type PageDecor } from '../../storage/pageDecor';
  import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../../storage/lineNumbering';
  import { aiEnabled } from '../../storage/ai.svelte';
  import { dictationAvailable } from '../../dictation/session.svelte';
  import { volatile } from '../../storage/docScope';
  import { ownTemplateOffer } from '../../storage/ownTemplates.svelte';
  import { embedded } from '../../embed/mode';
  import { templateOffer, viewOnly } from '../../storage/hostConfig.svelte';
  import { focusInPlace } from '../../editor/extensions/overlay';
  import { updateStyleFromSelection } from '../styleFromSelection';

  let {
    editor,
    tick,
    documentName = $bindable(''),
    documentFormat = 'odt',
    dirty = false,
    showFormattingMarks = $bindable(false),
    showFieldShading = $bindable(true),
    showRuler = $bindable(true),
    splitView = $bindable(false),
    pageColumns = $bindable(1),
    viewMode = $bindable('print'),
    focusMode = $bindable(false),
    focusDim = $bindable(false),
    documentLanguage,
    documentLanguageOther,
    documentLanguageTag = null,
    onLanguage,
    checksSpelling,
    onSpelling,
    zoom = 100,
    onZoom,
    zoomFit = 'none',
    onZoomFit,
    onDebugDump,
    pageMargins = $bindable(DEFAULT_MARGINS),
    pageOrientation = $bindable<Orientation>('portrait'),
    pageFormat = $bindable<PageFormat>('A4'),
    extraHfSections = $bindable<HfSet[]>([]),
    hfDistances = $bindable(DEFAULT_HF_DISTANCES),
    differentFirstPage = $bindable(false),
    differentOddEven = $bindable(false),
    hyphenate = $bindable(false),
    pageRtl = $bindable(false),
    pageNumbering = $bindable(DEFAULT_PAGE_NUMBERING),
    pageDecor = $bindable(EMPTY_PAGE_DECOR),
    lineNumbering = $bindable(DEFAULT_LINE_NUMBERING),
    foldMarks = $bindable(false),
    hfActive = null,
    onManageStyles,
    onManageTableStyles,
    onNoteOptions,
    onHeadingNumbering,
    onEditZone,
    onFind,
    namePlaceholder = '',
    themeMode = 'auto',
    onSelectTheme,
    pdfBusy = false,
    hasPassword = false,
    onNew, onNewFromTemplate, onOpen, onSave, onSaveAs, onSaveMyTemplate, onRename, onExport, onPrint, onPrintPreview, onAbout, onSettings, onDocProperties, onCollab, onBrowserDocuments, onVersionHistory, onProtect, onAutoCorrect, onAutoText, onInsertFile, onNewComment, onReviewSettings,
    navigatorOpen = false, onToggleNavigator,
    aiOpen = false, onToggleAi,
    recentFiles = [], onOpenRecent, onForgetRecent,
  }: {
    editor: Editor | null;
    tick: number;
    documentName?: string;
    documentFormat?: 'odt' | 'docx';
    dirty?: boolean;
    showFormattingMarks?: boolean;
    showFieldShading?: boolean;
    showRuler?: boolean;
    splitView?: boolean;
    pageColumns?: number;
    viewMode?: ViewMode;
    focusMode?: boolean;
    focusDim?: boolean;
    documentLanguage: DocumentLanguage;
    documentLanguageOther: string | null;
    /** The opened file's own tag, also of a language not on offer (Hebrew). */
    documentLanguageTag?: string | null;
    onLanguage: (code: DocumentLanguage) => void;
    checksSpelling: boolean;
    onSpelling: (on: boolean) => void;
    zoom?: number;
    onZoom?: (value: number) => void;
    zoomFit?: ZoomFit;
    onZoomFit?: (fit: ZoomFit) => void;
    onDebugDump?: () => void;
    pageMargins?: PageMargins;
    pageOrientation?: Orientation;
    pageFormat?: PageFormat;
    extraHfSections?: HfSet[];
    hfDistances?: HfDistances;
    differentFirstPage?: boolean;
    differentOddEven?: boolean;
    hyphenate?: boolean;
    pageRtl?: boolean;
    pageNumbering?: PageNumbering;
    pageDecor?: PageDecor;
    lineNumbering?: LineNumbering;
    foldMarks?: boolean;
    hfActive?: HfZone | null;
    onManageStyles?: (family: StyleFamily, name?: string) => void;
    onManageTableStyles?: (family: StyleFamily) => void;
    onNoteOptions?: () => void;
    onHeadingNumbering?: () => void;
    onEditZone?: (zone: HfZone | null) => void;
    onFind?: (mode: 'find' | 'replace') => void;
    namePlaceholder?: string;
    themeMode?: ThemeMode;
    onSelectTheme?: (mode: ThemeMode) => void;
    pdfBusy?: boolean;
    onNew?: () => void;
    onNewFromTemplate?: () => void;
    onOpen?: () => void;
    onSave?: () => void;
    /** Opens the Save As dialog, which asks for the format (and the name without a save picker). */
    onSaveAs?: () => void;
    onSaveMyTemplate?: () => void;
    onRename?: () => void;
    recentFiles?: { id: string; name: string }[];
    onOpenRecent?: (id: string) => void;
    onForgetRecent?: () => void;
    onExport?: () => void;
    onPrint?: () => void;
    onPrintPreview?: () => void;
    onAbout?: () => void;
    onSettings?: () => void;
    onDocProperties?: () => void;
    /** Absent where no relay serves sessions (`collab/channel.ts`). */
    onCollab?: () => void;
    onBrowserDocuments?: () => void;
    onVersionHistory?: () => void;
    onProtect?: () => void;
    hasPassword?: boolean;
    onAutoCorrect?: () => void;
    onAutoText?: () => void;
    onInsertFile?: () => void;
    onNewComment?: () => void;
    onReviewSettings?: () => void;
    navigatorOpen?: boolean;
    onToggleNavigator?: () => void;
    aiOpen?: boolean;
    onToggleAi?: () => void;
  } = $props();

  // Word opens on Home every time, so the active tab is not persisted.
  let tab = $state<Tab>('home');

  // A tab that disappears with its object hands the strip back to Home.
  let textBox = $derived.by(() => (tick >= 0 && editor ? findTextBox(editor.state) : null));
  let boxed = $derived(tick >= 0 && !!editor && inTextBox(editor));

  let frameAttrs = $derived.by<Record<string, unknown> | null>(() => {
    if (tick < 0 || !editor) return null;
    const sel = editor.state.selection;
    if (sel instanceof NodeSelection && !boxed) return sel.node.attrs;
    return textBox?.node.attrs ?? null;
  });

  let shown = $derived.by(() => [...TABS, ...(favored.length ? [FAVORITES] : []), ...(tick >= 0 ? contextualTabs(editor, hfActive) : [])] as Tab[]);

  // The one contextual tab that opens itself: a zone is entered to work on the zone,
  // and the tab is the only place its fields and options are.
  $effect(() => {
    if (hfActive) tab = 'headerFooter';
  });

  $effect(() => {
    if (!shown.includes(tab)) tab = 'home';
  });

  // A double-click on a frame brings its Format tab to the front (`openFrameProperties`).
  $effect(() => {
    const open = (e: Event) => {
      e.preventDefault();
      tab = (e as CustomEvent<FrameKind>).detail === 'picture' ? 'pictureFormat' : 'shapeFormat';
      collapsed = false;
    };
    window.addEventListener(OPEN_FRAME_PROPERTIES_EVENT, open);
    return () => window.removeEventListener(OPEN_FRAME_PROPERTIES_EVENT, open);
  });

  let docNameSizerWidth = $state(0);
  const openParagraph = () => window.dispatchEvent(new Event(OPEN_PARAGRAPH_DIALOG_EVENT));
  const openTabs = () => window.dispatchEvent(new CustomEvent(OPEN_TABS_DIALOG_EVENT));

  let collapsed = $state(loadRibbonCollapsed());
  onDestroy(onRestored('edentext-ribbon-collapsed', () => { collapsed = loadRibbonCollapsed(); }));
  let band = $state<HTMLElement>();
  let strip = $state<HTMLElement>();
  let stripScroll = $state<RibbonScroll>();
  // The open tab stays in the strip's view, however it was opened: a click on one half under
  // a chevron, the arrows, the search, a contextual tab opening itself or one coming or going.
  // By name: the list is made anew on every transaction, and a press on a tab scrolled into
  // view, which takes the focus from the text, must not scroll it away again.
  let shownIds = $derived(shown.join());
  $effect(() => {
    const id = tab;
    void shownIds;
    void collapsed;
    void settled().then(() => stripScroll?.reveal(document.getElementById(`ribbon-tab-${id}`)));
  });
  // Shown only, as an embedding host asked, the greyed commands stay folded away until the
  // reader opens them; neither is the reader's own choice, so it comes back afterwards.
  $effect(() => {
    if (!viewOnly()) return;
    const own = untrack(() => collapsed);
    collapsed = true;
    return () => { collapsed = own; };
  });
  $effect(() => { if (!viewOnly()) saveRibbonCollapsed(collapsed); });

  function run(fn?: () => void) {
    closeMenu();
    fn?.();
  }

  // A hit opens its tab (or the File menu) and clicks the control itself, so the user
  // sees where the command lives and a disabled one stays disabled.
  let allCommands = $derived([
    ...RIBBON_COMMANDS,
    ...styleCommands(visibleStyles(styleSheet(), showAllStyles()).map((s) => s.name)),
  ]);
  let offers = $derived({ ai: aiEnabled(), volatile, embedded, dictation: dictationAvailable(), collab: !!onCollab, templates: { ...templateOffer(), gallery: ownTemplateOffer().gallery }, ownTemplates: ownTemplateOffer().save });
  let searchable = $derived(searchableCommands(allCommands, shown, offers));

  // A control in a dialog the File menu opened (Export's formats) counts as the ribbon's.
  const control = (id: string) => document.querySelector(`:is(.ribbon, dialog[open]) [data-cmd="${CSS.escape(id)}"]`);
  const act = (id: string) => actOnCommand(control(id));

  async function runCommand(c: RibbonCommand) {
    closeMenu();
    if (c.id === 'customizeQuickAccess') return void (customizing = 'bar');
    if (c.id === 'customizeFavorites') return void (customizing = 'favorites');
    if (c.id === 'backupSettings' || c.id === 'restoreSettings') return void window.dispatchEvent(new CustomEvent(OPEN_BACKUP_EVENT, { detail: c.id === 'restoreSettings' ? 'restore' : 'backup' }));
    if (c.direct) return runShortcut(c.id as ShortcutId);
    const to = tabOf(c, shown);
    if (to) {
      tab = to;
      collapsed = false;
    } else showMenu('file');
    await settled();
    if (c.via) {
      act(c.via);
      await settled();
    }
    act(c.id);
  }

  // The quick access bar and the Favorites tab work the ribbon's own controls. Those of a tab that
  // is not open are rendered out of sight (`backstage`), only for what the two show just now.
  let customizing = $state<CustomTarget | null>(null);
  // An AutoText folder has no control in the ribbon: its button opens a menu of its own.
  let categories = $derived(autoTextFolders().map((path): RibbonCommand => ({ id: folderCommand(path), tab: 'insert', label: () => folderLabel(path), short: path.at(-1) })));
  let openCategory = $derived(folderOfCommand(openMenu()));
  let bar = $derived(quickAccess().position);
  let pinnable = $derived(bar === 'off' && !customizing && !favorites().length ? [] : searchableCommands(allCommands, [...TABS, ...CONTEXTUAL], offers).filter((c) => canPin(c.id)).concat(categories));
  let known = $derived(new Map(pinnable.map((c) => [c.id, c])));
  let pinned = $derived.by(() => {
    if (bar === 'off') return [];
    return quickAccess().commands.map((id) => known.get(id)).filter((c) => !!c);
  });
  // The Favorites tab's groups as they show: only what is on offer, and no group without any.
  let favored = $derived(favorites()
    .map((g, at) => ({ at, name: g.name || t().favorites.group, commands: g.commands.map((id) => known.get(id)).filter((c) => !!c) }))
    .filter((g) => g.commands.length));
  let standIns = $derived([...new Set([...pinned, ...(tab === FAVORITES && !collapsed ? favored.flatMap((g) => g.commands) : [])])]);
  let backstage = $derived.by(() => {
    const open = collapsed ? null : tab;
    const parts = new Set<Tab | 'file' | 'ai'>();
    for (const c of standIns) {
      if (c.direct || folderOfCommand(c.id) !== null || (open && [c.tab].flat().includes(open))) continue;
      const on = tabOf(c, shown);
      if (c.id === 'aiPane') { if (collapsed) parts.add('ai'); }
      else if (on !== undefined) parts.add(on ?? 'file');
    }
    return [...parts];
  });
  // Those tabs follow the editor once it pauses, so typing does not pay for them.
  let lateTick = $state(0);
  $effect(() => {
    const now = tick;
    if (!standIns.length) return;
    const timer = setTimeout(() => (lateTick = now), 120);
    return () => clearTimeout(timer);
  });
  let root = $state<HTMLElement>();
  let stage = $state<HTMLElement>();
  const controlState = commandStates(() => (standIns.length ? root : undefined), () => standIns, () => [lateTick, stage]);
  const pinnedState = (id: string) => (folderOfCommand(id) === null ? controlState(id)
    : { disabled: !(tick >= 0 && editor?.isEditable) || !!restrictionMode(), pressed: false, title: folderLabel(folderOfCommand(id)!), menu: true, expanded: isMenuOpen(id) });

  async function runPinned(c: RibbonCommand, button: HTMLElement) {
    closeMenu();
    if (c.direct) return void runShortcut(c.id as ShortcutId);
    lateTick = tick;
    // The click is over first: a picker closes on any click it sees that is not its own.
    await new Promise((done) => setTimeout(done));
    lendAnchor(button);
    if (folderOfCommand(c.id) !== null) {
      showMenu(c.id);
      return settled();
    }
    if (c.via) {
      act(c.via);
      await settled();
      // Greyed or missing in its menu: the menu stays open at the button and shows why.
      const target = commandTarget(control(c.id));
      if (!target || target.matches(':disabled')) return;
    }
    act(c.id);
  }

  $effect(() => {
    const open = (e: Event) => { customizing = (e as CustomEvent<CustomTarget | undefined>).detail || 'bar'; };
    window.addEventListener(OPEN_CUSTOMIZE_EVENT, open);
    return () => window.removeEventListener(OPEN_CUSTOMIZE_EVENT, open);
  });

  let pinMenu = $state.raw<{ x: number; y: number; items: MenuEntry[]; from: HTMLElement } | null>(null);
  const sep = { kind: 'sep' } as const;
  const setPosition = (position: BarPosition) => changeQuickAccess(() => ({ position }));
  // With several groups the entry asks which one.
  function favoriteItem(id: string): MenuEntry {
    const m = t().favorites;
    const groups = favorites();
    if (allOf(groups).includes(id)) return { kind: 'item', label: m.remove, run: () => changeFavorites((now) => withoutGroupCommand(now, id)) };
    const disabled = isFull(allOf(groups));
    const title = disabled ? m.full(MAX_COMMANDS) : undefined;
    // Another tab may have changed the groups since the menu opened: the one chosen is found by its name.
    const add = (at?: number) => () => changeFavorites((now) => {
      const there = at === undefined ? undefined : now[at]?.name === groups[at].name ? at : now.findIndex((g) => g.name === groups[at].name);
      return withGroupCommand(now, id, there === -1 ? undefined : there);
    });
    return groups.length < 2 ? { kind: 'item', label: m.add, disabled, title, run: add() }
      : { kind: 'sub', label: m.add, disabled, title, items: groups.map((g, at) => ({ kind: 'item', label: g.name || m.group, run: add(at) })) };
  }
  // What a right click on a style in a gallery or menu offers, before the entries for its button.
  function styleItems(el: HTMLElement): MenuEntry[] {
    const name = el.dataset.style!, family = (el.dataset.family ?? 'paragraph') as StyleFamily;
    const m = t().styles, disabled = !editor || el.matches(':disabled');
    const modify: MenuEntry = { kind: 'item', label: m.modify, disabled, run: () => {
      closeMenu();
      // The dialog gives the keys back to where they were.
      if (editor) focusInPlace(editor.view);
      onManageStyles?.(family, name);
    } };
    if (family !== 'paragraph' && family !== 'character') return [modify];
    // The header/footer schema has no heading node.
    const heading = family === 'paragraph' && !!styleSheet().paragraph[name]?.outlineLevel;
    return [modify, { kind: 'item', label: m.updateFromSelection, disabled: disabled || (heading && !editor?.schema.nodes.heading), run: () => {
      closeMenu();
      if (!editor) return;
      updateStyleFromSelection(editor, family, name);
      focusInPlace(editor.view);
    } }];
  }
  function openPinMenu(x: number, y: number, from: HTMLElement, id?: string, inFavorites = false, before: MenuEntry[] = []) {
    const { position } = quickAccess();
    const customizeFavorites: MenuEntry = { kind: 'item', label: t().favorites.customize, run: () => (customizing = 'favorites') };
    const places = BAR_POSITIONS.map((p): MenuEntry => ({ kind: 'item', label: t().quickAccess[p], checked: position === p, run: () => setPosition(p) }));
    const customizeBar: MenuEntry = { kind: 'item', label: t().quickAccess.customize, run: () => (customizing = 'bar') };
    pinMenu = { x, y, from, items: from.closest('.quick-bar') ? [...(id ? [barItem(id), sep] : []), ...places, sep, customizeBar]
      : inFavorites ? [...(id ? [favoriteItem(id), barItem(id), sep] : []), customizeFavorites]
      : !id ? before
      : [...(before.length ? [...before, sep] : []), barItem(id), favoriteItem(id), sep, { kind: 'sub', label: t().quickAccess.title, items: places }, customizeBar, customizeFavorites] };
  }
  function closePinMenu() {
    const from = pinMenu?.from;
    const inside = !!document.activeElement?.closest('.pin-menu');
    pinMenu = null;
    if (inside) from?.focus();
  }

  // A right click on a command's control, on the bar or in the Favorites tab. Anywhere else, fields included, and
  // on what a button cannot stand for, the browser's own menu opens.
  function onRibbonMenu(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || target.closest('input, select, textarea, [contenteditable="true"], dialog')) return;
    const onBar = target.closest('.quick-bar');
    const inFavorites = tab === FAVORITES && !!target.closest('.ribbon-body') && !target.closest('.rb-ai');
    const styled = target.closest<HTMLElement>('[data-style]');
    const el = target.closest('.rb-split')?.querySelector<HTMLElement>('[data-cmd]') ?? target.closest<HTMLElement>('[data-cmd], [data-pin]');
    const id = el?.dataset.pin ?? el?.dataset.cmd ?? (styled && !styled.dataset.family ? `style-${styled.dataset.style}` : undefined);
    const known = !!id && canPin(id) && (allCommands.some((c) => c.id === id) || folderOfCommand(id) !== null);
    if (!known && !onBar && !inFavorites && !styled) return;
    e.preventDefault();
    const from = commandTarget(el ?? null) ?? styled ?? target;
    const r = from.getBoundingClientRect();
    // The menu key gives no place of its own.
    const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left, r.bottom];
    openPinMenu(x, y, from, known ? id : undefined, inFavorites, styled ? styleItems(styled) : []);
  }

  // The tab strip is one stop for Tab: arrows walk the tabs (mirrored right to left) and
  // open each, Home/End go to the ends, Tab or Down enters the open tab's controls.
  async function tabKeys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const i = shown.indexOf(tab);
    const rtl = getComputedStyle(e.currentTarget as Element).direction === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    let next: Tab | undefined;
    if (step) next = shown[(i + step + shown.length) % shown.length];
    else if (e.key === 'Home') next = shown[0];
    else if (e.key === 'End') next = shown[shown.length - 1];
    else if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
      collapsed = false;
      await settled();
      const first = [...document.querySelectorAll<HTMLElement>('#ribbon-panel button:not([disabled]), #ribbon-panel input:not([disabled]), #ribbon-panel select:not([disabled]), #ribbon-panel [tabindex="0"]')]
        .find((el) => !el.closest('fieldset[disabled]') && el.getClientRects().length);
      if (!first) return;
      e.preventDefault();
      first.focus();
      return;
    }
    if (!next) return;
    e.preventDefault();
    tab = next;
    await settled();
    document.getElementById(`ribbon-tab-${next}`)?.focus();
  }
  // A menu goes with the entry that had the focus: where the command left it nowhere, the text
  // has the keys again. A touch would only bring up the screen keyboard.
  function onRibbonClick(e: MouseEvent) {
    if (!(e.target as Element).closest('.ribbon-menu') || (e as PointerEvent).pointerType === 'touch') return;
    setTimeout(() => {
      const at = document.activeElement;
      if (openMenu() === null && (!at || at === document.body) && !document.querySelector('dialog[open]') && editor) focusInPlace(editor.view);
    });
  }
  const THEME_ICON = { light: 'themeLight', dark: 'themeDark', allBlack: 'themeAllBlack', auto: 'themeAuto' } as const;
</script>

{#snippet quickBar(place: 'above' | 'below')}
  <QuickAccessBar {place} commands={pinned} stateOf={pinnedState} onRun={runPinned}
    onMenu={(from) => { const r = from.getBoundingClientRect(); openPinMenu(r.left, r.bottom + 2, from); }} />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="ribbon" bind:this={root} onclick={onRibbonClick} oncontextmenu={onRibbonMenu}>
  {#if bar === 'above'}{@render quickBar('above')}{/if}
  <div class="ribbon-strip" class:strip-only={collapsed}>
  <div class="strip-scroll">
  <div class="ribbon-tabs" bind:this={strip} use:pinPanels>
    <div class="file-tab-wrap" use:clickOutside={'file'}>
      <button
        class="ribbon-tab-file"
        class:open={isMenuOpen('file')}
        onclick={() => toggleMenu('file')}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen('file')}
      >
        {t().ribbon.tabs.file}
      </button>
      {#if isMenuOpen('file')}
        <RibbonMenu minWidth={230}>
          {@render fileItems()}
        </RibbonMenu>
      {/if}
    </div>

    <button class="qa-btn" onclick={onSave} disabled={!editor || pdfBusy || viewOnly()} title={`${t().app.save} (${shortcutHint('save')})`}>
      <Icon name="save" size={16} />
    </button>
    <ReadGate>
      <HistoryButton {editor} {tick} direction="undo" />
      <HistoryButton {editor} {tick} direction="redo" />
    </ReadGate>
    <span class="qa-sep"></span>

    <div class="ribbon-tablist" role="tablist" aria-label={t().keys.ribbonTabs} tabindex="-1" onkeydown={tabKeys}>
    {#each shown as id}
      <button
        class="ribbon-tab"
        role="tab"
        id="ribbon-tab-{id}"
        aria-selected={tab === id}
        aria-controls="ribbon-panel"
        tabindex={tab === id ? 0 : -1}
        data-tab={id}
        class:active={tab === id}
        class:contextual={(CONTEXTUAL as readonly string[]).includes(id)}
        onclick={() => { tab = id; collapsed = false; }}
      >
        {t().ribbon.tabs[id]}
      </button>
    {/each}
    </div>

    <span class="ribbon-tabs-spacer"></span>

    <CommandSearch commands={searchable} onRun={runCommand} onCancel={() => { if (editor) focusInPlace(editor.view); }} />

    <div class="doc-name" dir="ltr">
      <span class="doc-name-sizer" aria-hidden="true" bind:clientWidth={docNameSizerWidth}>{documentName || namePlaceholder}</span>
      <input
        class="doc-name-input"
        type="text"
        style="width: {docNameSizerWidth + 2}px"
        bind:value={documentName}
        readonly={embedded}
        placeholder={namePlaceholder}
        title={t().app.documentName}
        onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        onblur={() => (onRename ? onRename() : (documentName = documentName.trim()))}
      />
      <span class="doc-name-ext">.{documentFormat}</span>
    </div>
    <!-- Beside the name, not inside it: the name box is capped at 16rem, and the
         label would take that width off the name itself. -->
    {#if dirty}<span class="doc-dirty">• {t().app.unsavedChanges}</span>{/if}

    {#if onCollab}
      <button class="rb-share" data-cmd="share" onclick={() => run(onCollab)} title={t().collab.shareTitle} aria-label={t().collab.share}>
        <Icon name="people" size={16} /><span class="rb-share-label">{t().collab.share}</span>
      </button>
    {/if}

    <div class="appearance-wrap" use:clickOutside={'appearance'}>
      <button
        class="qa-btn"
        class:open={isMenuOpen('appearance')}
        onclick={() => toggleMenu('appearance')}
        title={t().appearance.title}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen('appearance')}
      >
        <Icon name={THEME_ICON[themeMode]} size={16} />
      </button>
      {#if isMenuOpen('appearance')}
        <RibbonMenu align="right" minWidth={220} heading={t().appearance.title}>
          {#each (['light', 'dark', 'allBlack', 'auto'] as const) as m}
            <button class:selected={themeMode === m} onclick={() => { onSelectTheme?.(m); closeMenu(); }}>
              {t().appearance[m]}
              {#if m === 'allBlack'}<span class="menu-sub">{t().appearance.allBlackHint}</span>{/if}
            </button>
          {/each}
        </RibbonMenu>
      {/if}
    </div>

    <button class="qa-btn" onclick={() => run(onSettings)} title={t().settings.title} aria-label={t().settings.title}>
      <Icon name="settings" size={16} />
    </button>

    <UiLanguagePicker />

    <button class="rb-logo-btn" onclick={() => run(onAbout)} title={t().about.label} aria-label={t().about.label}>
      <img src="favicon.svg" alt="" aria-hidden="true" />
    </button>
  </div>
  <RibbonScroll band={strip} bind:this={stripScroll} />
  </div>
  <!-- Word puts this chevron in the band's corner. It rides the strip so the band
       keeps its full width (a flex row can only reserve a column, never a corner), and
       stays out of the strip's scroller, so the band can always be dropped or brought back. -->
  <button
    class="qa-btn rb-collapse"
    class:rb-collapse-up={!collapsed}
    onclick={() => (collapsed = !collapsed)}
    title={collapsed ? t().ribbon.expand : t().ribbon.collapse}
    aria-label={collapsed ? t().ribbon.expand : t().ribbon.collapse}
    aria-expanded={!collapsed}
  >
    <Icon name="chevronDown" size={16} />
  </button>
  </div>

  {#if !collapsed}
  <div class="ribbon-band">
  <div class="ribbon-body" id="ribbon-panel" role="tabpanel" aria-labelledby="ribbon-tab-{tab}" bind:this={band} use:pinPanels>
    {@render tabBody(tab, tick)}
    <!-- The assistant on every tab, at the right end; gone while it is switched off. -->
    {#if aiEnabled()}
      {@render assistant()}
    {/if}
  </div>
  <RibbonScroll {band} />
  </div>
  {/if}
  {#if bar === 'below'}{@render quickBar('below')}{/if}
  {#if backstage.length}
    <div class="backstage" bind:this={stage} use:pinPanels>
      {#each backstage as part (part)}
        {#if part === 'file'}{@render fileItems()}{:else if part === 'ai'}{@render assistant()}{:else}{@render tabBody(part, lateTick)}{/if}
      {/each}
    </div>
  {/if}
  {#if openCategory !== null}
    {#key openMenu()}<AutoTextCategoryMenu folder={openCategory} {editor} {onAutoText} />{/key}
  {/if}
  {#if pinMenu}
    <div class="pin-menu"><ContextMenu top={pinMenu.y} left={pinMenu.x} items={pinMenu.items} onClose={closePinMenu} /></div>
  {/if}
  <CustomizeCommandsDialog bind:target={customizing} available={pinnable} />
</div>

{#snippet fileItems()}
          <!-- Embedded, the host application opens and saves; Save asks it to. -->
          {#if !embedded}
          <button data-cmd="newDocument" onclick={() => run(onNew)} disabled={!editor}>
            <Icon name="newDoc" size={16} />{t().app.newDocument}
            <span class="menu-key">{shortcutHint('newDocument')}</span>
          </button>
          {/if}
          <!-- The installation decides which templates there are, and an embedding host whether. -->
          {#if ownTemplateOffer().gallery}
          <button data-cmd="newFromTemplate" onclick={() => run(onNewFromTemplate)} disabled={!editor}>
            <Icon name="foldMarks" size={16} />{t().templates.title}
          </button>
          {#if embedded}<hr />{/if}
          {/if}
          {#if !embedded}
          <button data-cmd="open" onclick={() => run(onOpen)} disabled={!editor}>
            <Icon name="folder" size={16} />{t().app.open}
            <span class="menu-key">{shortcutHint('open')}</span>
          </button>
          <!-- Nothing is kept when autosave is off, so there is no list to open. -->
          {#if !volatile}
            <button data-cmd="browserDocuments" onclick={() => run(onBrowserDocuments)}>
              <Icon name="folder" size={16} />{t().browserDocs.title}
            </button>
            {#if featureOn('versionHistory')}
            <button data-cmd="versionHistory" onclick={() => run(onVersionHistory)}>
              <Icon name="folder" size={16} />{t().browserDocs.versionsTitle}
            </button>
            {/if}
          {/if}
          <hr />
          {/if}
          <button data-cmd="save" onclick={() => run(onSave)} disabled={!editor || pdfBusy || viewOnly()}>
            <Icon name="save" size={16} />{t().app.save}
            <span class="menu-key">{shortcutHint('save')}</span>
          </button>
          {#if !embedded}
          <button data-cmd="saveAs" onclick={() => run(onSaveAs)} disabled={!editor || pdfBusy}>
            <Icon name="save" size={16} />{t().ribbon.saveAs}
            <span class="menu-key">{shortcutHint('saveAs')}</span>
          </button>
          {#if ownTemplateOffer().save}
          <button data-cmd="saveMyTemplate" onclick={() => run(onSaveMyTemplate)} disabled={!editor || pdfBusy}>
            <Icon name="foldMarks" size={16} />{t().ownTemplates.saveAs}
          </button>
          {/if}
          {/if}
          <hr />
          <button data-cmd="export" onclick={() => run(onExport)} disabled={!editor || pdfBusy}>
            <Icon name="export" size={16} />{t().app.exportMenu}
          </button>
          {#if recentFiles.length}
            <hr />
            {#each recentFiles as f (f.id)}
              <button onclick={() => { closeMenu(); onOpenRecent?.(f.id); }}>
                <Icon name="folder" size={16} /><bdi>{f.name}</bdi>
              </button>
            {/each}
            <button onclick={() => run(onForgetRecent)}>
              <span class="menu-sub">{t().app.clearRecentFiles}</span>
            </button>
          {/if}
          <hr />
          <button data-cmd="print" onclick={() => run(onPrint)} disabled={!editor || pdfBusy}>
            <Icon name="print" size={16} />{t().app.print}
            <span class="menu-key">{shortcutHint('print')}</span>
          </button>
          <button data-cmd="printPreview" onclick={() => run(onPrintPreview)} disabled={!editor || pdfBusy}>
            <Icon name="printPreview" size={16} />{t().app.printPreview}
          </button>
          <button data-cmd="protect" disabled={viewOnly()} onclick={() => run(onProtect)}>
            <Icon name="lock" size={16} />{t().password.menu}
            {#if hasPassword}<span class="menu-key">{t().password.menuOn}</span>{/if}
          </button>
          <ReadGate><button data-cmd="docProperties" onclick={() => run(onDocProperties)}>
            <Icon name="info" size={16} />{t().docProps.title}
          </button></ReadGate>
          {#if onCollab}
            <button data-cmd="collab" onclick={() => run(onCollab)}>
              <Icon name="people" size={16} />{t().collab.menu}
            </button>
          {/if}
          <button data-cmd="about" onclick={() => run(onAbout)}>
            <Icon name="info" size={16} />{t().about.label}
          </button>
{/snippet}

{#snippet tabBody(id: Tab, now: number)}
    {#if id === 'home'}
      <HomeTab {editor} tick={now} asianDocument={isAsianTag(tagForLanguage(documentLanguage) ?? '') || isAsianTag(locale())} rtlDocument={pageRtl || extraHfSections.some((s) => s.rtl) || isRtlTag(documentLanguageTag ?? tagForLanguage(documentLanguage) ?? '')} scripts={numberingScripts(documentLanguage, documentLanguageOther, locale())} bind:showFormattingMarks {onManageStyles} {onFind} onParagraphDialog={openParagraph} />
    {:else if id === 'insert'}
      <InsertTab {editor} tick={now} {hfActive} {pageMargins} {pageOrientation} {pageFormat} bind:hfDistances bind:differentFirstPage bind:differentOddEven {onEditZone} {onManageTableStyles} {onAutoText} {onInsertFile} />
    {:else if id === 'layout'}
      <LayoutTab {editor} tick={now} {hfActive} bind:pageMargins bind:pageOrientation bind:pageFormat bind:extraHfSections bind:hyphenate bind:pageRtl bind:pageNumbering bind:pageDecor bind:lineNumbering bind:foldMarks onParagraphDialog={openParagraph} />
    {:else if id === 'references'}
      <ReferencesTab {editor} tick={now} {hfActive} {onNoteOptions} {onHeadingNumbering} />
    {:else if id === 'review'}
      <ReviewTab {editor} tick={now} {documentLanguage} {documentLanguageOther} {onLanguage} {checksSpelling} {onSpelling} {onAutoCorrect} {onNewComment} {onReviewSettings} />
    {:else if id === FAVORITES}
      <FavoritesTab groups={favored} stateOf={pinnedState} onRun={runPinned} />
    {:else if id === 'view'}
      <ViewTab {editor} tick={now} bind:showRuler bind:showFormattingMarks bind:showFieldShading bind:splitView bind:pageColumns bind:viewMode bind:focusMode bind:focusDim {zoom} {onZoom} {zoomFit} {onZoomFit} {onDebugDump} {navigatorOpen} {onToggleNavigator} />
    {:else if id === 'headerFooter'}
      <HeaderFooterTab {editor} {hfActive} bind:hfDistances bind:differentFirstPage bind:differentOddEven {onEditZone} onTabsDialog={openTabs} />
    {:else if id === 'tableDesign' || id === 'tableLayout'}
      <TableTabs {editor} tick={now} which={id === 'tableDesign' ? 'design' : 'layout'} />
    {:else if id === 'pictureFormat' || id === 'shapeFormat'}
      <FrameTabs
        {editor}
        tick={now}
        which={id === 'pictureFormat' ? 'picture' : 'shape'}
        wrap={(frameAttrs?.wrap ?? 'inline') as never}
        wrapDist={frameAttrs?.wrapDist}
        inFront={frameAttrs?.inFront === true}
        alt={(frameAttrs?.alt ?? '') as string}
        shapeKind={frameAttrs?.shapeKind as never}
        fillColor={frameAttrs?.fillColor as string | null}
        strokeColor={frameAttrs?.strokeColor as string | null}
        strokeWidthPt={frameAttrs?.strokeWidthPt as number}
        strokeDash={frameAttrs?.strokeDash as StrokeDash | null}
        textVertical={frameAttrs?.textVertical === 'up' ? 'up' : frameAttrs?.textVertical === true}
        textVAlign={frameAttrs?.textVAlign as never}
        width={(frameAttrs?.width ?? null) as number | null}
        height={(frameAttrs?.height ?? null) as number | null}
        rotation={(frameAttrs?.rotation ?? 0) as number}
      />
    {/if}
{/snippet}

{#snippet assistant()}
      <div class="rb-ai">
        <div class="ribbon-sep"></div>
        <RibbonGroup label={t().ai.group}>
          <RibbonButton variant="big" icon="sparkle" cmd="aiPane" label={t().ai.chat} title={t().ai.chatTitle} active={aiOpen} onclick={() => onToggleAi?.()} />
        </RibbonGroup>
      </div>
{/snippet}

<style>
  /* Word's palette reaches the reused pickers (ColorPicker, HistoryButton, the
     table pickers …) by remapping the app's own tokens here: custom properties
     inherit, so those components adopt the ribbon's look with no edits, and the
     modern toolbar keeps the themed set. */
  .ribbon {
    --color-surface: var(--w-surface);
    --color-toolbar-bg: var(--w-chrome);
    --color-border: var(--w-border);
    --color-text: var(--w-text);
    --color-text-muted: var(--w-text-dim);
    /* Those pickers paint --color-primary as a surface under white far more than
       as text, so it takes the fill accent. */
    --color-primary: var(--w-accent-fill);
    --color-btn-hover: var(--w-hover);
    --font-sans: var(--w-font);
    --radius: 3px;
    --toolbar-btn-size: 30px;

    flex-shrink: 0;
    background: var(--w-chrome);
    border-bottom: 1px solid var(--w-border-strong);
    font-family: var(--w-font);
    color: var(--w-text);
    user-select: none;
  }

  /* The tabs the quick access bar's commands live on, while they are not open: laid out but
     neither seen, clicked nor focused. What a command opens there shows itself, above the page. */
  .backstage { position: fixed; z-index: 300; top: 0; inset-inline-start: 0; width: 100%; height: 0; overflow: hidden; visibility: hidden; }
  .backstage :global(:is(dialog, [popover])) { visibility: visible; }
  .pin-menu { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .pin-menu :global(.cm-menu) { pointer-events: auto; }

  /* Points down to bring the band back, up to send it away. */
  .rb-collapse :global(svg) { transition: transform 0.12s ease; }
  .rb-collapse-up :global(svg) { transform: rotate(180deg); }

  /* Those pickers frame their trigger for the modern toolbar's tinted island. A
     ribbon row is borderless icon buttons, so the frame comes off and the hover
     tint takes over — same 30px box as .rb-icon, so a row reads as one strip. */
  .ribbon :global(.color-split) {
    border-color: transparent;
    background: none;
  }

  .ribbon :global(.color-split:hover) {
    border-color: transparent;
    background: var(--w-hover);
  }

  .ribbon :global(.color-main) {
    min-width: 28px;
    padding: 0 4px;
  }

  .ribbon :global(.color-chevron) {
    width: 13px;
    border-inline-start: none;
    color: var(--w-text-dim);
  }

  .ribbon :global(.color-chevron:hover) { background: var(--w-pressed); }

  .ribbon :global(.bp-trigger) { height: 30px; }

  /* The strip scrolls sideways once the tabs, the name and the chrome buttons stop
     fitting, with the band's chevrons and wheel (RibbonScroll); only the collapse chevron
     stays pinned at its end. Its menus are pinned `position: fixed` (`anchored`,
     `pinPanels`), so the scroll container does not clip them. */
  .ribbon-strip {
    display: flex;
    align-items: center;
    padding-inline-end: 10px;
    margin-bottom: -2.5px;
  }
  .strip-scroll { position: relative; flex: 1; min-width: 0; }
  .ribbon-tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-block: 3px 2.5px;
    padding-inline: 10px 2px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .ribbon-tabs::-webkit-scrollbar { display: none; }
  .ribbon-tabs > :global(*) { flex-shrink: 0; }
  .ribbon-tablist { display: contents; }
  .rb-collapse { flex-shrink: 0; }

  /* The active tab's underline hangs below its box, onto the band: the padding keeps
     it inside the scroller, the negative margin lays it over the band's top edge.
     Collapsed there is no band, so the strip keeps the room. */
  .ribbon-strip.strip-only { margin-bottom: 0; }
  .strip-only .ribbon-tabs { padding-bottom: 5px; }

  /* The tabs sit in a display: contents list, so the rule above does not reach them:
     a squeezed strip scrolls rather than wrapping a two-word label onto a second line. */
  .ribbon-tab {
    position: relative;
    flex-shrink: 0;
    white-space: nowrap;
    border: none;
    background: none;
    padding: 5px 9px;
    border-radius: 4px 4px 0 0;
    color: var(--w-text);
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .ribbon-tab:hover { color: var(--w-accent); }

  /* Word tints a contextual tab so it reads as belonging to the selected object
     rather than to the document. Ours takes the logo's second colour, so the pair
     appears where the two tab kinds sit side by side. */
  .ribbon-tab.contextual { color: var(--w-contextual); }
  .ribbon-tab.contextual::before {
    content: '';
    position: absolute;
    inset: 2px 4px auto;
    height: 2px;
    border-radius: 1px;
    background: var(--brand-clay);
  }
  .ribbon-tab.active { color: var(--w-accent); }

  /* Word's underline is inset from the tab's edges, not full width. */
  .ribbon-tab.active::after {
    content: '';
    position: absolute;
    left: 13px;
    right: 13px;
    bottom: -2.5px;
    height: 2.5px;
    border-radius: 1px;
    background: var(--w-accent);
  }

  .file-tab-wrap {
    position: relative;
  }

  /* The one place the accent is a surface rather than a line, so it has its own
     token: the accent that reads on the chrome is too light to carry white. */
  .rb-logo-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    margin-inline-start: 6px;
    padding: 0;
    border: none;
    background: none;
    border-radius: 4px;
    cursor: pointer;
  }
  .rb-logo-btn:hover { background: var(--w-hover); }
  .rb-logo-btn img { height: 22px; width: auto; display: block; }

  .ribbon-tab-file {
    border: none;
    background: var(--w-accent-fill);
    color: #fff;
    border-radius: 4px;
    padding: 5px 14px;
    margin-inline-end: 6px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .ribbon-tab-file:hover,
  .ribbon-tab-file.open { background: var(--w-accent-fill-open); }

  .qa-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 26px;
    border: none;
    background: none;
    border-radius: 4px;
    color: var(--w-text);
    cursor: pointer;
  }

  .qa-btn:hover:not(:disabled),
  .qa-btn.open { background: var(--w-hover); }
  .qa-btn:disabled { color: var(--w-text-tertiary); cursor: default; }

  .qa-sep {
    width: 1px;
    height: 16px;
    margin: 0 6px;
    background: var(--w-border-strong);
  }

  .ribbon-tabs-spacer { flex: 1; }

  /* Filled, the strip's one call to action; its own hover outranks the plain button's. */
  .rb-share {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin-inline: 6px 2px;
    padding: 0 12px;
    border: none;
    border-radius: 13px;
    background: var(--w-accent-fill);
    color: #fff;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .rb-share:hover { background: var(--w-accent-fill-open); color: #fff; }
  .rb-share:focus-visible { outline: 2px solid var(--w-accent); outline-offset: 2px; }
  @media (max-width: 900px) {
    .rb-share { width: 26px; padding: 0; justify-content: center; }
    .rb-share-label { display: none; }
  }

  .appearance-wrap { position: relative; }

  /* The name field grows with its text: the sizer mirrors the value and lends the
     input its width. */
  /* Anchors the hidden sizer here: placed against the page, it widened a phone's
     layout viewport and pushed centred dialogs off screen. */
  .doc-name {
    position: relative;
    display: inline-flex;
    align-items: center;
    margin-right: 6px;
    /* Room for a click's frame, which rings the whole name, extension included. */
    padding: 0 5px;
    border: 1px solid transparent;
    border-radius: 3px;
    color: var(--w-text-dim);
    font-size: 12px;
  }
  .doc-name:has(.doc-name-input:hover) { border-color: var(--w-border-strong); }
  .doc-name:has(.doc-name-input:focus) { border-color: var(--w-accent); }

  .doc-name-sizer {
    position: absolute;
    visibility: hidden;
    white-space: pre;
    font-size: 12px;
    font-family: inherit;
    font-weight: 500; /* as the input */
  }

  .doc-name-input {
    min-width: 2rem;
    max-width: 16rem;
    border: none;
    padding: 3px 0;
    background: none;
    color: var(--w-text);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    text-align: right;
    text-overflow: ellipsis;
  }

  .doc-name-input::placeholder { color: var(--w-text-dim); opacity: 1; }
  .doc-name-input:focus { outline: none; }

  /* The name box reads left to right in any interface, so its gap to the next item
     goes on its outer side when that item lies to its left. */
  :global(html[dir='rtl']) .doc-name { margin-inline: 6px 0; }
  .doc-dirty { margin-block: 0; margin-inline: -4px 6px; white-space: nowrap; font-size: 11px; color: var(--w-text-dim); }

  .ribbon-body {
    display: flex;
    align-items: stretch;
    height: var(--w-ribbon-h);
    padding: 3px 10px;
    /* Fixed height, scroll instead of Word's responsive group collapsing — the
       scrollbar is hidden, RibbonScroll's chevrons and wheel reach the ends. */
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .ribbon-body::-webkit-scrollbar { display: none; }
  /* Holds the band's edge chevrons (RibbonScroll), which must not scroll with it. */
  .ribbon-band { position: relative; }
  .rb-ai { display: flex; margin-inline-start: auto; }
</style>
