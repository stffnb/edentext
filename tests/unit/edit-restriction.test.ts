// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { legacyKey, wordPasswordMatches, wordProtectionAttrs } from '../../src/lib/crypto/wordProtection';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { extensions } from '../../src/lib/editor/extensions';
import { RESTRICTION_BYPASS, controlPositions, stepToControl } from '../../src/lib/editor/extensions/editRestriction';
import { isRestriction, setEditRestriction, type EditRestriction } from '../../src/lib/storage/editRestriction.svelte';
import { reading, setReading, setViewOnly } from '../../src/lib/collab/reading.svelte';
import { recordKeyMatches } from '../../src/lib/crypto/protect';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';

import { Mapping } from '@tiptap/pm/transform';
import { runTool, type TurnContext } from '../../src/lib/ai/tools';
import { blockTexts } from '../../src/lib/ai/doc';

type N = any;

describe('DOCX protection hash', () => {
  // ECMA-376 Part 4's own example: "Example" gives the key 0x64CEED7E.
  it('derives the legacy key of the specification\'s example', () => {
    expect(legacyKey('Example')).toBe(0x64CEED7E);
    expect(legacyKey('')).toBe(0);
  });

  it('checks a password against the hash it wrote, in either spelling of the attributes', async () => {
    const attrs = wordProtectionAttrs('Geheim', new Uint8Array(16).fill(7));
    expect(attrs).toContain('w:cryptAlgorithmSid="14"');
    expect(await wordPasswordMatches(attrs, 'Geheim')).toBe(true);
    expect(await wordPasswordMatches(attrs, 'geheim')).toBe(false);
    const newer = attrs.replace('w:hash=', 'w:hashValue=').replace('w:salt=', 'w:saltValue=')
      .replace('w:cryptSpinCount=', 'w:spinCount=').replace('w:cryptAlgorithmSid="14"', 'w:algorithmName="SHA-512"');
    expect(await wordPasswordMatches(newer, 'Geheim')).toBe(true);
    // Only the first fifteen characters count.
    const long = wordProtectionAttrs('abcdefghijklmnopq');
    expect(await wordPasswordMatches(long, 'abcdefghijklmnoXYZ')).toBe(true);
  });

  it('gives the page a turn while a long hash runs', async () => {
    const attrs = wordProtectionAttrs('Geheim').replace('"100000"', '"250000"');
    let turns = 0;
    const timer = setInterval(() => turns++);
    expect(await wordPasswordMatches(attrs, 'Geheim')).toBe(false);
    clearInterval(timer);
    expect(turns).toBeGreaterThan(0);
  });
});

