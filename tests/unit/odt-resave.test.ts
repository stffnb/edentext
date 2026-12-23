// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An ODT opened, saved, opened and saved again reads the same each time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { openAndSave } from '../docxAudit';
import { kitchenSinkDoc, kitchenSinkOptions, kitchenSinkSheet } from '../kitchenSink';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';

type N = any;

// Names minted per file, and column weights, which count in another unit after a save.
const MINTED = /^(id|key|revId|commentId|noteId|syncId|xmlId|bookmark|anchorId|colwidth)$/;
// What a first save must not lose.
const ESSENTIAL = /^(listStyleName|styleName|backgroundColor|border(Top|Right|Bottom|Left)|strokeWidth|tableStyle|charStyle)$/;
const DIR = `${import.meta.dirname}/../corpus`;

const plain = (v: N, keep: (key: string) => boolean): N => Array.isArray(v) ? v.map((x) => plain(x, keep))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x != null && keep(k)).map(([k, x]) => [k, plain(x, keep)]))
  : v;

function read(bytes: Uint8Array) {
  const { warnings: _w, fonts: _f, ...rest } = importOdt(bytes) as N;
  const facts: string[] = [];
  const walk = (n: N, zone: string) => {
    for (const [k, v] of Object.entries(n?.attrs ?? {})) if (v != null && ESSENTIAL.test(k)) facts.push(`${zone} ${n.type}.${k}=${v}`);
    for (const c of n?.content ?? []) walk(c, zone);
  };
  for (const zone of ['content', 'header', 'footer', 'headerFirst', 'footerFirst']) walk(rest[zone], zone);
  // The gap between a running text and the body hangs on its edge paragraphs.
  for (const zone of ['header', 'headerFirst']) facts.push(`${zone} gap=${rest[zone]?.content?.at(-1)?.attrs?.spaceAfter ?? 0}`);
  return { all: plain(rest, (k) => !MINTED.test(k)), facts };
}

async function check(bytes: Uint8Array) {
  const one = await openAndSave(bytes, 'odt'), two = await openAndSave(one.bytes, 'odt');
  const [first, second, third] = [bytes, one.bytes, two.bytes].map(read);
  expect(third.all).toEqual(second.all);
  expect(second.facts).toEqual(first.facts);
}

const cell = (text: string, attrs: N = {}): N => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('an ODT saved twice', () => {
  // A date field takes the time of each save.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });

  it.each(readdirSync(DIR).filter((f) => f.endsWith('.odt')))('says the same: %s', async (name) => {
    await check(new Uint8Array(readFileSync(`${DIR}/${name}`)));
  });

  it('says the same with every feature in it', async () => {
    const o = kitchenSinkOptions() as N;
    await check(await buildOdt(kitchenSinkDoc() as N, o.margins, o.orientation, o.hf, o.language ?? null, o.pageFormat, kitchenSinkSheet()));
  });

  it("keeps a header's gap and a styled table's own cell colours", async () => {
    const doc = { type: 'doc', content: [{ type: 'table', attrs: { tableStyle: 'Academic', marginLeft: -1 }, content: [
      { type: 'tableRow', content: [cell('a', { backgroundColor: '#FFD700' }), cell('b')] },
      { type: 'tableRow', content: [cell('c'), cell('d', { backgroundColor: '#E0F0E0', borderTop: '3pt solid #C00000' })] },
    ] }] };
    const header = { type: 'doc', content: [{ type: 'paragraph', attrs: { spaceAfter: 18 }, content: [{ type: 'text', text: 'h' }] }] };
    const bytes = await buildOdt(doc, undefined, 'portrait', { header, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false } as N);
    expect(read(bytes).facts).toEqual(expect.arrayContaining(['header gap=18', 'content tableCell.backgroundColor=#FFD700', 'content tableCell.backgroundColor=#E0F0E0']));
    await check(bytes);
  });
});
