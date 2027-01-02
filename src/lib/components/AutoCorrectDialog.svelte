<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { AUTOCORRECT_KEYS, BUILTIN_REPLACEMENTS, DEFAULT_AUTOCORRECT, DEFAULT_AUTOCORRECT_LISTS, type AutoCorrectEntry, type AutoCorrectLists, type AutoCorrectOptions } from '../storage/autoCorrect';
  import { autoCorrect, autoCorrectEntries, autoCorrectLists, setAutoCorrect, setAutoCorrectEntries, setAutoCorrectLists } from '../storage/autoCorrect.svelte';
  import { DEFAULT_WORD_COMPLETION } from '../storage/wordCompletion';
  import { wordCompletion, setWordCompletion } from '../storage/wordCompletion.svelte';
  import { volatile } from '../storage/docScope';
  import { t } from '../i18n/i18n.svelte';

  // LibreOffice's Tools ▸ AutoCorrect Options: one checkbox per rule, applied while typing.
  // Word Completion is its own tab there and its own section here.
  let { open = $bindable(false) }: { open?: boolean } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  function toggle(key: keyof AutoCorrectOptions, on: boolean) {
    setAutoCorrect({ ...autoCorrect(), [key]: on });
  }

  // One table as in LibreOffice: its symbol entries (as the user changed them) and the
  // user's own. A new pair replaces an entry for the same text, a built-in one included.
  const builtin = (f: string) => BUILTIN_REPLACEMENTS.some((e) => e.from === f);
  const table = $derived<AutoCorrectEntry[]>([
    ...BUILTIN_REPLACEMENTS.filter((e) => !autoCorrectLists().removed.includes(e.from))
      .map((e) => autoCorrectEntries().find((o) => o.from === e.from) ?? e),
    ...autoCorrectEntries().filter((e) => !builtin(e.from)),
  ]);
  let from = $state('');
  let to = $state('');
  const known = $derived(table.some((e) => e.from === from.trim()));
  function addEntry() {
    const f = from.trim();
    if (!f || !to) return;
    setAutoCorrectEntries([...autoCorrectEntries().filter((e) => e.from !== f), { from: f, to }]);
    const lists = autoCorrectLists();
    if (lists.removed.includes(f)) setAutoCorrectLists({ ...lists, removed: lists.removed.filter((r) => r !== f) });
    from = '';
    to = '';
  }
  function removeEntry(f: string) {
    setAutoCorrectEntries(autoCorrectEntries().filter((e) => e.from !== f));
    const lists = autoCorrectLists();
    if (builtin(f)) setAutoCorrectLists({ ...lists, removed: [...lists.removed, f] });
  }

  // LibreOffice's exceptions: abbreviations and words with TWo INitials.
  type ListKey = 'abbreviations' | 'twoInitials';
  let draft = $state<Record<ListKey, string>>({ abbreviations: '', twoInitials: '' });
  function addException(key: ListKey) {
    const word = draft[key].trim();
    const lists = autoCorrectLists();
    if (word && !lists[key].includes(word)) setAutoCorrectLists({ ...lists, [key]: [...lists[key], word] });
    draft[key] = '';
  }
  function removeException(key: ListKey, word: string) {
    const lists = autoCorrectLists();
    setAutoCorrectLists({ ...lists, [key]: lists[key].filter((w) => w !== word) });
  }

  // Back to LibreOffice's table and exceptions; the user's own entries and exceptions stay.
  function resetLists() {
    const lists: AutoCorrectLists = autoCorrectLists();
    const keep = (k: ListKey) => [...lists[k], ...DEFAULT_AUTOCORRECT_LISTS[k].filter((w) => !lists[k].includes(w))];
    setAutoCorrectLists({ removed: [], abbreviations: keep('abbreviations'), twoInitials: keep('twoInitials') });
    setAutoCorrectEntries(autoCorrectEntries().filter((e) => !builtin(e.from)));
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().autoCorrect.title}
>
  <div class="body">
    <h2>{t().autoCorrect.title}</h2>

    {#each AUTOCORRECT_KEYS as key}
      <label class="row">
        <input type="checkbox" checked={autoCorrect()[key]} onchange={(e) => toggle(key, e.currentTarget.checked)} />
        <span>
          {t().autoCorrect[key]}
          <em dir="ltr">{t().autoCorrect.examples[key]}</em>
        </span>
      </label>
    {/each}

    <h3>{t().autoCorrect.entries}</h3>
    <div class="entries">
      <span class="head">{t().autoCorrect.entryFrom}</span>
      <span class="head">{t().autoCorrect.entryTo}</span>
      <span class="head-end"></span>
      <input class="text" bind:value={from} aria-label={t().autoCorrect.entryFrom} onkeydown={(e) => e.key === 'Enter' && addEntry()} />
      <input class="text" bind:value={to} aria-label={t().autoCorrect.entryTo} onkeydown={(e) => e.key === 'Enter' && addEntry()} />
      <button class="link" disabled={!from.trim() || !to} onclick={addEntry}>{known ? t().autoCorrect.changeEntry : t().autoCorrect.addEntry}</button>
      {#each table as entry (entry.from)}
        <button class="cell pick" title={t().autoCorrect.pickEntry} onclick={() => { from = entry.from; to = entry.to; }}>{entry.from}</button>
        <span class="cell">{entry.to}</span>
        <button class="link" onclick={() => removeEntry(entry.from)}>{t().autoCorrect.removeEntry}</button>
      {/each}
    </div>

    <h3>{t().autoCorrect.exceptions}</h3>
    {#each ['abbreviations', 'twoInitials'] as const as key}
      <div class="exceptions">
        <span class="head">{key === 'abbreviations' ? t().autoCorrect.abbreviations : t().autoCorrect.twoInitialsExceptions}</span>
        <div class="chips">
          {#each autoCorrectLists()[key] as word (word)}
            <span class="chip">{word}<button aria-label={`${t().autoCorrect.removeEntry} ${word}`} onclick={() => removeException(key, word)}>×</button></span>
          {/each}
        </div>
        <div class="add">
          <input
            class="text"
            bind:value={draft[key]}
            aria-label={key === 'abbreviations' ? t().autoCorrect.abbreviations : t().autoCorrect.twoInitialsExceptions}
            onkeydown={(e) => e.key === 'Enter' && addException(key)}
          />
          <button class="link" disabled={!draft[key].trim()} onclick={() => addException(key)}>{t().autoCorrect.addEntry}</button>
        </div>
      </div>
    {/each}

    <h3>{t().wordCompletion.title}</h3>
    <label class="row">
      <input
        type="checkbox"
        checked={wordCompletion().enabled && !volatile}
        disabled={volatile}
        onchange={(e) => setWordCompletion({ ...wordCompletion(), enabled: e.currentTarget.checked })}
      />
      <span>{t().wordCompletion.enabled} <em>{volatile ? t().wordCompletion.offUnstored : t().wordCompletion.hint}</em></span>
    </label>
    <label class="row">
      <input
        type="checkbox"
        checked={wordCompletion().appendSpace}
        onchange={(e) => setWordCompletion({ ...wordCompletion(), appendSpace: e.currentTarget.checked })}
      />
      <span>{t().wordCompletion.appendSpace}</span>
    </label>
    <label class="row">
      <input
        class="num"
        type="number"
        min="5"
        max="20"
        value={wordCompletion().minLength}
        onchange={(e) => setWordCompletion({ ...wordCompletion(), minLength: Number(e.currentTarget.value) })}
      />
      <span>{t().wordCompletion.minLength}</span>
    </label>
    <div class="row">
      <button
        class="link"
        disabled={!wordCompletion().words.length}
        onclick={() => setWordCompletion({ ...wordCompletion(), words: [] })}
      >{t().wordCompletion.clear}</button>
      <em>{t().wordCompletion.collected(wordCompletion().words.length)}</em>
    </div>

    <div class="actions">
      <button
        class="reset"
        onclick={() => {
          setAutoCorrect({ ...DEFAULT_AUTOCORRECT });
          resetLists();
          setWordCompletion({ ...DEFAULT_WORD_COMPLETION, words: wordCompletion().words });
        }}
      >{t().autoCorrect.reset}</button>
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
  h3 { font-size: 0.85rem; padding-top: 8px; border-top: 1px solid var(--color-border); }

  .row { display: flex; align-items: baseline; gap: 8px; cursor: pointer; }
  .row em { color: var(--color-text-muted); font-style: normal; }

  .entries { display: grid; grid-template-columns: 1fr 2fr auto; gap: 4px 8px; align-items: center; }
  /* The column names stay in view while the list scrolls under them; the empty third
     one too, so no row shows through beside them. */
  .entries > :is(.head, .head-end) {
    position: sticky; top: 0; z-index: 1; align-self: stretch;
    background: var(--color-surface); color: var(--color-text-muted);
    box-shadow: 0 4px 0 var(--color-surface);
  }
  .entries .cell { overflow-wrap: anywhere; }
  /* A list that scrolls by itself would give way to nothing in a low window. */
  .entries { flex-shrink: 0; max-height: 14rem; overflow-y: auto; }
  .pick { border: none; background: none; padding: 0; color: var(--color-text); font: inherit; text-align: start; cursor: pointer; }
  .pick:hover { text-decoration: underline; }
  .exceptions { display: flex; flex-direction: column; gap: 4px; }
  .exceptions .head { color: var(--color-text-muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; max-height: 6rem; overflow-y: auto; }
  .chip { display: inline-flex; align-items: center; gap: 2px; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 0 0 0 6px; }
  .chip button { border: none; background: none; color: var(--color-text-muted); padding: 0 5px; font: inherit; cursor: pointer; }
  .add { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
  .text {
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 2px 4px;
    font: inherit;
  }

  .num {
    width: 3.4rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 2px 4px;
    font: inherit;
  }

  .link {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    padding: 2px 8px;
    font: inherit;
    cursor: pointer;
  }
  .link:disabled { opacity: 0.5; cursor: default; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 6px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  .actions .reset { color: var(--color-text-muted); }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
