// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { parseSources, parseSourcePaste } from '../../src/lib/utils/bibImport';
import { latexToText, parseBibtex, toBibtex } from '../../src/lib/utils/bibtex';
import { isBibType, ODF_BIB_FIELDS } from '../../src/lib/editor/extensions/bibliographyEntry';
import { mulberry32 } from '../fuzzDoc';
import { loadSourceLibrary, mergeSources, saveSourceLibrary, searchSources } from '../../src/lib/storage/sourceLibrary';

const BIB = String.raw`
@string{ tug = "TeX Users Group" }
@comment{ ignored @article{nope, title={x}} }
@Article{knuth84,
  author    = {Donald E. Knuth and M{\"u}ller, J{\"{o}}rg and {Barnes and Noble Inc.}},
  title     = {Literate {P}rogramming \& {\'E}tudes},
  journal   = tug # " Journal",
  year      = 1984,
  month     = may,
  pages     = {97--111},
  doi       = {10.1093/comjnl/27.2.97},
}
@book(beet, author = "Ludwig van Beethoven", title = "Sinfonie {Nr.}~9", date = {1824-05-07},
  location = {Wien}, url = {https://example.org/a\_b})
@online{web, title = {Ca\c{c}a and na\"{\i}ve}, url = {https://example.org}, doi = {10.1000/xyz}}
`;

const RIS = `TY  - JOUR
AU  - Smith, John
AU  - Jane Doe
TI  - A study of things
JO  - Journal of Things
PY  - 2001/05/01/
VL  - 12
IS  - 3
SP  - 45
EP  - 67
SN  - 1234-5678
DO  - https://doi.org/10.5555/abc.123
ER  -

TY  - CHAP
AU  - Smith, John
ED  - Editor, Eva
TI  - A chapter
T2  - The collected book
PY  - 2001
PB  - Press
CY  - Berlin
SP  - 5
ER  -
`;

const CSL = JSON.stringify([
  {
    id: 'http://zotero.org/users/1/items/ABC', type: 'article-journal', title: 'Deep things',
    author: [{ family: 'Vries', 'non-dropping-particle': 'de', given: 'Anna' }, { literal: 'CERN' }],
    'container-title': 'Nature', issued: { 'date-parts': [[2019, 3]] }, page: '1-10', volume: 5, DOI: '10.1038/x1',
  },
  { id: 'item-2', 'citation-key': 'lee2020', type: 'thesis', genre: "Master's thesis", title: 'T', publisher: 'MIT', issued: { literal: 'Spring 2020' } },
]);

