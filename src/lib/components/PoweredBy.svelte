<script lang="ts">
  // AGPL-3.0-only with additional terms under section 7: see NOTICE.md.
  // The attribution the status bar shows: required when embedded (NOTICE.md),
  // shown in the app itself as branding. Fixed English
  // wording, like the product name: it is a licence notice, not interface text.
  // Embedded, it links to the address NOTICE.md names, with the query it names (edentext.app
  // forwards that to its product page, vite.config.ts); in the app itself it opens the About window.
  let { onAbout }: { onAbout?: () => void } = $props();
  const HOME_URL = 'https://edentext.app/?from=embed';
</script>

{#snippet label()}
  <img src="favicon.svg" alt="" width="14" height="14" />
  <span>Powered by <strong>EdenText</strong></span>
{/snippet}

{#if onAbout}
  <button type="button" class="powered-by" onclick={onAbout}>{@render label()}</button>
{:else}
  <a class="powered-by" href={HOME_URL} target="_blank" rel="noopener">{@render label()}</a>
{/if}

<style>
  .powered-by {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 1px 6px;
    border-radius: 4px;
    /* The status bar's own text colour: the notice must stay legible in every theme. */
    color: var(--color-text);
    font-size: 0.75rem;
    text-decoration: none;
    white-space: nowrap;
    border: 0;
    background: none;
    font-family: inherit;
    cursor: pointer;
  }

  .powered-by:hover {
    text-decoration: underline;
  }

  .powered-by strong {
    font-weight: 600;
  }
</style>
