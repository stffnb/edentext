// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether this user is offered shared sessions, and how one tells them about the others:
// chat previews, the tab title's count, the chat on joining, arrival notices. One JSON key
// that exists only once a field differs from the default; embedded, page-long only.

import { embedded } from '../embed/mode';
import { prefs, onRestored } from './prefs';

/** Which incoming chat messages show a moment above the chat button. */
export type ChatPreviews = 'all' | 'mentions' | 'off';
export type CollabSettings = { offer: boolean; previews: ChatPreviews; titleCount: boolean; chatOnJoin: boolean; arrivals: boolean };

const KEY = 'edentext-collab';
const DEFAULTS: CollabSettings = { offer: true, previews: 'all', titleCount: true, chatOnJoin: true, arrivals: true };
export const CHAT_PREVIEWS: ChatPreviews[] = ['all', 'mentions', 'off'];

export function loadCollabSettings(): CollabSettings {
  try {
    const raw = JSON.parse(prefs.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return {
      offer: raw.offer !== false,
      previews: CHAT_PREVIEWS.includes(raw.previews) ? raw.previews : DEFAULTS.previews,
      titleCount: raw.titleCount !== false,
      chatOnJoin: raw.chatOnJoin !== false,
      arrivals: raw.arrivals !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = $state(loadCollabSettings());

export function collabSettings(): CollabSettings { return current; }

export function setCollabSettings(patch: Partial<CollabSettings>): void {
  current = { ...current, ...patch };
  if (embedded) return;
  const changed = Object.entries(current).filter(([k, v]) => DEFAULTS[k as keyof CollabSettings] !== v);
  try {
    if (!changed.length) prefs.removeItem(KEY);
    else prefs.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
  } catch { /* the choice still holds for this page */ }
}

onRestored(KEY, () => { current = loadCollabSettings(); });
