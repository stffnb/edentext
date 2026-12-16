// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Our faster stand-ins for library routines must answer exactly as the routine they replace.
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fflate from 'fflate';
import { Schema, type Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Transform } from '@tiptap/pm/transform';
import { unzipSync, zipSync } from '../../src/lib/export/zipParts';

// Taken before the module below replaces it.
const stockForChild = DecorationSet.prototype.forChild;
await import('../../src/lib/editor/decorationLookup');

const rand = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const enc = (s: string) => new TextEncoder().encode(s);

describe('zipParts', () => {
  afterEach(() => vi.useRealTimers());
  const parts = () => ({
    'mimetype': [enc('application/vnd.oasis.opendocument.text'), { level: 0 }] as [Uint8Array, { level: 0 }],
    'content.xml': enc('<doc>' + 'text '.repeat(500) + '</doc>'),
    'empty.xml': new Uint8Array(0),
    'Pictures/bild-ä€.png': [Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 255), { level: 9 }] as [Uint8Array, { level: 9 }],
  });

  it('writes the bytes fflate writes', () => {
    vi.useFakeTimers({ now: new Date(2024, 4, 3, 10, 20, 30) });
    expect(zipSync(parts())).toEqual(fflate.zipSync(parts()));
  });

  it('repacks a cached archive with one part replaced', () => {
    const first = zipSync(parts());
    const next = unzipSync(first);
    next['content.xml'] = enc('<doc>changed</doc>');
    const read = fflate.unzipSync(zipSync(next));
    expect(Object.keys(read).sort()).toEqual(Object.keys(parts()).sort());
    expect(new TextDecoder().decode(read['content.xml'])).toBe('<doc>changed</doc>');
    expect(read['Pictures/bild-ä€.png']).toEqual(parts()['Pictures/bild-ä€.png'][0]);
    expect(read['empty.xml'].length).toBe(0);
  });
});

describe('decoration lookup', () => {
  const schema = new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: { group: 'block', content: 'inline*' },
      quote: { group: 'block', content: 'block+' },
      text: { group: 'inline' },
      pic: { group: 'inline', inline: true },
    },
  });

  function randomDoc(r: () => number, depth = 0): PMNode[] {
    return Array.from({ length: 1 + Math.floor(r() * 5) }, () => {
      if (depth < 3 && r() < 0.3) return schema.node('quote', null, randomDoc(r, depth + 1));
      const inline = Array.from({ length: Math.floor(r() * 3) }, () =>
        r() < 0.3 ? schema.node('pic') : schema.text('ab'.repeat(1 + Math.floor(r() * 4))));
      return schema.node('paragraph', null, inline);
    });
  }

  function randomSet(doc: PMNode, r: () => number): [PMNode, DecorationSet] {
    const decos: Decoration[] = [];
    const size = doc.content.size;
    const inText: number[] = [];
    doc.descendants((node, pos) => {
      if (r() < 0.3) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'n' }, { id: decos.length }));
      if (node.isTextblock) inText.push(pos + 1);
    });
    for (let i = 0; i < 1 + r() * 8; i++) decos.push(Decoration.widget(Math.floor(r() * (size + 1)), document.createElement('span'), { id: decos.length }));
    for (let i = 0; i < r() * 6; i++) {
      const a = Math.floor(r() * size);
      decos.push(Decoration.inline(a, Math.min(a + 1 + Math.floor(r() * 12), size), { class: 'i' }, { id: decos.length }));
    }
    const set = DecorationSet.create(doc, decos);
    if (r() < 0.5) return [doc, set];
    // A set mapped through an edit is shaped as no create builds one.
    const tr = new Transform(doc).insert(inText[Math.floor(r() * inText.length)], schema.text('xy'));
    return [tr.doc, set.map(tr.mapping, tr.doc)];
  }

  // A mapped set can answer with a group of sets, whose members are sets again.
  type Answer = DecorationSet | { members: DecorationSet[] };
  const sets = (s: Answer) => ('members' in s ? s.members : [s]);
  const seen = (s: Answer) => sets(s).flatMap((m) => m.find()).map((d) => `${d.from}-${d.to}-${d.spec.id}`).sort();

  function compare(set: DecorationSet, node: PMNode): number {
    let checked = 0;
    node.forEach((child, offset) => {
      const ours = set.forChild(offset, child) as Answer;
      const stock = stockForChild.call(set, offset, child) as Answer;
      expect(seen(ours)).toEqual(seen(stock));
      checked++;
      if (!child.isLeaf) for (const m of sets(stock)) checked += compare(m, child);
    });
    return checked;
  }

  it('answers as the stock method on random sets', () => {
    expect(DecorationSet.prototype.forChild).not.toBe(stockForChild);
    let checked = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = rand(seed);
      const doc = schema.node('doc', null, randomDoc(r));
      const [mapped, set] = randomSet(doc, r);
      checked += compare(set, mapped);
    }
    expect(checked).toBeGreaterThan(500);
  });
});
