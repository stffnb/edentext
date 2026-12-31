// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Word's in-front-of / behind-text (wp:wrapNone + behindDoc) and ODF's run-through:
// the text runs over or under the frame, so it reserves neither width nor height.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { droppedFrameAttrs, freeMoveTr, stackZ } from '../../src/lib/editor/extensions/image';
import { FRAME_PLACED, frameOrderPlugin, paintOrder, restackFrame } from '../../src/lib/editor/frameOrder';
import { getSchema } from '@tiptap/core';
import { EditorState, NodeSelection } from '@tiptap/pm/state';
import { zoneExtensions } from '../../src/lib/editor/extensions';

type N = any;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const IMG = (attrs: N): N => ({ type: 'image', attrs: { src: PNG, width: 200, height: 120, ...attrs } });

const docWith = (attrs: N): N => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [IMG(attrs), { type: 'text', text: 'anchor text' }] }],
});

const frame = (d: N) => d.content[0].content.find((n: N) => n.type === 'image');
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

describe('a run-through frame', () => {
  it('round-trips the mode and its z-order through ODF', async () => {
    const front = frame((await importOdt(await buildOdt(docWith({ wrap: 'through', inFront: true }), margins, 'portrait'))).content);
    expect(front.attrs.wrap).toBe('through');
    expect(front.attrs.inFront).toBe(true);
    const behind = frame((await importOdt(await buildOdt(docWith({ wrap: 'through' }), margins, 'portrait'))).content);
    expect(behind.attrs.wrap).toBe('through');
    expect(behind.attrs.inFront).not.toBe(true);
  });

  it('round-trips the mode and its z-order through DOCX', async () => {
    const front = frame(importDocx(await buildDocx(docWith({ wrap: 'through', inFront: true }), margins, 'portrait')).content);
    expect(front.attrs.wrap).toBe('through');
    expect(front.attrs.inFront).toBe(true);
    const behind = frame(importDocx(await buildDocx(docWith({ wrap: 'through' }), margins, 'portrait')).content);
    expect(behind.attrs.wrap).toBe('through');
    expect(behind.attrs.inFront).toBe(false);
  });

  it('keeps its offsets, which place it against the anchor rather than reserve space', async () => {
    const img = frame((await importOdt(await buildOdt(docWith({ wrap: 'through', wrapOffset: 1.5, wrapOffsetY: 4.25 }), margins, 'portrait'))).content);
    expect(img.attrs.wrapOffset).toBeCloseTo(1.5, 2);
    expect(img.attrs.wrapOffsetY).toBeCloseTo(4.25, 2);
  });

  // ODF's `none` is the one that means above-and-below; only run-through reserves nothing.
  it('is not what ODF style:wrap="none" means', async () => {
    const img = frame((await importOdt(await buildOdt(docWith({ wrap: 'topBottom' }), margins, 'portrait'))).content);
    expect(img.attrs.wrap).toBe('topBottom');
  });
});

