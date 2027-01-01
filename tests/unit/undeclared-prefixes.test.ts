// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A part that uses a well-known prefix without declaring it opens with nothing lost: this
// editor itself wrote a picture bullet's xlink: undeclared into the styles.xml of an ODT.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { parseImportXml } from '../../src/lib/import/importLimits';
import { importOdt } from '../../src/lib/import/odt';
import { mulberry32 } from '../fuzzDoc';
import { exportArgs, genCase } from '../fuzzOptions';
import { kitchenSinkDoc, kitchenSinkOptions, kitchenSinkSheet } from '../kitchenSink';
import { faultyParts } from '../normalize';

type N = any;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const text = (t: string, marks?: N[]): N => ({ type: 'paragraph', content: [{ type: 'text', text: t, ...(marks && { marks }) }] });

const edit = (bytes: Uint8Array, change: (xml: string, part: string) => string): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([part, data]) =>
    [part, part.endsWith('.xml') ? strToU8(change(strFromU8(data), part)) : data])));

const opts = kitchenSinkOptions();
const kitchen = [kitchenSinkDoc(), undefined, 'portrait', opts.hf, opts.language, 'A4', kitchenSinkSheet(), undefined, 'add', false,
  opts.notesSettings, opts.props, true, opts.pageNumbering, opts.decor, opts.lineNumbering, true, true] as unknown as Parameters<typeof buildOdt>;

describe('a part with an undeclared well-known prefix', () => {
  // A date field that follows the clock takes the moment of its import.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });

  it('opens as the released editor wrote it: a picture bullet in a header', async () => {
    const list = { type: 'bulletList', attrs: { bulletImage: { src: PNG, width: 12, height: 12 } }, content: [{ type: 'listItem', content: [text('in the header')] }] };
    const zone = { type: 'doc', content: [list, text('a link', [{ type: 'link', attrs: { href: 'https://example.org/' } }])] };
    const body = { type: 'doc', content: [text('body')] };
    const intact = await buildOdt(...[body, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', { header: zone, footer: zone, pageCount: 1 }] as unknown as Parameters<typeof buildOdt>);
    const written = edit(intact, (xml, part) => (part === 'styles.xml' ? xml.replace(/ xmlns:xlink="[^"]*"/g, '') : xml));
    expect(strFromU8(unzipSync(written)['styles.xml'])).toMatch(/xlink:href/);
    const back = importOdt(written);
    expect(back).toEqual(importOdt(intact));
    expect(JSON.stringify(back.header)).toContain(PNG);
    expect(JSON.stringify(back.footer)).toContain('https://example.org/');
  });

  it('opens every part of either format the same without any declaration', async () => {
    // An embedded object's own parts travel as they are.
    const strip = (xml: string, part: string) => (/^(Object|word\/(embeddings|charts))/.test(part) ? xml : xml.replace(/ xmlns:[\w.-]+="[^"]*"/g, ''));
    const odt = await buildOdt(...kitchen);
    expect(importOdt(edit(odt, strip))).toEqual(importOdt(odt));
    const docx = await buildDocx(...kitchen as unknown as Parameters<typeof buildDocx>);
    expect(importDocx(edit(docx, strip))).toEqual(importDocx(docx));
  });

  it('still refuses what is malformed otherwise', () => {
    const root = (inner: string, more = '') => `<?xml version="1.0"?><!-- <a:b/> --><office:document-content${more}>${inner}</office:document-content>`;
    expect(parseImportXml(root('<text:p xlink:href="a>b"/>'), 'odt').documentElement.namespaceURI).toMatch(/:office:1\.0$/);
    for (const inner of ['<text:p><text:span></text:p></text:span>', '<text:p a="1" a="2"/>', '<text:p>a & b</text:p>', '<nobody:p/>', '<text:p nobody:x="1"/>']) {
      expect(() => parseImportXml(root(inner), 'odt'), inner).toThrow('malformed XML');
      expect(() => parseImportXml(root(inner.replaceAll('text:', 'w:')).replaceAll('office:', 'w:'), 'docx'), inner).toThrow('malformed XML');
    }
    // A comment and a CDATA section use no prefix; one that is declared keeps its namespace.
    const own = parseImportXml(root('<text:p><![CDATA[<draw:x svg:y="1">]]></text:p>', ' xmlns:text="urn:own"'), 'odt');
    expect(own.documentElement.firstElementChild!.namespaceURI).toBe('urn:own');
    expect(own.documentElement.hasAttribute('xmlns:draw')).toBe(false);
  });

  // The round-trip suites check what the body writes; a zone goes into a part of its own.
  it('is never written, whatever a header or footer holds', async () => {
    const pictureBullets = (n: N): void => {
      if (n.type === 'bulletList') n.attrs = { ...n.attrs, bulletImage: { src: PNG, width: 12, height: 12 } };
      n.content?.forEach(pictureBullets);
    };
    for (let seed = 1; seed <= 24; seed++) {
      const { doc, opts: o } = genCase(mulberry32(seed));
      if (seed % 2) pictureBullets(doc);
      const args = exportArgs(o) as N[];
      args[2] = { header: doc, footer: doc, pageCount: 1 };
      for (const build of [buildOdt, buildDocx] as N[]) {
        expect.soft(faultyParts(await build({ type: 'doc', content: [text('body')] }, ...args)), `seed ${seed}`).toEqual([]);
      }
    }
  });
});
