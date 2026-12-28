<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { locale, t } from '../i18n/i18n.svelte';
  import { TEMPLATES } from '../templates/registry';
  import type { TemplateEntry } from '../templates/types';
  import { pickText, templateOffer, type HostTemplate } from '../storage/hostConfig.svelte';
  import { hostTemplatePreview } from '../templates/host';
  import { ownTemplateOffer, ownTemplates, deleteOwnTemplate } from '../storage/ownTemplates.svelte';
  import { folderLabel } from '../storage/folders';
  import { templateFolder, type OwnTemplate } from '../storage/ownTemplates';
  import { TEMPLATE_ACCEPT, addTemplateFile, askRename, isolated, refusalText } from '../templates/own';

  let { open = $bindable(false), onPick, onPickHost, onPickOwn, onDownloadOwn }: {
    open?: boolean;
    onPick?: (entry: TemplateEntry) => void;
    onPickHost?: (entry: HostTemplate) => void;
    onPickOwn?: (entry: OwnTemplate) => void;
    onDownloadOwn?: (entry: OwnTemplate) => void;
  } = $props();

  // The installation's own templates come first, then the built-in ones it leaves on.
  const offer = $derived(templateOffer());
  const own = $derived(ownTemplateOffer());

  // From this many on a search field helps; it looks at names and descriptions of all of them.
  const SEARCH_FROM = 13;
  let query = $state('');
  const total = $derived((own.shown ? ownTemplates().length : 0) + offer.items.length + (offer.builtIn ? TEMPLATES.length : 0));
  const searching = $derived(total >= SEARCH_FROM && query.trim() !== '');
  const hit = (...texts: string[]) => !searching || texts.some((s) => s.toLocaleLowerCase(locale()).includes(query.trim().toLocaleLowerCase(locale())));
  const mine = $derived(own.shown ? ownTemplates().filter((e) => hit(e.name, ...templateFolder(e))) : []);
  const items = $derived(offer.items.filter((e) => hit(pickText(e.name, locale()), pickText(e.description, locale()))));
  const builtIn = $derived(offer.builtIn ? TEMPLATES.filter((e) => hit(e.name(), e.description())) : []);

  // The stored pictures as addresses, while the gallery is open.
  let pictures = $state.raw<Record<string, string>>({});
  $effect(() => {
    if (!open) return;
    const urls = Object.fromEntries(ownTemplates().filter((e) => e.preview).map((e) => [e.id, URL.createObjectURL(new Blob([e.preview!.bytes as BlobPart], { type: e.preview!.type }))]));
    pictures = urls;
    return () => { pictures = {}; for (const url of Object.values(urls)) URL.revokeObjectURL(url); };
  });

  let fileEl: HTMLInputElement | null = $state(null);
  let addEl: HTMLButtonElement | null = $state(null);
  async function addFile(file: File | undefined) {
    if (fileEl) fileEl.value = '';
    if (file) await addTemplateFile(file);
  }
  async function remove(entry: OwnTemplate) {
    if (!confirm(t().ownTemplates.confirmDelete(isolated(entry.name)))) return;
    const why = await deleteOwnTemplate(entry.id);
    if (why) return alert(refusalText(why));
    // The button that had the focus is gone with its card.
    (addEl ?? dialogEl?.querySelector<HTMLElement>('.close'))?.focus();
  }

  // Previews load while the gallery is open; one that fails keeps the page sketch.
  let previews = $state<Record<string, string>>({});
  $effect(() => {
    if (!open) return;
    const urls: string[] = [];
    let live = true;
    for (const entry of offer.items) {
      void hostTemplatePreview(entry).then((url) => {
        if (!url) return;
        if (url.startsWith('blob:')) urls.push(url);
        if (live) previews = { ...previews, [entry.id]: url };
      });
    }
    return () => {
      live = false;
      previews = {};
      for (const url of urls) URL.revokeObjectURL(url);
    };
  });

  let dialogEl: HTMLDialogElement | null = $state(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { query = ''; el.showModal(); }
    else if (!open && el.open) el.close();
  });

  function onClose() {
    if (!dialogEl?.open) open = false;
  }

  function onClick(e: MouseEvent) {
    if (e.target === dialogEl) open = false;
  }

  function pick(entry: TemplateEntry) {
    open = false;
    onPick?.(entry);
  }

  function pickOwn(entry: OwnTemplate) {
    open = false;
    onPickOwn?.(entry);
  }

  function pickHost(entry: HostTemplate) {
    open = false;
    onPickHost?.(entry);
  }
</script>

