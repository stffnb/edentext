// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Property leg: seeded random documents under random export options (fuzzDoc.ts,
// fuzzOptions.ts) -> buildOdt/buildDocx -> import come back unchanged (normalized), and every
// export validates against the schemas. A failure names the seed: genCase(mulberry32(seed)).
import { describe, it, expect } from 'vitest';
import { unzipSync } from 'fflate';
import { buildOdt } from '../src/lib/export/odt';
import { importOdt } from '../src/lib/import/odt';
import { buildDocx } from '../src/lib/export/docx';
import { importDocx } from '../src/lib/import/docx';
import { normalize, leftoverSentinels, faultyParts, doubleDrawingIds, firstDiff, wordLetters, smallestStrut, stripFontHoist, stripBoxGrowth, odtEffectFallback, effectRuns, stripPlainCellFormat, stripShapeGrowth } from './normalize';
import { mulberry32 } from './fuzzDoc';
import { genCase, exportArgs, expectedOptions, declaredEmpty, unhidden, importedOptions, diffLoose, omit, DOCX_LOSSY, docWideOddEven, ownSize,
  odtLinks, relink, odtOpeners, pageOpeners, docxOpenerStarts, openerStarts } from './fuzzOptions';
import { hasXmllint, validateOdt, validateDocx } from './schemaValidate';
import { getSchema } from '@tiptap/core';
import { extensions } from '../src/lib/editor/extensions';

// The document as the editor holds it, every attr at its schema default spelled out:
// what a save exports, where the importers leave defaults out (normalize drops both).
const schema = getSchema(extensions);
const editorForm = (doc: any) => schema.nodeFromJSON(doc).toJSON();


const SEEDS = Number(process.env.FUZZ_SEEDS ?? 50); // FUZZ_SEEDS=500 for a wide sweep
// FUZZ_FROM=291 FUZZ_SEEDS=291 runs that seed alone.
const FROM = Number(process.env.FUZZ_FROM ?? 1);
// The schema leg pays ~0.7s of xmllint per seed, so it takes fewer by default.
const SCHEMA_SEEDS = Number(process.env.SCHEMA_SEEDS ?? Math.min(SEEDS, 20));

// What ODT has no place for among the options: a section's vertical alignment
// (LibreOffice keeps none; DOCX_LOSSY lists Word's); its content losses are odtEffectFallback's.
const ODT_LOSSY: string[] = ['sections.*.vAlign'];

