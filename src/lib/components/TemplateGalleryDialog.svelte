<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { locale, t } from '../i18n/i18n.svelte';
  import { TEMPLATES } from '../templates/registry';
  import type { TemplateEntry } from '../templates/types';
  import { pickText, templateOffer, type HostTemplate } from '../storage/hostConfig.svelte';
  import { hostTemplatePreview } from '../templates/host';

  let { open = $bindable(false), onPick, onPickHost }: {
    open?: boolean;
    onPick?: (entry: TemplateEntry) => void;
    onPickHost?: (entry: HostTemplate) => void;
  } = $props();

  // The installation's own templates come first, then the built-in ones it leaves on.
  const offer = $derived(templateOffer());
  const builtIn = $derived(offer.builtIn ? TEMPLATES : []);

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
    if (open && !el.open) el.showModal();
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
    <div class="scroll">
      <div class="grid">
        {#each offer.items as entry (entry.id)}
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
    width: 440px;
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
