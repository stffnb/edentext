// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The postMessage protocol between an embedded editor and its host page; the host side
// is public/embed.js, the messages are listed in docs/architecture/embed.md.
import type { HostAi, HostDefaults, HostDictation, HostGrammar, HostSpelling, HostTemplates } from '../storage/hostConfig.svelte';
import { fetchAsset } from '../utils/loadFailure';

export const PROTOCOL = 1;

export type ExportFormat = 'odt' | 'docx' | 'pdf';

export interface EmbedSettings {
  user?: string;
  locale?: string;
  theme?: string;
  chrome?: string;
  ruler?: boolean;
  name?: string;
  accent?: string;
  ai?: boolean | HostAi;
  dictation?: boolean | HostDictation;
  grammar?: HostGrammar;
  spelling?: boolean | HostSpelling;
  templates?: boolean | HostTemplates;
  defaults?: HostDefaults;
  readOnly?: boolean;
}

export interface EmbedApi {
  configure(settings: EmbedSettings): void;
  /** False when the reader backed out (a password not given). */
  load(bytes: Uint8Array, name: string): Promise<boolean>;
  newDocument(name?: string): void;
  exportAs(format: ExportFormat): Promise<{ bytes: Uint8Array; mime: string; name: string; revision?: number }>;
  /** `revision` names the export that is stored; without it, the latest. */
  markSaved(revision?: number): void;
  /** Messages beyond the protocol's own, by type (`modules/slot.ts`). */
  messages?: Record<string, (message: Record<string, unknown>) => unknown>;
}

// Pinned by the first `init`: nothing about the document goes anywhere before it. An
// opaque origin ("null", a sandboxed or file:// host) can only be answered with '*'.
let hostOrigin: string | null = null;

// The hosts that may drive the editor: VITE_EMBED_ORIGINS (space- or comma-separated) at
// build time, else embed.config.json beside index.html ({ "origins": [...] }, "self" for
// the editor's own origin). With neither, the first page to send `init` is the host.
const buildHosts = import.meta.env.VITE_EMBED_ORIGINS?.split(/[\s,]+/).filter(Boolean);

// A file that arrives but is malformed allows no host, since it was meant to restrict.
async function configuredHosts(): Promise<string[] | undefined> {
  if (buildHosts?.length) return buildHosts;
  const res = await fetchAsset(new URL('embed.config.json', location.href).href, { cache: 'no-cache' }).catch(() => null);
  if (!res) return undefined;
  const origins = await res.json().then((c) => c?.origins, () => null);
  if (!Array.isArray(origins)) {
    console.error('[embed] embed.config.json needs { "origins": [...] }; no host may drive the editor');
    return [];
  }
  return origins.map((o) => (o === 'self' ? location.origin : String(o)));
}

/** Tell the host something; dropped, and false, until it has introduced itself. */
export function notify(type: string, data: Record<string, unknown> = {}, transfer: Transferable[] = []): boolean {
  if (hostOrigin === null) return false;
  window.parent.postMessage({ edentext: PROTOCOL, type, ...data }, hostOrigin === 'null' ? '*' : hostOrigin, transfer);
  return true;
}

export async function startBridge(api: EmbedApi): Promise<void> {
  const allowedHosts = await configuredHosts();
  addEventListener('message', async (e: MessageEvent) => {
    const msg = e.data as { edentext?: number; type?: string; id?: unknown } | null;
    if (e.source !== window.parent || msg?.edentext !== PROTOCOL) return;
    if (msg.type === 'init' && hostOrigin === null) {
      // A turned-away page learns only that, so its developer sees why nothing loads.
      if (allowedHosts && !allowedHosts.includes(e.origin)) return window.parent.postMessage({ edentext: PROTOCOL, type: 'refused' }, '*');
      hostOrigin = e.origin;
    }
    if (e.origin !== hostOrigin) return;
    const reply = (data: Record<string, unknown>, transfer: Transferable[] = []) => notify('response', { id: msg.id, ...data }, transfer);
    try {
      const m = msg as Record<string, unknown>;
      switch (msg.type) {
        case 'init':
        case 'configure':
          api.configure(m as EmbedSettings);
          return reply({ ok: true });
        case 'load': {
          if (!(m.bytes instanceof ArrayBuffer || ArrayBuffer.isView(m.bytes))) throw new Error('load needs bytes');
          const v = m.bytes as ArrayBuffer | ArrayBufferView;
          const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
          return reply({ ok: await api.load(bytes, String(m.name ?? 'document.odt')) });
        }
        case 'new':
          api.newDocument(typeof m.name === 'string' ? m.name : undefined);
          return reply({ ok: true });
        case 'export': {
          if (m.format !== 'odt' && m.format !== 'docx' && m.format !== 'pdf') throw new Error('export needs format odt, docx or pdf');
          const out = await api.exportAs(m.format);
          const buffer = out.bytes.buffer.slice(out.bytes.byteOffset, out.bytes.byteOffset + out.bytes.byteLength) as ArrayBuffer;
          return reply({ ok: true, bytes: buffer, mime: out.mime, name: out.name, revision: out.revision }, [buffer]);
        }
        case 'markSaved':
          api.markSaved(typeof m.revision === 'number' ? m.revision : undefined);
          return reply({ ok: true });
        default: {
          const own = api.messages && Object.hasOwn(api.messages, String(msg.type)) ? api.messages[String(msg.type)] : null;
          if (!own) throw new Error(`unknown message ${msg.type}`);
          return reply({ ok: true, result: await own(m) });
        }
      }
    } catch (err) {
      reply({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  // No document data rides on it, so it goes out before the host has introduced itself.
  window.parent.postMessage({ edentext: PROTOCOL, type: 'ready', protocol: PROTOCOL, version: __APP_VERSION__ }, '*');
}
