<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import CommandFace from './CommandFace.svelte';
  import { CONTEXTUAL, RIBBON_COMMANDS, TABS, score, norm, type RibbonCommand, type Tab } from './commands';
  import { MAX_COMMANDS, isFull, movedCommand, withCommand, withoutCommand } from './commandLists';
  import { t } from '../../i18n/i18n.svelte';
  import en from '../../i18n/locales/en';

  // One list of commands and what it is filled from: everything on offer by tab on the left,
  // the chosen ones in order on the right. Knows nothing of where the list is used; an id
  // that is not on offer now stays in it unseen.
  let { available, commands, onChange, heading }: {
    available: readonly RibbonCommand[];
    commands: readonly string[];
    onChange: (next: string[]) => void;
    heading: string;
  } = $props();

  let query = $state('');
  let left = $state('');
  let right = $state('');
  let leftList = $state<HTMLElement>();
  let rightList = $state<HTMLElement>();

  const byId = $derived(new Map(available.map((c) => [c.id, c])));
  const tabOfCommand = (c: RibbonCommand): Tab | 'file' => (c.tab === null ? 'file' : [c.tab].flat()[0]);
  const via = (c: RibbonCommand) => { const menu = c.via && RIBBON_COMMANDS.find((x) => x.id === c.via); return menu ? menu.label(t()) : ''; };
  const matches = (c: RibbonCommand, q: string) => [t(), en].some((m) => score(q, c.label(m)) || (c.alt && score(q, c.alt(m))));
  const groups = $derived.by(() => {
    const q = norm(query.trim());
    const hits = q ? available.filter((c) => matches(c, q)) : available;
    return (['file', ...TABS, ...CONTEXTUAL] as const)
      .map((tab) => ({ tab, commands: hits.filter((c) => tabOfCommand(c) === tab) }))
      .filter((g) => g.commands.length);
  });
  const rows = $derived(groups.flatMap((g) => g.commands.map((c) => c.id)));
  const chosen = $derived(commands.map((id) => byId.get(id)).filter((c) => !!c));
  const picked = $derived(rows.includes(left) ? left : rows[0] ?? '');
  const current = $derived(chosen.some((c) => c.id === right) ? right : chosen[0]?.id ?? '');
  const place = $derived(chosen.findIndex((c) => c.id === current));
  const full = $derived(isFull(commands));
  const canAdd = $derived(!!picked && !commands.includes(picked) && !full);

  function add() {
    if (!canAdd) return;
    const id = picked;
    onChange(withCommand(commands, id, current));
    right = id;
  }
  function remove() {
    if (!current) return;
    const next = chosen[place + 1] ?? chosen[place - 1];
    onChange(withoutCommand(commands, current));
    right = next?.id ?? '';
  }
  function move(step: 1 | -1) {
    right = current;
    onChange(movedCommand(commands, current, step, (id) => byId.has(id)));
  }

  // The selected row stays in view, however it was selected.
  $effect(() => {
    void [picked, current, commands];
    void tick().then(() => {
      for (const l of [leftList, rightList]) l?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    });
  });

  function walk(e: KeyboardEvent, ids: string[], from: string, pick: (id: string) => void, act: () => void, own = false) {
    const i = ids.indexOf(from);
    const to = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: ids.length - 1 } as Record<string, number>)[e.key];
    if (own && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) move(e.key === 'ArrowDown' ? 1 : -1);
    else if (to !== undefined) pick(ids[Math.max(0, Math.min(ids.length - 1, to))] ?? '');
    else if (own ? e.key === 'Delete' || e.key === 'Backspace' : e.key === 'Enter' || e.key === ' ') act();
    else return;
    e.preventDefault();
  }
</script>

