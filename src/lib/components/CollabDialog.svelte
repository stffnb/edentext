<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  export type CollabNotice = 'unreachable' | 'failing' | 'unkept' | 'unwritten' | 'missing' | 'dropped' | 'loading' | 'loadingFonts';
</script>

<script lang="ts">
  import type { SessionView } from '../collab/session';
  import { loadRetention } from '../storage/docScope';
  import { t } from '../i18n/i18n.svelte';
  import { userName } from '../storage/userName.svelte';
  import { MAX_NAME } from '../collab/names';
  import { renameCollab } from '../collab/appSession.svelte';
  import { follow, following, jumpTo, whereIs } from '../collab/presence.svelte';
  import Icon from './ribbon/Icon.svelte';

  // Starting a shared session, its link, who is there, and leaving (docs/architecture/collab.md).
  // A joiner that has the document is asked whether to keep it (`asking`); `opening` asks
  // before another document opens here alone. `notice` tells, beside the status bar, of what
  // does not stop editing, so no dialog covers the page while someone types. Whoever starts
  // or joins without a name is asked for one once (`naming` for a joiner); none is a guest.
  let { open = $bindable(false), asking = $bindable(false), opening = $bindable(false), naming = $bindable(false), notice = $bindable(null), view, onStart, onNamed, onLeave }: {
    open?: boolean;
    asking?: boolean;
    opening?: boolean;
    naming?: boolean;
    notice?: CollabNotice | null;
    view: SessionView | null;
    onStart: (name?: string) => void;
    onNamed: (name: string) => void;
    onLeave: (choice: 'keep' | 'discard' | null) => void;
  } = $props();

  // What no one here could send: pictures and fonts, each in its own words.
  const lacks = (v: SessionView) => [v.missing ? t().collab.missing(v.missing) : '', v.missingFonts ? t().collab.missingFonts(v.missingFonts) : ''].filter(Boolean).join(' ');
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let copied = $state<'edit' | 'view' | null>(null);
  let hadDoc = $state(false);
  let storesNothing = $state(false);
  let draft = $state('');
  let asked = $state(false);

  $effect(() => {
    if (view?.status === 'live') hadDoc = true;
  });

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { copied = null; storesNothing = loadRetention() === 'none'; draft = userName(); asked = !userName(); el.showModal(); }
    else if (!open && el.open) el.close();
  });

  /** Leaves as the dialog's Leave button does, asking a joiner first whether to keep a copy. */
  export function leave() {
    if (view?.keeps) onLeave(null);
    else if (hadDoc) asking = true;
    else onLeave('discard');
  }

  async function copy(which: 'edit' | 'view', text: string) {
    try { await navigator.clipboard.writeText(text); copied = which; } catch { /* the field stays selectable */ }
  }
  // A reader's `link` is the read link, so it is offered only that one.
  const links = $derived(!view || view.status === 'invalid' ? []
    : view.reading ? [{ which: 'view' as const, url: view.link }]
    : [{ which: 'edit' as const, url: view.link }, { which: 'view' as const, url: view.viewLink }]);
  // What a newcomer should know before starting: the encryption, the two links, no storage.
  const FACTS = [{ key: 'lock', icon: 'lock' }, { key: 'links', icon: 'link' }, { key: 'store', icon: 'people' }] as const;
  const unwritten = $derived(!!view?.reading && view.status === 'live' && !view.peers.length);
</script>

<!-- `ask`: the first time, with what the name is for; else a field that renames at once. -->
{#snippet nameField(ask: boolean)}
  <label class="name">
    <span>{t().collab.yourName}</span>
    <input data-field="collabName" maxlength={MAX_NAME * 4} bind:value={draft} placeholder={ask ? t().collab.guestHint : ''}
      onchange={() => !ask && renameCollab(draft)} onkeydown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (!ask) renameCollab(draft); else if (naming) open = false; else onStart(draft); }} />
  </label>
  {#if ask}<p class="muted">{storesNothing ? t().collab.nameHintOnce : t().collab.nameHint}</p>{/if}
{/snippet}

<dialog
  bind:this={dialogEl}
  onclose={() => { open = false; asking = false; opening = false; if (naming) { naming = false; onNamed(draft); } }}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().collab.title}
