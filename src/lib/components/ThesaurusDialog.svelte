<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { editsHeld } from '../collab/reading.svelte';
  import { untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { HeldText } from '../editor/held';
  import { synonyms } from '../spell/thesaurus';
  import { spellController } from '../spell/controller';
  import { wordRangeAt } from '../editor/extensions/spellCheck';
  import { LANGUAGES, findLanguage, hasThesaurus, type DocumentLanguage } from '../storage/documentLanguage';
  import { locale, t } from '../i18n/i18n.svelte';

  // LibreOffice's Tools ▸ Thesaurus (Ctrl+F7) / Word's Review ▸ Thesaurus: the word at
  // the caret, the groups it appears in, click one to replace it. The box above looks
  // up any other word, which is how both dialogs let you follow a chain.
  let { open = $bindable(false), editor }: { open?: boolean; editor: Editor | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let term = $state('');
  let groups = $state<string[][]>([]);
  let busy = $state(false);
  // The range the dialog opened on. A modal freezes the selection, and the term above
  // may wander off it while the replacement still belongs to this word.
  let target = $state.raw<HeldText | null>(null);
  // Which thesaurus is asked, as both dialogs show and let you switch: a word is looked
  // up in one language, and the document's own may not be the one being typed.
  let lang = $state<DocumentLanguage>('en');
  let token = 0;

  // Only the languages we ship synonym data for.
  const THESAURUS_LANGUAGES = LANGUAGES.filter((l) => hasThesaurus(l.code));

  // The document's language where it has data, else the one the app is speaking.
  function startLanguage(): DocumentLanguage {
    const pick = (code: string) => (hasThesaurus(code) ? findLanguage(code)?.code : undefined);
    return pick(spellController.getLanguage()) ?? pick(locale()) ?? 'en';
  }

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // Re-read on each open, as the dialog stays mounted. Opening is the only dependency:
  // the pass writes the state it reads, so tracked it would re-run on its own result
  // and wipe every lookup the moment it arrives.
  $effect(() => {
    if (!open) { untrack(() => target?.release()); return; }
    untrack(() => {
      const view = editor?.view;
      const range = view ? wordRangeAt(view.state, view.state.selection.from) : null;
      target = editor && range ? new HeldText(editor, range.from, range.to) : null;
      lang = startLanguage();
      void lookUp(range?.word ?? '');
    });
  });

  async function lookUp(word: string) {
    const mine = ++token;
    term = word;
    groups = [];
    busy = !!word.trim();
    if (!busy) return;
    const found = await synonyms(lang, word);
    if (mine !== token) return; // a newer lookup owns the state now
    groups = found;
    busy = false;
  }

  // Replace the looked-up range, preserving the word's marks (font/bold/etc.).
  function replace(word: string) {
    if (target) {
      const at = target.range();
      if (!at) return;
      const { view, state } = target.editor;
      const from = state.doc.resolve(at.from);
      const marks = from.marksAcross(state.doc.resolve(at.to)) ?? from.marks();
      view.dispatch(state.tr.replaceWith(at.from, at.to, state.schema.text(word, marks)).scrollIntoView());
      view.focus();
    }
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().thesaurus.title}
>
  <div class="body">
    <h2>{t().thesaurus.title}</h2>

    <div class="lookup">
      <input
        bind:value={term}
        placeholder={t().thesaurus.word}
        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void lookUp(term); } }}
        spellcheck="false"
        autocomplete="off"
      />
      <select bind:value={lang} onchange={() => void lookUp(term)} aria-label={t().spellPicker.label}>
        {#each THESAURUS_LANGUAGES as l (l.code)}
          <option value={l.code}>{l.label}</option>
        {/each}
      </select>
      <button class="small" onclick={() => void lookUp(term)}>{t().thesaurus.lookUp}</button>
    </div>

    {#if busy}
      <p class="hint">{t().thesaurus.loading}</p>
    {:else if groups.length}
      <p class="hint">{t().thesaurus.replaceHint}</p>
      <ul>
        {#each groups as group, i (i)}
          <li>
            {#each group as word (word)}
              <button class="syn" onclick={() => replace(word)} disabled={!target || editsHeld()}>{word}</button>
            {/each}
          </li>
        {/each}
      </ul>
    {:else if term.trim()}
      <p class="hint">{t().thesaurus.noSynonyms}</p>
    {/if}

    <div class="actions">
      <span class="spacer"></span>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 420px;
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }
  .hint { color: var(--color-text-muted); }

  .lookup { display: flex; gap: 6px; }
  select {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }
  input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
  }

  ul { display: flex; flex-direction: column; gap: 8px; list-style: none; }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--color-border);
  }
  li:last-child { padding-bottom: 0; border-bottom: none; }

  .syn { border-radius: 999px; padding: 2px 10px; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 6px; }
  .spacer { flex: 1; }

  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 10px;
    font: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
