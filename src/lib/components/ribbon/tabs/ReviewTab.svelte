<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import MarkupFilterItems from '../../MarkupFilterItems.svelte';
  import { runShortcut } from '../../shortcutList';
  import type { Editor } from '@tiptap/core';
  import type { Snippet } from 'svelte';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import ReadGate from '../../ReadGate.svelte';
  import Icon from '../Icon.svelte';
  import RibbonSubmenu from '../RibbonSubmenu.svelte';
  import { grammarChoice, languageChoice } from '../../spellLanguage.svelte';
  import { autoLanguage } from '../../../spell/detect.svelte';
  import { spellingHostOff } from '../../../spell/spelling.svelte';
  import { anchored, clickOutside, closeMenu, isMenuOpen, toggleMenu } from '../menu.svelte';
  import type { TextStats } from '../../../utils/wordCount';
  import type { DocumentLanguage } from '../../../storage/documentLanguage';
  import { OPEN_COMPARE_EVENT, OPEN_RECORD_LOCK_EVENT, recordChanges, recordLock } from '../../../storage/trackChanges.svelte';
  import { OPEN_RESTRICT_EDITING_EVENT, editRestriction } from '../../../storage/editRestriction.svelte';
  import { reading } from '../../../collab/reading.svelte';
  import {
    MARKUP_MODES, MARKUP_PLACES, markupMode, setMarkupMode,
    showChanges, setShowChanges, showComments, setShowComments,
    commentPlace, setCommentPlace, changePlace, setChangePlace, showResolved, setShowResolved,
    type MarkupMode, type MarkupPlace,
  } from '../../../storage/markup.svelte';
  import { allComments, deleteComments, resolveComments, goToMarkup, hasRevisions, settleAll, settleHere, shownStats, toggleRecordChanges } from '../../reviewItems';
  import { OPEN_THESAURUS_EVENT } from '../../../spell/thesaurus';
  import { shortcutHint } from '../../../editor/shortcuts';
  import { t } from '../../../i18n/i18n.svelte';
  import { featureOn } from '../../../features';
  import { accessibilityOpen, setAccessibilityOpen } from '../../accessibilityCheck.svelte';
  import { readabilityRows } from '../../readabilityRows';

  let { editor, tick, documentLanguage, documentLanguageOther, onLanguage, checksSpelling, onSpelling, onAutoCorrect, onNewComment, onReviewSettings }: {
    editor: Editor | null;
    tick: number;
    documentLanguage: DocumentLanguage;
    documentLanguageOther: string | null;
    onLanguage: (code: DocumentLanguage) => void;
    /** Whether this document is checked, as Settings shows it, and its switch. */
    checksSpelling: boolean;
    onSpelling: (on: boolean) => void;
    onAutoCorrect?: () => void;
    onNewComment?: () => void;
    onReviewSettings?: () => void;
  } = $props();

  let checking = $derived(checksSpelling && !spellingHostOff());
  const language = languageChoice(() => ({ value: documentLanguage, other: documentLanguageOther, editor, tick, onChange: onLanguage }));

  // A selection, or a word at the caret, which is what a comment then covers.
  let canComment = $derived(tick >= 0 && !!editor?.schema.marks.comment && editor.can().startCommentDraft());
  // Accepting a change stays possible even where the view hides it, as it is in Word.
  let anyRevisions = $derived(tick >= 0 && !!editor && hasRevisions(editor));
  let hasComments = $derived(tick >= 0 && !!editor && allComments(editor).length > 0);
  let hasResolvedComments = $derived(tick >= 0 && !!editor && allComments(editor, true).length > 0);
  let hasOpenComments = $derived(tick >= 0 && !!editor && allComments(editor).some((c) => !c.resolved));

  const PLACE_LABEL: Record<MarkupPlace, () => string> = {
    balloons: () => t().revisions.placeBalloons,
    pane: () => t().revisions.placePane,
  };

  const MODE_LABEL: Record<MarkupMode, () => { label: string; hint: string }> = {
    all: () => ({ label: t().revisions.displayAll, hint: t().revisions.displayAllHint }),
    simple: () => ({ label: t().revisions.displaySimple, hint: t().revisions.displaySimpleHint }),
    none: () => ({ label: t().revisions.displayNone, hint: t().revisions.displayNoneHint }),
    original: () => ({ label: t().revisions.displayOriginal, hint: t().revisions.displayOriginalHint }),
  };

  function go(kind: 'comment' | 'revision', dir: 1 | -1): void {
    if (editor) goToMarkup(editor, kind, dir);
  }

  let stats = $derived.by<TextStats>(() => {
    if (tick < 0 || !editor) return { words: 0, charsWithSpaces: 0, charsNoSpaces: 0, paragraphs: 0 };
    const { doc } = editor.state;
    return shownStats(doc);
  });

  let selStats = $derived.by<TextStats | null>(() => {
    if (tick < 0 || !editor) return null;
    const { from, to, empty } = editor.state.selection;
    return empty ? null : shownStats(editor.state.doc, from, to);
  });

  // Worked out only while the panel is open: it reads every paragraph.
  let readRows = $derived(tick >= 0 && editor && isMenuOpen('wordCount') ? readabilityRows(editor.state.doc, documentLanguage) : []);

  const ROWS = (s: TextStats) => [
    { label: t().status.wordsLabel, value: s.words },
    { label: t().status.charsWithSpaces, value: s.charsWithSpaces },
    { label: t().status.charsNoSpaces, value: s.charsNoSpaces },
    { label: t().status.paragraphs, value: s.paragraphs },
  ];
