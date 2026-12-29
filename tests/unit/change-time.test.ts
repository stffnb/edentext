// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A recorded change and a comment show the clock time they were made at: in the editor, in
// the file another program reads, and after opening the file again, in this zone or another.
import { afterEach, describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import type { TiptapNode } from 'odf-kit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';
import { extensions } from '../../src/lib/editor/extensions';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { rtfDocument } from '../../src/lib/export/rtf';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { formatMoment } from '../../src/lib/storage/dateFormat.svelte';
import { filterRevisions } from '../../src/lib/components/reviewItems';

const ZONE = process.env.TZ;
afterEach(() => { if (ZONE === undefined) delete process.env.TZ; else process.env.TZ = ZONE; });

const at = '2026-07-01T18:28:13.120Z', replyAt = '2026-07-01T18:31:44.007Z';
const doc = (date: string, reply: string): TiptapNode => {
  const rev = (id: string) => ({ id, author: 'Ann', date });
  const t = (text: string, type: string, attrs: object) => ({ type: 'text', text, marks: [{ type, attrs }] });
  const p = (...content: object[]) => ({ type: 'paragraph', content });
  const cell = (text: string) => ({ type: 'tableCell', attrs: {}, content: [p({ type: 'text', text })] });
  return { type: 'doc', content: [
    p({ type: 'text', text: 'a ' }, t('new', 'insertion', rev('i')), t('old', 'deletion', rev('d')),
      t('bold', 'formatChange', { ...rev('f'), old: [{ type: 'bold' }] }),
      t('said', 'comment', { id: 'c1', author: 'Ann', text: 'why', date, resolved: false, replies: [{ author: 'Bo', text: 'so', date: reply }] })),
    { ...p({ type: 'text', text: 'mid' }), attrs: { textAlign: 'center', revFormat: { ...rev('b'), old: { type: 'paragraph', attrs: { textAlign: 'left' } } } } },
    { type: 'table', content: [
      { type: 'tableRow', content: [cell('x')] },
      { type: 'tableRow', attrs: { revMark: { insertion: rev('r') } }, content: [cell('y')] }] },
    p({ type: 'text', text: 'end' }),
  ] } as unknown as TiptapNode;
};
const timesIn = (json: unknown): string[] => {
  const out: string[] = [];
  JSON.stringify(json, (k, v) => { if (k === 'date' && v) out.push(v); return v; });
  return out;
};
const shown = (json: unknown) => [...new Set(timesIn(json).map((d) => formatMoment(d, 'iso')))].sort();
const stated = (bytes: Uint8Array, pattern: RegExp) => [...new Set(Object.entries(unzipSync(bytes))
  .filter(([n]) => /^(word\/[^/]*|content)\.xml$/.test(n)).flatMap(([, b]) => [...strFromU8(b).matchAll(pattern)].map((m) => m[1])))].sort();
const FORMATS = {
  docx: { save: (d: TiptapNode) => buildDocx(d, DEFAULT_MARGINS), open: importDocx, valid: validateDocx, times: / w:date="([^"]*)"/g, z: 'Z' },
  odt: { save: (d: TiptapNode) => buildOdt(d, DEFAULT_MARGINS), open: importOdt, valid: validateOdt, times: /<dc:date>([^<]*)/g, z: '' },
};
const inZone = (zone: string) => { process.env.TZ = zone; };