// Picking a mode by hand is "put it there": the offsets go, and so do the coordinate
// systems they were measured in — a page-placed frame set to a side wrap would
// otherwise export as vertical-rel="page" with an offset that now counts from a paragraph.
// LibreOffice reads an absent style:run-through by the frame's style chain (probed).
describe('a run-through text box that names no side of the text', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
    + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" '
    + 'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const inFront = (parent: string) => {
    const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
      <style:style style:name="Frame" style:family="graphic"><style:graphic-properties style:wrap="none"/></style:style>
    </office:styles></office:document-styles>`;
    const content = `<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
      <style:style style:name="fr1" style:family="graphic"${parent}><style:graphic-properties style:wrap="run-through"/></style:style>
    </office:automatic-styles><office:body><office:text><text:p><draw:frame draw:style-name="fr1" text:anchor-type="paragraph"
      svg:width="3cm" svg:height="2cm"><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame>text</text:p></office:text></office:body></office:document-content>`;
    const doc = importOdt(zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) })).content;
    const box = (doc.content[0].content as N[]).find((n: N) => n.type === 'textBox');
    return box.attrs.wrap === 'through' && box.attrs.inFront === true;
  };

  it('sits in front under a common style and behind on a lone automatic one', () => {
    expect(inFront(' style:parent-style-name="Frame"')).toBe(true);
    expect(inFront('')).toBe(false);
  });

  it('stays behind the text through our own ODT, which names the Frame parent', async () => {
    const box: N = { type: 'textBox', attrs: { width: 120, height: 80, wrap: 'through' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'box' }] }] };
    const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [box, { type: 'text', text: 'anchor' }] }] };
    const back = (importOdt(await buildOdt(doc, margins, 'portrait')).content.content[0].content as N[]).find((n: N) => n.type === 'textBox');
    expect(back.attrs.wrap).toBe('through');
    expect(back.attrs.inFront).not.toBe(true);
  });

  // LibreOffice paints its surroundings' background into a text frame without a fill under
  // a common style, hiding the text it runs over; draw:opacity or a lone automatic style
  // lets it show (probed).
  const fill = (props: string, parent = ' style:parent-style-name="Frame"') => {
    const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
      <style:style style:name="Frame" style:family="graphic"><style:graphic-properties style:wrap="none"/></style:style>
    </office:styles></office:document-styles>`;
    const content = `<?xml version="1.0"?><office:document-content ${NS} xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:automatic-styles>
      <style:style style:name="fr1" style:family="graphic"${parent}><style:graphic-properties style:wrap="run-through" ${props}/></style:style>
    </office:automatic-styles><office:body><office:text><text:p><draw:frame draw:style-name="fr1" text:anchor-type="paragraph"
      svg:width="3cm" svg:height="2cm"><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame>text</text:p></office:text></office:body></office:document-content>`;
    const doc = importOdt(zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) })).content;
    return (doc.content[0].content as N[]).find((n: N) => n.type === 'textBox').attrs.fillColor;
  };

  it('covers the text without a fill under a common style, and shows it otherwise', async () => {
    expect(fill('draw:fill="none" fo:background-color="transparent"')).toBeUndefined();
    expect(fill('draw:fill="none" fo:background-color="transparent" draw:opacity="0%"')).toBeNull();
    expect(fill('draw:fill="none" fo:background-color="transparent"', '')).toBeNull();
    const box: N = { type: 'textBox', attrs: { width: 120, height: 80, wrap: 'through', inFront: true, fillColor: null }, content: [{ type: 'paragraph' }] };
    const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [box, { type: 'text', text: 'anchor' }] }] };
    const back = (importOdt(await buildOdt(doc, margins, 'portrait')).content.content[0].content as N[]).find((n: N) => n.type === 'textBox');
    expect(back.attrs.fillColor).toBeNull();
  });
});

describe('picking a wrap mode by hand', () => {
  it('drops the offsets and the frame of reference they belonged to', () => {
    const dropped = droppedFrameAttrs('left', false, 'through');
    expect(dropped).toMatchObject({ wrapOffset: null, wrapOffsetY: null, wrapFromPage: false, anchorPage: null });
  });

  it('keeps inFront for run-through alone', () => {
    expect(droppedFrameAttrs('through', true, 'left').inFront).toBe(true);
    expect(droppedFrameAttrs('through', false, 'inline').inFront).toBe(false);
    expect(droppedFrameAttrs('topBottom', true, 'through').inFront).toBe(false);
  });

  it('keeps the place between behind and in front of the text, one mode', () => {
    expect(droppedFrameAttrs('through', true, 'through')).toEqual({ inFront: true });
  });
});

