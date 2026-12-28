// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The own templates as a reactive list: every change is stored first and shown then, and
// other tabs read the list again. Embedded, nothing is read or offered: the host keeps the files.

import { embedded } from '../embed/mode';
import { loadRetention } from './docScope';
import { templateOffer, templatesEnabled } from './hostConfig.svelte';
import {
  OWN_TEMPLATES_DB, copyTemplate, deleteTemplate, putTemplate, readTemplates, renameTemplate,
  type OwnTemplate, type OwnTemplateDraft, type Refusal, type Stored,
} from './ownTemplates';

let list = $state.raw<OwnTemplate[]>([]);
export const ownTemplates = (): OwnTemplate[] => list;

// Settings ▸ Storage "Off" promises that nothing is saved in the browser. As there, a change
// of the setting holds from the next start.
const keepsNothing = (() => { try { return loadRetention() === 'none'; } catch { return false; } })();

/** `save`: a template may be added. `shown`: the gallery has the section, also for what was
 *  stored before saving was switched off, so it can still be used and deleted. */
export function ownTemplateOffer(): { gallery: boolean; shown: boolean; save: boolean } {
  const host = templateOffer();
  const allowed = !embedded && templatesEnabled();
  const save = allowed && host.save && !keepsNothing;
  const shown = save || (allowed && list.length > 0);
  return { gallery: host.gallery || (allowed && list.length > 0), shown, save };
}
/** Whether the AutoText and Templates pane has templates; without them it is named after AutoText alone. */
export const paneTemplates = (): boolean => templateOffer().gallery || ownTemplateOffer().shown;

const channel = embedded || typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OWN_TEMPLATES_DB);

// One thing at a time: a reading never puts back what a change behind it took out.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run);
  queue = next.catch(() => {});
  return next;
}
async function load(): Promise<void> {
  try { list = await readTemplates(); } catch { /* blocked: said when something is to be stored */ }
}
const loaded = embedded || typeof indexedDB === 'undefined' ? Promise.resolve() : inTurn(load);
/** Resolves once the stored templates are listed. */
export const ownTemplatesLoaded = (): Promise<void> => loaded;

function change<T>(run: () => Promise<T>, done: (result: T) => boolean): Promise<T> {
  return inTurn(async () => {
    const result = await run();
    // Also after a refusal: another tab may hold what this one does not list yet.
    await load();
    if (done(result)) channel?.postMessage(null);
    return result;
  });
}

export const saveOwnTemplate = (draft: OwnTemplateDraft, replace: string | null = null): Promise<Stored> =>
  change(() => putTemplate(draft, replace), (r) => r.ok);
export const copyOwnTemplate = (id: string): Promise<Stored> => change(() => copyTemplate(id), (r) => r.ok);
export const renameOwnTemplate = (id: string, name: string): Promise<Refusal | null> => change(() => renameTemplate(id, name), (why) => !why);
export const deleteOwnTemplate = (id: string): Promise<Refusal | null> => change(() => deleteTemplate(id), (why) => !why);

if (channel) {
  // Node's keeps a process alive for a listening channel.
  (channel as unknown as { unref?: () => void }).unref?.();
  channel.onmessage = () => void inTurn(load);
}