describe.each(['Europe/Berlin', 'America/New_York', 'Asia/Kolkata'])('made in %s', (zone) => {
  const clock: Record<string, string[]> = { 'Europe/Berlin': ['20:28:13', '20:31:44'], 'America/New_York': ['14:28:13', '14:31:44'], 'Asia/Kolkata': ['23:58:13', '00:01:44'] };
  const days = zone === 'Asia/Kolkata' ? ['2026-07-01', '2026-07-02'] : ['2026-07-01', '2026-07-01'];
  const local = days.map((d, i) => `${d}T${clock[zone][i]}`);
  const seen = local.map((l) => l.slice(0, 16).replace('T', ' '));

  it.each(['docx', 'odt'] as const)('a %s file states the clock time and shows it again', async (name) => {
    inZone(zone);
    const f = FORMATS[name];
    let json = doc(at, replyAt);
    expect(shown(json)).toEqual(seen);
    for (let round = 0; round < 2; round++) {
      const file = await f.save(json);
      expect(stated(file, f.times)).toEqual(local.map((l) => l + f.z));
      if (hasXmllint) expect(f.valid(unzipSync(file))).toEqual([]);
      const before = timesIn(json).length;
      json = (await f.open(file)).content as TiptapNode;
      expect(shown(json)).toEqual(seen);
      expect(timesIn(json).length).toBeGreaterThanOrEqual(Math.min(before, 8));
    }
  });

  it('a DOCX file read in another zone shows the moment there', async () => {
    inZone(zone);
    const file = await buildDocx(doc(at, replyAt), DEFAULT_MARGINS);
    inZone('Asia/Tokyo');
    expect(shown((await importDocx(file)).content)).toEqual(['2026-07-02 03:28', '2026-07-02 03:31']);
  });

  it.each(['docx', 'odt'] as const)('a time without a known zone stays as it is in %s', async (name) => {
    inZone(zone);
    const f = FORMATS[name], own = '2026-03-04T05:06:07';
    // As a document stored before holds what an earlier version read from a file.
    for (const stored of [own, `${own}Z`]) {
      const file = await f.save(doc(stored, stored));
      expect(stated(file, f.times)).toEqual([own + f.z]);
      expect(strFromU8(unzipSync(file)['word/document.xml'] ?? new Uint8Array())).not.toContain('dateUtc');
      expect(shown((await f.open(file)).content)).toEqual(['2026-03-04 05:06']);
      expect(shown(doc(stored, stored))).toEqual(['2026-03-04 05:06']);
    }
  });

  it('an RTF comment states the clock time', () => {
    inZone(zone);
    const parts = (v: number) => [(v >>> 11) & 31, (v >>> 6) & 31, v & 63];
    const times = [...rtfDocument(getSchema(extensions).nodeFromJSON(doc(at, replyAt)), { widthCm: 21, heightCm: 29.7, margins: DEFAULT_MARGINS }, { title: 'T' }).matchAll(/\\atndate (-?\d+)/g)].map((m) => parts(Number(m[1])));
    expect(times).toEqual(local.map((l) => [l.slice(8, 10), l.slice(11, 13), l.slice(14, 16)].map(Number)));
  });
});

it('a w:date is the author\'s clock, whatever its Z says, and dateUtc the moment', async () => {
  inZone('Europe/Berlin');
  const ns = 'xmlns:w16du="http://schemas.microsoft.com/office/word/2023/wordml/word16du"';
  const run = (attrs: string, text: string) => `<w:p><w:ins ${ns} w:id="1" w:author="A" ${attrs}><w:r><w:t>${text}</w:t></w:r></w:ins></w:p>`;
  const read = async (attrs: string) => shown((await importDocx(docxOf(run(attrs, 'x')))).content);
  expect(await read('w:date="2026-07-01T20:28:00Z"')).toEqual(['2026-07-01 20:28']);
  expect(await read('w:date="2026-07-01T14:28:00Z" w16du:dateUtc="2026-07-01T18:28:00Z"')).toEqual(['2026-07-01 20:28']);
  // Files this editor wrote before `dateUtc` hold UTC with milliseconds.
  expect(await read('w:date="2026-07-01T18:28:13.120Z"')).toEqual(['2026-07-01 20:28']);
});

it('the day a filter asks for is the reader\'s', () => {
  inZone('America/New_York');
  const rev = (date: string) => ({ kind: 'insertion', author: 'A', date } as unknown as Parameters<typeof filterRevisions>[0][number]);
  const since = (date: string) => filterRevisions([rev(date)], { author: null, kind: null, since: '2026-07-02' }).length;
  expect([since('2026-07-02T01:00:00.000Z'), since('2026-07-02T01:00:00Z'), since('2026-07-02T04:00:00.000Z')]).toEqual([0, 1, 1]);
});