describe('bibliography import', () => {
  it.each([
    ['{\\"u}ber', 'über'], ['\\"{o}', 'ö'], ["\\'e", 'é'], ['\\`a', 'à'], ['\\^o', 'ô'],
    ['\\~n', 'ñ'], ['\\c{c}', 'ç'], ['\\v{s}', 'š'], ['{\\ss}', 'ß'], ['\\o', 'ø'], ['\\"{\\i}', 'ï'],
    ['10\\%', '10%'], ['A \\& B', 'A & B'], ['\\emph{Very} {Big}', 'Very Big'], ['1--2---3', '1–2—3'],
  ])('reads LaTeX %s as %s', (src, want) => {
    expect(latexToText(src)).toBe(want);
  });

  it('reads BibTeX: names, macros, ranges, DOI', () => {
    const [knuth, beet, web] = parseBibtex(BIB);
    expect(parseBibtex(BIB)).toHaveLength(3);
    expect(knuth).toEqual({
      identifier: 'knuth84', type: 'article',
      fields: {
        author: 'Knuth, Donald E.; Müller, Jörg; Barnes and Noble Inc.',
        title: 'Literate Programming & Études', journal: 'TeX Users Group Journal', year: '1984',
        month: 'May', pages: '97–111', url: 'https://doi.org/10.1093/comjnl/27.2.97',
      },
    });
    expect(beet).toMatchObject({ identifier: 'beet', type: 'book', fields: {
      author: 'van Beethoven, Ludwig', title: 'Sinfonie Nr. 9', year: '1824', address: 'Wien', url: 'https://example.org/a_b',
    } });
    expect(web).toMatchObject({ type: 'www', fields: { title: 'Caça and naïve', url: 'https://example.org', note: 'doi:10.1000/xyz' } });
  });

  it('reads RIS', () => {
    const [art, chap] = parseSources(RIS, 'x.ris')!;
    expect(art).toEqual({ identifier: 'Smith2001', type: 'article', fields: {
      author: 'Smith, John; Doe, Jane', title: 'A study of things', journal: 'Journal of Things', year: '2001',
      volume: '12', number: '3', pages: '45–67', issn: '1234-5678', url: 'https://doi.org/10.5555/abc.123',
    } });
    expect(chap).toMatchObject({ identifier: 'Smith2001b', type: 'incollection', fields: {
      editor: 'Editor, Eva', booktitle: 'The collected book', publisher: 'Press', address: 'Berlin', pages: '5',
    } });
  });

  it('reads CSL-JSON', () => {
    const [art, thesis] = parseSources(CSL)!;
    expect(art).toEqual({ identifier: 'deVries2019', type: 'article', fields: {
      author: 'de Vries, Anna; CERN', title: 'Deep things', journal: 'Nature', year: '2019', volume: '5',
      pages: '1–10', url: 'https://doi.org/10.1038/x1',
    } });
    expect(thesis).toMatchObject({ identifier: 'lee2020', type: 'mastersthesis', fields: { school: 'MIT', year: '2020' } });
  });

  it('keeps every field an ODF name', () => {
    const all = [...parseSources(BIB)!, ...parseSources(RIS)!, ...parseSources(CSL)!];
    for (const s of all) for (const k of Object.keys(s.fields)) expect(ODF_BIB_FIELDS).toContain(k);
  });

  it('refuses text in no format', () => {
    expect(parseSources('just some words', 'notes.txt')).toBeNull();
    expect(parseSources('[not json', 'x.json')).toBeNull();
  });

  it.each([
    ['10.1000/182', 'https://doi.org/10.1000/182'],
    ['https://doi.org/10.1000/182', 'https://doi.org/10.1000/182'],
    ['doi: 10.1000/182', 'https://doi.org/10.1000/182'],
  ])('fills the address from a pasted DOI %s', (text, url) => {
    expect(parseSourcePaste(text)?.fields.url).toBe(url);
  });

  it('fills the form from a pasted BibTeX entry, and nothing from prose', () => {
    expect(parseSourcePaste('@misc{k1, title={T}}')).toEqual({ identifier: 'k1', type: 'misc', fields: { title: 'T' } });
    expect(parseSourcePaste('see 10.1000/182 for details')).toBeNull();
  });

  it('writes .bib that reads back the same', () => {
    const sources = [...parseBibtex(BIB), ...parseSources(RIS)!];
    const back = parseBibtex(toBibtex(sources));
    expect(back.map((s) => s.identifier)).toEqual(sources.map((s) => s.identifier));
    for (let i = 0; i < sources.length; i++) {
      const want = sources[i].type === 'www' ? 'www' : sources[i].type;
      expect([want, 'misc', 'inproceedings']).toContain(back[i].type);
      expect(back[i].fields).toMatchObject(sources[i].fields);
    }
  });
});

describe('source library', () => {
  const a = { identifier: 'k', type: 'book', fields: { title: 'A' } };
  const b = { identifier: 'k', type: 'book', fields: { title: 'B' } };

  it('merges an import without overwriting, and twice adds nothing', () => {
    const once = mergeSources([a], [a, b]);
    expect(once).toEqual({ list: [a, { ...b, identifier: 'kb' }], added: 1 });
    expect(mergeSources(once.list, [a, b]).added).toBe(0);
  });

  it('keeps what it stores across a reload, dropping fields ODF has no name for', () => {
    localStorage.clear();
    saveSourceLibrary([{ identifier: 'x', type: 'nonsense', fields: { title: 'T', doi: '10.1/2' } }]);
    expect(loadSourceLibrary()).toEqual([{ identifier: 'x', type: 'misc', fields: { title: 'T' } }]);
    saveSourceLibrary([]);
    expect(localStorage.getItem('edentext-source-library')).toBeNull();
  });

  it('finds a record by every word of the query', () => {
    const list = parseSources(BIB)!;
    expect(searchSources(list, 'knuth 1984').map((s) => s.identifier)).toEqual(['knuth84']);
    expect(searchSources(list, 'WIEN').map((s) => s.identifier)).toEqual(['beet']);
    expect(searchSources(list, '')).toHaveLength(3);
  });
});

