// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// DrawingML of a picture or shape no attribute holds (utils/docxDrawing.ts): kept across
// saves, copies and a reload, dropped by the edit that contradicts it, back with undo.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { DOMParser as PMParser, type Node as PMNode } from '@tiptap/pm/model';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { boxClipboardSerializer } from '../../src/lib/editor/extensions/textBox';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildOdt } from '../../src/lib/export/odt';
import { drawingOfEffects, drawingOfPicture, drawnLook, keyDrawings } from '../../src/lib/utils/docxDrawing';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><path d="M0 0h4v4z"/></svg>';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const PIC = `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Logo"/><pic:cNvPicPr><a:picLocks noMove="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP" xmlns:r="${R}"><a:duotone><a:srgbClr val="000000"/><a:srgbClr val="C00000"/></a:duotone><a:lum bright="20000"/><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdS"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
  + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:effectLst><a:outerShdw dist="38100" dir="0" algn="tl" rotWithShape="0"><a:srgbClr val="00FF00"/></a:outerShdw><a:softEdge rad="63500"/></a:effectLst></pic:spPr></pic:pic>';
const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
const SHAPE = `<wps:wsp xmlns:wps="${WPS}"><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:blipFill><a:blip r:embed="rIdF" xmlns:r="${R}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>in</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr numCol="2" spcCol="360000"/></wps:wsp>`;
const inline = (id: number, name: string, uri: string, xml: string) => `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="952500" cy="952500"/><wp:docPr id="${id}" name="${name}"/><a:graphic ${A}><a:graphicData uri="${uri}">${xml}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
const ANCHORED = (g: string) => `<w:p><w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="1" layoutInCell="0" allowOverlap="0"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>360000</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="952500" cy="952500"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="4" name="A"/><a:graphic ${A}><a:graphicData uri="${g === SHAPE ? WPS : 'http://schemas.openxmlformats.org/drawingml/2006/picture'}">${g}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const withMedia = (body: string) => {
  const files = unzipSync(docxOf(body));
  const path = 'word/_rels/document.xml.rels';
  const rel = (id: string, target: string) => `<Relationship Id="${id}" Type="${R}/image" Target="media/${target}"/>`;
  const old = files[path] ? strFromU8(files[path]).replace(/<Relationships\b([^>]*?)\s*\/>/, '<Relationships$1></Relationships>')
    : '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  files[path] = strToU8(old.replace('</Relationships>', `${rel('rIdP', 'a.png')}${rel('rIdS', 'b.svg')}${rel('rIdF', 'c.png')}</Relationships>`));
  Object.assign(files, { 'word/media/a.png': PNG, 'word/media/b.svg': strToU8(SVG), 'word/media/c.png': PNG });
  files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/(<Types\b[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/>'));
  return zipSync(files);
};
const FILE = withMedia(inline(1, 'Logo', 'http://schemas.openxmlformats.org/drawingml/2006/picture', PIC) + inline(2, 'Frame', WPS, SHAPE));
const KEPT = ['name="Logo"', 'name="Frame"', '<a:duotone', 'svgBlip', 'prst="ellipse"', '<a:softEdge', '<a:outerShdw', '<a:blipFill', 'numCol="2"', 'spcCol="360000"', 'noMove="1"'];

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
let editor: Editor;
const open = (bytes: Uint8Array) => { editor = new Editor({ element: document.createElement('div'), extensions, content: importDocx(bytes).content as never }); };
const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']);
const missing = (xml: string) => KEPT.filter((k) => !xml.includes(k));
const saved = async () => missing(xmlOf(await buildDocx(editor.getJSON() as never)));
const set = (type: string, attrs: Record<string, unknown>) => {
  let at = -1;
  editor.state.doc.descendants((n, pos) => { if (n.type.name === type) at = pos; });
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, null, { ...editor.state.doc.nodeAt(at)!.attrs, ...attrs }));
};
const boxLook = (doc: PMNode) => {
  const out: unknown[] = [];
  doc.descendants((n) => { if (n.type.name === 'textBox') out.push([n.attrs.fillColor, n.attrs.strokeColor]); });
  return out;
};
afterEach(() => editor?.destroy());

