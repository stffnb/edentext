<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { tick as rendered, untrack } from 'svelte';
  import Icon from './ribbon/Icon.svelte';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { askAutoText, refusedText } from './AutoTextSaveDialog.svelte';
  import { askText } from './PromptDialog.svelte';
  import { barItem } from './ribbon/pinEntries';
  import type { MenuEntry } from '../editor/contextMenuItems';
  import { autoTextFromSelection, insertAutoTextEntry } from '../editor/autoTextContent';
  import { locale, t, uiRtl } from '../i18n/i18n.svelte';
  import { autoTextClash, autoTextPreview, categoryNamed, freeName, groupEntries, searchEntries, type AutoTextEntry } from '../storage/autoText';
  import { addAutoText, autoTextEntries, removeAutoText, updateAutoText, type AutoTextOutcome } from '../storage/autoText.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';
  import { categoryCommand, moveCategory } from '../storage/autoTextCategories';
  import { pickText, templateOffer, type HostTemplate } from '../storage/hostConfig.svelte';
  import { copyOwnTemplate, deleteOwnTemplate, ownTemplateOffer, ownTemplates, paneTemplates } from '../storage/ownTemplates.svelte';
  import type { OwnTemplate } from '../storage/ownTemplates';
  import { clampPaneWidth, dockSide, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout } from '../storage/panes.svelte';
  import { categoryGroup, foldedGroups, setFoldedGroups } from '../storage/textLibrary.svelte';
  import { askRename, isolated, refusalText } from '../templates/own';
  import { TEMPLATES } from '../templates/registry';
  import type { TemplateEntry } from '../templates/types';

  // The AutoText entries by category and the templates New from Template offers, as one tree
  // beside the page: a click inserts an entry at the caret or opens a new document. Docked as
  // the reviewing panes. `bar`: there is a quick access bar to put a category on.
  let { editor, tick, bar, onPick, onPickHost, onPickOwn, onSaveTemplate, onManage, onClose }: {
    editor: Editor | null;
    tick: number;
    bar: boolean;
    onPick: (entry: TemplateEntry) => void;
    onPickHost: (entry: HostTemplate) => void;
    onPickOwn: (entry: OwnTemplate) => void;
    onSaveTemplate: () => void;
    onManage: () => void;
    onClose: () => void;
  } = $props();

  const MIN_WIDTH = 200;
  const layout = $derived(paneLayout('textLibrary'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('textLibrary', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  const m = () => t().textLibrary;
  const searchLabel = $derived(paneTemplates() ? m().search : t().autoText.search);
  const editable = $derived(tick >= 0 && !!editor?.isEditable && !restrictionMode());
  const hasSelection = $derived(tick >= 0 && !!editor && !editor.state.selection.empty);
  const own = $derived(ownTemplateOffer());
  const offer = $derived(templateOffer());
  let query = $state('');
  let notice = $state('');

  type Node = {
    key: string; label: string; tip?: string; children?: Node[]; count?: number;
    /** An empty section's word on how to fill it. */
    hint?: boolean;
    category?: string; text?: AutoTextEntry; template?: OwnTemplate; run?: () => void;
  };
  type Row = Node & { level: number; pos: number; size: number; open?: boolean };

  const TEXT = 'text', FORMS = 'templates', OWN = 't:own', REST = 't:rest';
  const searching = $derived(query.trim() !== '');
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const textNodes = $derived.by((): Node[] => {
    const entry = (e: AutoTextEntry): Node => ({ key: `e:${e.id}`, label: e.name, text: e, run: () => insert(e) });
    const groups = groupEntries(searchEntries(autoTextEntries(), query));
    if (!groups.length) return searching ? [] : [{ key: 'h:text', label: m().emptyText, hint: true }];
    if (groups.length === 1 && !groups[0].category) return groups[0].entries.map(entry);
    return groups.map((g) => ({ key: categoryGroup(g.category), label: g.category || t().autoText.noCategory, category: g.category || undefined, count: g.entries.length, children: g.entries.map(entry) }));
  });
  const templateNodes = $derived.by((): Node[] => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const hit = (n: Node) => { const text = plain(`${n.label}\n${n.tip ?? ''}`); return words.every((w) => text.includes(w)); };
    const mine = own.shown ? ownTemplates().map((e): Node => ({ key: `o:${e.id}`, label: e.name, template: e, run: () => onPickOwn(e) })).filter(hit) : [];
    const rest = [
      ...offer.items.map((e): Node => ({ key: `i:${e.id}`, label: pickText(e.name, locale()), tip: pickText(e.description, locale()), run: () => onPickHost(e) })),
      ...(offer.builtIn ? TEMPLATES : []).map((e): Node => ({ key: `b:${e.id}`, label: e.name(), tip: e.description(), run: () => onPick(e) })),
    ].filter(hit);
    if (!own.shown) return rest;
    const empty: Node[] = own.save && !searching && !mine.length ? [{ key: 'h:own', label: m().emptyTemplates, hint: true }] : [];
    return [
      ...(mine.length || empty.length ? [{ key: OWN, label: t().ownTemplates.title, count: mine.length, children: [...mine, ...empty] }] : []),
      ...(rest.length ? [{ key: REST, label: t().ownTemplates.others, count: rest.length, children: rest }] : []),
    ];
  });
  const roots = $derived([
    { key: TEXT, label: t().autoText.title, children: textNodes },
    ...(paneTemplates() ? [{ key: FORMS, label: m().templates, children: templateNodes }] : []),
  ].filter((n) => !searching || n.children.length) as Node[]);

  // A search shows its hits unfolded; what is folded meanwhile holds only for that search.
  let foldedHits = $state.raw<ReadonlySet<string>>(new Set());
  $effect(() => { void query; untrack(() => { foldedHits = new Set(); }); });
  const folded = $derived(searching ? foldedHits : new Set(foldedGroups()));
  const setFolded = (keys: Set<string>) => { if (searching) foldedHits = keys; else setFoldedGroups(keys); };
  function toggle(row: Row, open = !row.open) {
    const keys = new Set(folded);
    if (open) keys.delete(row.key); else keys.add(row.key);
    setFolded(keys);
  }
  const rows = $derived.by(() => {
    const out: Row[] = [];
    const add = (nodes: Node[], level: number) => nodes.forEach((n, i) => {
      const open = n.children && !folded.has(n.key);
      out.push({ ...n, level, pos: i + 1, size: nodes.length, open });
      if (open) add(n.children!, level + 1);
    });
    add(roots, 1);
    return out;
  });

  // Of a long tree only the rows in view are drawn; paddings keep the place of the others.
  const DRAW_ALL = 200, SPARE = 12;
  const rowHeight = $derived({ small: 23, medium: 26, large: 32 }[layout.size]);
  let scroller = $state<HTMLElement>();
  let tree = $state<HTMLElement>();
  let height = $state(0);
  let first = $state(0);
  let fit = $state(60);
  const windowed = $derived(rows.length > DRAW_ALL);
  const from = $derived(windowed ? Math.max(0, Math.min(first, rows.length - fit) - SPARE) : 0);
  const to = $derived(windowed ? Math.min(rows.length, first + fit + SPARE) : rows.length);
  function look() {
    if (!scroller || !windowed) return;
    const row = scroller.scrollHeight / rows.length;
    const next = Math.floor(scroller.scrollTop / row);
    const focused = tree !== document.activeElement && !!tree?.contains(document.activeElement);
    fit = Math.ceil(scroller.clientHeight / row) + 1;
    first = next;
    // The row with the keys may leave the drawn part; the tree then holds them for it.
    if (focused) void rendered().then(() => { if (!tree?.contains(document.activeElement)) tree?.focus({ preventScroll: true }); });
  }
  $effect(() => { void [rows.length, height, rowHeight]; untrack(() => void rendered().then(look)); });

  let activeKey = $state('');
  const at = $derived(Math.max(0, rows.findIndex((r) => r.key === activeKey)));
  const rowEl = (key: string) => tree?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  async function focusRow(i: number) {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!row) return heading?.focus();
    const index = rows.indexOf(row);
    activeKey = row.key;
    if (scroller && windowed && (index < from || index >= to)) {
      scroller.scrollTop = Math.max(0, index - fit / 2) * scroller.scrollHeight / rows.length;
      look();
    }
    await rendered();
    const el = rowEl(row.key);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  }
  /** Shows an entry, its groups unfolded, with the keys on it. */
  async function goTo(key: string, ...groups: string[]) {
    query = '';
    await rendered();
    if (groups.some((g) => folded.has(g))) setFolded(new Set([...folded].filter((k) => !groups.includes(k))));
    await rendered();
    const i = rows.findIndex((r) => r.key === key);
    if (i >= 0) await focusRow(i);
  }

  function insert(entry: AutoTextEntry) {
    if (editable) notice = insertAutoTextEntry(editor, entry) ? '' : t().autoText.cannotInsert;
  }
  async function stored(change: Promise<AutoTextOutcome>): Promise<boolean> {
    const done = await change;
    notice = done === 'stored' ? '' : refusedText(done);
    return done === 'stored';
  }
  const showEntry = (name: string) => {
    const e = autoTextEntries().find((x) => x.name === name);
    return e && goTo(`e:${e.id}`, TEXT, categoryGroup(e.category));
  };

  async function rename(row: Row) {
    const { text, template, category, key } = row;
    if (template) await askRename(template);
    else if (category !== undefined) {
      const typed = (await askText(t().autoText.renameCategory, category))?.trim();
      if (!typed || typed === category) return;
      const name = categoryNamed(autoTextEntries().filter((e) => e.category !== category), typed);
      if (await stored(moveCategory(category, name))) return goTo(categoryGroup(name));
    } else if (text) {
      for (let value = text.name; ;) {
        const name = (await askText(t().autoText.name, value))?.trim();
        if (!name || name === text.name) break;
        if (!autoTextClash(autoTextEntries(), name, '', text.id).name) { await stored(updateAutoText([text.id], { name })); break; }
        alert(t().autoText.nameTaken);
        value = name;
      }
    }
    await rendered();
    const i = rows.findIndex((r) => r.key === key);
    if (i >= 0) await focusRow(i);
  }
  async function duplicate({ text, template }: Row) {
    if (template) {
      const done = await copyOwnTemplate(template.id);
      return done.ok ? goTo(`o:${done.id}`, FORMS, OWN) : alert(refusalText(done.why));
    }
    if (!text) return;
    // A shortcut names one entry only, so the copy has none.
    const name = freeName(text.name, new Set(autoTextEntries().map((e) => e.name)));
    if (await stored(addAutoText([{ name, shortcut: '', category: text.category, content: text.content }]))) await showEntry(name);
  }
  async function remove(row: Row) {
    const { text, template, category } = row;
    const i = rows.findIndex((r) => r.key === row.key);
    if (template) {
      if (!confirm(t().ownTemplates.confirmDelete(isolated(template.name)))) return;
      const why = await deleteOwnTemplate(template.id);
      if (why) return alert(refusalText(why));
    } else if (category !== undefined) {
      if (!confirm(`${t().autoText.deleteCategory}: ${isolated(category)}\n${t().autoText.deleteCategoryConfirm}`) || !await stored(moveCategory(category, ''))) return;
    } else if (!text || !confirm(m().confirmDelete(isolated(text.name))) || !await stored(removeAutoText([text.id]))) return;
    await rendered();
    await focusRow(i);
  }
  async function saveSelection() {
    const name = await askAutoText(autoTextFromSelection(editor));
    if (name) await showEntry(name);
  }

  const can = (row: Row) => ({ change: !!row.text || !!row.template, copy: !!row.text || (!!row.template && own.save) });
  function menuOf(row: Row): MenuEntry[] {
    if (row.category !== undefined) {
      const id = categoryCommand(row.category);
      return [
        // Longer ids are not kept (`cleanIds`).
        ...(bar && id.length <= 200 ? [barItem(id), { kind: 'sep' } as const] : []),
        { kind: 'item', label: t().autoText.renameCategory, run: () => void rename(row) },
        { kind: 'item', label: t().autoText.deleteCategory, run: () => void remove(row) },
      ];
    }
    if (!row.run) return [];
    const { change, copy } = can(row);
    return [
      { kind: 'item', label: row.text ? t().common.insert : t().templates.title, strong: true, disabled: !!row.text && !editable, run: row.run },
      ...(change ? [
        { kind: 'sep' },
        { kind: 'item', label: t().ownTemplates.rename, hint: 'F2', run: () => void rename(row) },
        { kind: 'item', label: m().copy, disabled: !copy, run: () => void duplicate(row) },
        { kind: 'item', label: t().browserDocs.delete, run: () => void remove(row) },
      ] as MenuEntry[] : []),
    ];
  }
  let menu = $state.raw<{ items: MenuEntry[]; x: number; y: number; from: HTMLElement } | null>(null);
  function openMenu(row: Row, from: HTMLElement, x = 0, y = 0) {
    const items = menuOf(row);
    if (!items.length) return;
    const box = from.getBoundingClientRect();
    activeKey = row.key;
    menu = { items, from, x: x || (uiRtl() ? box.right : box.left), y: y || box.bottom + 2 };
  }
  function closeMenu() {
    const from = menu?.from;
    menu = null;
    queueMicrotask(() => { if (!document.activeElement || document.activeElement === document.body) from?.focus(); });
  }

  function activate(row: Row) {
    if (row.children) toggle(row);
    else row.run?.();
  }

  function onkeydown(e: KeyboardEvent) {
    const row = rows[at];
    if (!row || e.ctrlKey || e.metaKey || e.altKey) return;
    const button = (e.target as HTMLElement).closest('button');
    const buttons = [...(rowEl(row.key)?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const go = uiRtl() ? -step : step;
    const parent = rows.findLastIndex((r, i) => i < at && r.level < row.level);
    if (button) {
      // Across the row's own buttons, and back to the row before the first.
      if (go) { const next = buttons.indexOf(button) + go; if (next < 0) void focusRow(at); else buttons[next]?.focus(); }
      else if (e.key === 'Escape') void focusRow(at);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') void focusRow(at + (e.key === 'ArrowDown' ? 1 : -1));
      else return;
    } else if (e.key === 'ArrowDown') void focusRow(at + 1);
    else if (e.key === 'ArrowUp') { if (at) void focusRow(at - 1); else search?.focus(); }
    else if (e.key === 'Home') void focusRow(0);
    else if (e.key === 'End') void focusRow(rows.length - 1);
    else if (go > 0) {
      if (row.children && !row.open) toggle(row, true);
      else if (row.children?.length) void focusRow(at + 1);
      else buttons[0]?.focus();
    } else if (go < 0) {
      if (row.open) toggle(row, false);
      else if (parent >= 0) void focusRow(parent);
    } else if (e.key === 'Enter' || e.key === ' ') activate(row);
    else if (e.key === 'F2' && (can(row).change || row.category !== undefined)) void rename(row);
    else if (e.key === 'Delete' && (can(row).change || row.category !== undefined)) void remove(row);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function searchKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); void focusRow(0); }
    else if (e.key === 'Enter') {
      // The first hit, not the group it stands in.
      const i = searching ? rows.findIndex((r) => r.run) : -1;
      if (i >= 0) { e.preventDefault(); void focusRow(i); }
    }
  }

  function optionItems(): MenuEntry[] {
    const groups = roots.flatMap((n) => [n, ...(n.children ?? [])]).filter((n) => n.children).map((n) => n.key);
    return [
      { kind: 'item', label: t().navigator.expandAll, run: () => setFolded(new Set()) },
      { kind: 'item', label: t().navigator.collapseAll, run: () => setFolded(new Set(groups)) },
      { kind: 'sep' },
      { kind: 'item', label: t().autoText.manage, run: onManage },
      { kind: 'sep' },
      ...layoutItems(layout, setLayout),
    ];
  }

  let heading = $state<HTMLHeadingElement>();
  let search = $state<HTMLInputElement>();
  const tipOf = (row: Row) => (row.text ? `${row.label}\n${autoTextPreview(row.text, 300)}` : row.tip ? `${row.label}\n${row.tip}` : row.label);
</script>

{#snippet act(id: string, icon: 'pencil' | 'copy' | 'trash', label: string, row: Row, run: (row: Row) => unknown)}
  <button class="act" data-act={id} tabindex={rows[at]?.key === row.key ? 0 : -1} title={label} aria-label={`${label}: ${row.label}`} onclick={() => { activeKey = row.key; void run(row); }}><Icon name={icon} size={14} /></button>
{/snippet}

<aside class="lib-pane ui-zoom size-{layout.size}" class:left aria-labelledby="lib-pane-title" style:flex-basis="{width}px" style:--row="{rowHeight}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={m().paneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <h2 class="title" id="lib-pane-title" tabindex="-1" bind:this={heading}>{paneTemplates() ? m().title : t().autoText.title}</h2>
    <PaneOptions label={m().options} {left} items={optionItems} />
    <button class="close" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>
  <input class="search" type="search" bind:this={search} bind:value={query} onkeydown={searchKey} dir="auto" placeholder={searchLabel} aria-label={searchLabel} />
  <p class="notice" role="status">{notice || (searching && !rows.length ? m().noMatch : '')}</p>
  <div class="body" bind:this={scroller} bind:clientHeight={height} onscroll={look}>
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div role="tree" aria-labelledby="lib-pane-title" bind:this={tree} tabindex={windowed && (at < from || at >= to) ? 0 : -1} {onkeydown}
      style:padding-top="{from * rowHeight}px" style:padding-bottom="{(rows.length - to) * rowHeight}px">
      {#each rows.slice(from, to) as row (row.key)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div class="row" class:root={row.level === 1} class:group={!!row.children} class:hint={row.hint} role="treeitem" data-key={row.key} style:--level={row.level - 1}
          aria-level={row.level} aria-posinset={row.pos} aria-setsize={row.size} aria-expanded={row.children ? !!row.open : undefined} aria-selected="false" aria-label={row.label}
          aria-disabled={(row.text && !editable) || undefined} tabindex={rows[at]?.key === row.key ? 0 : -1} title={row.hint ? undefined : tipOf(row)}
          onfocus={() => (activeKey = row.key)}
          onclick={(e) => { if (!(e.target as Element).closest('button')) { activeKey = row.key; activate(row); } }}
          oncontextmenu={(e) => { if (menuOf(row).length) { e.preventDefault(); openMenu(row, e.currentTarget, e.clientX, e.clientY); } }}>
          {#if row.children}
            <svg class="twist icon-flip" class:open={row.open} width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.5 2l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
          {/if}
          <span class="label doc-quote" dir="auto">{row.label}</span>
          {#if row.text?.shortcut}<bdi class="muted key">{row.text.shortcut}</bdi>{/if}
          {#if row.count}<span class="muted">{row.count}</span>{/if}
          {#if row.key === TEXT}
            <button class="act keep" data-act="saveText" tabindex={rows[at]?.key === row.key ? 0 : -1} disabled={!hasSelection} aria-label={t().autoText.saveSelection}
              title={hasSelection ? t().autoText.saveSelection : `${t().autoText.saveSelection}\n${t().autoText.needsSelection}`} onmousedown={(e) => e.preventDefault()} onclick={saveSelection}>{@render plus()}</button>
          {:else if row.key === FORMS && own.save}
            <button class="act keep" data-act="saveTemplate" tabindex={rows[at]?.key === row.key ? 0 : -1} disabled={!editor} aria-label={t().ownTemplates.saveAs} title={t().ownTemplates.saveAs} onclick={onSaveTemplate}>{@render plus()}</button>
          {:else if row.category !== undefined}
            <button class="act" data-act="category" tabindex={rows[at]?.key === row.key ? 0 : -1} aria-haspopup="menu" aria-label={`${m().more}: ${row.label}`} title={m().more} onclick={(e) => openMenu(row, e.currentTarget)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="12.5" cy="8" r="1.3" /></svg>
            </button>
          {:else if can(row).change}
            {@render act('rename', 'pencil', t().ownTemplates.rename, row, rename)}
            {#if can(row).copy}{@render act('copy', 'copy', m().copy, row, duplicate)}{/if}
            {@render act('delete', 'trash', t().browserDocs.delete, row, remove)}
          {/if}
        </div>
      {/each}
    </div>
  </div>
</aside>
{#if menu}
  <div class="menu-layer"><ContextMenu top={menu.y} left={menu.x} items={menu.items} onClose={closeMenu} /></div>
{/if}

{#snippet plus()}
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M7 2.5v9M2.5 7h9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
{/snippet}

<style>
  .lib-pane {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 0 0 260px;
    min-width: 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    --pane-text: 0.8rem;
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  .lib-pane.left { order: -2; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  header { display: flex; align-items: center; gap: 6px; padding-block: 6px; padding-inline: 10px 6px; border-bottom: 1px solid var(--color-border); }
  .title { flex: 1; min-width: 0; margin: 0; font-size: inherit; font-weight: 600; outline: none; }
  .close { border: 1px solid transparent; border-radius: var(--radius); background: none; color: var(--color-text-muted); padding: 2px 6px; font: inherit; cursor: pointer; }
  .close:hover { background: var(--color-btn-hover); color: var(--color-text); }
  .search { flex: none; margin: 6px 10px; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .notice { margin: 0; padding: 0 10px 6px; color: var(--color-text-muted); }
  .notice:empty { display: none; }

  .body { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; border-top: 1px solid var(--color-border); font-size: var(--pane-text); }
  [role='tree'] { outline: none; }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: var(--row);
    /* An entry's text stands under its group's, past the group's arrow. */
    padding-inline: calc(6px + 14px * var(--level) + 14px) 6px;
    cursor: pointer;
  }
  .row.group { padding-inline-start: calc(6px + 14px * var(--level)); font-weight: 600; }
  .row.root { background: var(--color-bg); }
  .row:hover { background: var(--color-btn-hover); }
  .row:focus-visible, .act:focus-visible, .close:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
  .row[aria-disabled] { cursor: default; }
  .row[aria-disabled] .label { opacity: 0.5; }
  .row.hint { height: auto; padding-block: 5px; color: var(--color-text-muted); cursor: default; }
  .row.hint:hover { background: none; }
  .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint .label { white-space: normal; }
  .muted { flex: none; color: var(--color-text-muted); font-weight: 400; font-size: 0.92em; }
  .key { max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .twist { flex: none; color: var(--color-text-muted); }
  .twist.open { transform: rotate(90deg); }
  .act { display: none; flex: none; align-items: center; border: 0; border-radius: var(--radius); background: none; color: var(--color-text-muted); padding: 3px; font: inherit; cursor: pointer; }
  .act.keep, .row:hover .act, .row:focus-within .act { display: inline-flex; }
  .act:hover:not(:disabled) { background: color-mix(in srgb, var(--color-text) 12%, transparent); color: var(--color-text); }
  .act:disabled { opacity: 0.4; cursor: default; }
  .row:is(:hover, :focus-within) .key { display: none; }
  @media (hover: none) { .act { display: inline-flex; } }
  .menu-layer { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .menu-layer :global(.cm-menu) { pointer-events: auto; }
</style>
