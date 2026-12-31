// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Recorded changes against LibreOffice: it opens what we write, accepts and rejects all
// of it, and must arrive at the paragraphs we arrive at. Self-skips without soffice.
import { describe, it, expect, afterEach } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import type { Editor } from '@tiptap/core';
import { BLOCK_FORMAT_CASES, CASES, FORMAT_CASES, FREE_FRAME_CASES, FREE_FRAME_MOVES, MOVE_CASES, TABLE_CASES, edit, open } from './trackChangesCases';
import { revisions } from '../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../src/lib/storage/trackChanges.svelte';
import { buildOdt } from '../src/lib/export/odt';
import { buildDocx } from '../src/lib/export/docx';
import { DEFAULT_MARGINS } from '../src/lib/storage/pageMargins';
import { Editor as Zone } from '@tiptap/core';
import { zoneExtensions } from '../src/lib/editor/extensions';
import { controlText } from '../src/lib/editor/extensions/contentControl';

const SOFFICE = (() => {
  try { execSync('command -v soffice', { stdio: 'ignore' }); return true; } catch { return false; }
})();
// A fresh directory per run, so two checkouts can run this leg at once.
const DIR = mkdtempSync(join(tmpdir(), 'lo-revisions-'));
const PROFILE = `${DIR}/profile`;
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const soffice = (args: string, env: Record<string, string> = {}) => execSync(
  `soffice -env:UserInstallation=file://${PROFILE} --headless --norestore --nologo ${args}`,
  { stdio: 'ignore', timeout: 300000, env: { ...process.env, ...env } },
);

// A page field shows LibreOffice's value on the one page these documents have; a form
// control its text, as LibreOffice's does.
const shown = (leaf: { type: { name: string }; attrs: Record<string, unknown> }) => /^page(Number|Count)$/.test(leaf.type.name) ? '1'
  : leaf.type.name === 'contentControl' ? controlText(leaf.attrs) : '';
const paragraphs = (e: Editor) => {
  const out: string[] = [];
  // A text box's text is drawing text to LibreOffice, outside the paragraph's.
  const own = (n: any): string => (n.isText ? n.text : n.type.name === 'textBox' ? '' : n.isLeaf ? shown(n) : n.content.content.map(own).join(''));
  e.state.doc.descendants((n) => { if (n.isTextblock) out.push(own(n)); return !n.isTextblock; });
  return out;
};

// The text of the paragraph each frame free of the line stands in.
const frames = (e: Editor) => {
  const out: string[] = [];
  e.state.doc.descendants((n, _pos, parent) => {
    if (!/^(image|textBox|frameGroup)$/.test(n.type.name)) return true;
    let text = '';
    parent!.forEach((c) => { text += c.text ?? ''; });
    out.push(text);
    return false;
  });
  return out.sort();
};

const NOTE = 'a reviewer wrote this';

afterEach(() => setRecordChanges(false));

