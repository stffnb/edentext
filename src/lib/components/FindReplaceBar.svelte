<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { backCloses } from '../utils/backButton.svelte';
  import ReadGate from './ReadGate.svelte';
  import type { Editor } from '@tiptap/core';
  import { onMount, tick as settled } from 'svelte';
  import { FORMAT_MARKS, getSearchState, type FormatSpec } from '../editor/extensions/searchReplace';
  import { shownRange } from '../editor/extensions/trackChanges';
  import { showCaret } from '../editor/revealCaret';
  import { bodyEditor } from '../editor/zoneReview';
  import { allHits, currentHit, replaceInZones, stepSearch } from '../editor/zoneSearch';
  import { recordChanges } from '../storage/trackChanges.svelte';
  import { authorName } from '../storage/userName.svelte';
  import { styleOrder } from '../styles/styleSheet';
  import { styleSheet } from '../styles/sheet.svelte';
  import { styleLabel, t } from '../i18n/i18n.svelte';
  import { withShortcut } from '../i18n/shortcut';
  import FontSizeField from './FontSizeField.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import { popover } from './ribbon/menu.svelte';

  let { editor, tick, mode, focusNonce, onClose }:
    { editor: Editor | null; tick: number; mode: 'find' | 'replace'; focusNonce: number; onClose: () => void } = $props();

  let findText = $state('');
  let replaceText = $state('');
  let matchCase = $state(false);
  let wholeWord = $state(false);
  let useRegex = $state(false);
  let showReplace = $state(false); // set from `mode` in the focusNonce effect below
  let showFormat = $state(false);
  let findFormat = $state<FormatSpec>({});
  let replaceFormat = $state<FormatSpec>({});
  let inSelection = $state(false);
  // Replace All's count, said for as long as the matches it left stay as many.
  let replaced = $state<{ n: number; left: number } | null>(null);
  let findInput = $state<HTMLInputElement | null>(null);
  let replaceInput = $state<HTMLInputElement | null>(null);
  let specialFor = $state<'find' | 'replace' | null>(null);
  backCloses(() => specialFor !== null, () => (specialFor = null));
  const SPECIALS = [['^p', () => t().findReplace.paraMark], ['^l', () => t().findReplace.lineBreak], ['^t', () => t().findReplace.tab]] as const;

  let paraStyles = $derived(styleOrder(styleSheet()));
  let charStyles = $derived(styleOrder(styleSheet(), false, 'character'));
  // The font features a run can be found by or given, one at a time.
  const FEATURE_CHOICES: [string, () => string][] = [
    ['-liga', () => t().findReplace.noLigatures], ['dlig', () => t().characterDialog.featDiscretionary],
    ['hlig', () => t().characterDialog.featHistorical], ['smcp', () => t().characterDialog.featSmallCaps],
    ['lnum', () => `${t().characterDialog.featNumberStyle}: ${t().characterDialog.featLining}`], ['onum', () => `${t().characterDialog.featNumberStyle}: ${t().characterDialog.featOldStyle}`],
    ['pnum', () => `${t().characterDialog.featNumberSpacing}: ${t().characterDialog.featProportional}`], ['tnum', () => `${t().characterDialog.featNumberSpacing}: ${t().characterDialog.featTabular}`],
    ['frac', () => t().characterDialog.featFractions], ['zero', () => t().characterDialog.featSlashedZero],
    ...Array.from({ length: 20 }, (_, i): [string, () => string] => [`ss${String(i + 1).padStart(2, '0')}`, () => `${t().characterDialog.featStylisticSets} ${i + 1}`]),
  ];
  const markLabel: Record<string, () => string> = {
    bold: () => t().toolbar.bold, italic: () => t().toolbar.italic, underline: () => t().toolbar.underline,
  };

  // The body is searched with the headers and footers after it (zoneSearch.ts); `editor`
  // is the one with the keys, the body or an open zone.
  const body = (): Editor | null => bodyEditor() ?? editor;
  const options = () => ({ term: findText, matchCase, wholeWord, useRegex, inSelection, format: { ...findFormat } });

  // Live match count / current index over body and zones, recomputed on every transaction.
  let results = $derived.by(() => {
    void tick;
    if (!editor) return { count: 0, current: -1 };
    const b = body();
    const hits = allHits(options(), b, editor !== b ? editor : null);
    return { count: hits.length, current: currentHit(hits, editor) };
  });

  function applySearch() {
    replaced = null;
    const b = body();
    if (b && b !== editor) b.commands.setSearch(options());
    editor?.commands.setSearch(options());
    if (editor && getSearchState(editor.state).count) editor.commands.scrollToCurrent();
  }

  // A zone opened for a match takes the focus; the find field gets it back.
  function step(dir: 1 | -1) {
    replaced = null;
    const field = document.activeElement === findInput ? findInput : document.activeElement === replaceInput ? replaceInput : null;
    if (editor) stepSearch(editor, dir, () => field?.focus());
  }
  function next() { step(1); }
  function prev() { step(-1); }
  // The current match where the keys are, else the next one anywhere is found first.
  function replaceOne() {
    replaced = null;
    if (!editor || getSearchState(editor.state).current < 0) return next();
    editor.commands.replaceCurrent(replaceText, { ...replaceFormat });
    // The match a next press replaces is the one to see.
    editor.commands.scrollToCurrent();
  }
  function replaceEvery() {
    const b = body();
    if (!editor || !b) return;
    const live = editor !== b ? editor : null, count = () => allHits(options(), b, live).length;
    if (inSelection) {
      const n = count();
      editor.commands.replaceAll(replaceText, { ...replaceFormat });
      replaced = { n, left: count() };
      return;
    }
    const o = options(), text = replaceText, format = { ...replaceFormat };
    const n = getSearchState(b.state).count;
    const inBody = b.commands.replaceAll(text, format);
    const inZones = replaceInZones(o, text, format, styleSheet(), recordChanges() ? authorName() : undefined, inBody);
    replaced = { n: n + inZones, left: count() };
  }
  // Every match selected, the focus handed to the page so a format command acts on them.
  function selectAll() { if (editor?.commands.selectAllMatches()) editor.view.focus(); }

  // A special character typed into a field at its caret, as Word's Special menu does.
  function insertSpecial(code: string) {
    const field = specialFor === 'replace' ? replaceInput : findInput;
    specialFor = null;
    if (!field) return;
    const at = field.selectionStart ?? field.value.length;
    const next = field.value.slice(0, at) + code + field.value.slice(field.selectionEnd ?? at);
    if (field === findInput) { findText = next; applySearch(); } else replaceText = next;
    queueMicrotask(() => { field.focus(); field.setSelectionRange(at + code.length, at + code.length); });
  }

  function setFormat(find: boolean, patch: FormatSpec) {
    if (find) { findFormat = { ...findFormat, ...patch }; applySearch(); }
    else replaceFormat = { ...replaceFormat, ...patch };
  }

  const spec = (find: boolean): FormatSpec => (find ? findFormat : replaceFormat);

  function onFindKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); e.shiftKey ? prev() : next(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }

  function onReplaceKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); replaceOne(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }

  function toggleCase() { matchCase = !matchCase; applySearch(); }
  function toggleWord() { wholeWord = !wholeWord; applySearch(); }
  function toggleRegex() { useRegex = !useRegex; applySearch(); }
  function toggleInSelection() { inSelection = !inSelection; applySearch(); }

  // The bar searches the editor that has the keys: the body, or an open header or footer.
  let searched: Editor | null = null;
  $effect(() => {
    if (editor === searched) return;
    if (searched && !searched.isDestroyed && searched !== body()) searched.commands.clearSearch();
    searched = editor;
    applySearch();
  });

  // Prefill from the current selection (single line) on first open.
  onMount(() => {
    if (editor) {
      const { from, to } = editor.state.selection;
      if (to > from) {
        const sel = shownRange(editor.state.doc, from, to);
        if (sel && !sel.includes('\n')) findText = sel;
      }
    }
    applySearch();
  });

  // Each Ctrl+F / Ctrl+H bumps focusNonce → refocus and reveal the replace row as asked.
  $effect(() => {
    void focusNonce;
    showReplace = showReplace || mode === 'replace';
    queueMicrotask(() => { findInput?.focus(); findInput?.select(); });
  });

  // On a phone each row of the bar takes its height from the text.
  $effect(() => {
    void [showReplace, showFormat];
    void settled().then(() => { if (editor && !editor.isDestroyed) showCaret(editor.view); });
  });
