<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { DocumentLanguage } from '../storage/documentLanguage';
  import { grammarLoading } from '../spell/grammar.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { grammarChoice } from './spellLanguage.svelte';

  let { value, other = null, editor = null, tick = -1 }: { value: DocumentLanguage; other?: string | null; editor?: Editor | null; tick?: number } = $props();

  let choice = $derived(grammarChoice({ value, other, editor, tick }));
</script>

<!-- Beside the control that decides whether it is available: pick German and it
     greys out, with the reason in its tooltip. -->
<label
  class="gr-toggle"
  class:off={!choice.available}
  title={choice.title}
>
  <input
    type="checkbox"
    checked={choice.on}
    disabled={!choice.available}
    onchange={(e) => choice.set((e.currentTarget as HTMLInputElement).checked)}
  />
  <span>{grammarLoading() ? t().grammar.loadingLabel : t().grammar.label}</span>
</label>

<style>
  .gr-toggle {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-inline-start: 8px;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    white-space: nowrap;
    cursor: pointer;
  }

  .gr-toggle.off {
    opacity: 0.45;
    cursor: default;
  }

  .gr-toggle input {
    margin: 0;
    cursor: inherit;
  }
</style>