</script>

<RibbonGroup label={t().ribbon.groups.proofing} reads>
  <ReadGate>
  <RibbonButton
    variant="big"
    icon="thesaurus"
    cmd="thesaurus"
    label={t().thesaurus.title}
    title={`${t().thesaurus.hint} — ${shortcutHint('thesaurus')}`}
    onclick={() => window.dispatchEvent(new CustomEvent(OPEN_THESAURUS_EVENT))}
  />
  </ReadGate>
  <ReadGate>
  <div class="rb-menu-wrap" use:clickOutside={'spelling'}>
    <!-- With checking off there is no error to go to: the button opens the menu that turns it on. -->
    <RibbonButton
      variant="big"
      icon="spellCheck"
      cmd="nextSpellingError"
      label={t().keys.spelling}
      title={spellingHostOff() ? t().settings.spellingHostOff : checking ? `${t().keys.nextSpellingError} (${shortcutHint('nextSpellingError')})` : t().spellPicker.noSpellCheck}
      onclick={() => (checking ? runShortcut('nextSpellingError') : toggleMenu('spelling'))}
      caret
      caretPrimary
      caretCmd="spellingMenu"
      caretTitle={t().keys.spelling}
      caretActive={isMenuOpen('spelling')}
      onCaret={() => toggleMenu('spelling')}
    />
    {#if isMenuOpen('spelling')}
      {@const grammar = grammarChoice({ value: documentLanguage, other: documentLanguageOther, editor, tick })}
      {@const detected = language.applyDetected()}
      {@const here = language.here()}
      <div class="ribbon-menu spelling-menu" use:anchored role="menu">
        <button role="menuitem" disabled={!checking} onclick={() => { closeMenu(); runShortcut('nextSpellingError'); }}>
          <span class="menu-check"></span>{t().keys.nextSpellingError}<span class="menu-key">{shortcutHint('nextSpellingError')}</span>
        </button>
        {@render checkRow({ cmd: 'checkSpelling', label: t().settings.spelling, on: checking, off: spellingHostOff(), title: spellingHostOff() ? t().settings.spellingHostOff : t().settings.spellingHint, run: () => onSpelling(!checking) })}
        {@render checkRow({ label: t().grammar.label, on: grammar.on, off: !grammar.available, title: grammar.title, run: () => grammar.set(!grammar.on) })}
        <div class="rb-menu-label">{t().spellPicker.label}</div>
        {#if detected}
          <button role="menuitem" onclick={() => { closeMenu(); detected.run(); }}><span class="menu-check"></span>{detected.label}</button>
        {/if}
        <RibbonSubmenu key="spellLanguage" cmd="spellLanguage" label={t().spellPicker.forAllText}>
          <div class="menu-scroll" role="none">
            {@render languageRow(language.none())}
            <hr />
            {#each language.forDocument() as item (item.label)}{@render languageRow(item)}{/each}
          </div>
        </RibbonSubmenu>
        {#if here}
          <RibbonSubmenu key="spellLanguageHere" label={here.label}>
            <div class="menu-scroll" role="none">
              {#each here.items as item (item.label)}{@render languageRow(item)}{/each}
            </div>
          </RibbonSubmenu>
        {/if}
        {@render checkRow({ label: t().spellPicker.autoDetect, on: autoLanguage(), title: t().spellPicker.autoDetectHint, run: () => language.auto().run() })}
      </div>
    {/if}
  </div>
  </ReadGate>
  <div class="rb-menu-wrap" use:clickOutside={'wordCount'}>
    <RibbonButton
      variant="big"
      icon="wordCount"
      cmd="wordCount"
      label={t().status.statistics}
      title={t().status.statistics}
      active={isMenuOpen('wordCount')}
      onclick={() => toggleMenu('wordCount')}
    />
    {#if isMenuOpen('wordCount')}
      <div class="ribbon-menu stats-menu" use:anchored role="menu">
        {#if selStats}
          <div class="rb-menu-label">{t().status.selection}</div>
          {#each ROWS(selStats) as r}
            <div class="stat"><span>{r.label}</span><b>{t().status.num(r.value)}</b></div>
          {/each}
        {/if}
        <div class="rb-menu-label">{t().status.document}</div>
        {#each ROWS(stats) as r}
          <div class="stat"><span>{r.label}</span><b>{t().status.num(r.value)}</b></div>
        {/each}
        {#if readRows.length}
          <div class="rb-menu-label">{t().status.readability}</div>
          {#each readRows as r}
            <div class="stat" title={r.hint}><span>{r.label}</span><b>{r.value}</b></div>
          {/each}
        {/if}
      </div>
    {/if}
  </div>
  <RibbonButton
    variant="big"
    icon="accessibility"
    cmd="accessibilityCheck"
    label={t().accessibility.check}
    title={t().accessibility.checkHint}
    active={accessibilityOpen()}
    onclick={() => setAccessibilityOpen(!accessibilityOpen())}
  />
  <RibbonButton
    variant="big"
    icon="autoCorrect"
    cmd="autoCorrect"
    label={t().ribbon.autoCorrect}
    title={t().autoCorrect.title}
    disabled={!onAutoCorrect}
    onclick={() => onAutoCorrect?.()}
  />
</RibbonGroup>

<div class="ribbon-sep"></div>

<!-- One button per kind: the click shows or hides it, the caret says where its cards go.
     What Word splits over Show markup, the balloon modes and the reviewing pane. -->
{#snippet showKind(id: string, label: string, on: boolean, toggle: () => void,
                   at: MarkupPlace, setAt: (p: MarkupPlace) => void, more?: Snippet)}
  <div class="rb-menu-wrap" use:clickOutside={id}>
    <RibbonButton
      variant="big"
      icon="comment"
      cmd={id}
      {label}
      title={`${label} — ${PLACE_LABEL[at]()}`}
      caret
      caretPrimary
      active={on}
      caretActive={isMenuOpen(id)}
      onclick={toggle}
      onCaret={() => toggleMenu(id)}
    />
    {#if isMenuOpen(id)}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each MARKUP_PLACES as p}
          <button class:selected={at === p} onclick={() => { closeMenu(); setAt(p); if (!on) toggle(); }}>
            {PLACE_LABEL[p]()}
          </button>
        {/each}
        {@render more?.()}
      </div>
    {/if}
  </div>
{/snippet}

<!-- The comment caret's switch for resolved comments, under where their cards go. -->
{#snippet resolvedItem()}
  <hr />
  <button role="menuitemcheckbox" aria-checked={showResolved()} title={t().settings.resolvedHint}
    onclick={() => { closeMenu(); setShowResolved(!showResolved()); if (!showComments()) setShowComments(true); }}>
    <span class="menu-check">{showResolved() ? '✓' : ''}</span>{t().comments.showResolved}
  </button>
{/snippet}

<RibbonGroup label={t().comments.title} reads>
  <ReadGate comments>
  <RibbonButton
    variant="big"
    icon="newComment"
    cmd="newComment"
    label={t().comments.newComment}
    title={canComment ? `${t().comments.newComment} — ${shortcutHint('newComment')}` : t().comments.needsSelection}
    disabled={!editor || !canComment}
    onclick={() => onNewComment?.()}
  />
  </ReadGate>
  {@render showKind('commentPlace', t().comments.showPane, showComments(),
    () => setShowComments(!showComments()), commentPlace(), setCommentPlace, resolvedItem)}
  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="chevronLeft"
      cmd="prevComment"
      label={t().revisions.prev}
      disabled={!hasComments}
      onclick={() => go('comment', -1)}
    />
    <RibbonButton
      variant="small"
      icon="chevronRight"
      cmd="nextComment"
      label={t().revisions.next}
      disabled={!hasComments}
      onclick={() => go('comment', 1)}
    />
  </div>
  <div class="rb-col">
    <ReadGate comments>
    <div class="rb-menu-wrap" use:clickOutside={'commentsAll'}>
      <RibbonButton
        variant="small"
        icon="comments"
        cmd="commentsAll"
        label={t().comments.allMenu}
        caret
        disabled={!hasComments}
        active={isMenuOpen('commentsAll')}
        onclick={() => toggleMenu('commentsAll')}
      />
      {#if isMenuOpen('commentsAll')}
        <div class="ribbon-menu" use:anchored role="menu">
          <button role="menuitem" data-cmd="resolveAllComments" disabled={!hasOpenComments} onclick={() => { closeMenu(); editor && resolveComments(editor, allComments(editor)); }}>{t().comments.resolveAll}</button>
          <button role="menuitem" data-cmd="deleteResolvedComments" disabled={!hasResolvedComments} onclick={() => { closeMenu(); editor && deleteComments(editor, allComments(editor, true)); }}>{t().comments.deleteResolved}</button>
          <button role="menuitem" data-cmd="deleteAllComments" onclick={() => { closeMenu(); editor && deleteComments(editor, allComments(editor)); }}>{t().comments.deleteAll}</button>
        </div>
      {/if}
    </div>
    </ReadGate>
    <!-- Here, not at the tab's end: on a usual window that end lies past the ribbon's edge. -->
    <RibbonButton
      variant="small"
      icon="settings"
      cmd="reviewSettings"
      label={t().settings.title}
      title={`${t().settings.title}: ${t().settings.sections.review}`}
      onclick={() => onReviewSettings?.()}
    />
  </div>
</RibbonGroup>

<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.revisions} reads>
  <ReadGate>
  <RibbonButton
    variant="big"
    icon="trackChanges"
    cmd="trackChanges"
    label={t().revisions.record}
    title={recordLock() ? t().revisions.recordLocked : `${t().revisions.recordHint} — ${shortcutHint('recordChanges')}`}
    active={recordChanges()}
    disabled={!!recordLock()}
    onclick={toggleRecordChanges}
  />
  </ReadGate>
  <div class="rb-menu-wrap" use:clickOutside={'markupDisplay'}>
    <RibbonButton
      variant="big"
      icon="trackChanges"
      cmd="markupDisplay"
      label={t().revisions.display}
      title={MODE_LABEL[markupMode()]().label}
      caret
      active={isMenuOpen('markupDisplay')}
      onclick={() => toggleMenu('markupDisplay')}
    />
    {#if isMenuOpen('markupDisplay')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each MARKUP_MODES as m}
          <button class:selected={markupMode() === m} onclick={() => { closeMenu(); setMarkupMode(m); }}>
            {MODE_LABEL[m]().label}<span class="menu-sub">{MODE_LABEL[m]().hint}</span>
          </button>
        {/each}
        <MarkupFilterItems {editor} {tick} />
      </div>
    {/if}
  </div>
  {@render showKind('changePlace', t().revisions.showPane, showChanges(),
    () => setShowChanges(!showChanges()), changePlace(), setChangePlace)}
  <!-- The one at the cursor over the whole document, so the pair reads as one column. -->
  <ReadGate>
  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="accept"
      cmd="accept"
      label={t().revisions.accept}
      title={t().revisions.acceptHint}
      disabled={!anyRevisions}
      onclick={() => editor && settleHere(editor, true)}
    />
    <RibbonButton
      variant="small"
      icon="accept"
      cmd="acceptAll"
      label={t().revisions.acceptAll}
      disabled={!anyRevisions}
      onclick={() => editor && settleAll(editor, true)}
    />
  </div>
  </ReadGate>
  <ReadGate>
  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="reject"
      cmd="reject"
      label={t().revisions.reject}
      title={t().revisions.rejectHint}
      disabled={!anyRevisions}
      onclick={() => editor && settleHere(editor, false)}
    />
    <RibbonButton
      variant="small"
      icon="reject"
      cmd="rejectAll"
      label={t().revisions.rejectAll}
      disabled={!anyRevisions}
      onclick={() => editor && settleAll(editor, false)}
    />
  </div>
  </ReadGate>
  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="chevronLeft"
      cmd="prevChange"
      label={t().revisions.prev}
      disabled={!anyRevisions}
      onclick={() => go('revision', -1)}
    />
    <RibbonButton
      variant="small"
      icon="chevronRight"
      cmd="nextChange"
      label={t().revisions.next}
      disabled={!anyRevisions}
      onclick={() => go('revision', 1)}
    />
  </div>
  <ReadGate>
  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="compare"
      cmd="compareDocument"
      label={t().revisions.compare}
      title={t().revisions.compareHint}
      disabled={!editor}
      onclick={() => window.dispatchEvent(new CustomEvent(OPEN_COMPARE_EVENT, { detail: false }))}
    />
    <RibbonButton
      variant="small"
      icon="mergeDocument"
      cmd="mergeDocument"
      label={t().revisions.merge}
      title={t().revisions.mergeHint}
      disabled={!editor}
      onclick={() => window.dispatchEvent(new CustomEvent(OPEN_COMPARE_EVENT, { detail: true }))}
    />
    <RibbonButton
      variant="small"
      icon="lock"
      cmd="protectChanges"
      label={t().revisions.protect}
      title={recordLock() ? t().revisions.protectOff : t().revisions.protect}
      active={!!recordLock()}
      onclick={() => window.dispatchEvent(new Event(OPEN_RECORD_LOCK_EVENT))}
    />
  </div>
  </ReadGate>
</RibbonGroup>

<!-- Its own group, so it stays at hand while the protection greys the others; shown while
     a document's protection holds even with the feature hidden, so it can be lifted. -->
{#if featureOn('restrictEditing') || editRestriction()}
<div class="ribbon-sep"></div>

<RibbonGroup label={t().restrict.group} reads>
  <RibbonButton
    variant="big"
    icon="lock"
    cmd="restrictEditing"
    label={t().restrict.title}
    title={t().restrict.hint}
    active={!!editRestriction() || !!recordLock()}
    disabled={reading()}
    onclick={() => window.dispatchEvent(new Event(OPEN_RESTRICT_EDITING_EVENT))}
  />
</RibbonGroup>
{/if}

<!-- A greyed row's title says why, so it stays reachable. -->
{#snippet checkRow({ label, on, title, run, off = false, cmd }: { label: string; on: boolean; title: string; run: () => void; off?: boolean; cmd?: string })}
  <button role="menuitemcheckbox" aria-checked={on} aria-disabled={off || undefined} {title} data-cmd={cmd}
    onclick={() => { if (off) return; closeMenu(); run(); }}>
    <span class="menu-check">{on ? '✓' : ''}</span>{label}
  </button>
{/snippet}

{#snippet languageRow(item: { label: string; checked?: boolean; run: () => void })}
  <button role="menuitemcheckbox" aria-checked={!!item.checked} onclick={() => { closeMenu(); item.run(); }}>
    <span class="menu-check">{item.checked ? '✓' : ''}</span>{item.label}
  </button>
{/snippet}

<style>
  .rb-menu-wrap { position: relative; }
  .stats-menu { min-width: 240px; }
  /* In line with the rows that hold a tick's slot. */
  .spelling-menu :global(.rb-sub-trigger) { padding-inline-start: 34px; }

  .rb-col { display: flex; flex-direction: column; gap: 2px; }

  .rb-col :global(.rb-small) { width: 100%; }

  .stat {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 3px 12px;
    font-family: var(--w-font);
    font-size: 12px;
    color: var(--w-text-dim);
  }

  .stat b { color: var(--w-text); }

</style>
