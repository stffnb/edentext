<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  export type CollabNotice = 'unreachable' | 'failing' | 'unkept' | 'unwritten' | 'missing' | 'dropped' | 'loading' | 'loadingFonts';
</script>

<script lang="ts">
  import type { SessionView } from '../collab/session';
  import { loadRetention } from '../storage/docScope';
  import { t } from '../i18n/i18n.svelte';
  import { authorName, userName } from '../storage/userName.svelte';
  import { MAX_NAME } from '../collab/names';
  import { collabColor, renameCollab } from '../collab/appSession.svelte';
  import { follow, following, jumpTo, whereIs } from '../collab/presence.svelte';
  import { copyText } from '../utils/copyText';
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

  // A warning's title is its first sentence: the notice runs both on, the dialog sets the
  // title apart without its full stop.
  const runOn = (a: string, b: string) => (/[。！？]$/.test(a) ? a + b : `${a} ${b}`);
  const headline = (s: string) => s.replace(/[.。]$/u, '');
  // What no one here could send: pictures and fonts, each in its own words.
  const lacks = (v: SessionView) => [v.missing ? t().collab.missing(v.missing) : '', v.missingFonts ? t().collab.missingFonts(v.missingFonts) : ''].filter(Boolean).join(' ');
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let copied = $state<'edit' | 'view' | null>(null);
  let copyFailed = $state<'edit' | 'view' | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let hadDoc = $state(false);
  let storesNothing = $state(false);
  let draft = $state('');
  let asked = $state(false);
  // The own name tag turns into a field; Escape there ends the edit, not the dialog.
  let renaming = $state(false);
  let escaped = false;
  let selfTag = $state<HTMLButtonElement | null>(null);

  $effect(() => {
    if (view?.status === 'live') hadDoc = true;
  });

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { copied = copyFailed = null; renaming = false; storesNothing = loadRetention() === 'none'; draft = userName(); asked = !userName(); el.showModal(); }
    else if (!open && el.open) el.close();
  });

  /** Leaves as the dialog's Leave button does, asking a joiner first whether to keep a copy. */
  export function leave() {
    if (view?.keeps) onLeave(null);
    else if (hadDoc) asking = true;
    else onLeave('discard');
  }

  async function copy(which: 'edit' | 'view', text: string) {
    if (await copyText(text)) {
      copied = which; copyFailed = null;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = null), 2000);
    } else copyFailed = which;
  }
  // A reader's `link` is the read link, so it is offered only that one.
  const links = $derived(!view || view.status === 'invalid' ? []
    : view.reading ? [{ which: 'view' as const, url: view.link }]
    : [{ which: 'edit' as const, url: view.link }, { which: 'view' as const, url: view.viewLink }]);
  // What a newcomer should know before starting: the encryption, the two links, no storage.
  const FACTS = [{ key: 'lock', icon: 'lock' }, { key: 'links', icon: 'link' }, { key: 'store', icon: 'people' }] as const;
  const unwritten = $derived(!!view?.reading && view.status === 'live' && !view.peers.length);
  // A short state sits in the title's pill; a longer one is a line of its own.
  const SHORT_STATUS = new Set(['connecting', 'live', 'closed']);
  type Alert = { key: string; tone: 'info' | 'warn'; title?: string; why: string; keepCopy?: boolean };
  const alerts = $derived.by((): Alert[] => {
    if (!view) return [];
    const c = t().collab, out: Alert[] = [];
    if (!SHORT_STATUS.has(view.status)) out.push({ key: 'status', tone: 'warn', why: c.status[view.status] });
    if (view.paused) out.push({ key: 'paused', tone: 'warn', title: c.paused, why: c.pausedHint });
    if (view.reading) out.push({ key: 'reading', tone: 'info', title: c.readOnly, why: c.readingHint });
    if (unwritten) out.push({ key: 'unwritten', tone: 'warn', title: headline(c.unwrittenTitle), why: c.unwritten, keepCopy: true });
    else if (view.status === 'live' && !view.kept) out.push({ key: 'unkept', tone: 'warn', title: headline(c.unkeptTitle), why: c.unkept, keepCopy: true });
    if (view.missing || view.missingFonts) out.push({ key: 'missing', tone: 'warn', title: c.missingTitle, why: lacks(view) });
    return out;
  });
  // The explanations, folded away: links and their limits for a writer, then who saves.
  const points = $derived.by(() => {
    if (!view) return [];
    const c = t().collab, out: { key: string; text: string }[] = [];
    if (!view.reading) out.push({ key: 'links', text: c.linksHint }, { key: 'limits', text: c.limitsHint }, { key: 'lockOut', text: c.lockOutHint });
    if (view.keeps) out.push({ key: 'save', text: c.leaveHint });
    else out.push({ key: 'save', text: view.kept ? c.savedByStarter : c.savedNowhere }, { key: 'keep', text: storesNothing ? c.keepNone : c.keepHint });
    return out;
  });
  // The own colour changes only with the view (two alike: the later one picks anew).
  const myColor = $derived(view ? collabColor() : '');
  const count = $derived(view ? 1 + view.peers.length + view.readers.length : 0);

  function startRename() {
    draft = userName();
    renaming = true;
  }
  function endRename(take: boolean) {
    if (!renaming) return;
    if (take) renameCollab(draft);
    renaming = false;
    requestAnimationFrame(() => selfTag?.focus());
  }
  function focusField(el: HTMLInputElement) {
    el.focus();
    el.select();
  }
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
  onclose={() => { open = false; asking = false; opening = false; renaming = false; if (naming) { naming = false; onNamed(draft); } }}
  oncancel={(e) => { if (escaped) e.preventDefault(); escaped = false; }}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().collab.title}
