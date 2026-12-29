<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import TabStopList from './TabStopList.svelte';
  import { LANGUAGES, isAsianTag, tagForLanguage } from '../storage/documentLanguage';
  import { formatTabStops, parseTabStops, type TabStop } from '../editor/extensions/tabStops';
  import CharGrid from './CharGrid.svelte';
  import { tick, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { styleLabel, t } from '../i18n/i18n.svelte';
  import {
    DEFAULT_STYLE, HEADING_PARENT, isAbstractStyle, propsFromBlock, resolveStyle, styleDelta,
    styleOrder, uniqueStyleName, mergeLoadedStyles, type Style, type StyleFamily,
  } from '../styles/styleSheet';
  import { stylesOfFile } from '../styles/loadStyles';
  import {
    deleteCharacterStyle, deleteListStyle, deleteStyle, deleteTableStyle, putListStyle,
    putStyle, putTableStyle, renameStyle, resetStyle, setOutline, setStyleSheet, styleSheet,
  } from '../styles/sheet.svelte';
  import {
    chapterOutline, decimalOutline, DEFAULT_OUTLINE_LEVEL, romanOutline, MAX_OUTLINE_LEVELS, outlineIsEmpty, outlineLabel, outlineLists, showsLabel, withOutlineList,
    type OutlineFormat, type OutlineLevel, type OutlineNumbering,
  } from '../styles/outlineNumbering';
  import { formatLength, lengthAttrs, parseLength, withUnit } from '../i18n/lengthUnit.svelte';
  import { levelInChain, listLevelMarker, listStyleMarginCm, MAX_LIST_LEVELS, type ListLevelStyle, type ListStyle } from '../styles/listStyles';
  import { listStyleNameAt } from '../editor/extensions/listStyle';
  import { formatOrdinal, NO_NUMBER, numAffixes, orderedTypeDef, orderedTypesFor, sampleDir, type OrderedListType } from '../utils/orderedListTypes';
  import { ltrIsland } from '../i18n/shortcut';
  import { BULLET_TYPES } from '../utils/bulletListTypes';
  import {
    TABLE_REGIONS, previewCellCss, previewTextCss,
    type TableLook, type TableRegion, type TableRegionProps, type TableStyle,
  } from '../styles/tableStyles';
  import { borderAttrValue, parseBorderAttr, type BorderLine } from '../editor/extensions/tableCellBorders';
  import { blockStyleName } from '../editor/extensions/paragraphStyle';
  import { activeCharacterStyle } from '../editor/extensions/characterStyle';
  import { activeTableStyle } from '../editor/extensions/tableStyle';
  import { CANDIDATE_FONTS, detectAvailableFonts } from '../utils/fontDetect';
  import { fontLabel, isAsianFont } from './ribbon/fontList.svelte';
  import AlignIcon, { type AlignValue } from './AlignIcon.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';
  import FontSizeField from './FontSizeField.svelte';
  import FontFeaturesFields from './FontFeaturesFields.svelte';
  import { changedFeatures, parseFeatures } from '../utils/fontFeatures';
  import { atLeastPt, atLeastValue, exactPt } from '../utils/lineSpacing';

  // LibreOffice's style manager: pick a style, edit its properties, or make a new one
  // from the cursor's formatting. Edits apply live — every block using the style follows.
  let { open = $bindable(false), editor, family: openFamily = 'paragraph', asianDocument = false, scripts = { cjk: false, cyrillic: false } }:
    { open?: boolean; editor: Editor | null; family?: StyleFamily | 'outline'; asianDocument?: boolean; scripts?: { cjk: boolean; cyrillic: boolean } } = $props();

  const ALIGNMENTS: AlignValue[] = ['left', 'center', 'right', 'justify'];
  // Beyond this the indent would push the name out of the 14rem pane, so deeper
  // chains keep stacking at the last level.
  const MAX_INDENT_DEPTH = 6;
  const indentRem = (depth: number) => 0.6 + Math.min(depth, MAX_INDENT_DEPTH) * 0.8;

  let dialogEl: HTMLDialogElement | null = $state(null);
  let styleFile: HTMLInputElement | null = $state(null);

  // Load Styles: another document's styles join this one's, replacing those of their name.
  async function loadStyles(file: File | undefined) {
    if (!file) return;
    try {
      const { sheet, count } = mergeLoadedStyles(styleSheet(), await stylesOfFile(new Uint8Array(await file.arrayBuffer()), file.name));
      if (count) setStyleSheet(sheet);
      else alert(t().styles.noneLoaded);
    } catch (err) {
      console.error('[styles] Could not load styles:', err);
      alert(t().dialogs.couldNotOpen);
    }
  }
  // The tab to land on; the $effect below takes it from the caller on every open, so
  // each entry point (styles gallery vs. table menu) lands where it should.
  let family = $state<StyleFamily>('paragraph');
  // The chapter-numbering tab: not a style family, so it rides beside `family`.
  let outlineTab = $state(false);
  let selected = $state(DEFAULT_STYLE);
  let selectedChar = $state('');
  let selectedTable = $state('');
  let selectedList = $state('');
  // The level of the list style being edited (0-based index into its levels).
  let level = $state(0);
  // Which conditional area of a table style is being edited.
  let region = $state<TableRegion | 'wholeTable'>('wholeTable');
  // The fonts installed on this machine, detected once the dialog is first opened
  // (same list the font picker uses).
  let fonts = $state<string[]>([]);

  let sheet = $derived(styleSheet());
  let isChar = $derived(family === 'character');
  let isTable = $derived(family === 'table');
  let isList = $derived(family === 'list');
  let styles = $derived(isChar ? sheet.character : sheet.paragraph);
  // Indented by inheritance depth, so the chain is visible.
  let rows = $derived(styleOrder(sheet, true, family).map((s) => ({ style: s, depth: depthOf(s) })));
  let current = $derived(isTable ? selectedTable : isList ? selectedList : isChar ? selectedChar : selected);
  let style = $derived(styles[current] ?? Object.values(styles)[0]);
  let resolved = $derived(resolveStyle(sheet, style?.name, family));
  // A style can't inherit from itself or from one of its own descendants.
  let parentOptions = $derived(
    Object.keys(styles).filter((name) => name !== style?.name && !descendsFrom(name, style?.name ?? '')),
  );

  function select(name: string) {
    if (isTable) selectedTable = name;
    else if (isList) { selectedList = name; level = 0; }
    else if (isChar) selectedChar = name;
    else selected = name;
  }

  // ---- table styles: their own shape (no inheritance), so their own small set of state.
  let tableList = $derived(Object.values(sheet.table ?? {}));
  let tStyle = $derived(sheet.table?.[selectedTable] ?? tableList[0]);
  let regionProps = $derived<TableRegionProps>(
    (region === 'wholeTable' ? tStyle?.wholeTable : tStyle?.regions[region]) ?? {},
  );

  function editTable(patch: Partial<TableStyle>) {
    if (tStyle) putTableStyle({ ...tStyle, ...patch });
  }

  function editRegion(patch: TableRegionProps) {
    const next = { ...regionProps, ...patch };
    for (const key of Object.keys(patch) as (keyof TableRegionProps)[]) {
      if (patch[key] === undefined) delete next[key];
    }
    if (region === 'wholeTable') editTable({ wholeTable: next });
    else editTable({ regions: { ...tStyle.regions, [region]: next } });
  }

  function newTableStyle() {
    const name = uniqueStyleName(sheet, t().styles.newName, 'table');
    putTableStyle({ name, border: null, innerBorder: null, regions: {} });
    selectedTable = name;
  }

  // ---- list styles: a flat family of per-level definitions (listStyles.ts).
  let listList = $derived(Object.values(sheet.list ?? {}));
  let lStyle = $derived(sheet.list?.[selectedList] ?? listList[0]);
  let levelIdx = $derived(Math.min(level, Math.max(0, (lStyle?.levels.length ?? 1) - 1)));
  let lLevel = $derived<ListLevelStyle>(lStyle?.levels[levelIdx] ?? { kind: 'bullet' });

  function editList(patch: Partial<ListStyle>) {
    if (lStyle) putListStyle({ ...lStyle, ...patch });
  }

  // An undefined patch value clears the level's own property.
  function editLevel(patch: Partial<ListLevelStyle>) {
    const next = { ...lLevel, ...patch };
    for (const key of Object.keys(patch) as (keyof ListLevelStyle)[]) {
      if (patch[key] === undefined) delete next[key];
    }
    if (!('startAt' in patch)) delete next.docx;
    editList({ levels: lStyle.levels.map((lv, i) => (i === levelIdx ? next : lv)) });
  }

  function newListStyle() {
    const name = uniqueStyleName(sheet, t().styles.newName, 'list');
    putListStyle({ name, levels: Array.from({ length: MAX_LIST_LEVELS }, () => ({ kind: 'number', numType: 'decimal' })) });
    selectedList = name;
    level = 0;
  }

  let moreBullets = $state(false);

  // The marker one item of a level shows — the preview's and the level picker's label.
  const levelMarker = listLevelMarker;

  // A chain's level holds its format in chainTop/chainFormat, a level by itself in numType:
  // what the user sees or picks in one stays in the other.
  function levelType(def: ListLevelStyle, key: NonNullable<ListLevelStyle['numType']>): Partial<ListLevelStyle> {
    return { numType: key, ...(def.chainTop ? { chainTop: key } : {}), ...(def.chainFormat ? { chainFormat: key } : {}) };
  }
  function setMultilevel(on: boolean) {
    editList({ multilevel: on || undefined, ...(on || !lStyle ? {} : { levels: lStyle.levels.map((l) => ({ ...l, numType: l.numType ?? (l.chainTop ?? l.chainFormat) as ListLevelStyle['numType'] })) }) });
  }

  // A number level's label as a format with `#` for the number, and back; the type's own
  // suffix and no prefix stay unset, so a plain level keeps no affixes. A level without a
  // number has none in its format; a `#` put there makes it count in digits.
  // A chain shows digits, whatever the level alone would count in.
  const affixType = (def: ListLevelStyle) => (lStyle && levelInChain(lStyle, levelIdx + 1) ? (levelIdx === 0 && def.chainTop) || 'decimal' : def.numType ?? 'decimal');
  function levelFormat(def: ListLevelStyle): string {
    const { prefix, suffix } = numAffixes(def, orderedTypeDef(affixType(def)));
    return prefix + (def.numType === NO_NUMBER ? '' : '#') + suffix;
  }
  function setLevelFormat(def: ListLevelStyle, raw: string) {
    const i = raw.indexOf('#');
    const fixed = def.numType === NO_NUMBER;
    if (fixed && i < 0) return editLevel({ numPrefix: raw || undefined, numSuffix: undefined });
    if (i < 0 || raw.indexOf('#', i + 1) >= 0) return;
    const prefix = raw.slice(0, i);
    const suffix = raw.slice(i + 1);
    const numType = fixed ? 'decimal' : def.numType;
    editLevel({ ...(fixed ? { numType } : {}), numPrefix: prefix || undefined, numSuffix: suffix === orderedTypeDef(affixType({ ...def, numType })).numSuffix ? undefined : suffix });
  }

  // ---- chapter numbering: one document-wide definition, a level at a time.
  let outlineIdx = $state(0);
  let outline = $derived(outlineLists(sheet.outline)[0] ?? []); // a further list stays as the file has it
  let oLevel = $derived<OutlineLevel>(outline[outlineIdx] ?? DEFAULT_OUTLINE_LEVEL);
  // One entry per number format; the current one stays even where its script is hidden.
  let outlineFormats = $derived.by(() => {
    const seen = new Map<OutlineFormat, string>();
    for (const o of orderedTypesFor(scripts, null, true)) if (o.numFormat && !o.multilevel && !seen.has(o.numFormat)) seen.set(o.numFormat, o.label);
    if (oLevel.format !== 'none' && !seen.has(oLevel.format)) seen.set(oLevel.format, oLevel.format);
    return [...seen];
  });
  const outlineLabelAt = (level: number) => outlineLabel(outline, level, [], formatOrdinal).trim();

  const setChapters = (levels: OutlineNumbering | null) => setOutline(withOutlineList(sheet.outline, levels));

  // An undefined patch value clears the level's own property.
  function editOutline(patch: Partial<OutlineLevel>) {
    const levels = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => outline[i] ?? { ...DEFAULT_OUTLINE_LEVEL });
    const next = { ...levels[outlineIdx], ...patch };
    for (const key of Object.keys(patch) as (keyof OutlineLevel)[]) {
      if (patch[key] === undefined) delete next[key];
    }
    if (!('start' in patch)) delete next.docx;
    levels[outlineIdx] = next;
    while (levels.length && !showsLabel(levels[levels.length - 1])) levels.pop();
    setChapters(levels);
  }

  // The label hangs out of the title by the indent, which both formats can state.
  function outlineIndent(cm: number | undefined) {
    editOutline(cm ? { indentCm: cm, firstIndentCm: -cm, tabCm: cm } : { indentCm: undefined, firstIndentCm: undefined, tabCm: undefined });
  }

  // The three border controls; the inner ones fall back to the shared innerBorder.
  type BorderKey = 'border' | 'innerBorderH' | 'innerBorderV';
  const BORDER_FIELDS: { key: BorderKey; label: () => string }[] = [
    { key: 'border', label: () => t().styles.outerBorder },
    { key: 'innerBorderH', label: () => t().styles.rowLines },
    { key: 'innerBorderV', label: () => t().styles.columnLines },
  ];
  const borderOf = (key: BorderKey): string | null | undefined =>
    tStyle?.[key] !== undefined ? tStyle[key] : key === 'border' ? undefined : tStyle?.innerBorder;
  const PREVIEW_ROWS = 5;
  const PREVIEW_COLS = 4;
  // The manager edits the definition, not one table's options, so it shows every area.
  const ALL_AREAS = Object.fromEntries(TABLE_REGIONS.map(r => [r, true])) as TableLook;

  // The border select and its color picker split one canonical '<W>pt <line> #RRGGBB';
  // an edit keeps the side's line.
  function borderParts(value: string | null | undefined) {
    const b = parseBorderAttr(value ?? null);
    if (b === 'none') return { width: 'none', color: '#000000' };
    return b ? { width: String(b.widthPt), color: b.color } : { width: '0.5', color: '#000000' };
  }
  const lineOf = (value: string | null | undefined) => {
    const b = parseBorderAttr(value ?? null);
    return b && b !== 'none' ? b.line : 'solid';
  };
  const borderValue = (width: string, color: string, line: BorderLine = 'solid') =>
    width === 'none' ? 'none' : borderAttrValue({ widthPt: parseFloat(width), color, line });

  // A paragraph style's rules: none unless the style or a parent draws one.
  const PARA_BORDERS = [
    { key: 'borderTop', label: () => t().borders.top },
    { key: 'borderBottom', label: () => t().borders.bottom },
    { key: 'borderLeft', label: () => t().borders.left },
    { key: 'borderRight', label: () => t().borders.right },
  ] as const;
  type ParaBorder = (typeof PARA_BORDERS)[number]['key'];
  const paraBorderParts = (v: string | undefined) => (v && v !== 'none' ? borderParts(v) : { width: 'none', color: '#000000' });
  // 'none' only overrules a parent's rule; without one the style just has none.
  function paraBorder(key: ParaBorder, width: string, color: string) {
    const parentHas = !!style.parent && !!resolveStyle(sheet, style.parent, family).para[key];
    const line = lineOf(resolved.para[key]);
    edit({ para: { [key]: width === 'none' ? (parentHas ? 'none' : undefined) : borderValue(width, color, line) } });
  }

  function depthOf(s: Style): number {
    let depth = 0;
    let cur = s.parent;
    const seen = new Set<string>();
    while (cur && styles[cur] && !seen.has(cur)) { seen.add(cur); depth++; cur = styles[cur].parent; }
    return depth;
  }

  function descendsFrom(name: string, ancestor: string): boolean {
    let cur: string | null = name;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur === ancestor) return true;
      cur = styles[cur]?.parent ?? null;
    }
    return false;
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (open && !fonts.length) fonts = detectAvailableFonts(CANDIDATE_FONTS);
  });

  $effect(() => {
    if (!open) return;
    outlineTab = openFamily === 'outline';
    if (openFamily !== 'outline') family = openFamily;
  });

  // Follow the cursor's style when the dialog opens (LibreOffice preselects it too).
  // Untracked past the `open` guard: an edit replaces the sheet and pokes the editor
  // (FORCE_PAGE_RECALC), and either would otherwise reset the selection mid-session.
  $effect(() => {
    if (!open) return;
    untrack(() => {
      if (!editor) return;
      selected = blockStyleName(editor.state.selection.$from.parent as never);
      selectedChar = activeCharacterStyle(editor.state as never) ?? Object.keys(sheet.character)[0] ?? '';
      selectedTable = activeTableStyle(editor.state as never) ?? Object.keys(sheet.table ?? {})[0] ?? '';
      selectedList = listStyleNameAt(editor.state as never) ?? Object.keys(sheet.list ?? {})[0] ?? '';
      void tick().then(() => dialogEl?.querySelector('.entry.active')?.scrollIntoView({ block: 'nearest' }));
    });
  });

  // An undefined patch value clears the style's own property, so it inherits again.
  function edit(patch: { para?: Partial<Style['para']>; text?: Partial<Style['text']> }) {
    const merge = <T extends object>(base: T, over: Partial<T>): T => {
      const out = { ...base } as T;
      for (const [key, value] of Object.entries(over)) {
        if (value === undefined) delete out[key as keyof T];
        else out[key as keyof T] = value as T[keyof T];
      }
      return out;
    };
    putStyle({ ...style, para: merge(style.para, patch.para ?? {}), text: merge(style.text, patch.text ?? {}) }, family);
  }

  // Text flow, as the paragraph dialog's breaks tab shows it: widow control is on and a
  // heading keeps with the next block unless a style says otherwise.
  type FlowKey = 'keepNext' | 'keepLines' | 'widowControl' | 'pageBreakBefore';
  const FLOW_KEYS: FlowKey[] = ['widowControl', 'keepNext', 'keepLines', 'pageBreakBefore'];
  const flowOn = (p: Style['para'], key: FlowKey): boolean =>
    p[key] ?? (key === 'widowControl' || (key === 'keepNext' && !!style.outlineLevel));
  function setFlow(key: FlowKey, on: boolean) {
    const parent = style.parent ? resolveStyle(sheet, style.parent, family).para : {};
    edit({ para: { [key]: on === flowOn(parent, key) ? undefined : on } });
  }

  // A style's language, in the slot of its script; none takes the parent's (at the root
  // the document's). Spell check and hyphenation read it for every block of the style.
  let parentLang = $derived(style.parent ? (resolveStyle(sheet, style.parent, family).text.lang ?? resolveStyle(sheet, style.parent, family).text.langAsian) : undefined);
  const languageName = (tag: string) => LANGUAGES.find((l) => tagForLanguage(l.code) === tag)?.label ?? tag;
  function setStyleLang(tag: string) {
    if (!tag) edit({ text: { lang: undefined, langAsian: undefined } });
    else if (isAsianTag(tag)) edit({ text: { langAsian: tag, lang: undefined } });
    else edit({ text: { lang: tag, langAsian: undefined } });
  }

  // A style's stops replace its parent's; the parent's set again inherits.
  function setTabs(next: TabStop[]) {
    const parent = style.parent ? resolveStyle(sheet, style.parent, family).para.tabStops : undefined;
    const value = formatTabStops(next) ?? 'none';
    edit({ para: { tabStops: value === (parent || 'none') ? undefined : value } });
  }

  // The text fields are shared by all three families; a table style edits the selected
  // region instead of the style itself (and has no parent chain, so own = resolved).
  let ownText = $derived(isTable ? regionProps.text ?? {} : style.text);
  let resolvedText = $derived(isTable ? regionProps.text ?? {} : resolved.text);
  // What clearing a text property falls back to: the parent's value, not the style's own.
  let parentText = $derived(isTable || !style.parent ? {} : resolveStyle(sheet, style.parent, family).text);
  function editText(patch: Partial<Style['text']>) {
    if (!isTable) return edit({ text: patch });
    const text = { ...(regionProps.text ?? {}), ...patch };
    for (const key of Object.keys(patch) as (keyof Style['text'])[]) {
      if (patch[key] === undefined) delete text[key];
    }
    editRegion({ text });
  }

  // A style's features replace its parent's whole (font-features.md); Reset inherits them.
  let styleFeats = $derived(new Map<string, number | undefined>(parseFeatures(resolvedText.fontFeatures)));
  function setStyleFeatures(change: Record<string, number | null> | null) {
    editText({ fontFeatures: (change && changedFeatures(resolvedText.fontFeatures, change, parentText.fontFeatures)) || undefined });
  }

  // A style may name a font that isn't installed here; keep it in the list so editing
  // another property doesn't silently drop it.
  let fontOptions = $derived(
    ownText.fontFamily && !fonts.includes(ownText.fontFamily)
      ? [ownText.fontFamily, ...fonts]
      : fonts,
  );
  let asianFontOptions = $derived.by(() => {
    const asian = fonts.filter(isAsianFont);
    const own = ownText.fontFamilyAsian;
    return own && !asian.includes(own) ? [own, ...asian] : asian;
  });

  // A field left empty clears the style's own value, so it inherits again.
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  // A length field: empty inherits, else cm from the typed value in the chosen unit.
  const len = (v: string) => (v.trim() === '' ? undefined : parseLength(v));

  // Line spacing as the paragraph dialog sets it: a factor, 'min:14pt' (at least) or
  // '14pt' (exactly); none of the style's own inherits the parent's.
  const LINE_FACTORS = ['1', '1.15', '1.5', '2'];
  let lineMultiple = $state(false);
  let ownLine = $derived(style?.para?.lineHeight ?? '');
  let lineKind = $derived(!ownLine ? '' : exactPt(ownLine) != null ? 'fixed' : atLeastPt(ownLine) != null ? 'atLeast'
    : lineMultiple || !LINE_FACTORS.includes(ownLine) ? 'multiple' : ownLine);
  let linePt = $derived(exactPt(ownLine || resolved.para.lineHeight) ?? atLeastPt(ownLine || resolved.para.lineHeight) ?? 12);
  function pickLineKind(kind: string) {
    lineMultiple = kind === 'multiple';
    const factor = Number(ownLine || resolved.para.lineHeight || 1);
    edit({ para: { lineHeight: !kind ? undefined : kind === 'fixed' ? `${linePt}pt` : kind === 'atLeast' ? atLeastValue(linePt)
      : kind === 'multiple' ? String(Number.isFinite(factor) && factor > 0 ? factor : 1) : kind } });
  }
  function setLineAmount(raw: string) {
    const v = Number(raw);
    if (!(v > 0)) return;
    edit({ para: { lineHeight: lineKind === 'fixed' ? `${v}pt` : lineKind === 'atLeast' ? atLeastValue(v) : String(Math.min(v, 10)) } });
  }
  const lineLabel = (h: string) => (h === '1' ? t().toolbarExpanded.lineSingle : h === '2' ? t().toolbarExpanded.lineDouble
    : exactPt(h) != null ? `${exactPt(h)} pt` : atLeastPt(h) != null ? `≥ ${atLeastPt(h)} pt` : `${h} ×`);

  // An empty field shows what the parent chain provides, marked as inherited so it can't
  // be mistaken for this style's own value.
  const inherited = (value: string | number | undefined) =>
    value === undefined || value === '' ? '' : `${value} (${t().styles.inherited})`;

  // The cursor's block, with the marks of its first text run.
  function blockFormatting() {
    if (!editor) return null;
    const node = editor.state.selection.$from.parent;
    const first = node.firstChild;
    return {
      node,
      current: blockStyleName(node as never),
      shown: propsFromBlock(node as never, (first?.marks ?? []) as never),
    };
  }

  // The marks of the selection's first run — the raw material for a character style.
  function runFormatting() {
    if (!editor) return null;
    const { from, to, empty } = editor.state.selection;
    const marks = empty
      ? editor.state.storedMarks ?? editor.state.selection.$head.marks()
      : (editor.state.doc.nodeAt(from) ?? editor.state.doc.nodeAt(Math.max(0, to - 1)))?.marks ?? [];
    return propsFromBlock({ attrs: {} }, marks as never).text;
  }

  // Drop the direct marks the new style now carries, then apply it — as in LibreOffice.
  function applyCharStyle(name: string, text: ReturnType<typeof runFormatting>) {
    if (!editor || !text) return;
    const chain = editor.chain().focus();
    if (text.bold) chain.unsetBold();
    if (text.italic) chain.unsetItalic();
    if (text.underline) chain.unsetUnderline();
    if (text.strike) chain.unsetStrike();
    if (text.fontFamily) chain.unsetFontFamily();
    if (text.fontFamilyAsian) chain.unsetFontFamilyAsian();
    if (text.fontSizePt != null) chain.unsetFontSize();
    if (text.color) chain.unsetColor();
    if (text.fontFeatures) chain.setMark('textStyle', { fontFeatures: null });
    chain.removeEmptyTextStyle().setCharacterStyle(name).run();
  }

  function newFromSelection() {
    if (!editor) return;
    if (isChar) {
      const text = runFormatting();
      if (!text || !Object.keys(text).length) return;
      const name = uniqueStyleName(sheet, t().styles.newName, 'character');
      putStyle({ name, parent: null, next: null, para: {}, text }, 'character');
      applyCharStyle(name, text);
      selectedChar = name;
      return;
    }
    const info = blockFormatting();
    if (!info) return;
    const name = uniqueStyleName(sheet, t().styles.newName);
    const own = styleDelta(info.shown, resolveStyle(sheet, info.current));
    putStyle({ name, parent: info.current, next: sheet.paragraph[info.current]?.next ?? null, para: own.para, text: own.text });
    // The formatting now lives in the style, so the block drops it (LibreOffice's behavior).
    editor.commands.setParagraphStyle(name);
    editor.commands.clearDirectFormatting();
    selected = name;
  }

  function updateFromSelection() {
    if (!editor || !style) return;
    if (isChar) {
      const text = runFormatting();
      if (!text) return;
      putStyle({ ...style, text: { ...style.text, ...text } }, 'character');
      applyCharStyle(style.name, text);
      return;
    }
    const info = blockFormatting();
    if (!info) return;
    const own = styleDelta(info.shown, resolveStyle(sheet, style.parent ?? DEFAULT_STYLE));
    putStyle({ ...style, para: { ...style.para, ...own.para }, text: { ...style.text, ...own.text } });
    editor.commands.setParagraphStyle(style.name);
    editor.commands.clearDirectFormatting();
  }

  // A character style with nothing selected yet: start from the built-in defaults.
  function newEmptyStyle() {
    const name = uniqueStyleName(sheet, t().styles.newName, 'character');
    putStyle({ name, parent: null, next: null, para: {}, text: {} }, 'character');
    selectedChar = name;
  }

  // Renaming happens in place in the list — via double-click or the Rename button.
  let editingName = $state<string | null>(null);

  function commitRename(from: string, next: string) {
    editingName = null;
    next = next.trim();
    if (!next || next === from || (isTable ? sheet.table[next] : isList ? sheet.list[next] : styles[next])) return;
    renameStyle(from, next, family);
    // Retag every block that referenced the old name.
    retag(from, next);
    select(next);
  }

  function focusSelect(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  // Re-point every block (or run) that referenced `from`; null drops the reference.
  function retag(from: string, to: string | null) {
    editor?.commands.command(({ tr, state, dispatch }) => {
      state.doc.descendants((node, pos) => {
        if (isChar) {
          const mark = node.marks.find((m) => m.type.name === 'charStyle' && m.attrs.name === from);
          if (!mark) return;
          tr.removeMark(pos, pos + node.nodeSize, mark);
          if (to) tr.addMark(pos, pos + node.nodeSize, mark.type.create({ name: to }));
        } else if (isTable) {
          if (node.attrs?.tableStyle === from) tr.setNodeAttribute(pos, 'tableStyle', to);
        } else if (isList) {
          if (node.attrs?.listStyleName === from) tr.setNodeAttribute(pos, 'listStyleName', to);
        } else if (node.attrs?.styleName === from && to) {
          tr.setNodeAttribute(pos, 'styleName', to);
        }
      });
      if (dispatch && tr.docChanged) dispatch(tr);
      return true;
    });
  }

  function remove() {
    const gone = isTable ? tStyle.name : isList ? lStyle.name : style.name;
    if (isTable) {
      deleteTableStyle(gone);
      // The link goes, the painted cells stay — as when a LibreOffice AutoFormat is gone.
      retag(gone, null);
      selectedTable = Object.keys(sheet.table)[0] ?? '';
      return;
    }
    if (isList) {
      deleteListStyle(gone);
      // The reference goes; the lists fall back to the default cycle.
      retag(gone, null);
      selectedList = Object.keys(sheet.list)[0] ?? '';
      return;
    }
    if (isChar) {
      deleteCharacterStyle(gone);
      retag(gone, null);
      selectedChar = Object.keys(sheet.character)[0] ?? '';
      return;
    }
    const fallback = style.parent ?? DEFAULT_STYLE;
    deleteStyle(gone);
    retag(gone, fallback);
    selected = fallback;
  }
</script>

<dialog
  class="styles"
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => { if (e.target === dialogEl) open = false; }}
  aria-label={t().styles.title}