describe('Restrict Editing round trip', () => {
  const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
  const word = ' w:cryptProviderType="rsaAES" w:cryptAlgorithmSid="14" w:cryptSpinCount="10" w:hash="abc+/=" w:salt="xyz"';
  const restrictions: EditRestriction[] = [{ mode: 'forms', key: 'a2V5', word }, { mode: 'comments' }, { mode: 'readOnly', word }];

  it.each(restrictions)('keeps $mode protection through both formats', async (r) => {
    const odt = await (buildOdt as N)(doc, ...Array(26).fill(undefined), r);
    expect(importOdt(odt).editRestriction).toEqual(r);
    const docx = await (buildDocx as N)(doc, ...Array(26).fill(undefined), r);
    // DOCX keeps the hash, not our own key.
    const { key: _key, ...inDocx } = r;
    expect((importDocx(docx) as N).editRestriction).toEqual(inDocx);
    const settings = strFromU8(unzipSync(docx)['word/settings.xml']);
    expect(settings.match(/<w:documentProtection\b/g)).toHaveLength(1);
  });

  // Converting back and forth keeps each protection and its DOCX hash, so the password still
  // opens it; our own key only lives in ODT. A carried protection only lives in DOCX.
  const lockWord = ` w:edit="trackedChanges" w:enforcement="1"${word}`;
  it.each([
    ...restrictions.map((r) => ({ restriction: r, lock: null })),
    { restriction: null, lock: { key: 'a2V5a2V5a2V5a2V5a2V5a2V5a2V5', word: lockWord } },
    { restriction: null, lock: { word: lockWord } },
  ])('keeps $restriction.mode $lock through ODT → DOCX → ODT → DOCX', async ({ restriction, lock }) => {
    let r: N = { content: doc, recordLock: lock, editRestriction: restriction, docxProtection: null };
    for (const fmt of ['odt', 'docx', 'odt', 'docx']) {
      const args = [r.content, ...Array(21).fill(undefined), r.recordLock, undefined, undefined, undefined, r.docxProtection, r.editRestriction];
      r = fmt === 'odt' ? importOdt(await (buildOdt as N)(...args)) : importDocx(await (buildDocx as N)(...args));
      expect(r.editRestriction?.mode).toBe(restriction?.mode);
      expect(r.editRestriction?.word).toBe(restriction?.word);
      expect(r.recordLock ? r.recordLock.word : null).toBe(lock ? lock.word : null);
      expect(r.docxProtection).toBeFalsy();
    }
  });

  // A damaged or crafted settings.xml: the document opens, nothing unescaped reaches a DOCX.
  it('opens an ODT with a broken key or hash, and writes a well-formed DOCX from it', async () => {
    const plain = await (buildOdt as N)(doc);
    const files = unzipSync(plain);
    const item = (n: string, v: string) => `<config:config-item config:name="${n}" config:type="string">${v}</config:config-item>`;
    files['settings.xml'] = strToU8(strFromU8(files['settings.xml']).replace('</office:settings>',
      `<config:config-item-set config:name="ooo:configuration-settings">${item('RedlineProtectionKey', '!!notbase64!!')}${item('EdentextRecordLockWord', ' w:hash=&quot;a&amp;b&quot;')}${item('EdentextEditRestriction', 'comments')}${item('EdentextEditRestrictionKey', 'a&lt;b')}${item('EdentextEditRestrictionWord', ' w:hash=&quot;x&amp;y&quot;')}</config:config-item-set></office:settings>`));
    const r: N = importOdt(zipSync(files));
    expect(r.editRestriction).toEqual({ mode: 'comments' });
    expect(r.recordLock?.word).toBeUndefined();
    expect(isRestriction({ mode: 'forms', word: ' w:hash="a&b"' })).toBe(false);
    expect(isRestriction({ mode: 'forms', word: ' w:hash="a&amp;b"' })).toBe(true);
    expect(await recordKeyMatches('!!', 'x')).toBe(false);
  });

  // LibreOffice's own forms of two of the modes (probed: its reading of a DOCX's).
  it('reads LibreOffice\'s form protection and "open read-only"', async () => {
    const plain = await (buildOdt as N)(doc);
    const withItem = (item: string) => {
      const files = unzipSync(plain);
      files['settings.xml'] = strToU8(strFromU8(files['settings.xml']).replace('</office:settings>',
        `<config:config-item-set config:name="ooo:configuration-settings"><config:config-item config:name="${item}" config:type="boolean">true</config:config-item></config:config-item-set></office:settings>`));
      return zipSync(files);
    };
    expect(importOdt(withItem('ProtectForm')).editRestriction).toEqual({ mode: 'forms' });
    expect(importOdt(withItem('LoadReadonly')).editRestriction).toEqual({ mode: 'readOnly' });
    expect(importOdt(plain).editRestriction).toBeNull();
  });
});

