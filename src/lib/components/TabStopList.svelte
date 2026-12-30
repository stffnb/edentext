<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { formatLength, parseLength } from '../i18n/lengthUnit.svelte';
  import { LEADER_CHARS, type TabAlign, type TabStop } from '../editor/extensions/tabStops';
  import { t } from '../i18n/i18n.svelte';

  // A tab stop set to edit: each stop's alignment and leader, a typed one to add. The
  // Tabs dialog edits the paragraph's, the style manager a style's.
  let { stops, onchange }: { stops: TabStop[]; onchange: (next: TabStop[]) => void } = $props();

  let newPos = $state('');
  let newAlign = $state<TabAlign>('left');
  let newLeader = $state<string>('');

  const ALIGNS: TabAlign[] = ['left', 'center', 'right', 'decimal'];

  const write = (next: TabStop[]) => onchange([...next].sort((a, b) => a.pos - b.pos));

  /** Adds the typed stop, if the field holds a position. */
  export function add() {
    const pos = Math.round(parseLength(newPos) * 1000) / 1000;
    if (isNaN(pos) || pos <= 0) return;
    write([...stops.filter((s) => s.pos !== pos), { pos, align: newAlign, leader: newLeader || null }]);
    newPos = '';
  }
</script>

<div class="list" role="list">
  {#if stops.length === 0}
    <p class="empty">{t().tabsDialog.none}</p>
  {/if}
  {#each stops as s (s.pos)}
    <div class="stop" role="listitem">
      <span class="pos">{formatLength(s.pos, true)}</span>
      <select value={s.align} onchange={(e) => write(stops.map((x) => (x.pos === s.pos ? { ...x, align: (e.currentTarget as HTMLSelectElement).value as TabAlign } : x)))}>
        {#each ALIGNS as a}<option value={a}>{t().ruler.tabType[a]}</option>{/each}
      </select>
      <select value={s.leader ?? ''} onchange={(e) => write(stops.map((x) => (x.pos === s.pos ? { ...x, leader: (e.currentTarget as HTMLSelectElement).value || null } : x)))}>
        <option value="">{t().tabsDialog.noLeader}</option>
        {#each LEADER_CHARS as c}<option value={c}>{c.repeat(6)}</option>{/each}
      </select>
      <button class="remove" onclick={() => write(stops.filter((x) => x.pos !== s.pos))} title={t().common.remove} aria-label={t().common.remove}>×</button>
    </div>
  {/each}
</div>

<div class="stop new">
  <input type="text" inputmode="decimal" bind:value={newPos} placeholder={t().tabsDialog.position} onkeydown={(e) => e.key === 'Enter' && add()} />
  <select bind:value={newAlign}>{#each ALIGNS as a}<option value={a}>{t().ruler.tabType[a]}</option>{/each}</select>
  <select bind:value={newLeader}>
    <option value="">{t().tabsDialog.noLeader}</option>
    {#each LEADER_CHARS as c}<option value={c}>{c.repeat(6)}</option>{/each}
  </select>
  <button class="add" onclick={add}>{t().common.add}</button>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto; }
  .empty { color: var(--color-text-muted); margin: 0; }

  .stop { display: flex; align-items: center; gap: 8px; }
  .stop .pos { width: 72px; text-align: right; }

  .new { border-top: 1px solid var(--color-border); padding-top: 10px; }

  input, select, .add, .remove {
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }

  input { width: 72px; text-align: right; }
  select { flex: 1; min-width: 0; }
  .add, .remove { cursor: pointer; }
  .remove { width: 26px; padding: 0; color: var(--color-text-muted); }
  .add:hover, .remove:hover { background: var(--color-btn-hover); }
</style>
