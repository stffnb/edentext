<script lang="ts">
  import type { MenuField } from '../frameCommands';

  // Number fields inside a ribbon or island menu, two to a row in one grid so the boxes
  // line up. A field applies on Enter or blur; typing leaves the menu open.
  let { fields, disabled = false, hint, island = false }: { fields: MenuField[]; disabled?: boolean; hint?: string; island?: boolean } = $props();
</script>

<div class="mf-grid" class:island>
  {#each fields as f (f.cmd)}
    <label class="mf-field" data-cmd={f.cmd} title={disabled ? hint : undefined}>
      <span>{f.label}</span>
      <input type="number" value={f.value} step={f.step} min={f.min} max={f.max} {disabled}
        onchange={(e) => f.set(e.currentTarget.value)} />
    </label>
  {/each}
</div>

<style>
  .mf-grid { display: grid; grid-template-columns: auto auto; gap: 4px 12px; padding: 4px 10px 6px; }
  .mf-field { display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  .mf-field > span { flex: 1; }
  .mf-field input {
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
  .mf-field input::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }
  .mf-field input:focus { outline: none; border-color: var(--w-accent); }
  .mf-field:has(input:disabled) { opacity: 0.5; }
  .island .mf-field { font: 0.72rem var(--font-sans); color: var(--color-text); }
  .island .mf-field input { height: 1.5rem; border-color: var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); font-size: 0.8rem; }
  .island .mf-field input:focus { border-color: var(--color-primary); }
</style>
