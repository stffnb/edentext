// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Charts and embedded objects in a text box's own text and in every place around one: a save
// keeps them editable, or the save notice names them.
import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { asEmbeddedObject } from '../../src/lib/utils/embeddedObject';
import { asChartData } from '../../src/lib/utils/chartData';
import { validateDocx } from '../schemaValidate';

type N = any;
const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pic = (attrs: N = {}) => ({ type: 'image', attrs: { src, width: 120, height: 80, wrap: 'inline', ...attrs } });
const chart = { kind: 'bar', stacked: false, title: 'Sales', legend: false, categories: ['a', 'b'], series: [{ name: 's', color: '#4472C4', values: [1, 2] }] };
const ole = (format: 'docx' | 'odt') => ({ format, kind: 'ole', ole: { crop: '' }, ...(format === 'docx'
  ? { type: 'application/x', parts: [{ path: 'word/embeddings/oleObject1.bin', type: 'application/vnd.openxmlformats-officedocument.oleObject', data: btoa('data') }] }
  : { type: 'application/vnd.oasis.opendocument.spreadsheet', parts: [{ path: 'content.xml', type: 'text/xml', data: btoa('<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"/>') }] }) });

const t = (text: string) => ({ type: 'text', text });
const p = (...content: N[]) => ({ type: 'paragraph', content });
const doc = (...content: N[]) => ({ type: 'doc', content });
const box = (...content: N[]) => ({ type: 'textBox', attrs: { width: 300, height: 200 }, content });
const cell = (...content: N[]) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }] });
const group = (...content: N[]) => ({ type: 'frameGroup', attrs: { width: 300, height: 200, wrap: 'inline' }, content });
const free = { wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0 };
const member = (n: N, x = 0) => ({ ...n, attrs: { ...n.attrs, ...free, wrapOffset: x } });

const PLACES: Record<string, (o: N) => { doc: N; header?: N }> = {
  'the text of a box': (o) => ({ doc: doc(p(box(p(t('a '), o, t(' b'))))) }),
  'a list in a box': (o) => ({ doc: doc(p(box({ type: 'bulletList', content: [{ type: 'listItem', content: [p(o)] }] }))) }),
  'two in a line of a box': (o) => ({ doc: doc(p(box(p(o, pic())))) }),
  'free pictures alone in a line of a box': (o) => ({ doc: doc(p(box(p(member(o), member(pic(), 4))))) }),
  'a table in a box': (o) => ({ doc: doc(p(box(cell(p(t('c '), o)), p(t('after'))))) }),
  'a box in a table in a box': (o) => ({ doc: doc(p(box(cell(p(box(p(o)))), p()))) }),
  'a picture group in a table in a box': (o) => ({ doc: doc(p(box(cell(p(group(member(box(p(o))), member(pic(), 4)))), p()))) }),
  'a shape with text': (o) => ({ doc: doc(p({ ...box(p(o)), attrs: { width: 300, height: 200, shapeKind: 'roundRect' } })) }),
  'a box in a box': (o) => ({ doc: doc(p(box(p(t('x'), box(p(o)))))) }),
  'a box in a table': (o) => ({ doc: doc(cell(p(box(p(o))))) }),
  'a box in a group': (o) => ({ doc: doc(p(group(member(box(p(o))), member(pic(), 4)))) }),
  'a picture group': (o) => ({ doc: doc(p(group(member(o), member(pic(), 4)))) }),
  'a picture group in a box': (o) => ({ doc: doc(p(box(p(t('g'), group(member(o), member(pic(), 4)))))) }),
  'a header': (o) => ({ doc: doc(p(t('b'))), header: doc(p(o)) }),
  'a box in a header': (o) => ({ doc: doc(p(t('b'))), header: doc(p(t('h'), box(p(o)))) }),
  'a table in a box in a header': (o) => ({ doc: doc(p(t('b'))), header: doc(p(t('h'), box(cell(p(o)), p()))) }),
  'a footnote': (o) => ({ doc: doc(p(t('b'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [t('n '), o] }] }) }),
};

const images = (n: N): N[] => (n?.type === 'image' ? [n] : (n?.content ?? []).flatMap(images));
async function saved(d: { doc: N; header?: N }, format: 'docx' | 'odt') {
  const hf: N = d.header ? { header: d.header, footer: null } : undefined;
  const bytes = await (format === 'docx' ? buildDocx : buildOdt)(d.doc, undefined, 'portrait', hf);
  const back = (format === 'docx' ? importDocx : importOdt)(bytes) as N;
  return { bytes, images: [...images(back.content), ...images(back.header)] };
}

describe.each(['docx', 'odt'] as const)('%s', (format) => {
  it.each(Object.keys(PLACES))('keeps a chart in %s', async (place) => {
    const d = PLACES[place](pic({ chart, alt: 'Sales' }));
    const { bytes, images: back } = await saved(d, format);
    expect(back.filter((i) => asChartData(i.attrs.chart)?.title === 'Sales' && asEmbeddedObject(i.attrs.object)?.kind === 'chart')).toHaveLength(1);
    expect(back).toHaveLength(images(d.doc).length + images(d.header).length);
    if (format === 'docx') expect(validateDocx(unzipSync(bytes))).toEqual([]);
    expect(formatLosses(d.doc, format, undefined, [d.header])).toEqual([]);
  });
  it.each(Object.keys(PLACES))('keeps an embedded object in %s, or names it', async (place) => {
    const d = PLACES[place](pic({ object: ole(format) }));
    const { bytes, images: back } = await saved(d, format);
    expect(back).toHaveLength(images(d.doc).length + images(d.header).length);
    const kept = back.filter((i) => asEmbeddedObject(i.attrs.object)?.kind === 'ole').length;
    if (format === 'docx') expect(validateDocx(unzipSync(bytes))).toEqual([]);
    // Word's group holds no object; free pictures of a line stay single for it, in the line.
    const grouped = format === 'docx' && /^a picture group( in a box)?$/.test(place), single = format === 'docx' && place.startsWith('free');
    expect([kept, formatLosses(d.doc, format, undefined, [d.header])]).toEqual(grouped ? [0, ['objects']] : [1, single ? ['boxWrap'] : []]);
  });
});

it('gives a picture in a table of a box its own link, crop and turn', async () => {
  const own = { ...pic({ crop: { l: 0.1, t: 0, r: 0, b: 0 }, rotation: 30 }), marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] };
  const { bytes, images: [back] } = await saved({ doc: doc(p(box(cell(p(own)), p()))) }, 'docx');
  expect(back.attrs).toMatchObject({ crop: { l: 0.1 }, rotation: 30, width: 120 });
  expect(back.marks).toEqual(own.marks);
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
  expect(/<wp:docPr\b[^>]*name="TextBox1"[^>]*>/.exec(xml)?.[0]).toMatch(/\/>$/);
  expect(xml.indexOf('<wp:effectExtent')).toBeGreaterThan(xml.indexOf('<w:tbl>'));
});