describe.skipIf(!SOFFICE)('recorded changes in LibreOffice (needs soffice)', () => {
  it('accepts and rejects to our result', { timeout: 300000 }, async () => {
    rmSync(DIR, { recursive: true, force: true });
    mkdirSync(DIR, { recursive: true });
    const want = new Map<string, string[]>();
    const free = new Set([...FREE_FRAME_CASES, ...FREE_FRAME_MOVES].map(([name]) => name));
    // Fields and a cover's frames list as text in LibreOffice's paragraphs but not in ours.
    const listable = CASES.filter(([name]) => !/cover page|merge field/.test(name));
    const cases = [...listable, ...TABLE_CASES, ...FORMAT_CASES, ...BLOCK_FORMAT_CASES, ...MOVE_CASES];
    for (const [i, [name, html, steps]] of cases.entries()) {
      const plain = open(html);
      await edit(plain, steps);
      setRecordChanges(true);
      const recorded = open(html);
      await edit(recorded, steps);
      setRecordChanges(false);
      for (const r of revisions(recorded.state.doc)) recorded.commands.commentRevision(r.id, NOTE);
      const json = recorded.getJSON() as any;
      writeFileSync(`${DIR}/c${i}.odt`, await buildOdt(json, DEFAULT_MARGINS));
      writeFileSync(`${DIR}/c${i}.docx`, await buildDocx(json, DEFAULT_MARGINS));
      for (const ext of ['odt', 'docx']) {
        // Our notes are blocks at the end, LibreOffice's text shows the anchor's number.
        if (!name.includes('note')) want.set(`c${i}.${ext} .uno:AcceptAllTrackedChanges`, paragraphs(plain));
        want.set(`c${i}.${ext} .uno:RejectAllTrackedChanges`, paragraphs(open(html)));
        if (!free.has(name)) continue;
        want.set(`c${i}.${ext} .uno:AcceptAllTrackedChanges#frames`, frames(plain));
        want.set(`c${i}.${ext} .uno:RejectAllTrackedChanges#frames`, frames(open(html)));
      }
    }

    // The same edits in a header, every other one shared by the running and the even pages.
    const body = open('<p>body</p>').getJSON() as any;
    const zone = (content: string, live = false) =>
      new Zone({ element: document.body.appendChild(document.createElement('div')), extensions: zoneExtensions('', live), content: content.startsWith('{') ? JSON.parse(content) : content });
    const headerCases = [...listable, ...FORMAT_CASES].filter(([name, html]) => html.startsWith('<p>') || (free.has(name) && !name.includes('cell')));
    for (const [j, [name, html, steps]] of headerCases.entries()) {
      const plain = zone(html);
      await edit(plain, steps);
      setRecordChanges(true);
      const recorded = zone(html, true);
      await edit(recorded, steps);
      setRecordChanges(false);
      const doc = recorded.getJSON() as any, i = cases.length + j;
      const hf = { header: doc, footer: null, pageCount: 1, ...(j % 2 ? { headerEven: doc, differentOddEven: true } : {}) };
      writeFileSync(`${DIR}/c${i}.odt`, await buildOdt(body, DEFAULT_MARGINS, 'portrait', hf));
      writeFileSync(`${DIR}/c${i}.docx`, await buildDocx(body, DEFAULT_MARGINS, 'portrait', hf));
      for (const ext of ['odt', 'docx']) {
        want.set(`c${i}.${ext} .uno:AcceptAllTrackedChanges#header`, paragraphs(plain));
        want.set(`c${i}.${ext} .uno:RejectAllTrackedChanges#header`, paragraphs(zone(html)));
        if (!free.has(name)) continue;
        want.set(`c${i}.${ext} .uno:AcceptAllTrackedChanges#frames`, frames(plain));
        want.set(`c${i}.${ext} .uno:RejectAllTrackedChanges#frames`, frames(zone(html)));
      }
    }
    cases.push(...headerCases);

    soffice('--terminate_after_init');
    const lib = `${PROFILE}/user/basic/Standard`;
    writeFileSync(`${lib}/script.xlb`, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE library:library PUBLIC "-//OpenOffice.org//DTD OfficeDocument 1.0//EN" "library.dtd">
<library:library xmlns:library="http://openoffice.org/2000/library" library:name="Standard" library:readonly="false" library:passwordprotected="false"><library:element library:name="Module1"/></library:library>`);
    writeFileSync(`${lib}/Module1.xba`, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE script:module PUBLIC "-//OpenOffice.org//DTD OfficeDocument 1.0//EN" "module.dtd">
<script:module xmlns:script="http://openoffice.org/2000/script" script:name="Module1" script:language="StarBasic" script:moduleType="normal">${xml(readFileSync('tests/lo/revisions.bas', 'utf8'))}</script:module>`);
    soffice('macro:///Standard.Module1.Main', { LO_REV_DIR: DIR, LO_REV_COUNT: String(cases.length) });

    const got = new Map(readFileSync(`${DIR}/out.txt`, 'utf8').trim().split('\n').map((line) => {
      const [name, cmd, ...rest] = line.split(' ');
      // A recorded frame beside the text has a U+200B on either side: ours in ODT, its own from DOCX.
      const texts = rest.join(' ').replace(/\u200b/g, '').split('|').slice(1);
      // It lists the frames of the even pages' header too, but not each kind.
      const zoned = +name.match(/\d+/)![0] >= cases.length - headerCases.length;
      return [`${name} ${cmd}`, !cmd.endsWith('#frames') ? texts : zoned ? [...new Set(texts)] : texts.sort()] as const;
    }));
    // A column through a merged cell is text to LibreOffice, whose reject would take the whole
    // table (review.md): it leaves the column, empty, and so a row in which a merged cell starts.
    const texts = (key: string, paras?: string[]) => JSON.stringify(/under a merged/.test(cases[+key.match(/c(\d+)/)![1]][0]) ? paras?.filter(Boolean) : paras);
    const wrong = [...want].filter(([key, paras]) => texts(key, got.get(key)) !== texts(key, paras))
      .map(([key, paras]) => `${cases[+key.match(/c(\d+)/)![1]][0]} — ${key}: LibreOffice ${JSON.stringify(got.get(key))}, ours ${JSON.stringify(paras)}`);
    // LibreOffice's bug (26.2), not copied: rejecting a chart inserted in a DOCX also takes
    // the character before it, where its own ODT and our reading take the chart alone.
    expect(wrong.filter((w) => !/^a chart inserted — c\d+\.docx \.uno:RejectAllTrackedChanges/.test(w))).toEqual([]);
    const bodyCases = cases.length - headerCases.length;
    const unread = FORMAT_CASES.flatMap(([name], i) => ['odt', 'docx'].flatMap((ext) => {
      const kinds = got.get(`c${listable.length + TABLE_CASES.length + i}.${ext} Kinds`) ?? [];
      return kinds.length && kinds.every((k) => k === 'Format') ? [] : [`${name}, ${ext}: ${kinds}`];
    }));
    expect(unread).toEqual([]);
    const blocks = BLOCK_FORMAT_CASES.flatMap(([name], i) => {
      const kinds = got.get(`c${bodyCases - MOVE_CASES.length - BLOCK_FORMAT_CASES.length + i}.docx Kinds`) ?? [];
      return kinds.length && kinds.every((k) => k === 'ParagraphFormat') ? [] : [`${name}: ${kinds}`];
    });
    expect(blocks).toEqual([]);
    // LibreOffice read a move as one: saved again, its two halves name one number. It unpairs a
    // picture in the line of a DOCX.
    const unpaired = MOVE_CASES.flatMap(([name], i) => (name.startsWith('a image') ? ['odt'] : ['odt', 'docx']).flatMap((ext) => {
      const saved = unzipSync(readFileSync(`${DIR}/c${bodyCases - MOVE_CASES.length + i}.${ext}.resaved.odt`));
      const ids = [...strFromU8(saved['content.xml']).matchAll(/<loext:move-id>(\d+)</g)].map((m) => m[1]);
      return ids.length >= 2 && ids.every((id) => ids.filter((o) => o === id).length >= 2) ? [] : [`${name}, ${ext}: ${ids}`];
    }));
    expect(unpaired).toEqual([]);
    // LibreOffice read a comment on a change: saved again, the file holds it.
    const silent = CASES.flatMap(([name], i) => {
      const saved = strFromU8(unzipSync(readFileSync(`${DIR}/c${i}.odt.resaved.odt`))['content.xml']);
      return saved.includes(`</dc:date><text:p>${NOTE}</text:p>`) ? [] : [name];
    });
    expect(silent).toEqual([]);
  });
});
