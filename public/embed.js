/*! EdenText embed helper | MIT License | Copyright (c) 2026 Steffen Becker */
// EdenText embed helper: puts the editor in an iframe and drives it over postMessage.
// Usage and messages: docs/architecture/embed.md. Load it as a module from the same
// EdenText instance the iframe shows, e.g. import { EdenTextFrame } from '…/embed.js'.
const PROTOCOL = 1;

// The instance serving this file; the npm package's copy defaults to /edentext/ instead.
const defaultUrl = () => new URL('./', import.meta.url);

export class EdenTextFrame {
  #frame;
  #origin;
  #next = 0;
  #pending = new Map();
  #listeners = new Map();
  #dispose;
  // Which state of the document each exported file holds.
  #revisions = new WeakMap();

  /**
   * @param {HTMLElement} container where the iframe goes
   * @param {{ url?: string, loading?: 'lazy' | 'eager', awaitLoad?: boolean, user?: string, locale?: string, theme?: string, chrome?: string, ruler?: boolean, name?: string, accent?: string, ai?: boolean | object, dictation?: boolean | object, grammar?: object, spelling?: boolean | object, templates?: boolean | object, defaults?: object, readOnly?: boolean }} [options]
   *   `url`: the EdenText instance, by default the one serving this file. `loading`: 'lazy'
   *   (default) loads the editor once the iframe nears the viewport, 'eager' at once. `awaitLoad`:
   *   a first `load` follows `ready`, which the start screen waits for (sent within 10 s, done within 30 s). Types: embed.d.ts.
   */
  constructor(container, { url, loading = 'lazy', awaitLoad = false, ...settings } = {}) {
    const src = new URL(url ?? defaultUrl(), location.href);
    src.searchParams.set('embed', '1');
    // The start screen paints before `init` arrives: what it shows rides in the address.
    if (typeof settings.theme === 'string') src.searchParams.set('theme', settings.theme);
    if (typeof settings.locale === 'string') src.searchParams.set('locale', settings.locale);
    if (awaitLoad) src.searchParams.set('awaitLoad', '1');
    this.#origin = src.origin;
    const frame = document.createElement('iframe');
    frame.src = src.href;
    frame.title = 'EdenText';
    // Lazy by default: an editor further down the page loads, and shows its start screen,
    // when the reader scrolls to it, not unseen while the host page opens.
    frame.loading = loading === 'eager' ? 'eager' : 'lazy';
    // The microphone is for dictation, unless the host switches it off from the start.
    frame.allow = `clipboard-read; clipboard-write; local-fonts${settings.dictation === false ? '' : '; microphone'}`;
    frame.style.cssText = 'border:0;width:100%;height:100%;display:block';
    this.#frame = frame;
    /** Resolves once the editor is up and has taken `settings`. */
    this.ready = new Promise((resolve, reject) => {
      const onMessage = (e) => {
        const m = e.data;
        if (e.source !== frame.contentWindow || e.origin !== this.#origin || typeof m?.edentext !== 'number') return;
        if (m.type === 'ready' && (m.protocol ?? m.edentext) !== PROTOCOL) {
          reject(new Error(`EdenText ${m.version} at ${this.#origin} speaks protocol ${m.protocol ?? m.edentext}; this helper speaks ${PROTOCOL}. Use the helper from the same release.`));
        } else if (m.edentext !== PROTOCOL) {
          return;
        } else if (m.type === 'refused') {
          reject(new Error(`EdenText at ${this.#origin} does not accept ${location.origin} as its host: add it to the instance's embed.config.json.`));
        } else if (m.type === 'ready') {
          this.version = m.version;
          this.#send('init', settings).then(() => resolve(this), reject);
        } else if (m.type === 'response') {
          const p = this.#pending.get(m.id);
          if (!p) return;
          this.#pending.delete(m.id);
          if (m.error !== undefined) p.reject(new Error(m.error));
          else p.resolve(m);
        } else {
          for (const fn of this.#listeners.get(m.type) ?? []) fn(m);
        }
      };
      addEventListener('message', onMessage);
      this.#dispose = () => removeEventListener('message', onMessage);
    });
    container.append(frame);
  }

  #send(type, data = {}, transfer = []) {
    const id = ++this.#next;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#frame.contentWindow.postMessage({ ...data, edentext: PROTOCOL, type, id }, this.#origin, transfer);
    });
  }

  /**
   * Change user, locale, theme ('light'|'dark'|'allBlack'|'auto'), chrome ('ribbon'; 'modern' only in a development build),
   * ruler (false hides both rulers), name, accent (a preset name or '#rrggbb') ai or dictation (false hides it, an object presets its server),
   * grammar (an object presets its LanguageTool server), spelling (false switches the spell check off),
   * templates (an object with items or builtIn: true offers New from Template), defaults (starting
   * values for the reader's own settings, which their choice overrides), readOnly (true shows the
   * document without letting the reader change it, false hands it back).
   */
  async configure(settings) {
    await this.#send('configure', settings);
  }

  /**
   * Open a document (.odt, .ott, .docx or .dotx; the name's extension picks the reader).
   * Resolves false when the reader backed out, e.g. at a password prompt.
   * @param {Blob | ArrayBuffer | Uint8Array} data
   */
  async load(data, name = data instanceof File ? data.name : 'document.odt') {
    const bytes = data instanceof Blob ? await data.arrayBuffer()
      : data instanceof ArrayBuffer ? data.slice(0)
      : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const r = await this.#send('load', { bytes, name }, [bytes]);
    return r.ok;
  }

  /** Start an empty, unchanged document; `name` is the host's file name for it. */
  async newDocument(name) {
    await this.#send('new', name === undefined ? {} : { name });
  }

  /**
   * The document as a file to store. It stays "changed" until `markSaved(file)`.
   * @param {'odt' | 'docx' | 'pdf'} format
   * @returns {Promise<File>}
   */
  async export(format) {
    const r = await this.#send('export', { format });
    const file = new File([r.bytes], r.name, { type: r.mime });
    this.#revisions.set(file, r.revision);
    return file;
  }

  /**
   * The exported file has been stored: the document counts as unchanged as that file holds it,
   * and what the reader changed since the export stays reported as `dirty`.
   * @param {File} [file] the one `export` returned; without it, the latest export
   */
  async markSaved(file) {
    if (file instanceof Blob && !this.#revisions.has(file)) throw new TypeError('markSaved takes the file export() returned');
    const revision = file instanceof Blob ? this.#revisions.get(file) : undefined;
    await this.#send('markSaved', revision === undefined ? {} : { revision });
  }

  /**
   * A message of a type this helper has no method for, which a module compiled into the
   * instance answers; an instance without it rejects.
   * @param {string} type
   * @param {Record<string, unknown>} [data]
   * @returns {Promise<unknown>} what the module answered
   */
  async send(type, data = {}) {
    return (await this.#send(type, data)).result;
  }

  /**
   * 'dirty' ({dirty}), 'saveRequest' (the reader pressed Save or Ctrl+S), 'warning' ({warnings}),
   * 'template' ({template, name}: the reader started a new document from a template), and
   * what a module compiled into the instance sends, under its own type.
   * @returns {() => void} unsubscribe
   */
  on(type, fn) {
    const set = this.#listeners.get(type) ?? new Set();
    this.#listeners.set(type, set);
    set.add(fn);
    return () => set.delete(fn);
  }

  destroy() {
    this.#dispose?.();
    for (const p of this.#pending.values()) p.reject(new Error('destroyed'));
    this.#pending.clear();
    this.#frame.remove();
  }
}