>
  <div class="card">
    <header>
      <h2>{t().styles.title}</h2>
      <button class="close" onclick={() => (open = false)} aria-label={t().common.close}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      </button>
    </header>

    <div class="body">
      <div class="pane">
        <div class="family">
          <button class:active={!outlineTab && family === 'paragraph'} onclick={() => { outlineTab = false; family = 'paragraph'; }}>{t().styles.tabs.paragraph}</button>
          <button class:active={!outlineTab && isChar} onclick={() => { outlineTab = false; family = 'character'; }}>{t().styles.tabs.character}</button>
          <button class:active={!outlineTab && isTable} onclick={() => { outlineTab = false; family = 'table'; }}>{t().styles.tabs.table}</button>
          <button class:active={!outlineTab && isList} onclick={() => { outlineTab = false; family = 'list'; }}>{t().styles.tabs.list}</button>
          <button class:active={outlineTab} onclick={() => (outlineTab = true)}>{t().styles.tabs.outline}</button>
        </div>
      <ul class="list">
        {#if outlineTab}
          {#each Array(MAX_OUTLINE_LEVELS) as _, i}
            <li>
              <button class="entry" class:active={outlineIdx === i} onclick={() => (outlineIdx = i)}>
                <span class="name">{t().styles.level} {i + 1}</span>
                <span class="badge">{outlineLabelAt(i + 1)}</span>
              </button>
            </li>
          {/each}
        {:else}
        {#if isList}
          {#each listList as s (s.name)}
            <li>
              {#if editingName === s.name}
                <input
                  class="entry rename"
                  style="padding-inline-start: {indentRem(0)}rem"
                  value={s.name}
                  use:focusSelect
                  onblur={(e) => editingName === s.name && commitRename(s.name, e.currentTarget.value)}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    else if (e.key === 'Escape') { e.preventDefault(); editingName = null; }
                  }}
                />
              {:else}
                <button
                  class="entry"
                  class:active={current === s.name}
                  style="padding-inline-start: {indentRem(0)}rem"
                  title={styleLabel(s.name)}
                  onclick={() => select(s.name)}
                  ondblclick={() => { if (!s.builtin) editingName = s.name; }}
                >
                  <span class="name">{styleLabel(s.name)}</span>
                  {#if !s.builtin}<span class="badge">{t().styles.custom}</span>{/if}
                </button>
              {/if}
            </li>
          {/each}
        {/if}
        {#if isTable}
          {#each tableList as s (s.name)}
            <li>
              {#if editingName === s.name}
                <input
                  class="entry rename"
                  style="padding-inline-start: {indentRem(0)}rem"
                  value={s.name}
                  use:focusSelect
                  onblur={(e) => editingName === s.name && commitRename(s.name, e.currentTarget.value)}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    else if (e.key === 'Escape') { e.preventDefault(); editingName = null; }
                  }}
                />
              {:else}
                <button
                  class="entry"
                  class:active={current === s.name}
                  style="padding-inline-start: {indentRem(0)}rem"
                  title={styleLabel(s.name)}
                  onclick={() => select(s.name)}
                  ondblclick={() => { if (!s.builtin) editingName = s.name; }}
                >
                  <span class="name">{styleLabel(s.name)}</span>
                  {#if !s.builtin}<span class="badge">{t().styles.custom}</span>{/if}
                </button>
              {/if}
            </li>
          {/each}
        {/if}
        {#each rows as { style: s, depth } (s.name)}
          <li>
            {#if editingName === s.name}
              <input
                class="entry rename"
                style="padding-inline-start: {indentRem(depth)}rem"
                value={s.name}
                use:focusSelect
                onblur={(e) => editingName === s.name && commitRename(s.name, e.currentTarget.value)}
                onkeydown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  // Escape would otherwise close the whole dialog.
                  else if (e.key === 'Escape') { e.preventDefault(); editingName = null; }
                }}
              />
            {:else}
              <button
                class="entry"
                class:active={current === s.name}
                style="padding-inline-start: {indentRem(depth)}rem"
                title={styleLabel(s.name)}
                onclick={() => select(s.name)}
                ondblclick={() => { if (!s.builtin) editingName = s.name; }}
              >
                <span class="name">{styleLabel(s.name)}</span>
                {#if isAbstractStyle(s.name)}<span class="badge">{t().styles.abstract}</span>
                {:else if !s.builtin}<span class="badge">{t().styles.custom}</span>{/if}
              </button>
            {/if}
          </li>
        {/each}
        {/if}
      </ul>
      </div>

      <div class="fields">
        {#if outlineTab}
          <!-- Each level's label as the headings show it, from the definition's start values. -->
          <div class="preview list-preview" dir="ltr">
            {#each Array(MAX_OUTLINE_LEVELS) as _, i}
              {#if outlineLabelAt(i + 1)}
                <div class="lp-line" style="margin-left: {i * 0.6}rem">
                  <span class="lp-marker">{outlineLabelAt(i + 1)}</span>
                  <i class="lp-text"></i>
                </div>
              {/if}
            {/each}
          </div>

          <div class="row">
            <label>{t().styles.outline.number}
              <select value={oLevel.format} onchange={(e) => editOutline({ format: e.currentTarget.value as OutlineLevel['format'], ...(oLevel.displayLevels ? {} : { displayLevels: 1, prefix: '', suffix: '' }) })}>
                <option value="none">{t().styles.outline.none}</option>
                {#each outlineFormats as [format, label]}
                  <option value={format}>{label}</option>
                {/each}
              </select>
            </label>
            <label>{t().styles.startAt}
              <input type="number" min="0" max="9999" step="1" value={oLevel.start}
                disabled={oLevel.format === 'none'}
                onchange={(e) => editOutline({ start: Math.max(0, num(e.currentTarget.value) ?? 1) })} />
            </label>
          </div>

          <div class="row">
            <label>{t().styles.outline.before}
              <input type="text" value={oLevel.prefix} disabled={!showsLabel(oLevel)}
                onchange={(e) => editOutline({ prefix: e.currentTarget.value })} />
            </label>
            <label>{t().styles.outline.after}
              <input type="text" value={oLevel.suffix} disabled={!showsLabel(oLevel)}
                onchange={(e) => editOutline({ suffix: e.currentTarget.value })} />
            </label>
          </div>

          <div class="row">
            <label>{t().styles.outline.sublevels}
              <input type="number" min="1" max={outlineIdx + 1} step="1" value={oLevel.displayLevels}
                disabled={oLevel.format === 'none'}
                onchange={(e) => editOutline({ numChain: undefined, displayLevels: Math.min(outlineIdx + 1, Math.max(1, num(e.currentTarget.value) ?? 1)) })} />
            </label>
            <label>{withUnit(t().styles.outline.indent)}
              <input type="number" {...lengthAttrs(oLevel.indentCm, 0, 10)}
                placeholder="0" disabled={!showsLabel(oLevel)}
                onchange={(e) => outlineIndent(len(e.currentTarget.value))} />
            </label>
          </div>
        {:else if isList}
          <!-- One sample line per defined level; the box scrolls past six of them. -->
          <div class="preview list-preview" dir="ltr">
            {#each lStyle.levels as _, d}
              <div class="lp-line" style="margin-left: {Math.max(0, listStyleMarginCm(lStyle, d + 1)) * 0.28}rem">
                <span class="lp-marker" class:right={lStyle.levels[d]?.markerAlign === 'right'}>{levelMarker(lStyle, d + 1)}</span>
                <i class="lp-text"></i>
              </div>
            {/each}
          </div>

          <label class="check"><input type="checkbox" checked={!!lStyle.multilevel}
            onchange={(e) => setMultilevel(e.currentTarget.checked)} />{t().styles.multilevelAll}</label>

          <div class="row">
            <label>{t().styles.level}
              <select value={String(levelIdx)} onchange={(e) => (level = Number(e.currentTarget.value))}>
                {#each lStyle.levels as lv, i}
                  <option value={String(i)}>{i + 1} — {levelMarker(lStyle, i + 1)}</option>
                {/each}
              </select>
            </label>
            <label>{t().styles.levelKind.bullet} / {t().styles.levelKind.number}
              <select
                value={lLevel.kind}
                onchange={(e) => editLevel(e.currentTarget.value === 'bullet'
                  ? { kind: 'bullet', numType: undefined, startAt: undefined }
                  : { kind: 'number', bulletChar: undefined })}
              >
                <option value="bullet">{t().styles.levelKind.bullet}</option>
                <option value="number">{t().styles.levelKind.number}</option>
              </select>
            </label>
          </div>

          {#if lLevel.kind === 'bullet'}
            <div class="field">
              <span class="field-label">{t().styles.bulletChar}</span>
              <div class="lp-bullets">
                {#each BULLET_TYPES as b}
                  <button
                    class="lp-tile"
                    class:active={(lLevel.bulletChar ?? '•') === b.char}
                    onclick={() => editLevel({ bulletChar: b.char })}
                    title={b.label}
                  >{b.char}</button>
                {/each}
                {#if lLevel.bulletChar && !BULLET_TYPES.some((b) => b.char === lLevel.bulletChar)}
                  <button class="lp-tile active">{lLevel.bulletChar}</button>
                {/if}
                <button class="lp-tile" title={t().toolbar.moreBullets} aria-expanded={moreBullets} onclick={() => (moreBullets = !moreBullets)}>…</button>
              </div>
              {#if moreBullets}<CharGrid onPick={(c) => { moreBullets = false; editLevel({ bulletChar: c }); }} />{/if}
            </div>
          {:else}
            <div class="row">
              <label title={lStyle.multilevel ? t().styles.numberingFromMultilevel : undefined}>{t().styles.numbering}
                <select
                  value={lLevel.numType ?? 'decimal'}
                  disabled={!!lStyle.multilevel}
                  onchange={(e) => editLevel({ ...levelType(lLevel, e.currentTarget.value as NonNullable<ListLevelStyle['numType']>), ...(lLevel.numType === NO_NUMBER ? { numPrefix: undefined, numSuffix: undefined } : {}) })}
                >
                  {#if lLevel.numType === NO_NUMBER}<option value={NO_NUMBER}>{t().styles.outline.none}</option>{/if}
                  {#each orderedTypesFor(scripts, lLevel.numType, true).filter((o) => !o.multilevel) as o}
                    <option value={o.key}>{sampleDir(o) === 'ltr' ? `${ltrIsland(o.preview)} — ${ltrIsland(o.label)}` : `${o.preview} — ${o.label}`}</option>
                  {/each}
                </select>
              </label>
              <label>{t().styles.startAt}
                <input type="number" min="1" max="9999" step="1" value={lLevel.startAt ?? ''}
                  placeholder="1"
                  onchange={(e) => editLevel({ startAt: num(e.currentTarget.value) })} />
              </label>
            </div>
            <label class="field" title={t().contextMenu.numberFormatLabel}>{t().styles.numberFormat}
              <input dir="ltr" value={levelFormat(lLevel)} placeholder="#"
                onchange={(e) => setLevelFormat(lLevel, e.currentTarget.value)} />
            </label>
          {/if}

          <div class="row">
            <label>{withUnit(t().styles.indentStep)}
              <input type="number" {...lengthAttrs(lLevel.indentCm, -1.27, 10)}
                placeholder="0"
                onchange={(e) => editLevel({ indentCm: len(e.currentTarget.value) })} />
            </label>
            <label class="check"><input type="checkbox" checked={lLevel.markerAlign === 'right'}
              onchange={(e) => editLevel({ markerAlign: e.currentTarget.checked ? 'right' : undefined })} />{t().styles.markerRight}</label>
          </div>

          <div class="row">
            <button
              disabled={lStyle.levels.length >= MAX_LIST_LEVELS}
              onclick={() => { editList({ levels: [...lStyle.levels, { ...lLevel }] }); level = lStyle.levels.length; }}
            >{t().styles.addLevel}</button>
            <button
              disabled={lStyle.levels.length <= 1}
              onclick={() => { editList({ levels: lStyle.levels.slice(0, -1) }); level = Math.min(level, lStyle.levels.length - 2); }}
            >{t().styles.removeLevel}</button>
          </div>
        {:else}
        {#if isTable}
          <!-- The same grid the toolbar gallery shows, from the same resolver. -->
          <div class="preview table-preview" dir="ltr">
            <table aria-hidden="true">
              <tbody>
                {#each Array(PREVIEW_ROWS) as _, r}
                  <tr>
                    {#each Array(PREVIEW_COLS) as _, c}
                      <td style={previewCellCss(tStyle, r, c, PREVIEW_ROWS, PREVIEW_COLS, ALL_AREAS)}>
                        <i class="tp-text" style={previewTextCss(tStyle, r, c, PREVIEW_ROWS, PREVIEW_COLS, ALL_AREAS)}></i>
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          <label>{t().styles.region}
            <select value={region} onchange={(e) => (region = e.currentTarget.value as TableRegion | 'wholeTable')}>
              <option value="wholeTable">{t().styles.regions.wholeTable}</option>
              {#each TABLE_REGIONS as name}<option value={name}>{t().styles.regions[name]}</option>{/each}
            </select>
          </label>

          <div class="row">
            <div class="field">
              <span class="field-label">{t().styles.fill}</span>
              {#key current + region}
                <ColorPicker
                  editor={null}
                  currentColor={regionProps.fill ?? null}
                  defaultColor={regionProps.fill ?? '#F2F2F2'}
                  title={t().styles.fill}
                  chevronTitle={t().styles.fill}
                  clearLabel={t().table.noFill}
                  onApply={(c) => editRegion({ fill: c })}
                  onClear={() => editRegion({ fill: undefined })}
                >
                  {#snippet icon()}
                    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                      <path d="M7.5 2.5l6 6-5 5a1.4 1.4 0 0 1-2 0l-4-4a1.4 1.4 0 0 1 0-2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
                    </svg>
                  {/snippet}
                </ColorPicker>
              {/key}
            </div>
          </div>
        {:else}
        <!-- Fallbacks are the page's own defaults, not `inherit`: an inline `inherit`
             would beat the .preview rule and pull in the dialog's UI text color. -->
        <div class="preview" dir="ltr" style="
          font-family: {resolved.text.fontFamily ?? 'var(--font-serif)'};
          font-size: {Math.min(24, resolved.text.fontSizePt ?? 12)}pt;
          font-weight: {resolved.text.bold ? 700 : 400};
          font-style: {resolved.text.italic ? 'italic' : 'normal'};
          color: {resolved.text.color ?? 'var(--color-page-text)'};
          text-decoration: {[resolved.text.underline && 'underline', resolved.text.strike && 'line-through'].filter(Boolean).join(' ') || 'none'};
          text-align: {resolved.para.textAlign ?? 'left'};
        ">{styleLabel(style.name)}</div>

        <label>{t().styles.parent}
          <select value={style.parent ?? ''} onchange={(e) => putStyle({ ...style, parent: e.currentTarget.value || null }, family)}>
            <option value="">—</option>
            {#each parentOptions as name}<option value={name}>{styleLabel(name)}</option>{/each}
          </select>
        </label>
        {#if !isChar}
          <!-- No next style means the style itself, as in both file formats. -->
          <label>{t().styles.nextStyle}
            <select value={style.next ?? style.name} onchange={(e) => putStyle({ ...style, next: e.currentTarget.value === style.name ? null : e.currentTarget.value }, family)}>
              {#each Object.keys(styles) as name}<option value={name}>{styleLabel(name)}</option>{/each}
            </select>
          </label>
        {/if}
        {/if}

        <!-- Font, size and colour share one row; the size needs only its value's width. -->
        <div class="row">
          <label class="font-field">{t().styles.font}
            <select
              value={ownText.fontFamily ?? ''}
              onchange={(e) => editText({ fontFamily: e.currentTarget.value || undefined })}
            >
              <option value="">{inherited(parentText.fontFamily) || '—'}</option>
              {#each fontOptions as font}
                <option value={font} style="font-family: '{font}'">{font}</option>
              {/each}
            </select>
          </label>
          <div class="field size-field">
            <span class="field-label">{t().toolbarExpanded.fontSize}</span>
            <FontSizeField
              value={ownText.fontSizePt}
              placeholder={inherited(resolvedText.fontSizePt)}
              onChange={(pt) => editText({ fontSizePt: pt })} />
          </div>
          <div class="field">
            <span class="field-label">{t().styles.color}</span>
            <!-- No editor: the picker sets a style property, not a document range. -->
            {#key current + region}
              <ColorPicker
                editor={null}
                currentColor={ownText.color ?? null}
                defaultColor={ownText.color ?? resolvedText.color ?? '#000000'}
                title={t().styles.color}
                chevronTitle={t().styles.color}
                clearLabel={inherited(parentText.color) || t().toolbarExpanded.noColor}
                onApply={(c) => editText({ color: c })}
                onClear={() => editText({ color: undefined })}
              >
                {#snippet icon()}
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <text x="8" y="14" text-anchor="middle" font-size="15" font-family="sans-serif" fill="currentColor">A</text>
                  </svg>
                {/snippet}
              </ColorPicker>
            {/key}
          </div>
        </div>

        <!-- The pair's asian half, where the document is East Asian or the style has one. -->
        {#if asianDocument || resolvedText.fontFamilyAsian}
          <label>{t().styles.fontAsian}
            <select
              value={ownText.fontFamilyAsian ?? ''}
              onchange={(e) => editText({ fontFamilyAsian: e.currentTarget.value || undefined })}
            >
              <option value="">{inherited(parentText.fontFamilyAsian) || '—'}</option>
              {#each asianFontOptions as font}
                <option value={font} style="font-family: '{font}'">{fontLabel(font)}</option>
              {/each}
            </select>
          </label>
        {/if}

        <div class="row toggles">
          <label class="check"><input type="checkbox" checked={!!resolvedText.bold}
            onchange={(e) => editText({ bold: e.currentTarget.checked })} />{t().styles.bold}</label>
          <label class="check"><input type="checkbox" checked={!!resolvedText.italic}
            onchange={(e) => editText({ italic: e.currentTarget.checked })} />{t().styles.italic}</label>
          <label class="check"><input type="checkbox" checked={!!resolvedText.underline}
            onchange={(e) => editText({ underline: e.currentTarget.checked })} />{t().styles.underline}</label>
          <label class="check"><input type="checkbox" checked={!!resolvedText.strike}
            onchange={(e) => editText({ strike: e.currentTarget.checked })} />{t().styles.strike}</label>
        </div>

        {#if !isTable}
          <fieldset class="features">
            <legend>{t().characterDialog.featuresTab}</legend>
            <FontFeaturesFields feats={styleFeats} family={resolvedText.fontFamily ?? 'Liberation Serif'} active={open}
              sample={'fi fl ff ffi Th st — 0123456789 1/2'} onchange={setStyleFeatures} />
          </fieldset>
        {/if}

        {#snippet borderField(label: string, id: string, parts: { width: string; color: string }, apply: (width: string, color: string) => void, clear: () => void)}
          <div class="field">
            <span class="field-label">{label}</span>
            <div class="border-row">
              <BorderWidthBox value={parts.width} onChange={(w) => apply(w, parts.color)} />
              {#key current + id}
                <ColorPicker
                  editor={null}
                  currentColor={parts.color}
                  defaultColor={parts.color}
                  title={t().borders.lineColor}
                  chevronTitle={t().borders.lineColor}
                  clearLabel={t().toolbarExpanded.noColor}
                  onApply={(c) => apply(parts.width === 'none' ? '0.5' : parts.width, c)}
                  onClear={clear}
                >
                  {#snippet icon()}
                    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                      <rect x="2" y="2" width="14" height="14" stroke="currentColor" stroke-width="1.3"/>
                    </svg>
                  {/snippet}
                </ColorPicker>
              {/key}
            </div>
          </div>
        {/snippet}

        {#if isTable}
        <div class="row">
          {#each BORDER_FIELDS as { key, label }}
            {@render borderField(label(), key, borderParts(borderOf(key)),
              (w, c) => editTable({ [key]: borderValue(w, c, lineOf(borderOf(key))) }), () => editTable({ [key]: null }))}
          {/each}
        </div>
        {/if}

        {#if !isChar && !isTable}
        <div class="field">
          <span class="field-label">{t().styles.alignment}</span>
          <div class="align-row">
            {#each ALIGNMENTS as a}
              <button
                class="align-btn"
                class:active={style.para.textAlign === a}
                class:inherit={!style.para.textAlign && (resolved.para.textAlign ?? 'left') === a}
                title={t().align.alignTo(t().align[a])}
                aria-pressed={style.para.textAlign === a}
                onclick={() => edit({ para: { textAlign: style.para.textAlign === a ? undefined : a } })}
              >
                <AlignIcon value={a} />
              </button>
            {/each}
          </div>
        </div>

        <div class="row">
          <label>{t().styles.spaceBefore}
            <input type="number" min="0" max="200" step="1" value={style.para.spaceBefore ?? ''}
              placeholder={inherited(resolved.para.spaceBefore ?? 0)}
              onchange={(e) => edit({ para: { spaceBefore: num(e.currentTarget.value) } })} />
          </label>
          <label>{t().styles.spaceAfter}
            <input type="number" min="0" max="200" step="1" value={style.para.spaceAfter ?? ''}
              placeholder={inherited(resolved.para.spaceAfter ?? 0)}
              onchange={(e) => edit({ para: { spaceAfter: num(e.currentTarget.value) } })} />
          </label>
          <label>{withUnit(t().styles.indent)}
            <input type="number" {...lengthAttrs(style.para.indent, 0, 20)}
              placeholder={inherited(formatLength(resolved.para.indent ?? 0))}
              onchange={(e) => edit({ para: { indent: len(e.currentTarget.value) } })} />
          </label>
        </div>

        <label class="check"><input type="checkbox" checked={resolved.para.contextualSpacing === true}
          onchange={(e) => { const on = e.currentTarget.checked; const parent = style.parent ? resolveStyle(sheet, style.parent, family).para.contextualSpacing === true : false; edit({ para: { contextualSpacing: on === parent ? undefined : on } }); }} />
          {t().paragraphDialog.contextualSpacing}</label>

        <fieldset class="flow">
          <legend>{t().paragraphDialog.breaksTab}</legend>
          {#each FLOW_KEYS as key}
            <label class="check"><input type="checkbox" checked={flowOn(resolved.para, key)}
              onchange={(e) => setFlow(key, e.currentTarget.checked)} />
              {t().paragraphDialog[key]}</label>
          {/each}
        </fieldset>

        <fieldset class="tabs">
          <legend>{t().tabsDialog.title}</legend>
          <TabStopList stops={parseTabStops(resolved.para.tabStops)} onchange={setTabs} />
        </fieldset>

        <label class="field"><span class="field-label">{t().styles.language}</span>
          <select value={style.text.lang ?? style.text.langAsian ?? ''} onchange={(e) => setStyleLang(e.currentTarget.value)}>
            <option value="">{inherited(parentLang ? languageName(parentLang) : t().styles.languageOfDocument)}</option>
            {#each LANGUAGES as l}
              {@const tag = tagForLanguage(l.code)}
              {#if tag}<option value={tag}>{l.label}</option>{/if}
            {/each}
          </select>
        </label>

        <div class="row">
          <label>{withUnit(t().styles.indentFirst)}
            <input type="number" {...lengthAttrs(style.para.indentFirst, -20, 20)}
              placeholder={inherited(formatLength(resolved.para.indentFirst ?? 0))}
              onchange={(e) => edit({ para: { indentFirst: len(e.currentTarget.value) } })} />
          </label>
          <label>{withUnit(`${t().ruler.rightIndent} (${t().ruler.units.cm})`)}
            <input type="number" {...lengthAttrs(style.para.indentRight, -20, 20)}
              placeholder={inherited(formatLength(resolved.para.indentRight ?? 0))}
              onchange={(e) => edit({ para: { indentRight: len(e.currentTarget.value) } })} />
          </label>
          <label>{t().toolbarExpanded.lineSpacing}
            <select value={lineKind} onchange={(e) => pickLineKind(e.currentTarget.value)}>
              <option value="">{inherited(resolved.para.lineHeight ? lineLabel(resolved.para.lineHeight) : t().toolbarExpanded.lineSingle)}</option>
              {#each LINE_FACTORS as h}<option value={h}>{lineLabel(h)}</option>{/each}
              <option value="multiple">{t().toolbarExpanded.lineMultiple}</option>
              <option value="atLeast">{t().toolbarExpanded.lineAtLeast}</option>
              <option value="fixed">{t().toolbarExpanded.lineFixed}</option>
            </select>
          </label>
          {#if lineKind === 'fixed' || lineKind === 'atLeast'}
            <label>{t().toolbarExpanded.lineAmount} (pt)
              <input type="number" min="1" max="999" step="0.5" value={linePt} onchange={(e) => setLineAmount(e.currentTarget.value)} />
            </label>
          {:else if lineKind === 'multiple'}
            <label>{t().toolbarExpanded.lineAmount} (×)
              <input type="number" min="0.25" max="10" step="0.05" value={Number(ownLine) || 1} onchange={(e) => setLineAmount(e.currentTarget.value)} />
            </label>
          {/if}
        </div>

        <div class="border-grid">
          {#each PARA_BORDERS as { key, label }}
            {@render borderField(label(), key, paraBorderParts(resolved.para[key]), (w, c) => paraBorder(key, w, c), () => paraBorder(key, 'none', '#000000'))}
          {/each}
          <label class="pad">{t().styles.borderPadding}
            <input type="number" min="0" max="31" step="0.5" value={typeof style.para.borderPadding === 'number' ? style.para.borderPadding : ''}
              placeholder={typeof resolved.para.borderPadding === 'string' ? resolved.para.borderPadding.replaceAll(' ', ' / ') : inherited(resolved.para.borderPadding ?? 0)}
              onchange={(e) => edit({ para: { borderPadding: num(e.currentTarget.value) } })} />
          </label>
        </div>
        {/if}
        {/if}
      </div>
    </div>

    <footer>
      <button onclick={() => styleFile?.click()} title={t().styles.loadFromFileHint}>{t().styles.loadFromFile}</button>
      <input bind:this={styleFile} type="file" hidden accept=".odt,.ott,.docx,.dotx,.docm,.dotm"
        onchange={(e) => { void loadStyles(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
      {#if outlineTab}
        <button onclick={() => setChapters(decimalOutline())}>{t().styles.outline.decimal}</button>
        <button onclick={() => setChapters(romanOutline())}>I, A, 1, a)</button>
        <button onclick={() => setChapters(chapterOutline(t().styles.outline.chapter))}>{t().styles.outline.chapter.before}1{t().styles.outline.chapter.after}</button>
        <span class="spacer"></span>
        <button class="danger" onclick={() => setChapters(null)} disabled={outlineIsEmpty(outline)}>{t().styles.outline.off}</button>
      {:else if isList}
        <button onclick={newListStyle}>{t().styles.newStyle}</button>
        <span class="spacer"></span>
        {#if lStyle?.builtin}
          <button onclick={() => resetStyle(lStyle.name, 'list')}>{t().styles.reset}</button>
        {:else}
          <button onclick={() => (editingName = lStyle.name)}>{t().styles.rename}</button>
          <button class="danger" onclick={remove}>{t().common.remove}</button>
        {/if}
      {:else if isTable}
        <button onclick={newTableStyle}>{t().styles.newStyle}</button>
        <span class="spacer"></span>
        {#if tStyle?.builtin}
          <button onclick={() => resetStyle(tStyle.name, 'table')}>{t().styles.reset}</button>
        {:else}
          <button onclick={() => (editingName = tStyle.name)}>{t().styles.rename}</button>
          <button class="danger" onclick={remove}>{t().common.remove}</button>
        {/if}
      {:else}
        {#if isChar}<button onclick={newEmptyStyle}>{t().styles.newStyle}</button>{/if}
        <button onclick={newFromSelection}>{t().styles.newFromSelection}</button>
        <button onclick={updateFromSelection}>{t().styles.updateFromSelection}</button>
        <span class="spacer"></span>
        {#if style.builtin}
          <button onclick={() => resetStyle(style.name, family)}>{t().styles.reset}</button>
        {:else}
          <button onclick={() => (editingName = style.name)}>{t().styles.rename}</button>
          <button class="danger" onclick={remove} disabled={style.name === HEADING_PARENT} title={style.name === HEADING_PARENT ? t().styles.headingParentStays : undefined}>{t().common.remove}</button>
        {/if}
      {/if}
    </footer>
  </div>
</dialog>

<style>
  /* .preview.list-preview outranks .preview's overflow: hidden below. */
  .preview.list-preview {
    display: flex; flex-direction: column; gap: 0.45rem;
    max-height: 8.75rem; overflow-y: auto;
  }
  .lp-line { display: flex; align-items: center; gap: 0.5rem; }
  .lp-marker { min-width: 1.6rem; font-size: 0.85rem; }
  .lp-marker.right { text-align: right; }
  .lp-text { display: block; flex: 1; height: 2px; background: currentColor; opacity: 0.35; }
  .lp-bullets { display: flex; gap: 0.25rem; flex-wrap: wrap; }
  .lp-tile {
    width: 1.9rem; height: 1.9rem; border: 1px solid var(--color-border);
    border-radius: 4px; background: none; color: inherit; cursor: pointer;
  }
  .lp-tile.active { outline: 2px solid var(--color-primary); }

  .table-preview { display: flex; align-items: center; justify-content: center; }
  .table-preview table {
    width: 12rem;
    table-layout: fixed;
    border-collapse: collapse;
    background: var(--color-page-bg);
    color: var(--color-page-text);
  }
  .table-preview td { height: 1rem; padding: 0 3px; }
  .tp-text { display: block; width: 100%; }

  .border-row { display: flex; align-items: center; gap: 0.3rem; }
  /* One grid, so the two columns' fields share their rows. */
  .border-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem 0.6rem; }
  .border-grid .pad input::-webkit-inner-spin-button { opacity: 1; }

  .card {
    width: min(46rem, calc(92vw / var(--zoomed, 1)));
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--color-border);
  }
  header h2 { margin: 0; font-size: 0.95rem; }
  .close {
    border: none;
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    padding: 0.25rem;
    border-radius: var(--radius);
  }
  .close:hover { background: var(--color-btn-hover); }

  .body { display: flex; gap: 0; max-height: min(30rem, 70vh); }

  .pane {
    display: flex;
    flex-direction: column;
    width: 14rem;
    border-inline-end: 1px solid var(--color-border);
  }
  /* Five tabs in two full rows: three over two, as one row would break the words. */
  .family {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    padding: 0.4rem 0.4rem 0;
    gap: 2px;
  }
  .family button {
    grid-column: span 2;
    /* Without this a grid item can't shrink below its longest word — a German
       compound has no break opportunity and pushed the strip out of the pane. */
    min-width: 0;
    overflow-wrap: break-word;
    hyphens: auto;
    padding: 0.3rem 0.2rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text-muted);
    font: inherit;
    font-size: 0.72rem;
    cursor: pointer;
  }
  .family button:nth-child(n + 4) { grid-column: span 3; }
  .family button.active {
    background: var(--color-btn-hover);
    color: var(--color-text);
  }

  .list {
    width: 100%;
    margin: 0;
    padding: 0.4rem 0;
    list-style: none;
    overflow-y: auto;
  }
  .entry {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    padding: 0.35rem 0.6rem;
    border: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: 0.85rem;
    text-align: start;
    cursor: pointer;
  }
  .entry:hover { background: var(--color-btn-hover); }
  .rename { padding-inline-end: 0.6rem; outline: 1px solid var(--color-primary); outline-offset: -1px; }
  .entry.active { background: var(--color-primary); color: white; }
  /* A long name is clipped instead of overflowing the pane (the title shows it in full). */
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* The note wraps before the style's name shrinks: a long one (ru) cut the name short.
     Its shrink weight takes all the room off it until it is one word wide. */
  .badge {
    flex: 0 1000 auto;
    text-align: end;
    font-size: 0.6rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    opacity: 0.6;
  }

  .fields {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.8rem 1rem;
    overflow-y: auto;
  }
  .preview {
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-page-bg, #fff);
    color: var(--color-page-text);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    /* overflow: hidden lets a flex item shrink to nothing when .fields scrolls. */
    flex-shrink: 0;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }
  .row { display: flex; gap: 0.6rem; }
  /* A fieldset is at least as wide as its content's minimum: a tab stop's two lists made the
     column scroll sideways in most languages. */
  fieldset { min-width: 0; }
  .flow { display: grid; grid-template-columns: 1fr 1fr; gap: 0.2rem 0.6rem; border: none; padding: 0; margin: 0; }
  .tabs { display: flex; flex-direction: column; gap: 6px; border: none; padding: 0; margin: 0; }
  .tabs legend { padding: 0; font-size: 0.85em; opacity: 0.8; }
  .flow legend { padding: 0; font-size: 0.85em; opacity: 0.8; }
  .features { border: none; padding: 0; margin: 0; font-size: 0.75rem; color: var(--color-text); }
  .features legend { padding: 0 0 0.3rem; font-size: 0.85em; opacity: 0.8; }
  .field { display: flex; flex-direction: column; gap: 0.2rem; }
  .field-label { font-size: 0.75rem; color: var(--color-text-muted); }
  .align-row { display: flex; gap: 2px; }
  .align-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--toolbar-btn-size);
    height: var(--toolbar-btn-size);
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
  }
  .align-btn:hover { background: var(--color-btn-hover); }
  .align-btn.active { background: var(--color-primary); color: white; }
  /* What the parent chain provides while this style sets none of its own. */
  .align-btn.inherit { border-color: var(--color-border); color: var(--color-text-muted); }
  /* A select is as wide as its longest option (ru's "(inherited)" line spacing) unless let shrink. */
  .row > label { flex: 1; min-width: 0; }
  @media (max-width: 600px) { .row { flex-wrap: wrap; } .row > .font-field { flex-basis: 100%; } }
  .font-field { min-width: 0; }
  .font-field select { width: 100%; }
  .size-field { flex: none; width: 8rem; }
  .toggles { flex-wrap: wrap; align-items: center; gap: 0.3rem 1rem; }
  .check {
    flex-direction: row;
    align-items: center;
    gap: 0.35rem;
    color: var(--color-text);
    font-size: 0.8rem;
  }
  input, select {
    font: inherit;
    font-size: 0.85rem;
    padding: 0.25rem 0.35rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
  }
  /* These carry their own colours, so the browser's grey never shows. */
  label:has(> input:disabled, > select:disabled) { opacity: 0.5; }
  /* A number holds a few digits and "(inherited)", not the width its column offers. */
  input[type='number'] { width: 9rem; max-width: 100%; box-sizing: border-box; }

  footer {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.6rem 1rem;
    border-top: 1px solid var(--color-border);
  }
  .spacer { flex: 1; }
  footer button {
    font: inherit;
    font-size: 0.8rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
  }
  footer button:hover:not(:disabled) { border-color: var(--color-primary); }
  footer button:disabled { opacity: 0.4; cursor: not-allowed; }
  .danger:hover:not(:disabled) { border-color: var(--color-danger); color: var(--color-danger); }
</style>