describe('bibliography import: hostile and random input', () => {
  it.each([
    ['prototype names', '@constructor{k, toString = {x}, constructor = {y}, title = valueOf # hasOwnProperty}'],
    ['broken CSL names and dates', '[null, 7, {"type":"constructor","author":[null, 5, {"family":"A","given":{"x":1}}],"issued":{"date-parts":"2001"}}]'],
    ['unclosed entry', '@article{k, title = {never closed'],
    ['deep braces', `@article{k, title = {${'{'.repeat(5000)}}`],
    ['lone at signs', '@'.repeat(5000)],
    ['RIS without ER', 'TY  - JOUR\nTI  - A\nTY  - BOOK\nTI  - B\n'],
  ])('reads %s without throwing or leaking prototype keys', (_name, text) => {
    const list = parseSources(text, 'x.bib') ?? [];
    for (const s of list) {
      expect(typeof s.type).toBe('string');
      expect(isBibType(s.type)).toBe(true);
      for (const [k, v] of Object.entries(s.fields)) { expect(ODF_BIB_FIELDS).toContain(k); expect(typeof v).toBe('string'); }
    }
  });

  it('keeps a RIS record that lacks its ER, and the good names of a broken CSL list', () => {
    expect(parseSources('TY  - JOUR\nTI  - A\nTY  - BOOK\nTI  - B\n')!.map((s) => s.fields.title)).toEqual(['A', 'B']);
    expect(parseSources('[{"type":"book","title":"T","author":[null,{"family":"Doe","given":"J"}]}]')![0].fields.author).toBe('Doe, J');
  });

  it('keeps braces and backslashes in a URL, for a web page too', () => {
    for (const type of ['article', 'www']) {
      const src = { identifier: 'u', type, fields: { url: 'https://x.org/a}b{c\\d%_' } };
      const back = parseBibtex(toBibtex([src]))[0];
      expect(back.fields.url).toBe(src.fields.url);
    }
  });

  it('round-trips random field text through .bib', () => {
    const r = mulberry32(42);
    const chars = 'aZ0 \\{}~%&$#_^"\'`-–,;:@=().ÄßéあاÿÿΩ\u00A0';
    const word = () => Array.from({ length: 1 + Math.floor(r() * 12) }, () => chars[Math.floor(r() * chars.length)]).join('').trim();
    for (let n = 0; n < 300; n++) {
      const fields: Record<string, string> = {};
      for (const k of ['title', 'journal', 'note', 'publisher']) { const v = word().replace(/\s+/g, ' '); if (v) fields[k] = v; }
      fields.url = `https://x.org/${word().replace(/\s+/g, '')}`;
      const src = { identifier: `k${n}`, type: 'article', fields };
      expect(parseBibtex(toBibtex([src]))[0], JSON.stringify(fields)).toEqual(src);
    }
  });

  it('fuzzes every format with random bytes without throwing', () => {
    const r = mulberry32(7);
    const alphabet = ['@', '{', '}', '(', ')', '"', '\\', '#', ',', '=', 'TY  - ', 'ER  -', '\n', '[', ']', ':', 'a', 'author', ' and ', '@string{', '@article{'];
    for (let n = 0; n < 500; n++) {
      const text = Array.from({ length: Math.floor(r() * 60) }, () => alphabet[Math.floor(r() * alphabet.length)]).join('');
      for (const name of ['x.bib', 'x.ris', 'x.json']) expect(() => parseSources(text, name)).not.toThrow();
      expect(() => parseSourcePaste(text)).not.toThrow();
    }
  });
});
