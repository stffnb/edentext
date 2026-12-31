// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mark, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode, Mark as PMMark } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { authorColor, authorColors } from '../authorColors';
import { highlightPlugin } from './highlights';
import { wordRangeAt } from './spellCheck';
import { MultiRangeSelection } from '../multiSelection';
import { beforeRedraw, findSpan, keepSpan, redraws, ySync, type Span } from '../yjsPlaces';

// A comment: an annotation on a range of text. A mark, like `bookmark` — both formats
// store a range (ODF office:annotation + office:annotation-end, DOCX
// w:commentRangeStart/-End) and the pane has to find the text a comment points at.
// The whole comment rides the mark's attrs, so it needs no store of its own: two runs of
// the same comment carry identical attrs and merge back together. Ranges overlap, so a
// run carries a mark per comment it lies in.

/** An answer in a comment's thread: ODF's loext:parent-name, Word's w15:paraIdParent. */
export type CommentReply = { author: string; date: string; text: string };

export type CommentRange = {
  id: string;
  author: string;
  date: string;
  text: string;
  replies: CommentReply[];
  resolved: boolean;
  from: number;
  to: number;
  // The commented text itself, for the pane's quote line.
  quote: string;
};

// Fired by the context menu; App.svelte owns the prompt and the pane.
export const OPEN_COMMENT_EVENT = 'odf-new-comment';

