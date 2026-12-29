// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// How much markup the page shows (Word's "Display for review") and, per kind, whether it
// shows at all and where its cards go. Reactive singletons like printMarkup.svelte.ts:
// the Review tab flips them, the page CSS, the review layers and both panes read them.

import { printMarkup } from './printMarkup.svelte';
import { panesCover } from '../components/paneCover.svelte';
import { prefs, onRestored } from './prefs';

export type MarkupMode = 'all' | 'simple' | 'none' | 'original';
/** Beside the line the annotation belongs to, or listed in the pane next to the page. */
export type MarkupPlace = 'balloons' | 'pane';

const MODE_KEY = 'edentext-markup-mode';
const COMMENTS_KEY = 'edentext-markup-comments';
const CHANGES_KEY = 'edentext-markup-changes';
const COMMENT_PLACE_KEY = 'edentext-markup-comment-place';
const CHANGE_PLACE_KEY = 'edentext-markup-change-place';
const RESOLVED_KEY = 'edentext-markup-resolved';

export const MARKUP_MODES: MarkupMode[] = ['all', 'simple', 'none', 'original'];
export const MARKUP_PLACES: MarkupPlace[] = ['balloons', 'pane'];

const storedMode = prefs.getItem(MODE_KEY) as MarkupMode | null;
const place = (key: string): MarkupPlace => (prefs.getItem(key) === 'pane' ? 'pane' : 'balloons');

let mode = $state<MarkupMode>(storedMode && MARKUP_MODES.includes(storedMode) ? storedMode : 'all');
let comments = $state(prefs.getItem(COMMENTS_KEY) !== 'false');
let changes = $state(prefs.getItem(CHANGES_KEY) !== 'false');
let commentAt = $state<MarkupPlace>(place(COMMENT_PLACE_KEY));
let changeAt = $state<MarkupPlace>(place(CHANGE_PLACE_KEY));
let resolved = $state(prefs.getItem(RESOLVED_KEY) !== 'false');

/** Whether a mode has anything to show — the two that read as a finished text have not. */
const marks = (m: MarkupMode) => m === 'all' || m === 'simple';

function store(key: string, value: string, isDefault: boolean): void {
  if (isDefault) prefs.removeItem(key);
  else prefs.setItem(key, value);
}

export function markupMode(): MarkupMode { return mode; }

// The mode is the coarse switch over both kinds, so it carries them with it: picking a
// view that shows nothing leaves no button behind that claims otherwise.
export function setMarkupMode(m: MarkupMode): void {
  mode = m;
  setShowComments(marks(m));
  setShowChanges(marks(m));
  store(MODE_KEY, m, m === 'all');
}

export function showComments(): boolean { return comments; }

export function setShowComments(on: boolean): void {
  comments = on;
  store(COMMENTS_KEY, 'false', on);
  if (on) liftMode();
}

export function showChanges(): boolean { return changes; }

export function setShowChanges(on: boolean): void {
  changes = on;
  store(CHANGES_KEY, 'false', on);
  if (on) liftMode();
}

// Asking for a kind in a view that hides everything means asking for the full view, as
// Word's Show comments does in No markup.
function liftMode(): void {
  if (marks(mode)) return;
  mode = 'all';
  prefs.removeItem(MODE_KEY);
}

export function commentPlace(): MarkupPlace { return commentAt; }

export function setCommentPlace(p: MarkupPlace): void {
  commentAt = p;
  store(COMMENT_PLACE_KEY, p, p === 'balloons');
  if (p === 'pane') listed = 'comments';
}

export function changePlace(): MarkupPlace { return changeAt; }

export function setChangePlace(p: MarkupPlace): void {
  changeAt = p;
  store(CHANGE_PLACE_KEY, p, p === 'balloons');
  if (p === 'pane') listed = 'changes';
}

/** Whether a resolved comment keeps its card, greyed, as in both word processors. */
export function showResolved(): boolean { return resolved; }

export function setShowResolved(on: boolean): void {
  resolved = on;
  store(RESOLVED_KEY, 'false', on);
}

// Which changes the page marks up (Word's Show Markup: specific people, insertions and
// deletions, formatting). A view of this session, never stored: names are per document.
// A change left out reads as accepted, as in Word; the pane and the bars skip it too.
export type MarkupKind = 'insDel' | 'format';
let hiddenAuthors = $state<string[]>([]);
let hiddenKinds = $state<MarkupKind[]>([]);

export function reviewerShown(author: string): boolean { return !hiddenAuthors.includes(author); }

export function setReviewerShown(author: string, on: boolean): void {
  hiddenAuthors = on ? hiddenAuthors.filter((a) => a !== author) : [...hiddenAuthors.filter((a) => a !== author), author];
}