describe('fuzz round-trip: editor → buildOdt → importOdt', () => {
  it(`${SEEDS} seeded random documents come back identical`, async () => {
    for (let seed = FROM; seed <= SEEDS; seed++) {
      const { doc: raw, opts } = genCase(mulberry32(seed));
      const doc = editorForm(raw);
      const odt = await buildOdt(doc, ...exportArgs(opts));
      expect.soft(leftoverSentinels(odt), `seed ${seed}: ODT sentinels`).toEqual([]);
      expect.soft(faultyParts(odt), `seed ${seed}: ODT parts`).toEqual([]);
      const res = importOdt(odt);
      expect.soft(res.warnings, `seed ${seed}: warnings`).toEqual([]);
      const got = normalize(res.content);
      const expected = odtOpeners(stripShapeGrowth(normalize(smallestStrut(structuredClone(doc), ownSize(opts.styles)))), got);
      const diff = firstDiff(stripFontHoist(odtEffectFallback(expected)), stripFontHoist(got));
      expect.soft(diff, `seed ${seed}: content`).toBeNull();
      const optDiff = diffLoose(odtLinks(omit(declaredEmpty(expectedOptions(opts), doc), ODT_LOSSY)), omit(importedOptions(res, opts), ODT_LOSSY));
      expect.soft(optDiff, `seed ${seed}: options`).toBeNull();
    }
  }, 600_000);

  // ODT leaves default column widths implicit where DOCX always writes w:tcW; ignore
  // them in the cross-format comparison (each format's own leg still covers widths).
  function stripColwidth(node: any): any {
    if (node.attrs?.colwidth) {
      delete node.attrs.colwidth;
      if (!Object.keys(node.attrs).length) delete node.attrs;
    }
    for (const c of node.content ?? []) stripColwidth(c);
    return node;
  }

  // The DOCX leg: its options against what went out, and its content against the ODT
  // reading — catches one exporter silently losing what the other keeps.
  it(`${SEEDS} seeded documents survive DOCX and agree with the ODT round-trip`, async () => {
    for (let seed = FROM; seed <= SEEDS; seed++) {
      const { doc: raw, opts } = genCase(mulberry32(seed));
      const doc = editorForm(raw);
      const viaOdt = importOdt(await buildOdt(doc, ...exportArgs(opts))).content;
      const docx = await buildDocx(doc, ...exportArgs(opts));
      expect.soft(leftoverSentinels(docx), `seed ${seed}: DOCX sentinels`).toEqual([]);
      expect.soft(faultyParts(docx), `seed ${seed}: DOCX parts`).toEqual([]);
      expect.soft(doubleDrawingIds(docx), `seed ${seed}: DOCX drawing ids`).toEqual([]);
      const res = importDocx(docx);
      // where the two start a section's page is held against each format's own rule
      const diff = firstDiff(pageOpeners(stripPlainCellFormat(stripBoxGrowth(stripColwidth(stripFontHoist(normalize(wordLetters(noChapterlessRows(unhidden(viaOdt))))))))),
        pageOpeners(stripBoxGrowth(stripColwidth(stripFontHoist(odtEffectFallback(normalize(res.content)))))));
      expect.soft(diff, `seed ${seed}: ODT vs DOCX import`).toBeNull();
      expect.soft(openerStarts(res.content), `seed ${seed}: DOCX section starts`).toEqual(docxOpenerStarts(doc, opts));
      expect.soft(firstDiff(effectRuns(normalize(doc)), effectRuns(normalize(res.content))), `seed ${seed}: DOCX text effects`).toBeNull();
      // DOCX is written in Word 2013's layout, which keeps the space at section starts alone.
      const optDiff = diffLoose(wordLetters(relink(docWideOddEven(omit(declaredEmpty({ ...expectedOptions(opts), spacingAtPageStart: opts.spacingAtPageStart && 'sections' }, doc, 'docx'), DOCX_LOSSY)))),
        omit(importedOptions(res, opts), DOCX_LOSSY));
      expect.soft(optDiff, `seed ${seed}: DOCX options`).toBeNull();
    }
  }, 600_000);
});

// What a Word contents cannot hold: levels without their chapter number (its TOC field
// has no switch for it), and a level's own leader where no row of that level carries it.
function noChapterlessRows(doc: any): any {
  const levels = new Set<number>();
  (function seen(n: any) { if (n.type === 'heading') levels.add(n.attrs?.level ?? 1); n.content?.forEach(seen); })(doc);
  (function walk(node: any) {
    if (node.type === 'tableOfContents' && node.attrs) {
      delete node.attrs.numberlessLevels;
      const own = (node.attrs.levelLeaders ?? []).map((l: any, i: number) => (levels.has(i + 1) && i < (node.attrs.maxLevel ?? 10) ? l : null));
      if (own.some((l: any) => l != null)) node.attrs.levelLeaders = own.slice(0, own.findLastIndex((l: any) => l != null) + 1);
      else delete node.attrs.levelLeaders;
    }
    node.content?.forEach(walk);
  })(doc);
  return doc;
}

describe.skipIf(!hasXmllint)('fuzz: every export validates against the format schemas', () => {
  it(`${SCHEMA_SEEDS} seeded documents are schema-valid as ODT and as DOCX`, async () => {
    for (let seed = FROM; seed <= SCHEMA_SEEDS; seed++) {
      const { doc, opts } = genCase(mulberry32(seed));
      const failures = [
        ...validateOdt(unzipSync(await buildOdt(doc, ...exportArgs(opts)))),
        ...validateDocx(unzipSync(await buildDocx(doc, ...exportArgs(opts)))),
      ];
      expect.soft(failures.join('\n\n'), `seed ${seed}`).toBe('');
    }
  }, 1_800_000);
});
