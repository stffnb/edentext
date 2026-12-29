<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { focusInPlace } from '../editor/extensions/overlay';
  import type { CommentRange } from '../editor/extensions/comment';
  import { t } from '../i18n/i18n.svelte';
  import { formatMoment } from '../storage/dateFormat.svelte';
  import { aiAnswering, aiEnabled, AI_COMMENT_EVENT } from '../storage/ai.svelte';
  import { mentionsAi } from '../ai/tools';
  import { editsHeld } from '../collab/reading.svelte';
  import Icon from './ribbon/Icon.svelte';
  import { ensureUserName } from './reviewItems';
  import { authorColor, authorInk } from '../editor/authorColors';
  import { autosize, isSubmitKey } from '../utils/autosize';
  import MentionSuggest from './MentionSuggest.svelte';
  import { answerKey, commentText, dropCommentTexts, editKey, replyKey, setCommentText } from '../storage/commentDrafts.svelte';

  // One comment thread as both reviewing views show it: its quote, text, answers and a reply
  // box, with resolve, edit and remove in the head. Shared by the pane and the balloon; its
  // commands return focus to the text without scrolling there, as the reader is at the card.
  let { editor, c, author, colors, onSelect, compact = false }: {
    editor: Editor | null;
    c: CommentRange;
    author: string;
    /** Author → colour (`authorColors`): each name, the comment's and its answers', in its own. */
    colors: Map<string, string>;
    onSelect: () => void;
    /** A balloon not in use: its text cut to a few lines, its answers counted. */
    compact?: boolean;
  } = $props();

  // What is being written lives in the draft store, so a box is open where it holds a text.
  let draft = $derived(commentText(editKey(c.id)) ?? '');
  let editing = $derived(commentText(editKey(c.id)) !== undefined);
  let reply = $derived(commentText(replyKey(c.id)) ?? '');
  let replying = $derived(commentText(replyKey(c.id)) !== undefined);
  let replyBox = $state<HTMLTextAreaElement | null>(null);
  // The answer being rewritten, by its place in the thread; -1 for none.
  let editingReply = $derived(c.replies.findIndex((_, i) => commentText(answerKey(c.id, i)) !== undefined));
  let replyDraft = $derived(commentText(answerKey(c.id, editingReply)) ?? '');
  // A box opened here takes the keys; one from before a reload, or of the other view, does not.
  let opened = false;
  // Anything being done in the card shows all of it; a resolved one not in use only its
  // head and first line, as both word processors fold a handled comment.
  let full = $derived(!compact || editing || replying || editingReply >= 0);
  let folded = $derived(!full && c.resolved);

  function toggleEdit() {
    const text = editing ? null : c.text;
    closeEdits();
    opened = text !== null;
    setCommentText(editKey(c.id), text);
  }

  function closeEdits() {
    setCommentText(editKey(c.id), null);
    if (editingReply >= 0) setCommentText(answerKey(c.id, editingReply), null);
  }

  async function openReply() {
    if (!(await ensureUserName())) return;
    opened = true;
    setCommentText(replyKey(c.id), '');
  }

  function toggleReplyEdit(i: number) {
    const text = editingReply === i ? null : c.replies[i]?.text ?? '';
    closeEdits();
    opened = text !== null;
    setCommentText(answerKey(c.id, i), text);
  }

  function backToText() {
    if (!editor) return;
    editor.commands.leaveComment(c.id);
    focusInPlace(editor.view);
  }

  function commitReply() {
    const [index, text] = [editingReply, replyDraft];
    closeEdits();
    if (editor) { editor.chain().editCommentReply(c.id, index, text).run(); backToText(); }
  }

  function removeReply(i: number) {
    closeEdits();
    if (editor) { editor.chain().removeCommentReply(c.id, i).run(); backToText(); }
  }

  // Leaving the card's box without a change hands the keys back to the text, as a change does.
  function stopEditing() {
    dropCommentTexts(c.id);
    backToText();
  }

  function commit() {
    const text = draft.trim();
    closeEdits();
    if (editor) { editor.chain().updateComment(c.id, { text }).run(); backToText(); }
  }

  function sendReply() {
    const text = reply;
    if (!text.trim()) return;
    setCommentText(replyKey(c.id), null);
    if (editor) { editor.chain().replyToComment(c.id, { author, text }).run(); backToText(); }
    if (aiEnabled() && mentionsAi(text)) window.dispatchEvent(new CustomEvent(AI_COMMENT_EVENT, { detail: { id: c.id } }));
  }

  // The stored ISO date, in the reader's locale — an imported file may carry any format.

  function focus(node: HTMLTextAreaElement) {
    if (opened) node.focus();
    opened = false;
  }