/** Every reviewer shown again: Word's All Reviewers. */
export function showAllReviewers(): void { hiddenAuthors = []; }

/** Whether some reviewer is left out. */
export function reviewersFiltered(): boolean { return hiddenAuthors.length > 0; }

export function kindShown(kind: MarkupKind): boolean { return !hiddenKinds.includes(kind); }

export function setKindShown(kind: MarkupKind, on: boolean): void {
  hiddenKinds = on ? hiddenKinds.filter((k) => k !== kind) : [...hiddenKinds.filter((k) => k !== kind), kind];
}

/** Whether the page marks this change up; `plain` views mark none up anyway. */
export function revisionShown(r: { author: string; kind: string }): boolean {
  return reviewerShown(r.author) && kindShown(r.kind === 'formatChange' ? 'format' : 'insDel');
}

/** Changes whenever `revisionShown` may answer otherwise, for a cache keyed on it. */
export function markupFilterKey(): string {
  return hiddenKinds.length || hiddenAuthors.length ? `${hiddenKinds.join()}|${hiddenAuthors.join('\n')}` : '';
}

// Through markupView, so a stored flag can never outvote the mode that hides its kind.
export const commentsInMargin = (): boolean => markupView().comments && commentAt === 'balloons' && !noMargin;
export const changesInMargin = (): boolean => markupView().changes && changeAt === 'balloons' && !noMargin;
export const commentsInPane = (): boolean => markupView().comments && (panesCover() ? listed === 'comments' : commentAt === 'pane');
export const changesInPane = (): boolean => markupView().changes && (panesCover() ? listed === 'changes' : changeAt === 'pane');

// A pane that covers the document opens when asked for and is no lasting place; a phone's web
// view has no margin for balloons either.
let noMargin = $state(false);
let listed = $state<'comments' | 'changes' | null>(null);

export function setNoMargin(on: boolean): void { noMargin = on; }

/** Opens the covering pane of comments or changes, or closes it. */
export function listMarkup(kind: 'comments' | 'changes' | null): void { listed = kind; }

/** What the mode and the two kinds come to: the one truth for the layers and the page. */
export type MarkupView = {
  /** The deleted text is out — the text as it would read. */
  hideDeletions: boolean;
  /** The inserted text is out — the text as it read before. */
  hideInsertions: boolean;
  /** No underline, strike or author colour on what is left. */
  plainRevisions: boolean;
  comments: boolean;
  changes: boolean;
};

// A printout without its markup (Print markup off) reads as "No markup" does, whatever
// the mode. While a print or its preview lays the page out, the page shows that view;
// the stored mode and kinds stay as they are.
const NO_MARKUP: MarkupView = { hideDeletions: true, hideInsertions: false, plainRevisions: true, comments: false, changes: false };
let printing = $state(false);

/** Whether the page is laid out for a print or its preview. */
export function printingLayout(): boolean { return printing; }

export function setPrintingLayout(on: boolean): void { printing = on; }

/** The view a printout shows: the page's, or none of the markup when Print markup is off. */
export function printView(): MarkupView {
  return printMarkup() ? screenView() : NO_MARKUP;
}

export function markupView(): MarkupView {
  return printing ? printView() : screenView();
}

function screenView(): MarkupView {
  // Only the full view leaves a change marked up; the other three show a finished text.
  const marked = mode === 'all' && changes;
  return {
    hideDeletions: mode !== 'original' && !marked,
    hideInsertions: mode === 'original',
    plainRevisions: !marked,
    comments: comments && marks(mode),
    changes: changes && marks(mode),
  };
}

/** The same view as attributes, for a page the print paths build from scratch. */
export function markupAttrs(v: MarkupView = markupView()): string {
  return [
    v.hideDeletions && 'data-hide-deletions',
    v.hideInsertions && 'data-hide-insertions',
    v.plainRevisions && 'data-plain-markup',
    !v.comments && 'data-hide-comments',
  ].filter(Boolean).map((a) => ` ${a}`).join('');
}

for (const key of [MODE_KEY, COMMENTS_KEY, CHANGES_KEY, COMMENT_PLACE_KEY, CHANGE_PLACE_KEY, RESOLVED_KEY]) {
  onRestored(key, () => {
    const m = prefs.getItem(MODE_KEY) as MarkupMode | null;
    mode = m && MARKUP_MODES.includes(m) ? m : 'all';
    comments = prefs.getItem(COMMENTS_KEY) !== 'false';
    changes = prefs.getItem(CHANGES_KEY) !== 'false';
    commentAt = place(COMMENT_PLACE_KEY);
    changeAt = place(CHANGE_PLACE_KEY);
    resolved = prefs.getItem(RESOLVED_KEY) !== 'false';
  });
}