// Comments made in one millisecond share a date, and the pane orders those by id: the
// counter keeps them in the order they were made, the random tail apart across clients.
let lastIdMs = 0, idSeq = 0;
export function newCommentId(): string {
  const now = Date.now();
  idSeq = now === lastIdMs ? idSeq + 1 : 0;
  lastIdMs = now;
  return `c${now.toString(36)}${idSeq.toString(36).padStart(3, '0')}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

// A comment still being written: only where it will go, so it is outside the document
// and its history until Add. A bookmark, as a cell selection comments several ranges.
// `gone`: another client deleted that text; it is found again once an undo brings it back.
type DraftState = { sel: SelectionBookmark | null; gone: Span[] | null };
const NO_DRAFT: DraftState = { sel: null, gone: null };
const draftKey = new PluginKey<DraftState>('commentDraft');

function draftPlugin(): Plugin<DraftState> {
  let before: Span[] | null = null;
  return new Plugin<DraftState>({
    key: draftKey,
    state: {
      init: () => NO_DRAFT,
      apply(tr, draft, old) {
        const set = tr.getMeta(draftKey) as SelectionBookmark | null | undefined;
        if (set !== undefined) return set ? { sel: set, gone: null } : NO_DRAFT;
        if (!tr.docChanged || !(draft.sel || draft.gone)) return draft;
        const y = redraws(tr) ? ySync(old) : null, spans = draft.gone ?? before;
        if (y && spans) {
          const found = MultiRangeSelection.of(tr.doc, spans.flatMap((s) => { const at = findSpan(y, tr.doc, s); return at ? [at] : []; }));
          return found ? { sel: found.getBookmark(), gone: null } : { sel: null, gone: spans };
        }
        // The draft goes with its text: nothing is left to comment on.
        const next = draft.sel?.map(tr.mapping);
        return !next ? draft : next.resolve(tr.doc).empty ? NO_DRAFT : { sel: next, gone: null };
      },
    },
    view: (view) => beforeRedraw(view, () => {
      const y = ySync(view.state), sel = draftKey.getState(view.state)?.sel?.resolve(view.state.doc);
      const spans = y && sel ? sel.ranges.map((r) => keepSpan(y, view.state.doc, r.$from.pos, r.$to.pos)) : [];
      before = spans.length && spans.every((s) => s) ? spans as Span[] : null;
    }),
  });
}

/** Whether another client deleted the text the comment being written is for. */
export const draftGone = (state: EditorState): boolean => !!draftKey.getState(state)?.gone;

export type CommentDraft = { from: number; to: number; quote: string };

export function commentDraft(state: EditorState): CommentDraft | null {
  const sel = draftKey.getState(state)?.sel?.resolve(state.doc);
  return sel ? { from: sel.from, to: sel.to, quote: state.doc.textBetween(sel.from, sel.to, ' ', ' ') } : null;
}

/** Where a stored draft's text is now: at its place, else the nearest same text, else the block there. */
export function findDraftPlace(doc: PMNode, { from, to, quote }: CommentDraft): { from: number; to: number } | null {
  const size = doc.content.size;
  if (from < to && to <= size && doc.textBetween(from, to, ' ', ' ') === quote
    && doc.resolve(from).parent.inlineContent && doc.resolve(to).parent.inlineContent) return { from, to };
  let best: { from: number; to: number } | null = null;
  if (quote) doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, ' ', ' ');
    for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
      const at = pos + 1 + i;
      if ((!best || Math.abs(at - from) < Math.abs(best.from - from)) && at + quote.length <= size
        && doc.textBetween(at, at + quote.length, ' ', ' ') === quote) best = { from: at, to: at + quote.length };
    }
    return true;
  });
  if (best) return best;
  const { $from } = TextSelection.near(doc.resolve(Math.max(0, Math.min(from, size))));
  return $from.parent.content.size ? { from: $from.start(), to: $from.end() } : null;
}

function commentMarks(marks: readonly PMMark[]): PMMark[] {
  return marks.filter((m) => m.type.name === 'comment' && typeof m.attrs.id === 'string' && m.attrs.id);
}

// A shared session keys a mark by its attrs, so two clients changing one comment at once leave
// a mark per version on its text. They become one: every answer of both (an answer edited on
// one side by author and date, the longer text kept), the longer body, resolved if either was.
export function mergeCommentVersions(tr: Transaction): boolean {
  const versions = new Map<string, Map<string, PMMark>>();
  tr.doc.descendants((node) => {
    if (!node.isText) return true;
    for (const m of commentMarks(node.marks)) {
      const id = m.attrs.id as string;
      if (!versions.has(id)) versions.set(id, new Map());
      versions.get(id)!.set(JSON.stringify(m.attrs), m);
    }
    return false;
  });
  const longer = (a: string, b: string) => (b.length > a.length || (b.length === a.length && b > a) ? b : a);
  const merged = new Map<string, PMMark>();
  for (const [id, byJson] of versions) {
    if (byJson.size < 2) continue;
    const all = [...byJson.keys()].sort().map((k) => byJson.get(k)!);
    const replies = new Map<string, CommentReply>();
    for (const r of all.flatMap((m) => repliesOf(m.attrs.replies))) {
      const key = `${r.author}\n${r.date}`;
      const had = replies.get(key);
      replies.set(key, had ? { ...had, text: longer(had.text, r.text) } : r);
    }
    merged.set(id, all[0].type.create({
      ...all[0].attrs,
      text: all.map((m) => String(m.attrs.text ?? '')).reduce(longer),
      replies: [...replies.values()].sort((a, b) => a.date.localeCompare(b.date) || a.author.localeCompare(b.author)),
      resolved: all.some((m) => m.attrs.resolved === true),
    }));
  }
  if (!merged.size) return false;
  const doc = tr.doc;
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (const m of commentMarks(node.marks)) {
      const to = merged.get(m.attrs.id as string);
      if (to && !m.eq(to)) tr.removeMark(pos, pos + node.nodeSize, m);
      if (to) tr.addMark(pos, pos + node.nodeSize, to);
    }
    return false;
  });
  return true;
}

// The card last chosen: comments over one text cannot be told apart by the selection.
const pickedKey = new PluginKey<string | null>('commentPicked');

/** Makes `id` the active comment for as long as this selection stands. */
export function pickComment(tr: Transaction, id: string): Transaction {
  return tr.setMeta(pickedKey, id);
}

// The next key would replace a selection left on commented text.
function caretBehind(tr: Transaction): Transaction {
  const $to = tr.selection.ranges.reduce(($a, { $to: $b }) => ($b.pos > $a.pos ? $b : $a), tr.selection.$to);
  return tr.setSelection(Selection.findFrom($to, -1, true) ?? Selection.near($to));
}

function repliesOf(value: unknown): CommentReply[] {
  const list = typeof value === 'string' ? safeParse(value) : value;
  if (!Array.isArray(list)) return [];
  return list.map((r) => ({
    author: String((r as CommentReply)?.author ?? ''),
    date: String((r as CommentReply)?.date ?? ''),
    text: String((r as CommentReply)?.text ?? ''),
  }));
}

function safeParse(json: string): unknown {
  try { return JSON.parse(json); } catch { return []; }
}

/** The comment the selection lies within — what the pane highlights and the bar thickens. */
export function commentIdAt(state: EditorState, ranges?: CommentRange[]): string | null {
  const { from, to } = state.selection;
  // By range, not by the marks at the caret: the mark is non-inclusive, so a selection
  // over the whole comment — what a click on the pane's card makes — carries none.
  const here = (ranges ?? commentRanges(state.doc)).filter((c) => c.from <= from && to <= c.to);
  const picked = pickedKey.getState(state);
  if (picked && here.some((c) => c.id === picked)) return picked;
  // Else the innermost: a click in a word means the word's comment, not the sentence's.
  return here.reduce<CommentRange | null>((best, c) => (!best || c.to - c.from < best.to - best.from ? c : best), null)?.id ?? null;
}

// Every comment range in document order. Adjacent text nodes sharing an id merge into
// one; an id split by a paragraph boundary yields several, which is why the commands
// walk all of them and the pane (`comments`) keeps only the first per id.
// Kept per doc, read-only: every view, bar and pane asks on each transaction.
const rangesOf = new WeakMap<PMNode, CommentRange[]>();
export function commentRanges(doc: PMNode): CommentRange[] {
  const known = rangesOf.get(doc);
  if (known) return known;
  const out: CommentRange[] = [];
  const last = new Map<string, CommentRange>();
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (const mark of commentMarks(node.marks)) {
      const id = mark.attrs.id as string;
      const before = last.get(id);
      if (before?.to === pos) {
        before.to = pos + node.nodeSize;
        before.quote += node.text ?? '';
        continue;
      }
      const range: CommentRange = {
        id,
        author: String(mark.attrs.author ?? ''),
        date: String(mark.attrs.date ?? ''),
        text: String(mark.attrs.text ?? ''),
        replies: repliesOf(mark.attrs.replies),
        resolved: mark.attrs.resolved === true,
        from: pos,
        to: pos + node.nodeSize,
        quote: node.text ?? '',
      };
      last.set(id, range);
      out.push(range);
    }
    return false;
  });
  // Oldest first where several start together: an edit reorders a run's marks.
  out.sort((a, b) => a.from - b.from || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  rangesOf.set(doc, out);
  return out;
}

// One entry per comment, in document order — what the pane lists.
export function comments(doc: PMNode): CommentRange[] {
  const seen = new Set<string>();
  return commentRanges(doc).filter((c) => !seen.has(c.id) && seen.add(c.id));
}

// Takes one comment off its range; a comment over the same text keeps its mark.
function removeCommentMark(tr: Transaction, doc: PMNode, r: CommentRange): void {
  doc.nodesBetween(r.from, r.to, (node, pos) => {
    for (const m of commentMarks(node.marks)) {
      if (m.attrs.id === r.id) tr.removeMark(Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to), m);
    }
  });
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    comment: {
      /** Comments the selection and puts the caret behind it; returns false on an empty one, as in Word. */
      addComment: (opts: { author: string; text: string }) => ReturnType;
      updateComment: (id: string, patch: { text?: string; resolved?: boolean; replies?: CommentReply[] }) => ReturnType;
      /** Appends to the comment's thread, as the reply box in either review view does. */
      replyToComment: (id: string, reply: { author: string; text: string }) => ReturnType;
      /** Rewrites answer `index` of the thread, keeping its author and date; empty text removes it. */
      editCommentReply: (id: string, index: number, text: string) => ReturnType;
      /** Takes answer `index` out of the thread; the comment and the other answers stay. */
      removeCommentReply: (id: string, index: number) => ReturnType;
      removeComment: (id: string) => ReturnType;
      /** Marks these comments handled, or open again, as one step. */
      resolveComments: (ids: string[], resolved: boolean) => ReturnType;
      /** Takes these comments off their text as one step. */
      removeComments: (ids: string[]) => ReturnType;
      /** Opens a comment on the selection, else the caret's word, or on `at`, for writing; neither the document nor the selection changes. */
      startCommentDraft: (at?: { from: number; to: number }) => ReturnType;
      cancelCommentDraft: () => ReturnType;
      /** A selection still on this comment's text becomes the caret behind it, as its card gives the keys back. */
      leaveComment: (id: string) => ReturnType;
      /** Comments the text the draft was opened on, which has followed every edit since. */
      submitCommentDraft: (opts: { author: string; text: string }) => ReturnType;
    };
  }
}

export const Comment = Mark.create({
  name: 'comment',
  // The range is fixed: typing at either end stays outside it, as in Word.
  inclusive: false,
  // Above the formatting marks, so the highlight wraps them rather than splitting them.
  excludes: '',

  addAttributes() {
    return {
      id: { default: '', parseHTML: (el) => el.getAttribute('data-comment') || '', renderHTML: (a) => ({ 'data-comment': String(a.id ?? '') }) },
      author: { default: '', parseHTML: (el) => el.getAttribute('data-comment-author') || '', renderHTML: (a) => ({ 'data-comment-author': String(a.author ?? '') }) },
      date: { default: '', parseHTML: (el) => el.getAttribute('data-comment-date') || '', renderHTML: (a) => ({ 'data-comment-date': String(a.date ?? '') }) },
      text: { default: '', parseHTML: (el) => el.getAttribute('data-comment-text') || '', renderHTML: (a) => ({ 'data-comment-text': String(a.text ?? '') }) },
      replies: {
        default: [] as CommentReply[],
        parseHTML: (el) => repliesOf(el.getAttribute('data-comment-replies') || '[]'),
        renderHTML: (a) => {
          const list = repliesOf(a.replies);
          return list.length ? { 'data-comment-replies': JSON.stringify(list) } : {};
        },
      },
      resolved: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-comment-resolved') === 'true',
        renderHTML: (a) => (a.resolved ? { 'data-comment-resolved': 'true' } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-comment]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'pm-comment' }), 0];
  },

  addCommands() {
    return {
      addComment:
        ({ author, text }) =>
        ({ tr, state, dispatch }) => {
          if (tr.selection.empty) return false;
          if (dispatch) {
            // tr.addMark, not setMark: that would merge this comment into one already there.
            const id = newCommentId();
            const mark = state.schema.marks.comment.create({
              id, author, text, replies: [], date: new Date().toISOString(), resolved: false,
            });
            for (const { $from, $to } of tr.selection.ranges) tr.addMark($from.pos, $to.pos, mark);
            caretBehind(tr);
            pickComment(tr, id);
          }
          return true;
        },
      updateComment:
        (id, patch) =>
        ({ tr, state, dispatch }) => {
          const ranges = commentRanges(state.doc).filter((c) => c.id === id);
          if (!ranges.length) return false;
          if (dispatch) {
            for (const r of ranges) {
              removeCommentMark(tr, state.doc, r);
              tr.addMark(r.from, r.to, state.schema.marks.comment.create({
                id: r.id, author: r.author, date: r.date,
                text: patch.text ?? r.text,
                replies: patch.replies ?? r.replies,
                resolved: patch.resolved ?? r.resolved,
              }));
            }
          }
          return true;
        },
      replyToComment:
        (id, reply) =>
        ({ state, commands }) => {
          const c = commentRanges(state.doc).find((r) => r.id === id);
          if (!c || !reply.text.trim()) return false;
          return commands.updateComment(id, {
            replies: [...c.replies, { author: reply.author, text: reply.text.trim(), date: new Date().toISOString() }],
          });
        },
      editCommentReply:
        (id, index, text) =>
        ({ state, commands }) => {
          const c = commentRanges(state.doc).find((r) => r.id === id);
          const old = c?.replies[index];
          if (!c || !old) return false;
          if (!text.trim()) return commands.removeCommentReply(id, index);
          if (text.trim() === old.text) return false;
          return commands.updateComment(id, { replies: c.replies.map((r, i) => (i === index ? { ...r, text: text.trim() } : r)) });
        },
      removeCommentReply:
        (id, index) =>
        ({ state, commands }) => {
          const c = commentRanges(state.doc).find((r) => r.id === id);
          if (!c?.replies[index]) return false;
          return commands.updateComment(id, { replies: c.replies.filter((_r, i) => i !== index) });
        },
      removeComment:
        (id) =>
        ({ tr, state, dispatch }) => {
          const ranges = commentRanges(state.doc).filter((c) => c.id === id);
          if (!ranges.length) return false;
          if (dispatch) for (const r of ranges) removeCommentMark(tr, state.doc, r);
          return true;
        },
      resolveComments:
        (ids, resolved) =>
        ({ tr, state, dispatch }) => {
          const ranges = commentRanges(state.doc).filter((c) => ids.includes(c.id) && c.resolved !== resolved);
          if (!ranges.length) return false;
          if (dispatch) {
            for (const r of ranges) {
              removeCommentMark(tr, state.doc, r);
              tr.addMark(r.from, r.to, state.schema.marks.comment.create({
                id: r.id, author: r.author, date: r.date, text: r.text, replies: r.replies, resolved,
              }));
            }
          }
          return true;
        },
      removeComments:
        (ids) =>
        ({ tr, state, dispatch }) => {
          const ranges = commentRanges(state.doc).filter((c) => ids.includes(c.id));
          if (!ranges.length) return false;
          if (dispatch) for (const r of ranges) removeCommentMark(tr, state.doc, r);
          return true;
        },
      leaveComment:
        (id) =>
        ({ tr, dispatch }) => {
          const { from, to, empty } = tr.selection;
          const ranges = commentRanges(tr.doc).filter((c) => c.id === id);
          if (empty || !ranges.length || from < ranges[0].from || to > ranges[ranges.length - 1].to) return false;
          if (dispatch) pickComment(caretBehind(tr), id);
          return true;
        },
      // At a bare caret the word it stands in or touches is commented; the caret stays in it.
      startCommentDraft:
        (at) =>
        ({ tr, state, dispatch }) => {
          if (at) {
            if (dispatch) tr.setMeta(draftKey, TextSelection.create(state.doc, at.from, at.to).getBookmark());
            return true;
          }
          let sel = state.selection;
          if (sel.empty) {
            const word = wordRangeAt(state, sel.from);
            if (!word) return false;
            sel = TextSelection.create(state.doc, word.from, word.to);
          }
          if (dispatch) tr.setMeta(draftKey, sel.getBookmark());
          return true;
        },
      cancelCommentDraft:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(draftKey, null);
          return true;
        },
      submitCommentDraft:
        (opts) =>
        ({ tr, state, commands, dispatch }) => {
          const draft = draftKey.getState(state)?.sel;
          if (!draft) return false;
          if (dispatch) tr.setSelection(draft.resolve(tr.doc)).setMeta(draftKey, null);
          return commands.addComment(opts);
        },
    };
  },

  addProseMirrorPlugins() {
    let cache: { doc: PMNode; id: string | null; set: DecorationSet } | null = null;
    return [
      new Plugin({
        key: new PluginKey('commentVersions'),
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((t) => t.docChanged && t.getMeta(ySyncPluginKey))) return null;
          const tr = state.tr;
          return mergeCommentVersions(tr) ? tr : null;
        },
      }),
      draftPlugin(),
      // Tinted while the caret is away in the box the comment is written in.
      highlightPlugin('comment-draft', (state) => {
        const sel = draftKey.getState(state)?.sel?.resolve(state.doc);
        return sel ? DecorationSet.create(state.doc, sel.ranges.map((r) =>
          Decoration.inline(r.$from.pos, r.$to.pos, { class: 'pm-comment-tint pm-comment-active' }))) : null;
      }),
      new Plugin<string | null>({
        key: pickedKey,
        state: {
          init: () => null,
          apply: (tr, id) => tr.getMeta(pickedKey) ?? (tr.selectionSet ? null : id),
        },
        props: {
          // Each open comment tinted in its author's colour, which the mark cannot know;
          // the one the selection lies in heavier, the document half of the pairing the
          // pane draws on its card. A handled one keeps the mark's grey underline.
          decorations(state) {
            const ranges = commentRanges(state.doc);
            const id = commentIdAt(state, ranges);
            if (cache?.doc === state.doc && cache.id === id) return cache.set;
            const colors = authorColors(state.doc);
            const set = DecorationSet.create(state.doc, ranges.filter((c) => !c.resolved).map((c) =>
              Decoration.inline(c.from, c.to, {
                class: c.id === id ? 'pm-comment-tint pm-comment-active' : 'pm-comment-tint',
                style: `--comment-author: ${authorColor(colors, c.author)}`,
              })));
            cache = { doc: state.doc, id, set };
            return set;
          },
        },
      }),
    ];
  },
});
