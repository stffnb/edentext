<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { chatOpen, messageNews, presenceNews, setChatOpen } from '../collab/chat.svelte';
  import { goneNews } from '../collab/gone.svelte';
  import { goToMention, mentionNews } from '../collab/mentions.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { nameIsland } from '../i18n/shortcut';
  import { collabSettings } from '../storage/collab.svelte';

  // Who came or went, a moment above the status bar and for screen readers, taking no
  // focus; the chat says it itself while open. `covered`: a session notice takes the corner.
  // A message that came in while the chat is shut shows at the end corner, above the chat
  // button, so it also shows where the chat is; `endCovered`: something else is there.
  let { covered = false, endCovered = false }: { covered?: boolean; endCovered?: boolean } = $props();

  // A modal dialog covers the page and its backdrop dims it: a part gone is told in the dialog's
  // own layer, and outside again once that closes.
  let modal: HTMLDialogElement | null = $state.raw(null);
  $effect(() => {
    if (!goneNews()) return;
    const dialog = modal = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1) ?? null;
    const closed = () => { modal = null; };
    dialog?.addEventListener('close', closed);
    return () => { dialog?.removeEventListener('close', closed); modal = null; };
  });
  const into = (node: HTMLElement, dialog: HTMLElement) => { dialog.append(node); return { destroy: () => node.remove() }; };

  const lines = $derived(chatOpen() || !collabSettings().arrivals ? [] : presenceNews());
  const text = (l: (typeof lines)[number]) => {
    const names = l.names.map(nameIsland);
    return l.came ? (l.reading ? t().collab.readsAlong(names) : t().collab.chat.came(names))
      : `${t().collab.chat.went(names)}${l.reading ? ` · ${t().collab.readingAlong}` : ''}`;
  };
</script>

<div class="collab-news ui-zoom" class:covered aria-live="polite" role="status">
  {#if goneNews() && !modal}<p data-news="gone">{t().collab.partGone}</p>{/if}
  {#each lines as l (l.key)}<p data-news={l.came ? 'came' : 'went'}>{text(l)}</p>{/each}
  {#each mentionNews() as m (m.key)}
    <button data-news="mention" onclick={() => goToMention(m.id)}>{t().collab.mentioned(nameIsland(m.name) || t().revisions.unknownAuthor)}</button>
  {/each}
</div>
{#if goneNews() && modal}
  {#key modal}<p class="in-dialog ui-zoom" data-news="gone" role="alert" use:into={modal}>{t().collab.dialogPartGone}</p>{/key}
{/if}
{#if !endCovered}
  <div class="chat-news" aria-live="polite" role="status">
    {#each messageNews() as m (m.key)}
      <button data-news="message" class:mention={m.mention} style:--who={m.color || null} onclick={() => setChatOpen(true)}
        title={t().collab.chat.title}>
        <span class="who"><bdi>{m.name || '?'}</bdi></span>
        <span class="said" dir="auto">{m.text}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  /* At the start corner, so the session notices at the end corner stay in view. */
  .collab-news {
    position: fixed;
    inset-inline-start: calc(16px + var(--pane-start, 0px) / var(--zoomed, 1));
    bottom: 34px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    max-width: calc(100vw / var(--zoomed, 1) - 32px);
    pointer-events: none;
  }
  .collab-news.covered { display: none; }
  p, button {
    margin: 0;
    padding: 5px 10px;
    border: 1px solid var(--w-border-strong);
    border-radius: 6px;
    background: var(--w-surface);
    color: var(--w-text);
    box-shadow: var(--w-menu-shadow);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }
  .in-dialog {
    position: fixed;
    inset-inline-start: 16px;
    bottom: 34px;
    max-width: calc(100vw / var(--zoomed, 1) - 32px);
    box-sizing: border-box;
    pointer-events: none;
  }
  button { pointer-events: auto; cursor: pointer; border-inline-start: 3px solid var(--color-primary); text-align: start; }
  button:hover { background: var(--color-btn-hover); }
  .chat-news {
    position: fixed;
    inset-inline-end: calc(16px + var(--pane-end, 0px) / var(--zoomed, 1));
    bottom: 34px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    width: min(300px, calc(100vw / var(--zoomed, 1) - 32px));
    pointer-events: none;
  }
  .chat-news button { display: flex; flex-direction: column; gap: 1px; width: 100%; border-inline-start-color: var(--who, var(--color-primary)); }
  .chat-news .mention { box-shadow: var(--w-menu-shadow), inset 0 0 0 1px var(--color-primary); }
  /* The name gives way in one line, the message in two; the chat shows the whole of both. */
  .who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600;
    color: color-mix(in srgb, var(--who, var(--color-text)) 65%, var(--w-text)); }
  .said { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; white-space: pre-line; }
  @media (prefers-reduced-motion: no-preference) {
    .chat-news button { animation: news-in 0.2s ease-out; }
    @keyframes news-in { from { transform: translateY(6px); opacity: 0; } }
  }
  @media (min-width: 721px) {
    .collab-news.covered { display: flex; }
  }
</style>