describe('the order of the frames out of the line', () => {
  const schema = getSchema(zoneExtensions());
  const names = (s: EditorState, at: number) => paintOrder(s.doc, at).map((p) => s.doc.nodeAt(p)!.attrs.alt).join('');
  const stateOf = (...frames: N[]): EditorState => {
    const text = (t: string): N => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [text('Before'), { type: 'paragraph', content: frames }, text('After')] });
    return EditorState.create({ doc, plugins: [frameOrderPlugin()] });
  };
  const at = (s: EditorState, name: string) => { let p = -1; s.doc.descendants((n, pos) => { if (n.attrs.alt === name && p < 0) p = pos; }); return p; };
  const pick = (s: EditorState, name: string) => s.apply(s.tr.setSelection(NodeSelection.create(s.doc, at(s, name))));
  const stack = (s: EditorState, name: string, to: 'forward' | 'backward' | 'front' | 'back'): EditorState | null => {
    let out: EditorState | null = null;
    const on = pick(s, name);
    return restackFrame(on, (tr) => (out = on.apply(tr)), to) ? out : null;
  };
  // Takes a frame to another place in the document, as dragging it from line to line does.
  const carry = (s: EditorState, name: string, to: number) => {
    const on = pick(s, name), from = at(on, name), node = on.doc.nodeAt(from)!;
    const tr = on.tr.delete(from, from + node.nodeSize);
    const p = tr.mapping.map(to);
    tr.insert(p, node);
    return on.apply(tr.setSelection(NodeSelection.create(tr.doc, p)).setMeta(FRAME_PLACED, true));
  };
  const behind = (alt: string) => IMG({ alt, wrap: 'through' });
  const front = (alt: string) => IMG({ alt, wrap: 'through', inFront: true });
  const wrapped = (alt: string) => IMG({ alt, wrap: 'left' });

  it('moves one step or to the end among those in its layer, a wrapped one with those in front', () => {
    const s = stateOf(behind('a'), front('x'), behind('b'), wrapped('y'), behind('c'));
    const after = (name: string, to: 'forward' | 'backward' | 'front' | 'back') => { const o = stack(s, name, to); return o && names(o, at(o, name)); };
    expect([after('b', 'forward'), after('b', 'backward'), after('a', 'front'), after('c', 'back')]).toEqual(['acb', 'bac', 'bca', 'cab']);
    expect([after('c', 'forward'), after('a', 'back'), after('y', 'front')]).toEqual([null, null, null]);
    expect([after('x', 'forward'), after('y', 'back')]).toEqual(['yx', 'yx']);
  });

  it('keeps what lies over what when a frame moves in the document, whichever way', () => {
    const s = stateOf(wrapped('p'), front('q'), wrapped('r'));
    const end = s.doc.content.size - 1;
    for (const name of ['p', 'q', 'r']) {
      const later = carry(s, name, end), earlier = carry(later, name, 1);
      expect([names(later, at(later, name)), names(earlier, at(earlier, name))]).toEqual(['pqr', 'pqr']);
    }
  });

  it('puts a copied frame over the others', () => {
    const s = stateOf(front('p'), wrapped('q'));
    const o = s.apply(freeMoveTr(s, at(s, 'p'), { alt: 'copy', wrapOffset: 1 }, true));
    expect(names(o, at(o, 'p'))).toBe('pqcopy');
  });

  it('stacks by rank, behind the text every picture over every shape', () => {
    expect(stackZ(true, 3, false)).toBe('5');
    expect(stackZ(true, 99, true)).toBe('21');
    expect(Number(stackZ(false, 0, true))).toBeGreaterThan(Number(stackZ(false, 99, false)));
    expect(Number(stackZ(false, 99, true))).toBeLessThan(-1);
  });

  it('tells LibreOffice that a wrapped frame lies in the layer in front of the text', async () => {
    for (const wrap of ['left', 'right', 'topBottom']) {
      const xml = strFromU8(unzipSync(await buildOdt(docWith({ wrap }), margins, 'portrait'))['content.xml']);
      expect(/<style:graphic-properties[^>]*style:run-through="foreground"/.test(xml), wrap).toBe(true);
    }
  });

  it('keeps the order through both formats, equal ranks and wrapped frames too', async () => {
    for (const frames of [
      [{ wrap: 'left', zIndex: 2 }, { wrap: 'through', inFront: true, zIndex: 0 }, { wrap: 'right', zIndex: 1 }],
      [{ wrap: 'through', inFront: true }, { wrap: 'left' }, { wrap: 'through', inFront: true }],
    ]) {
      const s = stateOf(...frames.map((a, i) => IMG({ ...a, alt: 'abc'[i] })));
      const shown = (d: N) => { const o = EditorState.create({ doc: schema.nodeFromJSON(d) }); return names(o, at(o, 'a')); };
      const doc = s.doc.toJSON() as N, want = shown(doc);
      expect(shown((await importOdt(await buildOdt(doc, margins, 'portrait'))).content)).toBe(want);
      expect(shown(importDocx(await buildDocx(doc, margins, 'portrait')).content)).toBe(want);
    }
  });

  // A tall frame reaches past many paragraphs, over or under the ones anchored there.
  it('keeps the order of frames anchored far apart, and of near ones among very many', async () => {
    const tall = { wrap: 'through', inFront: true, height: 900 };
    const page = (frames: N[], gap: number): N => ({ type: 'doc', content: frames.flatMap((a) => [
      { type: 'paragraph', content: [IMG({ ...tall, ...a })] }, ...Array.from({ length: gap }, () => ({ type: 'paragraph' }))]) });
    const ranks = (d: N) => { const out: N[] = []; schema.nodeFromJSON(d).descendants((n) => { if (n.type.name === 'image') out.push(n.attrs); }); return out; };
    const painted = (d: N) => ranks(d).map((a, i) => ({ ...a, i })).sort((a, b) => a.zIndex - b.zIndex || a.i - b.i).map((a) => a.alt).join(' ');
    const few = page([{ alt: 'a', zIndex: 1 }, { alt: 'b' }, { alt: 'c', zIndex: 2 }, { alt: 'd', zIndex: 1 }], 9);
    const many = page(Array.from({ length: 60 }, (_, i) => ({ alt: String(i), zIndex: 60 - i })), 1);
    for (const read of [async (d: N) => (await importOdt(await buildOdt(d, margins, 'portrait'))).content, async (d: N) => importDocx(await buildDocx(d, margins, 'portrait')).content]) {
      expect(painted(await read(few))).toBe(painted(few));
      const back = ranks(await read(many));
      expect(back.slice(1).every((a, i) => a.zIndex < back[i].zIndex)).toBe(true);
    }
  });
});
