// How a shared session tells this user about the others: chat previews, the tab title's
// count, the chat on joining and arrival notices. App-wide, one JSON key that exists only
// once a field differs from the default; embedded, page-long only.

import { embedded } from '../embed/mode';

/** Which incoming chat messages show a moment above the chat button. */
export type ChatPreviews = 'all' | 'mentions' | 'off';
export type CollabSettings = { previews: ChatPreviews; titleCount: boolean; chatOnJoin: boolean; arrivals: boolean };

const KEY = 'edentext-collab';
const DEFAULTS: CollabSettings = { previews: 'all', titleCount: true, chatOnJoin: true, arrivals: true };
export const CHAT_PREVIEWS: ChatPreviews[] = ['all', 'mentions', 'off'];

function load(): CollabSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return {
      previews: CHAT_PREVIEWS.includes(raw.previews) ? raw.previews : DEFAULTS.previews,
      titleCount: raw.titleCount !== false,
      chatOnJoin: raw.chatOnJoin !== false,
      arrivals: raw.arrivals !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = $state(load());

export function collabSettings(): CollabSettings { return current; }

export function setCollabSettings(patch: Partial<CollabSettings>): void {
  current = { ...current, ...patch };
  if (embedded) return;
  const changed = Object.entries(current).filter(([k, v]) => DEFAULTS[k as keyof CollabSettings] !== v);
  try {
    if (!changed.length) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
  } catch { /* the choice still holds for this page */ }
}