describe('DrawingML the editor does not model', () => {
  it('survives two saves, its media related and each file valid', async () => {
    let bytes = FILE;
    for (let n = 0; n < 2; n++) {
      open(bytes);
      bytes = await buildDocx(editor.getJSON() as never);
      expect(missing(xmlOf(bytes))).toEqual([]);
      const files = unzipSync(bytes);
      const rels = strFromU8(files['word/_rels/document.xml.rels']);
      for (const [, id] of xmlOf(bytes).matchAll(/r:embed="([^"]+)"/g)) {
        const target = new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1];
        expect(files[`word/${target}`], id).toBeTruthy();
      }
      const svg = /svgBlip[^>]*r:embed="([^"]+)"/.exec(xmlOf(bytes))![1];
      expect(strFromU8(files[`word/${new RegExp(`Id="${svg}"[^>]*Target="([^"]+)"`).exec(rels)![1]}`])).toBe(SVG);
      if (hasXmllint) expect(validateDocx(files).join('\n')).toBe('');
    }
  });

  it.each([
    ['image', { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }, ['<a:duotone', 'svgBlip']],
    ['image', { brightness: 40 }, []],
    ['image', { shadow: null }, ['<a:outerShdw']],
    ['image', { colorMode: 'greyscale' }, ['<a:duotone']],
    ['textBox', { fillColor: '#FF0000' }, ['<a:blipFill']],
  ])('an edited %s %o overrules only what it contradicts', async (type, attrs, gone) => {
    open(FILE);
    set(type, attrs);
    expect(await saved()).toEqual(gone);
    editor.commands.undo();
    expect(await saved()).toEqual([]);
  });

  it('draws what is kept, until an edit drops it', () => {
    open(FILE);
    const page = editor.view.dom as HTMLElement;
    const drawn = () => [!!page.querySelector('.image-shape img'), !!page.querySelector('.textbox-rotor')?.getAttribute('style')?.includes('url(')];
    expect(drawn()).toEqual([true, true]);
    set('textBox', { fillColor: '#FF0000' });
    expect(drawn()).toEqual([true, false]);
    editor.commands.undo();
    expect(drawn()).toEqual([true, true]);
    // A duotone goes with another colour mode and with another picture.
    const duotone = () => page.querySelector<HTMLElement>('.image-node img')!.style.filter.includes('#duotone-000000-c00000');
    expect(duotone()).toBe(true);
    for (const attrs of [{ colorMode: 'mono' }, { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }]) {
      set('image', attrs);
      expect(duotone()).toBe(false);
      editor.commands.undo();
      expect(duotone()).toBe(true);
    }
    set('image', { docxDrawing: null });
    expect(drawn()).toEqual([false, true]);
    editor.commands.undo();
    expect(drawn()).toEqual([true, true]);
  });

  it('rides a copy', async () => {
    open(FILE);
    const div = document.createElement('div');
    div.appendChild(boxClipboardSerializer(editor.schema).serializeFragment(editor.state.doc.content));
    const html = document.createElement('div');
    html.innerHTML = div.innerHTML;
    const copy = PMParser.fromSchema(editor.schema).parse(html);
    expect(missing(xmlOf(await buildDocx(copy.toJSON() as never)))).toEqual([]);
    // A box without fill or line stays without.
    expect(boxLook(copy)).toEqual(boxLook(editor.state.doc));
  });

  it('keeps the switches of an anchor, those of its place until it is moved', async () => {
    const xml = ANCHORED(PIC) + ANCHORED(SHAPE);
    const flags = (s: string) => ['locked="1"', 'layoutInCell="0"', 'allowOverlap="0"'].map((k) => s.split(k).length - 1);
    open(withMedia(xml));
    expect(flags(xmlOf(await buildDocx(editor.getJSON() as never)))).toEqual([2, 2, 2]);
    set('image', { wrapOffset: 3 });
    set('textBox', { wrapOffset: 3 });
    expect(flags(xmlOf(await buildDocx(editor.getJSON() as never)))).toEqual([2, 0, 0]);
  });

  it('a shape takes its glow, soft edge and shadow through ODT and back to DOCX', async () => {
    const shadow = { x: 3, y: 4, blur: 2, color: '#112233', opacity: 0.5 };
    for (const cast of [null, shadow]) {
      const attrs = { width: 200, height: 100, shapeKind: 'ellipse', wrap: 'left', fillColor: '#FFFF00', strokeColor: '#000000', shadow: cast,
        docxDrawing: drawingOfEffects({ r: 12, color: '#FF0000', opacity: 0.4 }, 6, null) };
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs, content: [{ type: 'paragraph' }] }] }] };
      const box = (d: any) => d.content[0].content[0].attrs;
      const odt = importOdt(await buildOdt(doc as never)).content;
      expect(drawnLook('textBox', box(odt))).toMatchObject({ glow: { r: expect.closeTo(12, 1), color: '#FF0000', opacity: 0.4 }, soft: expect.closeTo(6, 1) });
      const bytes = await buildDocx(odt as never), effects = /<a:effectLst[^>]*>.*?<\/a:effectLst>/s.exec(xmlOf(bytes))![0];
      expect(['a:glow', 'a:outerShdw', 'a:softEdge'].filter((n) => effects.includes(`<${n} `))).toEqual(cast ? ['a:glow', 'a:outerShdw', 'a:softEdge'] : ['a:glow', 'a:softEdge']);
      const back = importDocx(bytes).content;
      expect(drawnLook('textBox', box(back)).glow).toMatchObject({ color: '#FF0000', opacity: 0.4 });
      expect(!!box(back).shadow).toBe(!!cast);
    }
  });

  it('a shape filled with a picture keeps it through ODT, stretched or tiled', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    for (const tile of [null, { px: [40, 30] as [number, number], scale: [2, 1.5] as [number, number] }]) for (const shapeKind of ['textbox', 'ellipse']) {
      const attrs = { width: 200, height: 100, shapeKind, wrap: 'left', fillColor: null, docxDrawing: drawingOfPicture(png, tile) };
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'in' }] }] }] }] };
      keyDrawings(doc);
      const box = (d: any) => d.content[0].content[0].attrs;
      const odt = importOdt(await buildOdt(doc as never)).content;
      const want = { url: png, ...(tile ? { tile: [expect.closeTo(40, 0), expect.closeTo(30, 0)] } : {}) };
      expect(drawnLook('textBox', box(odt)).fill).toEqual(want);
      expect(drawnLook('textBox', box(importDocx(await buildDocx(odt as never)).content)).fill?.url).toBe(png);
    }
  });
});
