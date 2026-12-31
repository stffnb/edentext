<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { NodeSelection } from '@tiptap/pm/state';
  import { HeldNode, holdSelection } from '../editor/held';
  import LinkDialog from './LinkDialog.svelte';
  import BookmarkDialog from './BookmarkDialog.svelte';
  import CrossRefDialog from './CrossRefDialog.svelte';
  import FormulaDialog from './FormulaDialog.svelte';
  import TabsDialog from './TabsDialog.svelte';
  import CaptionDialog from './CaptionDialog.svelte';
  import FormControlDialog from './FormControlDialog.svelte';
  import CharacterDialog from './CharacterDialog.svelte';
  import ParagraphDialog from './ParagraphDialog.svelte';
  import { OPEN_PARAGRAPH_DIALOG_EVENT } from '../editor/extensions/paragraphStyle';
  import TablePropertiesDialog from './TablePropertiesDialog.svelte';
  import TableConvertDialog from './TableConvertDialog.svelte';
  import ChartDialog from './ChartDialog.svelte';
  import { OPEN_CHART_DIALOG_EVENT } from '../editor/chart';
  import DateFieldDialog from './DateFieldDialog.svelte';
  import BibliographyDialog from './BibliographyDialog.svelte';
  import IndexDialog from './IndexDialog.svelte';
  import IndexEntryDialog from './IndexEntryDialog.svelte';
  import { OPEN_INDEX_ENTRY_EVENT } from '../editor/extensions/indexEntry';
  import { EDIT_FIELD_EVENT, type EditFieldDetail } from '../editor/extensions/fieldEdit';
  import { OPEN_LINK_DIALOG_EVENT } from '../editor/extensions/link';
  import { OPEN_BOOKMARK_DIALOG_EVENT, bookmarkNames, bookmarkPlace, findBookmark } from '../editor/extensions/bookmark';
  import { OPEN_CROSS_REF_DIALOG_EVENT, freshRefName, refRange, refTargets, type RefTarget } from '../editor/extensions/crossReference';
  import { getMarkRange } from '@tiptap/core';
  import { styleSheet } from '../styles/sheet.svelte';
  import { noteSettings } from '../storage/notes.svelte';
  import { EDIT_FORMULA_EVENT } from '../editor/extensions/formula';
  import type { FormulaFonts } from '../math/formulaFonts';
  import { OPEN_TABS_DIALOG_EVENT } from '../editor/extensions/tabStops';
  import { OPEN_CAPTION_DIALOG_EVENT } from '../editor/extensions/caption';
  import { OPEN_FORM_CONTROL_DIALOG_EVENT } from '../editor/extensions/contentControl';
  import { OPEN_CHARACTER_DIALOG_EVENT } from '../editor/extensions/textEffects';
  import { OPEN_TABLE_PROPERTIES_EVENT, type TablePropertiesTab } from '../editor/extensions/tableProperties';
  import { OPEN_TABLE_CONVERT_EVENT } from '../editor/extensions/tableConvert';
  import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';

  // The dialogs the toolbar buttons, Ctrl+K, Ctrl+D, the context menu and a double-click on a
  // formula or a ruler's tab stop all open by event. Mounted once in App.svelte, outside the chrome: a
  // dialog inside a chrome part that is not mounted would hear nothing.
  let { editor, tick, tabIntervalCm = $bindable(DEFAULT_TAB_INTERVAL_CM) }: {
    editor: Editor | null;
    tick: number;
    tabIntervalCm?: number;
  } = $props();

  let linkOpen = $state(false);
  let linkUrl = $state('');
  let linkText = $state('');
  let linkKept: (() => boolean) | null = null;
  let placeKept: (() => boolean) | null = null;
  let linkPlaces = $state<RefTarget[]>([]);
  let bookmarkOpen = $state(false);
  let crossRefOpen = $state(false);
  let formulaOpen = $state(false);
  let formulaLatex = $state('');
  let formulaDisplay = $state(false);
  let formulaStyle = $state<boolean | null>(null);
  let formulaSpacing = $state<'lo' | null>(null);
  let formulaObject = $state<FormulaFonts | null>(null);
  let tabsOpen = $state(false);
  let captionOpen = $state(false);
  let controlOpen = $state(false);
  let charOpen = $state(false);
  let paraOpen = $state(false);
  let paraPane = $state<'indents' | 'breaks' | 'dropCaps'>('indents');
  let tablePropsOpen = $state(false);
  let tablePropsTab = $state<TablePropertiesTab>('table');
  let convertMode = $state<'toTable' | 'toText' | null>(null);
  // What the open dialog edits, null for a new one; the cross-reference window is modeless,
  // so it has its own.
  let held = $state.raw<HeldNode | null>(null);
  let heldRef = $state.raw<HeldNode | null>(null);
  let dateOpen = $state(false);
  let citationOpen = $state(false);
  let indexOpen = $state(false);
  let entryOpen = $state(false);
  let chartOpen = $state(false);

  // A bare caret takes the bookmark on the word there (`bookmarkPlace`); an empty paragraph cannot hold one.
  let canBookmark = $derived(tick >= 0 && !!editor && (!editor.state.selection.empty || !!bookmarkPlace(editor.state)));
  let isLink = $derived(tick >= 0 && !!editor?.isActive('link'));
  // Read for the open dialog only: the names take a walk over the whole document.
  let bmNames = $derived(bookmarkOpen && tick >= 0 && editor ? bookmarkNames(editor.state.doc) : []);

  function hold(pos: number | null | undefined) {
    held?.release();
    held = editor && pos != null ? new HeldNode(editor, pos) : null;
  }
  $effect(() => {
    if (!(formulaOpen || controlOpen || dateOpen || indexOpen || entryOpen || chartOpen || citationOpen)) untrack(() => hold(null));
  });

  function openLink() {
    if (!editor) return;
    linkUrl = (editor.getAttributes('link').href as string) ?? '';
    const { state } = editor;
    const { from, to } = state.selection;
    const range = getMarkRange(state.selection.$from, state.schema.marks.link) ?? { from, to };
    linkText = state.doc.textBetween(range.from, range.to, ' ', ' ');
    linkPlaces = ['heading', 'bookmark'].flatMap((k) => refTargets(state.doc, k as 'heading' | 'bookmark', styleSheet(), noteSettings()));
    linkKept = holdSelection(editor, 'text');
    linkOpen = true;
  }
  // Both windows are modeless: a click in the text gives them another place.
  $effect(() => {
    const ed = linkOpen || bookmarkOpen ? editor : null;
    const again = () => { linkKept = placeKept = ed && holdSelection(ed, 'text'); };
    ed?.on('focus', again);
    return () => { ed?.off('focus', again); };
  });

  // A bare host or e-mail gets a scheme, as in Word and LibreOffice.
  function normalizeUrl(raw: string): string {
    const s = raw.trim();
    if (!s) return '';
    if (/^(https?:|mailto:|tel:|ftp:|#|\/)/i.test(s)) return s;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return `mailto:${s}`;
    return `https://${s}`;
  }

  // The address, or a heading or bookmark of the document (a heading gets a bookmark to
  // be linked by, as in both formats); a text given replaces the link's text.
  function applyLink(raw: string, text: string, place: RefTarget | null) {
    if (!linkKept?.()) return;
    linkOpen = false;
    if (!editor) return;
    let name = place?.name ?? '';
    // An address left as it is stays one: a file's own can be relative, and its mark says more.
    const kept = !place && raw.trim() && raw === linkUrl ? editor.getAttributes('link') : null;
    const href = place ? '' : (kept?.href as string) ?? normalizeUrl(raw);
    if (!place && !href) return;
    editor.chain().focus().extendMarkRange('link').command(({ tr, state }) => {
      if (place && !name) {
        name = freshRefName(state.doc);
        const r = refRange(state.doc, place, 'text');
        tr.addMark(r.from, r.to, state.schema.marks.bookmark.create({ name }));
      }
      const link = state.schema.marks.link.create({ ...kept, href: place ? `#${name}` : href });
      let { from, to } = tr.selection;
      // A selected picture or box takes the link itself; no text replaces it.
      const shown = tr.selection instanceof NodeSelection ? null : text.trim() ? text : from === to ? (place?.label ?? href) : null;
      if (shown != null && shown !== tr.doc.textBetween(from, to, ' ', ' ')) {
        tr.insertText(shown, from, to);
        to = from + shown.length;
      }
      tr.removeMark(from, to, state.schema.marks.link).addMark(from, to, link);
      return true;
    }).run();
  }

  // Without a selection too: the list is where a bookmark is found, renamed and dropped.
  function openBookmark() {
    if (!editor) return;
    crossRefOpen = false;
    placeKept = holdSelection(editor, 'text');
    bookmarkOpen = true;
  }

  function openCrossRef(editPos: number | null = null) {
    if (!editor) return;
    heldRef?.release();
    // Deleted by this person themselves, there is nothing left to edit.
    heldRef = editPos === null ? null : new HeldNode(editor, editPos, (theirs) => { if (!theirs) closeCrossRef(); });
    bookmarkOpen = false;
    crossRefOpen = true;
  }

  function closeCrossRef() {
    crossRefOpen = false;
    heldRef?.release();
    heldRef = null;
  }

  // The window stays open on a jump: it is modeless and movable, so the point of the
  // list is to walk the bookmarks without reopening it.
  function goToBookmark(name: string) {
    const found = editor && findBookmark(editor.state.doc, name);
    if (!editor || !found) return;
    editor.chain().focus().setTextSelection({ from: found.from, to: found.to }).scrollIntoView().run();
  }

  function applyFormula(latex: string, display: boolean): boolean {
    if (!editor) return true;
    if (held) {
      const pos = held.take();
      if (pos === null) return false;
      held.editor.chain().focus().updateFormula(pos, { latex, display }).run();
    } else editor.chain().focus().insertFormula({ latex, display }).run();
    return true;
  }

  $effect(() => {
    const onLink = () => openLink();
    const onBm = () => openBookmark();
    const onXr = () => openCrossRef();
    const onTabs = () => (tabsOpen = true);
    const onCaption = () => (captionOpen = true);
    const onChar = () => (charOpen = true);
    // A detail names the tab to open on (Insert ▸ Drop Cap ▸ Options… asks for its own).
    const onPara = (e: Event) => { paraPane = (e as CustomEvent<'dropCaps' | null>).detail ?? 'indents'; paraOpen = true; };
    const onTableProps = (e: Event) => {
      tablePropsTab = (e as CustomEvent<TablePropertiesTab | null>).detail ?? 'table';
      tablePropsOpen = true;
    };
    // With a formula's position and source: the double-click on an existing one.
    // Without: a toolbar button, which starts an empty dialog.
    const onFormula = (e: Event) => {
      const d = (e as CustomEvent<{ pos: number; latex: string; display: boolean; displayStyle?: boolean | null; spacing?: 'lo' | null; fonts?: FormulaFonts | null } | null>).detail;
      formulaStyle = d?.displayStyle ?? null;
      formulaSpacing = d?.spacing ?? null;
      formulaObject = d?.fonts ?? null;
      hold(d?.pos);
      formulaLatex = d ? d.latex : '';
      formulaDisplay = d ? d.display : false;
      formulaOpen = true;
    };
    window.addEventListener(OPEN_LINK_DIALOG_EVENT, onLink);
    window.addEventListener(OPEN_BOOKMARK_DIALOG_EVENT, onBm);
    window.addEventListener(OPEN_CROSS_REF_DIALOG_EVENT, onXr);
    window.addEventListener(EDIT_FORMULA_EVENT, onFormula);
    window.addEventListener(OPEN_TABS_DIALOG_EVENT, onTabs);
    window.addEventListener(OPEN_CAPTION_DIALOG_EVENT, onCaption);
    const onControl = (e: Event) => {
      hold((e as CustomEvent<{ pos: number }>).detail?.pos);
      controlOpen = held !== null;
    };
    window.addEventListener(OPEN_FORM_CONTROL_DIALOG_EVENT, onControl);
    window.addEventListener(OPEN_CHARACTER_DIALOG_EVENT, onChar);
    window.addEventListener(OPEN_PARAGRAPH_DIALOG_EVENT, onPara);
    window.addEventListener(OPEN_TABLE_PROPERTIES_EVENT, onTableProps);
    const onConvert = (e: Event) => (convertMode = (e as CustomEvent<'toTable' | 'toText'>).detail);
    window.addEventListener(OPEN_TABLE_CONVERT_EVENT, onConvert);
    const onEditField = (e: Event) => {
      const { pos, type } = (e as CustomEvent<EditFieldDetail>).detail;
      if (type === 'crossRef') { openCrossRef(pos); return; }
      if (type === 'bibliographyEntry') { hold(pos); citationOpen = true; return; }
      hold(pos);
      if (type === 'dateTimeField') dateOpen = true;
      else if (type === 'tableOfContents') indexOpen = true;
      else if (type === 'indexEntry') entryOpen = true;
    };
    window.addEventListener(EDIT_FIELD_EVENT, onEditField);
    const onIndexEntry = () => { hold(null); entryOpen = true; };
    window.addEventListener(OPEN_INDEX_ENTRY_EVENT, onIndexEntry);
    const onChart = (e: Event) => { hold((e as CustomEvent<{ pos: number } | null>).detail?.pos); chartOpen = true; };
    window.addEventListener(OPEN_CHART_DIALOG_EVENT, onChart);
    return () => {
      window.removeEventListener(OPEN_CHART_DIALOG_EVENT, onChart);
      window.removeEventListener(EDIT_FIELD_EVENT, onEditField);
      window.removeEventListener(OPEN_INDEX_ENTRY_EVENT, onIndexEntry);
      window.removeEventListener(OPEN_TABLE_CONVERT_EVENT, onConvert);
      window.removeEventListener(OPEN_LINK_DIALOG_EVENT, onLink);
      window.removeEventListener(OPEN_BOOKMARK_DIALOG_EVENT, onBm);
      window.removeEventListener(OPEN_CROSS_REF_DIALOG_EVENT, onXr);
      window.removeEventListener(EDIT_FORMULA_EVENT, onFormula);
      window.removeEventListener(OPEN_TABS_DIALOG_EVENT, onTabs);
      window.removeEventListener(OPEN_CAPTION_DIALOG_EVENT, onCaption);
      window.removeEventListener(OPEN_FORM_CONTROL_DIALOG_EVENT, onControl);
      window.removeEventListener(OPEN_CHARACTER_DIALOG_EVENT, onChar);
      window.removeEventListener(OPEN_PARAGRAPH_DIALOG_EVENT, onPara);
      window.removeEventListener(OPEN_TABLE_PROPERTIES_EVENT, onTableProps);
    };
  });
</script>

<LinkDialog open={linkOpen} initialUrl={linkUrl} initialText={linkText} places={linkPlaces} canRemove={isLink} onApply={applyLink} onRemove={() => { if (!linkKept?.()) return; linkOpen = false; editor?.chain().focus().extendMarkRange('link').unsetLink().run(); }} onClose={() => (linkOpen = false)} />
<BookmarkDialog open={bookmarkOpen} names={bmNames} canApply={canBookmark} onApply={(n) => { if (!placeKept?.()) return; bookmarkOpen = false; editor?.chain().focus().setBookmark(n).run(); }} onRemove={(n) => editor?.chain().focus().removeBookmark(n).run()} onRename={(from, to) => !!editor?.chain().focus().renameBookmark(from, to).run()} onGoTo={goToBookmark} onClose={() => (bookmarkOpen = false)} />
<CrossRefDialog open={crossRefOpen} {editor} {tick} held={heldRef} onClose={closeCrossRef} />
<DateFieldDialog bind:open={dateOpen} {held} />
<BibliographyDialog bind:open={citationOpen} {editor} {held} />
<IndexDialog bind:open={indexOpen} {held} />
<IndexEntryDialog bind:open={entryOpen} {editor} {held} />
<FormulaDialog bind:open={formulaOpen} initialLatex={formulaLatex} initialDisplay={formulaDisplay} displayStyle={formulaStyle} spacing={formulaSpacing} fonts={formulaObject} onApply={applyFormula} />
<TabsDialog bind:open={tabsOpen} {editor} {tick} bind:tabIntervalCm />
<CaptionDialog bind:open={captionOpen} {editor} />
<TableConvertDialog bind:mode={convertMode} {editor} />
<ChartDialog bind:open={chartOpen} {editor} {held} />
<FormControlDialog bind:open={controlOpen} {held} />
<CharacterDialog bind:open={charOpen} {editor} {tick} />
<ParagraphDialog bind:open={paraOpen} bind:pane={paraPane} {editor} {tick} onTabs={() => (tabsOpen = true)} />
<TablePropertiesDialog bind:open={tablePropsOpen} bind:tab={tablePropsTab} {editor} {tick} />
