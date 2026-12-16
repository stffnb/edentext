<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { MenuField } from '../frameCommands';

  // Number fields and lists inside a ribbon or island menu, two to a row in one grid so the
  // boxes line up (`stacked`: one to a row). A field applies on Enter or blur, a list on choosing; the menu stays open.
  let { fields, disabled = false, hint, island = false, stacked = false }: { fields: MenuField[]; disabled?: boolean; hint?: string; island?: boolean; stacked?: boolean } = $props();
</script>

<div class="mf-grid" class:island class:stacked>
  {#each fields as f (f.cmd)}
    {@const off = disabled || !!f.disabled}
    <label class="mf-field" data-cmd={f.cmd} title={disabled ? hint : f.disabled ? f.hint : undefined}>
      <span>{f.label}</span>
      {#if f.options}
        <select value={f.value} disabled={off} onchange={(e) => f.set(e.currentTarget.value)}>
          {#each f.options as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      {:else}
        <input type="number" value={f.value} step={f.step} min={f.min} max={f.max} disabled={off}
          onchange={(e) => f.set(e.currentTarget.value)} />
      {/if}
    </label>
  {/each}
</div>

<style>
  .mf-grid { display: grid; grid-template-columns: auto auto; gap: 4px 12px; padding: 4px 10px 6px; }
  .mf-grid.stacked { grid-template-columns: auto; }
  .mf-field { display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  .mf-field > span { flex: 1; }
  .mf-field input, .mf-field select {
    width: 54px;
    height: 22px;
    padding: 0 1px 0 4px;
    border: 1px solid var(--w-border-strong);
    border-radius: 3px;
    background: var(--w-surface);
    color: var(--w-text);
    font: inherit;
    text-align: right;
  }
  .mf-field select { width: auto; max-width: 9rem; padding: 0 2px; text-align: start; }
  .mf-field input::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }
  .mf-field input:focus, .mf-field select:focus { outline: none; border-color: var(--w-accent); }
  .mf-field:has(:disabled) { opacity: 0.5; }
  .island .mf-field { font: 0.72rem var(--font-sans); color: var(--color-text); }
  .island .mf-field input, .island .mf-field select { height: 1.5rem; border-color: var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); font-size: 0.8rem; }
  .island .mf-field input:focus, .island .mf-field select:focus { border-color: var(--color-primary); }
</style>
