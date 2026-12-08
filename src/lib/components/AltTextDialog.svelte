<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { altTextTarget } from './frameCommands';
  import { t } from '../i18n/i18n.svelte';

  // The alternative text of a picture, text box or shape: room for a real description.
  // On the frame at `pos`, else the selected one; OK writes `alt` in one undo step.
  let { open = $bindable(false), editor, pos = null }: { open?: boolean; editor: Editor | null; pos?: number | null } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let areaEl = $state<HTMLTextAreaElement | null>(null);
  let text = $state('');
  let at: number | null = null;

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) show(el);
    else if (!open && el.open) el.close();
  });

  function show(el: HTMLDialogElement) {
    at = pos ?? altTextTarget(editor);
    const node = at == null ? null : editor?.state.doc.nodeAt(at);
    if (!node || !('alt' in node.attrs)) { open = false; return; }
    text = String(node.attrs.alt ?? '');
    el.showModal();
    queueMicrotask(() => areaEl?.focus());
  }

  function apply() {
    open = false;
    const target = at, node = target == null ? null : editor?.state.doc.nodeAt(target);
    if (!editor || target == null || !node) return;
    const value = text.trim();
    if (value === String(node.attrs.alt ?? '')) return;
    // By place and type, as the dialog took the focus: only while the frame is still there.
    editor.chain().focus().command(({ tr }) => {
      if (tr.doc.nodeAt(target)?.type !== node.type) return false;
      tr.setNodeAttribute(target, 'alt', value);
      return true;
    }).run();
  }
</script>

<dialog
  bind:this={dialogEl}
  class="alt-text-dialog"
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-labelledby="alt-text-title"
>
  <div class="body">
    <h2 id="alt-text-title">{t().ribbon.altText}</h2>
    <p id="alt-text-guide">{t().ribbon.altTextGuide}</p>
    <textarea
      bind:this={areaEl}
      bind:value={text}
      rows="6"
      dir="auto"
      placeholder={t().ribbon.altTextHint}
      aria-label={t().ribbon.altText}
      aria-describedby="alt-text-guide"
      onkeydown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); } }}
    ></textarea>
    <div class="actions">
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 440px;
    max-width: calc(90vw / var(--zoomed, 1));
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; margin: 0; }
  p { margin: 0; color: var(--color-text-muted); line-height: 1.4; }
  textarea {
    min-height: 6.5em;
    max-height: calc(60vh / var(--zoomed, 1));
    resize: vertical;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 6px 8px;
    font: inherit;
    line-height: 1.4;
  }
  textarea:focus { outline: none; border-color: var(--color-primary); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 2px; }
  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