>
  <div class="body">
    <header class="head">
      <h2>{t().collab.title}</h2>
      {#if view && !naming && !opening && !asking}<span class="status" data-status={view.status}>{t().collab.status[view.status]}</span>{/if}
    </header>
    {#if naming}
      <p>{t().collab.joinIntro}</p>
      {@render nameField(true)}
      <div class="actions">
        <span class="spacer"></span>
        <button class="primary" data-cmd="collabJoin" onclick={() => (open = false)}>{t().collab.join}</button>
      </div>
    {:else if !view}
      <p class="lead">{t().collab.intro}</p>
      <ul class="facts">
        {#each FACTS as f (f.key)}
          <li>
            <span class="fact-icon"><Icon name={f.icon} size={15} /></span>
            <span><strong>{t().collab.facts[`${f.key}Title`]}</strong>{t().collab.facts[f.key]}</span>
          </li>
        {/each}
      </ul>
      <p class="tech">{t().collab.tech}</p>
      {#if asked}{@render nameField(true)}{/if}
      <div class="actions">
        <span class="spacer"></span>
        <button onclick={() => (open = false)}>{t().common.cancel}</button>
        <button class="primary" data-cmd="collabStart" onclick={() => onStart(asked ? draft : undefined)}>{t().collab.start}</button>
      </div>
    {:else if opening}
      <p data-notice="open">{t().collab.openIntro}</p>
      {#if view.keeps}<p>{t().collab.openReplaces}</p>
      {:else if hadDoc}<p>{storesNothing ? t().collab.keepNone : t().collab.openKeep}</p>{/if}
      <div class="actions">
        <button onclick={() => (open = false)}>{t().common.cancel}</button>
        <span class="spacer"></span>
        {#if !view.keeps && hadDoc}
          <button data-cmd="collabDiscard" onclick={() => onLeave('discard')}>{t().collab.discard}</button>
          {#if !storesNothing}
            <button class="primary" data-cmd="collabKeep" onclick={() => onLeave('keep')}>{t().collab.keep}</button>
          {/if}
        {:else}
          <button class="primary" data-cmd="collabLeaveOpen" onclick={() => onLeave(view.keeps ? null : 'discard')}>{t().collab.leaveOpen}</button>
        {/if}
      </div>
    {:else if asking}
      <p data-notice="keep">{storesNothing ? t().collab.keepNone : t().collab.keepAsk}</p>
      <div class="actions">
        <button onclick={() => (asking = false)}>{t().common.cancel}</button>
        <span class="spacer"></span>
        <button data-cmd="collabDiscard" onclick={() => onLeave('discard')}>{t().collab.discard}</button>
        {#if !storesNothing}
          <button class="primary" data-cmd="collabKeep" onclick={() => onLeave('keep')}>{t().collab.keep}</button>
        {/if}
      </div>
    {:else}
      {#if view.paused}<p class="notice" data-notice="paused">{t().collab.pausedHint}</p>{/if}
      {#if view.reading}<p class="notice" data-notice="reading">{t().collab.readingHint}</p>{/if}
      {#if unwritten}<p class="notice" data-notice="unwritten">{t().collab.unwritten}</p>
      {:else if view.status === 'live' && !view.kept}<p class="notice" data-notice="unkept">{t().collab.unkept}</p>{/if}
      {#if view.missing}<p data-missing>{t().collab.missing(view.missing)}</p>{/if}
      {#if view.missingFonts}<p data-missing-fonts>{t().collab.missingFonts(view.missingFonts)}</p>{/if}
      {#if links.length}
        <div class="links">
          {#each links as l (l.which)}
            <label class="row" data-link={l.which}>
              <span class="kind"><Icon name={l.which === 'edit' ? 'pencil' : 'lock'} size={14} />{l.which === 'edit' ? t().collab.editLink : t().collab.viewLink}</span>
              <input readonly dir="ltr" value={l.url} onfocus={(e) => e.currentTarget.select()} />
              <button class="copy" class:done={copied === l.which} onclick={() => copy(l.which, l.url)}>
                <Icon name={copied === l.which ? 'check' : 'copy'} size={14} />{copied === l.which ? t().collab.copied : t().collab.copy}</button>
            </label>
          {/each}
        </div>
        {#if !view.reading}<p class="muted">{t().collab.linksHint}</p>{/if}
        {#if !view.reading}<p class="muted" data-hint="limits">{t().collab.limitsHint}</p>{/if}
      {/if}
      <section class="peers">
        <h3><Icon name="people" size={14} />{t().collab.here}</h3>
        {@render nameField(false)}
        {#if view.peers.length || view.readers.length}
          <ul>
            {#each view.peers as p (p.id)}
              <li data-writer={p.id}>
                <span class="dot" style:background={p.color}></span>
                {#if whereIs(p.id)}
                  <button class="link" title={`${t().collab.goTo}: ${p.name}`} onclick={() => { open = false; requestAnimationFrame(() => jumpTo(p.id)); }}><bdi>{p.name}</bdi></button>
                  <button class="link muted" data-cmd="collabFollow" onclick={() => { open = false; requestAnimationFrame(() => follow(following() === p.id ? null : p.id)); }}>
                    {following() === p.id ? t().collab.stopFollow : t().collab.follow}</button>
                {:else}<bdi title={p.name}>{p.name}</bdi><span class="muted">{t().collab.noCaret}</span>{/if}
              </li>
            {/each}
            {#each view.readers as p (p.id)}
              <li data-reader><span class="dot ring" style:border-color={p.color}></span><bdi title={p.name}>{p.name}</bdi><span class="muted">{t().collab.readingAlong}</span></li>
            {/each}
          </ul>
        {:else}
          <p class="muted">{t().collab.alone}</p>
        {/if}
      </section>
      <p class="muted">{view.keeps ? t().collab.leaveHint : t().collab.joinedHint}</p>
      <div class="actions">
        <button class="leave" data-cmd="collabLeave" onclick={leave}>{t().collab.leave}</button>
        <span class="spacer"></span>
        <button class="primary" onclick={() => (open = false)}>{t().common.ok}</button>
      </div>
    {/if}
  </div>
</dialog>

{#if notice && view && !open}
  <aside class="collab-notice ui-zoom" role="status" data-notice={notice}>
    <p>{notice === 'unkept' ? t().collab.unkept : notice === 'unwritten' ? t().collab.unwritten : notice === 'missing' ? lacks(view) : notice === 'dropped' ? t().collab.dropped : notice === 'loading' ? t().collab.picturesLoading : notice === 'loadingFonts' ? t().collab.fontsLoading : t().collab.status[notice]}</p>
    <div class="actions">
      <button data-cmd="collabDetails" onclick={() => { notice = null; open = true; }}>{t().collab.menu}</button>
      <span class="spacer"></span>
      <button onclick={() => (notice = null)}>{t().common.close}</button>
    </div>
  </aside>
{/if}

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 460px;
    max-width: calc(100vw / var(--zoomed, 1) - 32px);
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h2 { font-size: 1.05rem; margin: 0; }
  h3 { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 0.8rem; font-weight: 600; }
  p { margin: 0; line-height: 1.45; }
  .muted { color: var(--color-text-muted); }
  .lead { font-size: 0.9rem; }
  /* Each fact a tinted icon beside a bold heading and its sentence. */
  .facts { display: flex; flex-direction: column; gap: 10px; margin: 4px 0 0; padding: 0; list-style: none; }
  .facts li { display: grid; grid-template-columns: 28px 1fr; gap: 10px; align-items: start; line-height: 1.45; }
  .facts strong { display: block; font-weight: 600; }
  .facts li > span:last-child { color: var(--color-text-muted); }
  .facts strong { color: var(--color-text); }
  .fact-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--w-accent-soft);
    color: var(--w-accent);
  }
  .tech {
    padding-top: 8px;
    border-top: 1px solid var(--color-border);
    color: var(--color-text-muted);
    font-size: 0.75rem;
  }
  /* A pill whose dot is green while the session is live and amber otherwise. */
  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .status::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #d39b22; }
  .status[data-status='live']::before { background: #2e9e5b; }
  .status[data-status='closed']::before, .status[data-status='invalid']::before { background: #c0463c; }
  .notice {
    padding: 8px 10px;
    border-inline-start: 3px solid var(--color-primary);
    background: var(--color-surface);
  }

  /* Floats over the page's corner like the resume card, clear of a docked pane (the chat),
     and takes no focus; a text taller than the window scrolls above its buttons. */
  .collab-notice {
    position: fixed;
    inset-inline-end: calc(16px + var(--pane-end, 0px) / var(--zoomed, 1));
    bottom: 40px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-sizing: border-box;
    width: min(340px, calc((100vw - var(--pane-end, 0px)) / var(--zoomed, 1) - 32px));
    max-height: calc(100vh / var(--zoomed, 1) - 56px);
    padding: 12px 14px 10px;
    border: 1px solid var(--w-border-strong);
    border-inline-start: 3px solid var(--color-primary);
    border-radius: 8px;
    background: var(--w-surface);
    color: var(--w-text);
    box-shadow: var(--w-menu-shadow);
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  .collab-notice p { min-height: 0; overflow-y: auto; }
  .collab-notice .actions { padding-top: 0; }

  /* One card per link: what it allows above, the address and its copy button below. */
  .links { display: flex; flex-direction: column; gap: 8px; }
  .row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px 8px;
    align-items: center;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-surface);
  }
  .row[data-link='edit'] { border-inline-start: 3px solid var(--color-primary); }
  .kind { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; font-weight: 600; }
  .row input { background: var(--color-bg, transparent); font-family: var(--font-mono, monospace); font-size: 0.75rem; }
  .copy { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; white-space: nowrap; }
  .copy.done { border-color: var(--color-success); color: var(--color-success); }
  input {
    flex: 1;
    min-width: 0;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }

  .name { display: flex; align-items: center; gap: 8px; }
  .name > span { color: var(--color-text-muted); white-space: nowrap; }
  .peers {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
  }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  li { display: flex; align-items: center; gap: 5px; max-width: 100%; box-sizing: border-box; padding: 3px 10px; border-radius: 999px; background: var(--color-surface); }
  /* Only the name gives way in a narrow chip, ending in an ellipsis; what follows it stays whole. */
  li > bdi, li > .link:first-of-type { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li > .muted { flex: none; white-space: nowrap; }
  .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; box-sizing: border-box; }
  .dot.ring { border: 2px solid; background: transparent; }
  li .muted::before { content: '·'; margin: 0 4px; }
  button.link { border: none; background: none; padding: 0; color: inherit; text-decoration: underline dotted; }
  button.link:hover { background: none; text-decoration: underline; }

  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 4px; }
  /* A dialog taller than the window scrolls; its buttons stay in view at its foot. */
  .body > .actions {
    position: sticky;
    bottom: 0;
    margin-bottom: -16px;
    padding-block: 4px 16px;
    background: var(--color-surface);
  }
  .spacer { flex: 1; }
  button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  button:hover { background: var(--color-btn-hover); }
  .leave { border-color: transparent; background: none; color: var(--color-danger); padding-inline: 6px; }
  .leave:hover { background: color-mix(in srgb, var(--color-danger) 12%, transparent); }
  .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