{#snippet row(c: RibbonCommand, on: boolean, side: string, pick: () => void, act: () => void)}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="row" class:selected={on} id="cmd-{side}-{c.id}" data-choice={c.id} role="option" tabindex="-1" aria-selected={on} title={c.label(t())}
    onclick={pick} ondblclick={() => { pick(); act(); }}>
    <span class="face"><CommandFace id={c.id} /></span>
    <span class="text">{c.label(t())}</span>
    {#if via(c)}<span class="muted">{via(c)}</span>{/if}
  </div>
{/snippet}

<div class="cols">
  <div class="side">
    <input type="search" bind:value={query} dir="auto" placeholder={t().quickAccess.search} aria-label={t().quickAccess.search}
      onkeydown={(e) => { if (!['Home', 'End', ' '].includes(e.key)) walk(e, rows, picked, (id) => (left = id), add); }} />
    <div class="list" role="listbox" tabindex="0" bind:this={leftList} data-list="all" aria-label={t().quickAccess.commands}
      aria-activedescendant={picked ? `cmd-all-${picked}` : undefined} onkeydown={(e) => walk(e, rows, picked, (id) => (left = id), add)}>
      {#each groups as g (g.tab)}
        <div role="group" aria-label={t().ribbon.tabs[g.tab]}>
          <div class="cat" aria-hidden="true">{t().ribbon.tabs[g.tab]}</div>
          {#each g.commands as c (c.id)}{@render row(c, picked === c.id, 'all', () => (left = c.id), add)}{/each}
        </div>
      {:else}<p class="empty">{t().quickAccess.noMatch}</p>{/each}
    </div>
  </div>
  <div class="between">
    <button data-customize="add" disabled={!canAdd} title={full ? t().quickAccess.full(MAX_COMMANDS) : undefined} onclick={add}>{t().common.add}</button>
    <button data-customize="remove" disabled={!current} onclick={remove}>{t().common.remove}</button>
  </div>
  <div class="side">
    <div class="head"><span>{heading}</span>
      <button class="icon up" data-customize="up" disabled={place <= 0} title={t().quickAccess.up} aria-label={t().quickAccess.up} onclick={() => move(-1)}><Icon name="chevronDown" size={14} /></button>
      <button class="icon" data-customize="down" disabled={place < 0 || place === chosen.length - 1} title={t().quickAccess.down} aria-label={t().quickAccess.down} onclick={() => move(1)}><Icon name="chevronDown" size={14} /></button>
    </div>
    <div class="list" role="listbox" tabindex="0" bind:this={rightList} data-list="chosen" aria-label={heading}
      aria-activedescendant={current ? `cmd-chosen-${current}` : undefined} onkeydown={(e) => walk(e, chosen.map((c) => c.id), current, (id) => (right = id), remove, true)}>
      {#each chosen as c (c.id)}{@render row(c, current === c.id, 'chosen', () => (right = c.id), remove)}{/each}
    </div>
    <button class="clear" data-customize="clear" disabled={!commands.length} onclick={() => onChange([])}>{t().quickAccess.clear}</button>
  </div>
</div>

<style>
  .cols { display: flex; gap: 10px; height: 400px; max-height: 60vh; }
  .side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  input { height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .list { flex: 1; min-height: 0; overflow-y: auto; border: 1px solid var(--color-border); border-radius: var(--radius); }
  .cat { position: sticky; top: 0; z-index: 1; padding: 5px 8px; border-bottom: 1px solid var(--color-border); background: var(--color-surface); font-weight: 600; }
  .row { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; cursor: default; user-select: none; }
  .row:hover { background: var(--color-btn-hover); }
  .row.selected { background: color-mix(in srgb, var(--color-primary) 15%, transparent); }
  .face { display: inline-flex; justify-content: center; flex: none; width: 18px; }
  .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .muted, .empty { color: var(--color-text-muted); font-size: 0.78rem; }
  .muted { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .empty { margin: 0; padding: 8px; }
  .between { display: flex; flex-direction: column; justify-content: center; gap: 8px; }
  .between button, .clear { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 12px; font: inherit; cursor: pointer; }
  .clear { align-self: flex-start; }
  .head { display: flex; align-items: center; gap: 2px; height: 28px; font-weight: 600; }
  .head span { flex: 1; }
  .icon { display: inline-flex; padding: 5px; border: none; border-radius: var(--radius); background: none; color: var(--color-text); cursor: pointer; }
  .up :global(svg) { transform: rotate(180deg); }
  button:hover:not(:disabled) { background: var(--color-btn-hover); }
  button:disabled { opacity: 0.5; cursor: default; }
  @media (max-width: 640px) {
    .cols { flex-direction: column; height: auto; max-height: none; }
    .list { flex: none; height: 24vh; }
    .between { flex-direction: row; }
  }
</style>