describe('Restrict Editing enforcement', () => {
  const control = (text: string) => ({ type: 'contentControl', attrs: { kind: 'text', text } });
  const content: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name: ' }, control(''), { type: 'text', text: ' Ort: ' }, control('')] }] };
  const make = () => new Editor({ element: document.createElement('div'), extensions, content });

  it.each(['forms', 'comments', 'readOnly'] as const)('lets only what %s allows through', (mode) => {
    const ed = make();
    setEditRestriction({ mode });
    try {
      const before = ed.state.doc;
      ed.commands.insertContentAt(1, 'typed');
      expect(ed.state.doc.eq(before)).toBe(true);
      const [first, second] = controlPositions(ed.state.doc);
      ed.commands.updateContentControl({ text: 'Ada' }, first);
      expect(ed.state.doc.nodeAt(first)!.attrs.text).toBe(mode === 'forms' ? 'Ada' : '');
      ed.view.dispatch(ed.state.tr.addMark(1, 5, ed.schema.marks.comment.create({ id: 'c1', author: 'A', date: '', text: 'note' })));
      expect(ed.state.doc.rangeHasMark(1, 5, ed.schema.marks.comment)).toBe(mode === 'comments');
      ed.view.dispatch(ed.state.tr);
      expect(ed.isEditable).toBe(mode !== 'readOnly');
      // Tab steps from control to control, wrapping round.
      if (mode === 'forms') {
        ed.view.dispatch(stepToControl(ed.state, 1)!);
        expect(ed.state.selection.from).toBe(first);
        ed.view.dispatch(stepToControl(ed.state, 1)!);
        expect(ed.state.selection.from).toBe(second);
        ed.view.dispatch(stepToControl(ed.state, 1)!);
        expect(ed.state.selection.from).toBe(first);
      }
    } finally {
      setEditRestriction(null);
      ed.destroy();
    }
  });

  // The assistant's edits are refused under protection; comments stay where comments are allowed.
  it.each(['forms', 'comments', 'readOnly'] as const)('refuses the assistant\'s edits under %s', (mode) => {
    const ed = make();
    const ctx: TurnContext = { editor: ed, blocks: blockTexts(ed.state.doc), mapping: new Mapping(), author: 'AI' };
    const run = (name: string, args: unknown) => runTool(ctx, { id: name, name, args: JSON.stringify(args) }).result;
    setEditRestriction({ mode });
    try {
      expect(run('delete_paragraphs', { from: 1, to: 1 })).toMatch(/^error: the document is protected/);
      expect(run('read_paragraphs', { from: 1, to: 1 })).not.toMatch(/^error/);
      expect(run('add_comment', { paragraph: 1, text: 'A' }).startsWith('error')).toBe(mode !== 'comments');
    } finally {
      setEditRestriction(null);
      ed.destroy();
    }
  });

  // Recording does not turn filling in into a refused edit: a control's value is no change.
  it('lets form controls be filled while recording', () => {
    const ed = make();
    setEditRestriction({ mode: 'forms' });
    setRecordChanges(true);
    try {
      const [first] = controlPositions(ed.state.doc);
      ed.commands.updateContentControl({ text: 'Ada' }, first);
      expect(ed.state.doc.nodeAt(first)!.attrs.text).toBe('Ada');
      expect(revisions(ed.state.doc)).toEqual([]);
    } finally {
      setRecordChanges(false);
      setEditRestriction(null);
      ed.destroy();
    }
  });

  // Every command the editor knows, run with no arguments over a selection in text and over a
  // control: under any mode none may change the document, whatever meta it sets.
  it.each(['readOnly', 'comments', 'forms'] as const)('lets no editor command change the text under %s', (mode) => {
    const rich: N = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
      ...content.content,
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell' }] }] }] }] },
    ] };
    const ed = new Editor({ element: document.createElement('div'), extensions, content: rich });
    setEditRestriction({ mode: mode });
    const leaked: string[] = [];
    try {
      const before = ed.state.doc;
      const spots = [[2, 4], [ed.state.doc.content.size - 4, ed.state.doc.content.size - 4]];
      for (const name of Object.keys(ed.commands).sort()) {
        if (name === 'destroy') continue;
        for (const [from, to] of spots) {
          try {
            ed.commands.setTextSelection({ from, to });
            (ed.commands as N)[name]();
          } catch { /* a command that needs arguments */ }
          if (!ed.state.doc.eq(before)) { leaked.push(name); break; }
        }
      }
      // Every attribute of a control, through either way of setting one: under forms only
      // its value may change (its kind, items, lock and the rest are the form's design).
      const [ctl] = controlPositions(ed.state.doc);
      const value = new Set(['text', 'checked', 'date']);
      const other = (v: unknown) => typeof v === 'boolean' ? !v : typeof v === 'string' ? (v === 'dropdown' ? 'text' : 'dropdown')
        : Array.isArray(v) ? [{ display: 'x', value: 'x' }] : { x: 1 };
      for (const [attr, v] of Object.entries(ed.state.doc.nodeAt(ctl)!.attrs)) {
        const tries = [
          () => ed.view.dispatch(ed.state.tr.setNodeAttribute(ctl, attr, other(v))),
          () => ed.commands.updateContentControl({ [attr]: other(v) }, ctl),
        ];
        for (const run of tries) {
          const was = ed.state.doc;
          run();
          const moved = !ed.state.doc.eq(was);
          if (moved !== (mode === 'forms' && value.has(attr))) leaked.push(`${attr}${moved ? '' : ' (refused)'}`);
          if (moved) ed.view.dispatch(ed.state.tr.setNodeAttribute(ctl, attr, v).setMeta('editRestrictionBypass', true));
        }
      }
    } finally {
      setEditRestriction(null);
      ed.destroy();
    }
    expect(leaked).toEqual([]);
  });

  it('lets a document load through', () => {
    const ed = make();
    setEditRestriction({ mode: 'readOnly' });
    try {
      ed.chain().setMeta(RESTRICTION_BYPASS, true).setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'new' }] }] }).run();
      expect(ed.state.doc.textContent).toBe('new');
    } finally {
      setEditRestriction(null);
      ed.destroy();
    }
  });

  it('an embedding host\'s readOnly outranks the document\'s mode, and neither it nor a session\'s reading ends the other', () => {
    const ed = make();
    const type = () => { const was = ed.state.doc; ed.commands.insertContentAt(1, 'x'); return !ed.state.doc.eq(was); };
    try {
      setEditRestriction({ mode: 'comments' });
      setViewOnly(ed, true);
      setEditRestriction(null);
      expect([type(), ed.isEditable, reading()]).toEqual([false, false, true]);
      setReading(ed, true);
      setViewOnly(ed, false);
      expect([ed.isEditable, reading()]).toEqual([false, true]);
      setViewOnly(ed, true);
      setReading(ed, false);
      expect([type(), ed.isEditable, reading()]).toEqual([false, false, true]);
      setViewOnly(ed, false);
      expect([type(), ed.isEditable, reading()]).toEqual([true, true, false]);
    } finally {
      setEditRestriction(null);
      ed.destroy();
    }
  });
});
