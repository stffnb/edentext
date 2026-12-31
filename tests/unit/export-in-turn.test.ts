// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { odtToOtt } from '../../src/lib/export/template';
import { pack, type Level } from '../../src/lib/export/zipPart';
import { kitchenSinkDoc, kitchenSinkOptions, kitchenSinkSheet } from '../kitchenSink';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// A backup may be written while the user saves: neither file takes anything of the other.
it.each([['docx', buildDocx, 'word/document.xml'], ['odt', buildOdt, 'content.xml']] as const)('two %s files written at once are as if written one by one', async (_, build, part) => {
  const doc = (n: number, wrap: string) => ({ type: 'doc', content: [
    { type: 'heading', attrs: { level: n }, content: [{ type: 'text', text: `Title ${n}` }] },
    { type: 'columns', attrs: { count: n }, content: [{ type: 'paragraph', content: [
      { type: 'textBox', attrs: { width: 60 * n, height: 40, wrap, wrapOffset: n }, content: [{ type: 'paragraph', content: [{ type: 'text', text: `Box ${n}` }] }] },
      { type: 'noteRef', attrs: { id: `f${n}`, kind: 'footnote', text: '1' } }] }] },
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: `f${n}`, kind: 'footnote', label: null, text: '1' }, content: [{ type: 'text', text: `Note ${n}` }] }] },
  ] });
  const xml = async (d: unknown) => strFromU8(unzipSync(await build(d as never))[part]);
  const docs = [doc(1, 'right'), doc(2, 'through'), doc(3, 'left')];
  const alone: string[] = [];
  for (const d of docs) alone.push(await xml(d));
  expect(await Promise.all(docs.map(xml))).toEqual(alone);
});

// jsdom has no Worker: one that packs, the first asked the last to answer, and one that cannot start.
let asked = 0;
class Packing {
  onmessage?: (e: { data: unknown }) => void;
  terminate() {}
  postMessage(jobs: { part: Uint8Array; level: Level }[]) {
    setTimeout(() => this.onmessage?.({ data: jobs.map((j) => pack(j.part, j.level)) }), 60 / ++asked);
  }
}
class Refused { constructor() { throw new Error('no worker here'); } }

it.each([['docx', buildDocx], ['odt', buildOdt]] as const)('every part of two long %s files is the same at once, alone and without a worker', async (kind, build) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-04T10:00:00') });
  const o = kitchenSinkOptions();
  const long = Array.from({ length: 900 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Line ${i} `.repeat(30) }] }));
  const rich = () => {
    const doc = kitchenSinkDoc();
    return build({ ...doc, content: [...long, ...doc.content] }, undefined, 'landscape', o.hf, o.language, 'A5', kitchenSinkSheet(), 1, 'max', false, o.notesSettings, o.props, true, o.pageNumbering, o.decor, o.lineNumbering);
  };
  const plain = () => build({ type: 'doc', content: long } as never);
  const broken = () => build({ type: 'doc', content: [{ type: 'paragraph', content: 1 }] } as never);
  // The docx library names a link's relation at random.
  const partsOf = (file: Uint8Array) => Object.entries(unzipSync(file)).map(([path, data]) => [path, strFromU8(data, true).replace(/rId[\w-]{21}/g, 'rId')]);
  const alone = [await rich(), await plain()].map(partsOf);
  for (const worker of [Packing, Refused]) {
    asked = 0;
    vi.stubGlobal('Worker', worker);
    const [a, failed, b] = await Promise.allSettled([rich(), broken(), plain()]);
    expect(failed.status).toBe('rejected');
    const files = [a, b].map((r) => (r as PromiseFulfilledResult<Uint8Array>).value);
    expect(asked).toBe(worker === Packing ? 2 : 0);
    files.forEach((file, i) => expect(partsOf(file)).toEqual(alone[i]));
    // An ODF package opens with its media type, stored: name at byte 30, value right behind it.
    if (kind === 'odt') for (const [file, type] of [[files[0], 'text'], [odtToOtt(files[0]), 'text-template']] as const) {
      expect(strFromU8(file.subarray(8, 10))).toBe('\0\0');
      expect(strFromU8(file.subarray(30, 200))).toMatch(new RegExp(`^mimetypeapplication/vnd\\.oasis\\.opendocument\\.${type}PK`));
    }
  }
});
