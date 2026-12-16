<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';
  import { searchSettings, type SettingEntry } from './settingsIndex';

  // Settings' search box: the settings of every shown section matching the query, as a
  // list under the box. Arrows walk it, Enter picks; Escape empties a filled box and
  // leaves an empty one's Escape to the dialog.
  let { entries, onPick }: { entries: SettingEntry[]; onPick: (e: SettingEntry) => void } = $props();
  let query = $state('');
  let active = $state(0);
  let input = $state<HTMLInputElement>();
  let hits = $derived(searchSettings(query, entries, t()));
  let listed = $derived(!!query.trim());

  $effect(() => {
    void query;
    active = 0;
  });

  /** Empties the box and focuses it, as the dialog does on each opening. */
  export function reset() {
    query = '';
    input?.focus();
  }

  function pick(e: SettingEntry) {
    query = '';
    onPick(e);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      e.stopPropagation();
      query = '';
    } else if (!listed || !hits.length) return;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      document.getElementById(`settings-hit-${active}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(hits[active]);
    }
  }
</script>

<div class="search">
  <input
    bind:this={input}
    bind:value={query}
    type="search"
    spellcheck="false"
    autocomplete="off"
    placeholder={t().settings.searchPlaceholder}
    aria-label={t().settings.searchPlaceholder}
    role="combobox"
    aria-expanded={listed}
    aria-controls="settings-hits"
    aria-autocomplete="list"
    aria-activedescendant={listed && hits.length ? `settings-hit-${active}` : undefined}
    onkeydown={onKeydown}
  />
  {#if listed}
    <ul id="settings-hits" role="listbox" aria-label={t().settings.searchPlaceholder}>
      {#each hits as hit, i (hit.id)}
        <!-- Picked on mousedown, before the box's blur; the box keeps the keys. -->
        <li id="settings-hit-{i}" role="option" aria-selected={i === active} class:active={i === active}
          onmousedown={(e) => { e.preventDefault(); pick(hit); }} onmousemove={() => (active = i)}>
          <span class="label">{hit.label(t())}</span>
          <span class="where">{t().settings.sections[hit.section]}{#if hit.aside} · <kbd>{hit.aside()}</kbd>{/if}</span>
        </li>
      {:else}
        <li class="none" role="presentation">{t().settings.noMatches}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search { position: relative; }
  input {
    width: 100%;
    box-sizing: border-box;
    padding: 6px 10px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
  }
  /* Chromium and WebKit keep room for their clear button at the right end, so the
     placeholder stopped short of the edge. Escape clears the box. */
  input::-webkit-search-cancel-button, input::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
  input::placeholder { text-overflow: clip; }
  input:focus-visible { outline: 2px solid var(--w-accent); outline-offset: -1px; }
  ul {
    position: absolute;
    z-index: 3;
    top: calc(100% + 4px);
    inset-inline-start: 0;
    width: max(100%, min(340px, calc(100vw / var(--zoomed, 1) - 48px)));
    max-height: 320px;
    overflow-y: auto;
    margin: 0;
    padding: 4px;
    list-style: none;
    background: var(--color-surface);
    border: 1px solid var(--w-border-strong);
    border-radius: 8px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 20%);
  }
  li {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 10px;
    border-radius: 5px;
    cursor: pointer;
  }
  li.active { background: var(--w-accent-soft); }
  .label { font-weight: 500; }
  .where { color: var(--color-text-muted); font-size: 0.76rem; }
  kbd { font: inherit; }
  li.none { cursor: default; color: var(--color-text-muted); }
</style>
