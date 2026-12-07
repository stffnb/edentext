<script lang="ts">
  import { AUTOCORRECT_KEYS, DEFAULT_AUTOCORRECT, type AutoCorrectOptions } from '../storage/autoCorrect';
  import { autoCorrect, autoCorrectEntries, setAutoCorrect, setAutoCorrectEntries } from '../storage/autoCorrect.svelte';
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

  // The user's own replacements: a new pair replaces an entry for the same text.
  let from = $state('');
  let to = $state('');
  function addEntry() {
    const f = from.trim();
    if (!f || !to) return;
    setAutoCorrectEntries([...autoCorrectEntries().filter((e) => e.from !== f), { from: f, to }]);
    from = '';
    to = '';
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
      <span></span>
      {#each autoCorrectEntries() as entry (entry.from)}
        <span class="cell">{entry.from}</span>
        <span class="cell">{entry.to}</span>
        <button class="link" onclick={() => setAutoCorrectEntries(autoCorrectEntries().filter((e) => e !== entry))}>{t().autoCorrect.removeEntry}</button>
      {/each}
      <input class="text" bind:value={from} aria-label={t().autoCorrect.entryFrom} onkeydown={(e) => e.key === 'Enter' && addEntry()} />
      <input class="text" bind:value={to} aria-label={t().autoCorrect.entryTo} onkeydown={(e) => e.key === 'Enter' && addEntry()} />
      <button class="link" disabled={!from.trim() || !to} onclick={addEntry}>{t().autoCorrect.addEntry}</button>
    </div>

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
  .entries .head { color: var(--color-text-muted); }
  .entries .cell { overflow-wrap: anywhere; }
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
