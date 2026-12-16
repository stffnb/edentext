<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { reading } from '../collab/reading.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';

  // Greys every control inside while the tab reads along or Restrict Editing holds the
  // document (`comments` stays usable where comments are allowed): a disabled fieldset
  // disables its descendants, and `display: contents` keeps it out of the layout.
  let { comments = false, children }: { comments?: boolean; children: Snippet } = $props();
  const restricted = $derived(!!restrictionMode() && !(comments && restrictionMode() === 'comments'));
</script>

<fieldset class="read-gate" disabled={reading() || restricted}>{@render children()}</fieldset>

<style>
  .read-gate { display: contents; }
</style>