>
  <div class="body">
    <header class="head">
      <span class="title"><span class="mark"><img src="favicon.svg" alt="" aria-hidden="true" width="22" height="22" /></span><h2>{t().collab.title}</h2></span>
      {#if view && !naming && !opening && !asking && SHORT_STATUS.has(view.status)}<span class="status" data-status={view.status}>{t().collab.status[view.status]}</span>{/if}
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
      {#each alerts as a (a.key)}
        <div class="alert" data-tone={a.tone} data-notice={a.key === 'status' ? undefined : a.key} data-status={a.key === 'status' ? view.status : undefined}>
          {#if a.title}<strong>{a.title}</strong>{/if}
          <p>{a.why}</p>
          {#if a.keepCopy && !view.keeps && !storesNothing}
            <button class="alert-btn" data-cmd="collabKeepCopy" onclick={leave}>{t().collab.keepCopy}</button>
          {/if}
        </div>
      {/each}
      {#if links.length}
        <section class="invite" aria-labelledby="collab-invite">
          <h3 id="collab-invite">{t().collab.invite}</h3>
          {#each links as l (l.which)}
            {@const label = l.which === 'edit' ? t().collab.editLink : t().collab.viewLink}
            <div class="row" data-link={l.which}>
              <span class="row-icon"><Icon name={l.which === 'edit' ? 'pencil' : 'printPreview'} size={16} /></span>
              <span class="row-text">
                <span class="kind">{label}</span>
                <span class="note">{l.which === 'edit' ? t().collab.editNote : t().collab.viewNote}</span>
              </span>
              <button class="copy" class:done={copied === l.which} data-url={l.url} title={l.url} aria-label={`${t().collab.copyLink}: ${label}`} onclick={() => copy(l.which, l.url)}>
                <Icon name={copied === l.which ? 'check' : 'copy'} size={14} />{copied === l.which ? t().collab.copied : t().collab.copyLink}</button>
              {#if copyFailed === l.which}
                <input class="url" readonly dir="ltr" value={l.url} aria-label={label} use:focusField />
              {/if}
            </div>
          {/each}
          <span class="sr" role="status">{copied ? t().collab.copied : ''}</span>
        </section>
      {/if}
      <section class="peers" aria-labelledby="collab-here">
        <h3 id="collab-here">{t().collab.here} <span class="count">({count})</span></h3>
        <ul>
          <li class="self" data-self>
            {#if renaming}
              <span class="dot" class:ring={view.reading} style:--c={myColor}></span>
              <input data-field="collabName" maxlength={MAX_NAME * 4} bind:value={draft} placeholder={t().collab.guestHint} aria-label={t().collab.yourName} use:focusField
                onblur={() => endRename(true)}
                onkeydown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
                  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); escaped = true; setTimeout(() => (escaped = false)); endRename(false); }
                }} />
            {:else}
              <button class="tag-btn" bind:this={selfTag} data-cmd="collabRename" title={t().collab.rename} onclick={startRename}>
                <span class="dot" class:ring={view.reading} style:--c={myColor}></span>
                <bdi class="who">{authorName()}</bdi><span class="you">({t().collab.you})</span>
                {#if view.keeps}<span class="role">{t().collab.started}</span>{:else if view.reading}<span class="role">{t().collab.readingAlong}</span>{/if}
                <span class="pen"><Icon name="pencil" size={12} /></span>
              </button>
            {/if}
          </li>
          {#each view.peers as p (p.id)}
            <li data-writer={p.id}>
              <span class="dot" style:--c={p.color}></span>
              {#if whereIs(p.id)}
                <button class="who link" title={`${t().collab.goTo}: ${p.name}`} onclick={() => { open = false; requestAnimationFrame(() => jumpTo(p.id)); }}><bdi>{p.name}</bdi></button>
              {:else}<bdi class="who" title={`${p.name} · ${t().collab.noCaret}`}>{p.name}</bdi>{/if}
              {#if p.keeps}<span class="role">{t().collab.started}</span>{/if}
              {#if whereIs(p.id)}
                <button class="follow link" data-cmd="collabFollow" onclick={() => { open = false; requestAnimationFrame(() => follow(following() === p.id ? null : p.id)); }}>
                  {following() === p.id ? t().collab.stopFollow : t().collab.follow}</button>
              {/if}
            </li>
          {/each}
          {#each view.readers as p (p.id)}
            <li data-reader><span class="dot ring" style:--c={p.color}></span><bdi class="who" title={p.name}>{p.name}</bdi><span class="role">{t().collab.readingAlong}</span></li>
          {/each}
        </ul>
        {#if !view.peers.length && !view.readers.length}<p class="muted">{t().collab.alone}</p>{/if}
      </section>
      <details class="how">
        <summary><span class="chev"><Icon name="chevronRight" size={12} /></span>{t().collab.how}</summary>
        <ul>
          {#each points as p (p.key)}<li data-hint={p.key}>{p.text}</li>{/each}
        </ul>
      </details>
      <div class="actions">
        <button class="leave" data-cmd="collabLeave" onclick={leave}>{t().collab.leave}</button>
        <span class="spacer"></span>
        <button class="primary" onclick={() => (open = false)}>{t().collab.done}</button>
      </div>
    {/if}
  </div>
</dialog>

{#if notice && view && !open}
  <aside class="collab-notice ui-zoom" role="status" data-notice={notice}>
    <p>{notice === 'unkept' ? runOn(t().collab.unkeptTitle, t().collab.unkept) : notice === 'unwritten' ? runOn(t().collab.unwrittenTitle, t().collab.unwritten) : notice === 'missing' ? lacks(view) : notice === 'dropped' ? t().collab.dropped : notice === 'loading' ? t().collab.picturesLoading : notice === 'loadingFonts' ? t().collab.fontsLoading : t().collab.status[notice]}</p>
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
    gap: 14px;
    width: 460px;
    max-width: calc(100vw / var(--zoomed, 1) - 32px);
    box-sizing: border-box;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  /* The logo opens the window: the plant on a soft round tile, as the rows' icons sit on theirs. */
  .title { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
  .mark {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--w-accent-soft);
    box-shadow: inset 0 0 0 1px var(--color-border);
  }
  .mark img { display: block; }
  h2 { font-size: 1.05rem; margin: 0; }
  /* Section labels: small capitals in the muted colour, the count beside. */
  h3 {
    margin: 0 0 6px;
    color: var(--color-text-muted);
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  /* Spacing would pull apart the joined letters of Arabic and Persian. */
  :global([dir='rtl']) h3 { letter-spacing: 0; }
  .count { font-variant-numeric: tabular-nums; }
  p { margin: 0; line-height: 1.45; }
  .muted { color: var(--color-text-muted); }
  .lead { font-size: 0.9rem; }
  /* Each fact a tinted icon beside a bold heading and its sentence. */
  .facts { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .facts li { display: grid; grid-template-columns: 28px 1fr; gap: 10px; align-items: start; line-height: 1.45; }
  .facts strong { display: block; font-weight: 600; color: var(--color-text); }
  .facts li > span:last-child { color: var(--color-text-muted); }
  .fact-icon, .row-icon {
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
    padding-top: 10px;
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
    border: 1px solid var(--color-border);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .status::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--w-icon-orange); }
  .status[data-status='live']::before { background: var(--color-success); }
  .status[data-status='closed']::before { background: var(--color-danger); }

  /* What needs attention: what happened in bold, why below, a way out where there is one. */
  .alert {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 9px 12px;
    border: 1px solid color-mix(in srgb, var(--alert) 45%, transparent);
    border-inline-start: 3px solid var(--alert);
    border-radius: 6px;
    background: color-mix(in srgb, var(--alert) 9%, var(--color-surface));
  }
  .alert[data-tone='warn'] { --alert: var(--w-icon-orange); }
  .alert[data-tone='info'] { --alert: var(--w-accent); }
  .alert strong { font-weight: 600; }
  .alert p { color: var(--color-text-muted); }
  .alert + .alert { margin-top: -6px; }
  .alert-btn { margin-top: 6px; padding: 3px 12px; }

  /* One line per link: what it allows, and its copy button; the address is the button's title. */
  .row {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 2px 12px;
    align-items: center;
    padding: 8px 0;
  }
  .row + .row { border-top: 1px solid var(--color-border); }
  .row-text { display: flex; flex-direction: column; min-width: 0; }
  .kind { font-weight: 600; }
  .note { color: var(--color-text-muted); }
  .copy { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; white-space: nowrap; }
  .copy.done { border-color: var(--color-success); color: var(--color-success); }
  .url { grid-column: 2 / -1; margin-top: 4px; font-family: var(--font-mono, monospace); font-size: 0.75rem; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  input {
    min-width: 0;
    height: 26px;
    box-sizing: border-box;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  input:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 1px var(--color-primary); }

  .name { display: flex; align-items: center; gap: 8px; }
  .name > span { color: var(--color-text-muted); white-space: nowrap; }
  .name input { flex: 1; }

  /* Name tags: a dot in the person's caret colour, the name, then their part in the session. */
  .peers ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .peers li {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    min-height: 28px;
    box-sizing: border-box;
    padding: 0 10px;
    border: 1px solid var(--color-border);
    border-radius: 999px;
  }
  .peers li.self { padding: 0; border-style: dashed; }
  .peers li.self:has(input) { padding-inline-start: 10px; border-style: solid; border-color: var(--color-primary); }
  .self input { height: 26px; width: 15em; border: none; box-shadow: none; border-radius: 999px; background: none; }
  .tag-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: 999px;
    background: none;
  }
  /* Only the name gives way in a narrow tag, ending in an ellipsis; what follows it stays whole. */
  .who { min-width: 0; max-width: 14em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .link.who { display: block; }
  .you, .role, .follow { flex: none; white-space: nowrap; }
  .you, .role { color: var(--color-text-muted); }
  .role::before { content: '·'; margin-inline-end: 6px; }
  .pen { display: inline-flex; flex: none; color: var(--color-text-muted); }
  .tag-btn:hover .pen { color: var(--color-text); }
  .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; box-sizing: border-box; background: var(--c); }
  .dot.ring { border: 2px solid var(--c); background: transparent; }
  button.link { border: none; background: none; padding: 0; color: inherit; text-decoration: underline dotted; text-underline-offset: 2px; }
  button.link:hover { background: none; text-decoration: underline; color: var(--color-text); }
  button.follow { padding-inline-start: 8px; border-inline-start: 1px solid var(--color-border); border-radius: 0; color: var(--color-text-muted); text-decoration: none; }

  /* The explanations, folded: one line to open, short points below. */
  .how { border-top: 1px solid var(--color-border); padding-top: 10px; }
  .how summary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border-radius: 4px;
    color: var(--color-text-muted);
    cursor: pointer;
    list-style: none;
  }
  .how summary::-webkit-details-marker { display: none; }
  .how summary:hover { color: var(--color-text); }
  .chev { display: inline-flex; transition: transform 0.12s; }
  .how[open] .chev { transform: rotate(90deg); }
  :global([dir='rtl']) .how:not([open]) .chev { transform: scaleX(-1); }
  .how ul { margin: 8px 0 0; padding-inline-start: 22px; display: flex; flex-direction: column; gap: 5px; color: var(--color-text-muted); line-height: 1.45; }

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
  button:focus-visible, summary:focus-visible { outline: 2px solid var(--w-accent); outline-offset: 2px; }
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