<dialog class="gallery" bind:this={dialogEl} onclose={onClose} onclick={onClick} aria-label={t().templates.title}>
  <!-- On the dialog, not in the scrolling card, so it stays in view. -->
  <button class="close" onclick={() => (open = false)} aria-label={t().common.close} title={t().common.close}>
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  </button>
  <div class="card">
    <h2>{t().templates.title}</h2>
    {#if total >= SEARCH_FROM}
      <input class="search" type="search" bind:value={query} placeholder={t().ownTemplates.search} aria-label={t().ownTemplates.search} />
    {/if}
    <div class="scroll">
      {#if searching && !mine.length && !items.length && !builtIn.length}<p class="quiet" role="status">{t().ownTemplates.noMatch}</p>{/if}
      {#if own.shown && (!searching || mine.length)}
        <div class="head">
          <h3>{t().ownTemplates.title}</h3>
          {#if own.save}
            <button class="add" data-own="add" bind:this={addEl} onclick={() => fileEl?.click()}>{t().ownTemplates.add}</button>
            <input bind:this={fileEl} type="file" hidden accept={TEMPLATE_ACCEPT} onchange={(e) => addFile(e.currentTarget.files?.[0])} />
          {/if}
        </div>
        {#if !ownTemplates().length}<p class="quiet">{t().ownTemplates.empty}</p>{/if}
        {#if mine.length}
          <div class="grid" data-own="list">
            {#each mine as entry (entry.id)}
              <div class="own" data-own-name={entry.name}>
                <button class="tpl" title={[entry.name, folderLabel(templateFolder(entry))].filter(Boolean).join('\n')} onclick={() => pickOwn(entry)}>
                  {#if pictures[entry.id]}
                    <img class="thumb" src={pictures[entry.id]} alt="" width="84" height="118" />
                  {:else}
                    <span class="thumb" dir="ltr" aria-hidden="true">
                      <span class="line l1"></span>
                      <span class="line l2"></span>
                      <span class="line l3"></span>
                    </span>
                  {/if}
                  <span class="name doc-quote" dir="auto">{entry.name}</span>
                  {#if entry.folder}<span class="desc in"><bdi>{folderLabel(entry.folder)}</bdi></span>{/if}
                </button>
                <div class="acts">
                  {#snippet act(id: string, label: string, run: () => void, d: string)}
                    <button data-own={id} title={label} aria-label={`${label}: ${entry.name}`} onclick={run}>
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
                    </button>
                  {/snippet}
                  {@render act('rename', t().ownTemplates.rename, () => askRename(entry), 'M10.8 2.7l2.5 2.5L5.6 12.9l-3.1.6.6-3.1zM9.3 4.2l2.5 2.5')}
                  {@render act('download', t().ownTemplates.download, () => onDownloadOwn?.(entry), 'M8 2.5v7.5M4.8 7L8 10.2 11.2 7M2.8 13.2h10.4')}
                  {@render act('delete', t().browserDocs.delete, () => remove(entry), 'M2.8 4.5h10.4M6 4.5v-2h4v2M4.2 4.5l.6 9h6.4l.6-9M6.8 7v4M9.2 7v4')}
                </div>
              </div>
            {/each}
          </div>
        {/if}
        {#if items.length || builtIn.length}<h3 class="rest">{t().ownTemplates.others}</h3>{/if}
      {/if}
      <div class="grid">
        {#each items as entry (entry.id)}
          {@const description = pickText(entry.description, locale())}
          <button class="tpl" onclick={() => pickHost(entry)}>
            {#if previews[entry.id]}
              <img class="thumb" src={previews[entry.id]} alt="" width="84" height="118" loading="lazy"
                onerror={() => { const { [entry.id]: _gone, ...rest } = previews; previews = rest; }} />
            {:else}
              <span class="thumb" dir="ltr" aria-hidden="true">
                <span class="line l1"></span>
                <span class="line l2"></span>
                <span class="line l3"></span>
              </span>
            {/if}
            <span class="name"><bdi>{pickText(entry.name, locale())}</bdi></span>
            {#if description}<span class="desc"><bdi>{description}</bdi></span>{/if}
          </button>
        {/each}
        {#each builtIn as entry (entry.id)}
          <button class="tpl" onclick={() => pick(entry)}>
            <!-- A stylized page per template: letters get an address block, the CV and
                 minutes a heading, the invoice and minutes a small table sketch. -->
            <span class="thumb" dir="ltr" aria-hidden="true">
              {#if entry.id === 'cv'}
                <span class="h1"></span>
                <span class="sect s1"></span>
                <span class="pair pa r1"></span><span class="pair pb r1"></span>
                <span class="pair pa r2"></span><span class="pair pb r2"></span>
                <span class="sect s2"></span>
                <span class="pair pa r3"></span><span class="pair pb r3"></span>
              {:else if entry.id === 'minutes'}
                <span class="h1"></span>
                <span class="tbl"></span>
                <span class="line l2"></span>
                <span class="line l3"></span>
              {:else if entry.id === 'invoice'}
                <span class="addr"></span>
                <span class="info"></span>
                <span class="tbl low"></span>
                <span class="fold f1"></span>
                <span class="fold f2"></span>
              {:else if entry.id === 'usLetter'}
                <!-- Block format: a flush-left date above the address, and no fold marks. -->
                <span class="date flush"></span>
                <span class="addr low"></span>
                <span class="line l2"></span>
                <span class="line l3"></span>
              {:else}
                <!-- Form A opens its address field 18mm higher, which is the only thing
                     telling the two DIN cards apart. -->
                <span class="addr" class:high={entry.id === 'din5008a'}></span>
                {#if entry.id.startsWith('din5008')}
                  <span class="info" class:high={entry.id === 'din5008a'}></span>
                {:else}
                  <span class="date"></span>
                {/if}
                <span class="line l1"></span>
                <span class="line l2"></span>
                <span class="line l3"></span>
                {#if entry.id === 'coverLetter'}
                  <span class="line l4"></span>
                {/if}
                <span class="fold f1"></span>
                <span class="fold f2"></span>
              {/if}
            </span>
            <span class="name">{entry.name()}</span>
            <span class="desc">{entry.description()}</span>
          </button>
        {/each}
      </div>
    </div>
  </div>
</dialog>

<style>
  .card {
    position: relative;
    width: 920px;
    max-width: calc(90vw / var(--zoomed, 1));
    max-height: calc(90vh / var(--zoomed, 1));
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
  }

  /* Only the templates scroll; the title stays put with the close button, overscroll too. */
  h2 {
    margin: 0;
    padding: 20px 22px 14px;
    font-size: 1rem;
  }
  .scroll {
    overflow-y: auto;
    padding: 0 22px 22px;
  }

  .search {
    margin: 0 22px 14px;
    padding: 6px 8px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-bg);
    color: var(--color-text);
    font: inherit;
    font-size: 0.85rem;
  }
  h3 {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--color-text-muted);
  }
  .rest { margin: 18px 0 8px; }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
  }
  .add {
    padding: 4px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .add:hover, .acts button:hover { background: var(--color-btn-hover); }
  .quiet {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.45;
    color: var(--color-text-muted);
  }
  .own {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    transition: border-color 0.12s;
  }
  .own:has(.tpl:hover) { border-color: var(--color-primary); }
  .own .tpl {
    flex: 1;
    border: none;
    border-radius: var(--radius) var(--radius) 0 0;
  }
  /* Within the frame the ring would lie on its line. */
  .own .tpl:focus-visible { outline-offset: -2px; }
  /* Chromium lets the ellipsis of a line aligned to its end stand out of the line a little. */
  .in { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .own .name {
    width: 100%;
    padding-inline-end: 6px;
    margin-inline-end: -6px;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    justify-content: center;
    gap: 4px;
    padding: 4px;
    border-top: 1px solid var(--color-border);
  }
  .acts button {
    display: inline-flex;
    padding: 5px;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .acts button:hover { color: var(--color-text); }

  .close {
    position: absolute;
    top: 8px;
    inset-inline-end: 8px;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .close:hover {
    background: var(--color-btn-hover);
    color: var(--color-text);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 12px;
  }

  .tpl {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    text-align: start;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
  }
  .tpl:hover {
    border-color: var(--color-primary);
    background: var(--color-btn-hover);
  }

  .thumb {
    position: relative;
    width: 84px;
    height: 118px;
    align-self: center;
    background: #fff;
    border: 1px solid var(--color-border);
    border-radius: 2px;
  }
  img.thumb {
    box-sizing: border-box;
    object-fit: contain;
  }
  .thumb > span {
    position: absolute;
    background: #b9c2cc;
  }
  .addr { top: 26px; left: 12px; width: 28px; height: 16px; }
  .info { top: 26px; left: 52px; width: 22px; height: 16px; }
  .addr.high, .info.high { top: 15px; }
  .date { top: 48px; right: 12px; width: 20px; height: 3px; }
  .date.flush { top: 24px; left: 12px; right: auto; }
  .addr.low { top: 34px; }
  .line { left: 12px; height: 3px; }
  .l1 { top: 56px; width: 40px; background: #8a94a0; }
  .l2 { top: 66px; width: 60px; }
  .l3 { top: 73px; width: 55px; }
  .l4 { top: 96px; width: 30px; }
  .fold { left: 2px; width: 5px; height: 1px; background: #8a94a0; }
  .f1 { top: 36px; }
  .f2 { top: 80px; }
  .h1 { top: 10px; left: 12px; width: 44px; height: 5px; background: #8a94a0; }
  .sect { left: 12px; width: 30px; height: 4px; background: #8a94a0; }
  .s1 { top: 32px; }
  .s2 { top: 72px; }
  .pair { height: 3px; }
  .pa { left: 12px; width: 14px; }
  .pb { left: 32px; width: 40px; }
  .r1 { top: 42px; }
  .r2 { top: 52px; }
  .r3 { top: 82px; }
  /* A gridded box: repeated hairlines inside a border stand in for table rows. */
  .thumb > .tbl {
    top: 26px; left: 12px; width: 60px; height: 27px;
    border: 1px solid #8a94a0;
    background: repeating-linear-gradient(to bottom, transparent 0 7px, #b9c2cc 7px 8px);
  }
  .thumb > .tbl.low { top: 56px; height: 31px; }

  .name {
    font-size: 0.85rem;
    font-weight: 600;
  }
  .desc {
    font-size: 0.75rem;
    line-height: 1.4;
    color: var(--color-text-muted);
  }
</style>
