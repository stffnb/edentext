<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { pageSetup } from './pageSetupScope.svelte';
  import { t } from '../i18n/i18n.svelte';
</script>

<!-- Shown only where the document has several sections: with one, both mean the same. -->
{#if pageSetup.count > 1}
  <label class="scope-choice">
    <span>{t().ribbon.applyTo}</span>
    <select data-cmd="setupScope" bind:value={pageSetup.scope}>
      <option value="document">{t().ribbon.wholeDocument}</option>
      <option value="section">{t().ribbon.thisSection}</option>
    </select>
  </label>
{/if}

<style>
  .scope-choice { display: flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 12px; white-space: nowrap; }
  .scope-choice select { flex: 1; min-width: 0; font: inherit; }
</style>