</script>

<div class="head">
  <button class="card" onclick={onSelect}>
    <div class="meta">
      <b style:color={authorInk(authorColor(colors, c.author))}>{c.author || t().revisions.unknownAuthor}</b>
      <span>{formatMoment(c.date)}</span>
    </div>
  </button>
  {#if !editsHeld(true)}
  <button
    class="tool"
    class:on={c.resolved}
    aria-label={c.resolved ? t().comments.reopen : t().comments.resolve}
    title={c.resolved ? t().comments.reopen : t().comments.resolve}
    aria-pressed={c.resolved}
    onclick={() => { if (editor) { editor.chain().updateComment(c.id, { resolved: !c.resolved }).run(); backToText(); } }}
  >✓</button>
  <button
    class="tool edit"
    class:on={editing}
    aria-label={t().comments.edit}
    title={t().comments.edit}
    aria-pressed={editing}
    onclick={toggleEdit}
  ><Icon name="pencil" size={14} /></button>
  <button
    class="tool remove"
    aria-label={t().common.remove}
    title={t().common.remove}
    onclick={() => { if (editor) { editor.chain().leaveComment(c.id).run(); editor.chain().removeComment(c.id).run(); focusInPlace(editor.view); } }}
  ><Icon name="trash" size={14} /></button>
  {/if}
</div>
{#if !folded}
  <button class="card" onclick={onSelect}>
    <div class="quote doc-quote" dir="auto" style:border-color={authorColor(colors, c.author)}>{c.quote}</div>
  </button>
{/if}
{#if editing}
  <textarea
    rows="2"
    use:focus
    use:autosize={draft}
    bind:value={() => draft, (v) => setCommentText(editKey(c.id), v)}
    aria-label={t().comments.edit}
    onkeydown={(e) => { if (e.key === 'Escape') stopEditing(); else if (isSubmitKey(e)) commit(); }}
  ></textarea>
  <div class="actions">
    <button onclick={stopEditing}>{t().common.cancel}</button>
    <button class="primary" onclick={commit}>{t().common.ok}</button>
  </div>
{:else if full}
  <p class="body doc-quote" dir="auto">{c.text}</p>
{:else}
  <!-- Cut to a few lines; a click opens the card, as clicking its text does. -->
  <button class="card body clamp" class:line={folded} onclick={onSelect}>{c.text}</button>
{/if}

{#if full}
  {#each c.replies as r, i (i)}
    <div class="reply">
      <div class="head">
        <div class="meta"><b style:color={authorInk(authorColor(colors, r.author))}>{r.author || t().revisions.unknownAuthor}</b><span>{formatMoment(r.date)}</span></div>
        {#if !editsHeld(true)}
        <button
          class="tool edit"
          class:on={editingReply === i}
          aria-label={t().comments.editReply}
          title={t().comments.editReply}
          aria-pressed={editingReply === i}
          onclick={() => toggleReplyEdit(i)}
        ><Icon name="pencil" size={14} /></button>
        <button
          class="tool remove"
          aria-label={t().comments.removeReply}
          title={t().comments.removeReply}
          onclick={() => removeReply(i)}
        ><Icon name="trash" size={14} /></button>
        {/if}
      </div>
      {#if editingReply === i}
        <textarea
          rows="1"
          use:focus
          use:autosize={replyDraft}
          bind:value={() => replyDraft, (v) => setCommentText(answerKey(c.id, i), v)}
          aria-label={t().comments.editReply}
          onkeydown={(e) => { if (e.key === 'Escape') stopEditing(); else if (isSubmitKey(e)) commitReply(); }}
        ></textarea>
        <div class="actions">
          <button onclick={stopEditing}>{t().common.cancel}</button>
          <button class="primary" onclick={commitReply}>{t().common.ok}</button>
        </div>
      {:else}
        <p class="body doc-quote" dir="auto">{r.text}</p>
      {/if}
    </div>
  {/each}
{:else if c.replies.length}
  <button class="card replies" aria-expanded="false" onclick={onSelect}>
    <svg class="icon-flip" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>{t().comments.replies(c.replies.length)}
  </button>
{/if}

{#if aiAnswering.get(c.id) === ''}
  <div class="reply ai-working" role="status"><span class="spinner" aria-hidden="true"></span>{t().ai.answering}</div>
{:else if aiAnswering.has(c.id)}
  <div class="reply ai-error" role="alert">{aiAnswering.get(c.id)}</div>
{/if}

{#if replying}
  <textarea
    rows="1"
    use:focus
    use:autosize={reply}
    bind:this={replyBox}
    bind:value={() => reply, (v) => setCommentText(replyKey(c.id), v)}
    placeholder={t().comments.reply}
    aria-label={t().comments.reply}
    onkeydown={(e) => { if (e.key === 'Escape') stopEditing(); else if (isSubmitKey(e)) sendReply(); }}
  ></textarea>
  <MentionSuggest box={replyBox} />
  <div class="actions">
    <button onclick={stopEditing}>{t().common.cancel}</button>
    <button class="primary" onclick={sendReply}>{t().comments.reply}</button>
  </div>
{:else if !editing && editingReply < 0 && !folded && !editsHeld(true)}
  <div class="actions">
    <button onclick={openReply}>{t().comments.reply}</button>
  </div>
{/if}

<style>
  .ai-error { color: var(--color-danger); }
  .ai-working { display: flex; align-items: center; gap: 6px; color: var(--color-text-muted); }
  .spinner { width: 10px; height: 10px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .head { display: flex; align-items: flex-start; gap: 2px; }
  .head .card, .head .meta { flex: 1; min-width: 0; }

  .card {
    display: block;
    width: 100%;
    border: none;
    background: none;
    color: inherit;
    padding: 0;
    text-align: start;
    font: inherit;
    cursor: pointer;
  }

  /* Author over date: a name of any length keeps the date on a line of its own. */
  .meta { display: flex; flex-direction: column; color: var(--color-text-muted); }
  .meta b { color: var(--color-text); }
  .reply .meta { flex-direction: row; flex-wrap: wrap; column-gap: 6px; }

  /* Always drawn in the text colour: an action the reader cannot see is not offered. */
  .tool {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: none;
    color: var(--color-text);
    padding: 0;
    font: inherit;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
  }
  .tool:hover { background: var(--color-btn-hover); }
  .tool.on { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }

  .quote {
    margin: 3px 0;
    padding-inline-start: 6px;
    border-inline-start: 2px solid;
    color: var(--color-text-muted);
    /* Two lines of the annotated text is enough to recognise it. */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .body { margin: 4px 0; white-space: pre-wrap; }
  .body.clamp {
    display: -webkit-box;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    -webkit-box-orient: vertical;
    overflow: hidden;
    /* WebKit's clamp stops short of text with line breaks in it. */
    max-height: 6lh;
  }
  .body.clamp.line { -webkit-line-clamp: 1; line-clamp: 1; max-height: 1lh; }
  /* A disclosure arrow, in the text colour so folded answers are not overlooked. */
  .replies { display: flex; align-items: center; gap: 5px; margin-top: 4px; color: var(--color-text); }
  .replies svg { flex: none; transform: rotate(-90deg); }
  .replies:hover { text-decoration: underline; }

  /* An answer is indented under the comment it belongs to, as in a threaded pane. */
  .reply {
    margin-top: 4px;
    padding-inline-start: 6px;
    border-inline-start: 1px solid var(--color-border);
  }

  textarea {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 4px 6px;
    font: inherit;
    resize: none;
    overflow: hidden;
  }

  /* Wraps: the balloon is as wide as it is and a locale's labels are as long as they
     are — an unwrapped row would push its first button out of the card. */
  .actions { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
  .actions button {
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: none;
    color: var(--color-text-muted);
    padding: 2px 6px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); color: var(--color-text); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
