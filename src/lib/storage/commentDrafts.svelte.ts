// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docDisk, docKey } from './docScope';

// Comment text being written and not posted: neither in the file nor in a shared session, so
// a tab that ends would take it along. Shared by the pane and the balloons.

const KEY = docKey('edentext-comment-drafts');

/** Where the comment not yet in the document goes; its quote finds the text again. */
export type DraftPlace = { from: number; to: number; quote: string };
type Drafts = { texts: Record<string, string>; place: DraftPlace | null };

/** The comment not yet in the document; every other key starts with a comment's id. */
export const NEW_COMMENT = '';
export const replyKey = (id: string) => `${id}/reply`;
export const editKey = (id: string) => `${id}/text`;
export const answerKey = (id: string, index: number) => `${id}/${index}`;

function load(): Drafts {
  try {
    const { texts, place } = JSON.parse(docDisk.getItem(KEY) ?? '{}');
    return {
      texts: Object.fromEntries(Object.entries(texts ?? {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
      place: Number.isInteger(place?.from) && Number.isInteger(place?.to) && typeof place.quote === 'string' ? place : null,
    };
  } catch {
    return { texts: {}, place: null };
  }
}

const drafts = $state(load());

function save(): void {
  try {
    if (Object.keys(drafts.texts).length) docDisk.setItem(KEY, JSON.stringify(drafts));
    else docDisk.removeItem(KEY);
  } catch { /* a full storage costs the draft's copy, not the draft */ }
}

export const commentText = (key: string): string | undefined => drafts.texts[key];

/** Whether a box is open in a comment's card. */
export const writesIn = (id: string): boolean => Object.keys(drafts.texts).some((key) => key.startsWith(`${id}/`));

/** Null: posted or given up. */
export function setCommentText(key: string, text: string | null): void {
  if (text === null) delete drafts.texts[key];
  else drafts.texts[key] = text;
  save();
}

/** Closes what is open in a comment's card. */
export function dropCommentTexts(id: string): void {
  for (const key of Object.keys(drafts.texts)) if (key.startsWith(`${id}/`)) delete drafts.texts[key];
  save();
}

export const draftPlace = (): DraftPlace | null => drafts.place;

/** Follows the new comment's text through edits; null ends the draft. */
export function setDraftPlace(place: DraftPlace | null): void {
  const old = drafts.place;
  if (old?.from === place?.from && old?.to === place?.to && old?.quote === place?.quote) return;
  drafts.place = place;
  if (!place) delete drafts.texts[NEW_COMMENT];
  save();
}

/** Another document, or the start: only the drafts on these comments stay. */
export function keepCommentTexts(ids: Set<string>): void {
  for (const key of Object.keys(drafts.texts)) {
    if (key !== NEW_COMMENT && !ids.has(key.slice(0, key.lastIndexOf('/')))) delete drafts.texts[key];
  }
  save();
}