</script>

{#snippet specialMenu(field: 'find' | 'replace')}
  <span class="fb-special">
    <button class="fb-opt" onclick={() => (specialFor = specialFor === field ? null : field)} title={t().findReplace.special} aria-label={t().findReplace.special} aria-haspopup="menu" aria-expanded={specialFor === field}>^</button>
    {#if specialFor === field}
      <div class="fb-special-menu" role="menu" use:popover={() => (specialFor = null)}>
        {#each SPECIALS as [code, label]}
          <button role="menuitem" onclick={() => insertSpecial(code)}><span>{label()}</span><kbd>{code}</kbd></button>
        {/each}
      </div>
    {/if}
  </span>
{/snippet}

<div class="find-bar ui-zoom" role="dialog" aria-label={t().findReplace.dialogLabel}>
  <button class="fb-expand" onclick={() => (showReplace = !showReplace)} title={showReplace ? t().findReplace.hideReplace : t().findReplace.showReplace} aria-label={t().findReplace.toggleReplace}>
    <svg class="icon-flip" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true" style="transform: rotate({showReplace ? 90 : 0}deg)">
      <path d="M3 1.5l3.5 3.5L3 8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  <div class="fb-rows">
    <div class="fb-row">
      <input
        bind:this={findInput}
        bind:value={findText}
        oninput={applySearch}
        onkeydown={onFindKeydown}
        type="text"
        placeholder={t().findReplace.findPlaceholder}
        spellcheck="false"
        autocomplete="off"
      />
      <span class="fb-count" aria-live="polite">
        {#if replaced && replaced.left === results.count}{t().findReplace.replaced(replaced.n)}
        {:else if findText && results.count === 0}{t().findReplace.noResults}
        {:else if results.count > 0}{results.current + 1}/{results.count}
        {/if}
      </span>
      <button class="fb-opt" class:on={matchCase} onclick={toggleCase} title={t().findReplace.matchCase} aria-pressed={matchCase}>Aa</button>
      <button class="fb-opt fb-word" class:on={wholeWord} onclick={toggleWord} title={t().findReplace.wholeWord} aria-pressed={wholeWord}>
        <span>W</span>
      </button>
      <button class="fb-opt" class:on={useRegex} onclick={toggleRegex} title={t().findReplace.regex} aria-pressed={useRegex} dir="ltr">.*</button>
      <button class="fb-opt" class:on={inSelection} onclick={toggleInSelection} title={t().findReplace.inSelection} aria-pressed={inSelection}>
        <svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden="true"><path d="M1 2h12M1 6h12M1 10h12" stroke="currentColor" stroke-width="1" opacity="0.45"/><rect x="3" y="4" width="8" height="4" stroke="currentColor" stroke-width="1.3"/></svg>
      </button>
      {@render specialMenu('find')}
      <button class="fb-opt" class:on={showFormat} onclick={() => (showFormat = !showFormat)} title={t().findReplace.format} aria-pressed={showFormat}>¶</button>
      <button class="fb-nav" onclick={prev} disabled={!results.count} title={`${t().findReplace.previous} (${withShortcut('Shift+Enter')})`} aria-label={t().findReplace.previousAria}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 7.5L6 4l3.5 3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button class="fb-nav" onclick={next} disabled={!results.count} title={`${t().findReplace.next} (Enter)`} aria-label={t().findReplace.nextAria}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button class="fb-text-btn" onclick={selectAll} disabled={results.count < 1} title={t().findReplace.selectAllTitle}>{t().findReplace.selectAll}</button>
      <button class="fb-close" onclick={onClose} title={`${t().common.close} (Esc)`} aria-label={t().common.close}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      </button>
    </div>

    {#if showReplace}
      <ReadGate><div class="fb-row">
        <input
          bind:this={replaceInput}
          bind:value={replaceText}
          onkeydown={onReplaceKeydown}
          type="text"
          placeholder={t().findReplace.replacePlaceholder}
          spellcheck="false"
          autocomplete="off"
        />
        {@render specialMenu('replace')}
        <button class="fb-text-btn" onclick={replaceOne} disabled={!results.count} title={t().findReplace.replaceCurrent}>{t().findReplace.replace}</button>
        <button class="fb-text-btn" onclick={replaceEvery} disabled={!results.count} title={t().findReplace.replaceAllTitle}>{t().findReplace.all}</button>
      </div></ReadGate>
    {/if}

    <!-- The formatting a match must carry, and the one a replacement applies. With no
         search text the formatting is the search, as it is in LibreOffice. -->
    {#if showFormat}
      {#each showReplace ? [true, false] : [true] as find}
        <div class="fb-row">
          <span class="fb-fmt-label">{find ? t().findReplace.formatFind : t().findReplace.formatReplace}</span>
          {#each FORMAT_MARKS as mark}
            <button
              class="fb-opt fb-fmt-{mark}"
              class:on={spec(find)[mark]}
              onclick={() => setFormat(find, { [mark]: spec(find)[mark] ? undefined : true })}
              title={markLabel[mark]()}
              aria-pressed={!!spec(find)[mark]}
            >{markLabel[mark]().slice(0, 1)}</button>
          {/each}
          <select
            value={spec(find).style ?? ''}
            onchange={(e) => setFormat(find, { style: e.currentTarget.value || undefined })}
            aria-label={t().findReplace.paragraphStyle}
          >
            <option value="">{t().findReplace.anyStyle}</option>
            {#each paraStyles as s}<option value={s.name}>{styleLabel(s.name)}</option>{/each}
          </select>
          <select
            value={spec(find).charStyle ?? ''}
            onchange={(e) => setFormat(find, { charStyle: e.currentTarget.value || undefined })}
            aria-label={t().findReplace.characterStyle}
          >
            <option value="">{t().findReplace.anyCharacterStyle}</option>
            {#each charStyles as s}<option value={s.name}>{styleLabel(s.name)}</option>{/each}
          </select>
          <select
            class="fb-features"
            value={spec(find).features ?? ''}
            onchange={(e) => setFormat(find, { features: e.currentTarget.value || undefined })}
            aria-label={t().characterDialog.featuresTab}
            title={t().characterDialog.featuresTab}
          >
            <option value="">{t().findReplace.anyFeature}</option>
            {#each FEATURE_CHOICES as [tag, label]}<option value={tag}>{label()}</option>{/each}
          </select>
          <input
            class="fb-font"
            type="text"
            value={spec(find).font ?? ''}
            placeholder={t().findReplace.font}
            aria-label={t().findReplace.font}
            spellcheck="false"
            onchange={(e) => setFormat(find, { font: e.currentTarget.value.trim() || undefined })}
          />
          <FontSizeField
            value={spec(find).sizePt}
            placeholder={t().findReplace.sizePt}
            style="flex: none; width: 4rem; height: 1.7rem"
            onChange={(pt) => setFormat(find, { sizePt: pt })}
          />
          <ColorPicker
            editor={null}
            currentColor={spec(find).color ?? null}
            defaultColor={spec(find).color ?? '#000000'}
            title={t().findReplace.color}
            chevronTitle={t().findReplace.color}
            clearLabel={t().findReplace.noColor}
            onApply={(c) => setFormat(find, { color: c })}
            onClear={() => setFormat(find, { color: undefined })}
          />
          {#if spec(find).color}
            <button class="fb-opt" title={t().findReplace.noColor} onclick={() => setFormat(find, { color: undefined })}>×</button>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .find-bar {
    display: flex;
    align-items: flex-start;
    gap: 0.25rem;
    padding: 0.4rem 0.5rem;
    background: var(--color-toolbar-bg, #fff);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
    font-family: var(--font-sans);
  }

  .fb-rows { display: flex; flex-direction: column; gap: 0.3rem; }
  .fb-row { display: flex; align-items: center; gap: 0.25rem; }

  input {
    width: 14rem;
    box-sizing: border-box;
    padding: 0.3rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    /* --color-surface (not page-bg): page-bg stays white in dark mode, surface follows the theme. */
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 0.82rem;
  }

  .fb-count {
    min-width: 4.2rem;
    text-align: center;
    font-size: 0.72rem;
    color: var(--color-text-muted, #6b7280);
    white-space: nowrap;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.7rem;
    height: 1.7rem;
    padding: 0 0.4rem;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font-size: 0.74rem;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  button:hover:not(:disabled) { background: var(--color-btn-hover, rgba(0, 0, 0, 0.06)); }
  button:disabled { opacity: 0.4; cursor: default; }
  .fb-opt.on { background: var(--color-primary); color: #fff; }
  .fb-opt { font-weight: 600; }
  .fb-fmt-italic { font-style: italic; }
  .fb-fmt-underline { text-decoration: underline; }

  .fb-font { width: 6rem; }
  .fb-fmt-label {
    min-width: 4.6rem;
    font-size: 0.72rem;
    color: var(--color-text-muted, #6b7280);
  }

  select {
    height: 1.7rem;
    max-width: 9rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 0.76rem;
  }

  .fb-word span { text-decoration: underline; }
  .fb-special { position: relative; }
  .fb-special-menu {
    position: absolute;
    top: 100%;
    inset-inline-end: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    min-width: 11rem;
    padding: 0.25rem;
    background: var(--color-toolbar-bg, #fff);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  }
  .fb-special-menu button { justify-content: space-between; gap: 1rem; font-weight: normal; }
  .fb-special-menu kbd { font-family: var(--font-mono, monospace); color: var(--color-text-muted, #6b7280); }
  .fb-text-btn { min-width: auto; padding: 0 0.6rem; border-color: var(--color-border); }
  .fb-expand { min-width: 1.2rem; width: 1.2rem; align-self: center; }
  @media (max-width: 700px) {
    .fb-rows { flex: 1; min-width: 0; }
    .fb-row { flex-wrap: wrap; }
    .fb-row > input { flex: 1 1 9rem; min-width: 0; }
    .fb-special { position: static; }
    .fb-special-menu { inset-inline-end: 0.5rem; }
  }
  /* Where the bar stands under the text (App.svelte). */
  @media (max-width: 700px), (pointer: coarse) and (max-height: 500px) {
    .fb-special-menu { top: auto; bottom: 100%; }
    /* With the formats out, what the screen keyboard leaves is less than the bar. */
    .find-bar:has(.fb-fmt-label) { max-height: calc(var(--visible-h, 100dvh) * 0.4); overflow-y: auto; }
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .fb-opt.on:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
