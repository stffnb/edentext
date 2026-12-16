<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { t } from '../i18n/i18n.svelte';
  import { kindShown, setKindShown, reviewerShown, setReviewerShown, showAllReviewers, reviewersFiltered, type MarkupKind } from '../storage/markup.svelte';
  import { revisionAuthors } from './reviewItems';

  // The display menu's second half in both chromes: which kinds and whose changes the page
  // marks up (Word's Show Markup). The menu stays open, so several can be ticked in a row.
  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  let authors = $derived(tick >= 0 && editor ? revisionAuthors(editor) : []);
  const KINDS: [MarkupKind, () => string][] = [
    ['insDel', () => t().revisions.showInsDel],
    ['format', () => t().revisions.showFormatting],
  ];
</script>

<hr />
{#each KINDS as [kind, label] (kind)}
  <button role="menuitemcheckbox" aria-checked={kindShown(kind)} onclick={() => setKindShown(kind, !kindShown(kind))}>
    <span class="menu-check">{kindShown(kind) ? '✓' : ''}</span>{label()}
  </button>
{/each}
{#if authors.length > 1 || reviewersFiltered()}
  <hr />
  <button role="menuitemcheckbox" aria-checked={!reviewersFiltered()} onclick={showAllReviewers}>
    <span class="menu-check">{reviewersFiltered() ? '' : '✓'}</span>{t().revisions.allReviewers}
  </button>
  {#each authors as a (a)}
    <button role="menuitemcheckbox" aria-checked={reviewerShown(a)} onclick={() => setReviewerShown(a, !reviewerShown(a))}>
      <span class="menu-check">{reviewerShown(a) ? '✓' : ''}</span><bdi>{a || t().revisions.unknownAuthor}</bdi>
    </button>
  {/each}
{/if}
