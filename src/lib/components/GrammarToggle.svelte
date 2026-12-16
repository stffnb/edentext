<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { codeForTag, documentLangs, NO_LANGUAGE, westernCode, type DocumentLanguage } from '../storage/documentLanguage';
  import { grammarEnabled, grammarEngine, grammarServerHost, setGrammarEnabled, grammarLoading } from '../spell/grammar.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { uniformLanguage } from '../utils/selectionFormat';

  let { value, other = null, editor = null, tick = -1 }: { value: DocumentLanguage; other?: string | null; editor?: Editor | null; tick?: number } = $props();

  let language = $derived.by(() => {
    if (tick < 0 || !editor) return westernCode(value, other);
    const tag = uniformLanguage(editor.state, documentLangs(value, other));
    if (tag === null) return westernCode(value, other);
    return tag === '' ? NO_LANGUAGE : codeForTag(tag) ?? NO_LANGUAGE;
  });
  let engine = $derived(grammarEngine(language));
  let available = $derived(engine !== null);
</script>

<!-- Beside the control that decides whether it is available: pick German and it
     greys out, with the reason in its tooltip. -->
<label
  class="gr-toggle"
  class:off={!available}
  title={!available ? t().grammar.unavailable : engine === 'harper' ? t().grammar.hint : t().grammar.hintServer(grammarServerHost())}
>
  <input
    type="checkbox"
    checked={available && grammarEnabled()}
    disabled={!available}
    onchange={(e) => setGrammarEnabled((e.currentTarget as HTMLInputElement).checked)}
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
