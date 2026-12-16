// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The pass after an edit re-lints the edited paragraph only; the other keeps its
// finding. Drives a real body editor with a stub linter that flags "run fast".
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';

// English goes to Harper; with `stub.server` German goes to a server as 'de-DE', batched.
const { linted, stub } = vi.hoisted(() => ({
  linted: [] as string[],
  stub: { server: false, batches: [] as string[][], hold: null as Promise<void> | null },
}));
vi.mock('../../src/lib/spell/grammar.svelte', () => {
  const lint = (text: string) => {
    linted.push(text);
    const i = text.indexOf('run fast');
    return i < 0 ? [] : [{ from: i, to: i + 8, message: 'Verb agreement', fixes: [{ kind: 'replace', text: 'runs fast' }] }];
  };
  return {
    grammarReady: () => true,
    grammarLanguage: () => 'en',
    subscribeGrammar: () => () => {},
    ignoreGrammar: () => {},
    grammarEngine: (code: string) => (code === 'en' || code === 'en-GB' ? 'harper' : stub.server && code === 'de' ? 'de-DE' : null),
    lintBlocks: async (items: { text: string; engine: string | null }[]) => {
      const remote = items.filter((i) => i.engine && i.engine !== 'harper');
      if (remote.length) {
        stub.batches.push(remote.map((i) => i.text));
        await stub.hold;
      }
      return items.map((i) => (i.engine ? lint(i.text) : []));
    },
  };
});

const { extensions } = await import('../../src/lib/editor/extensions');
const { grammarErrorAt } = await import('../../src/lib/editor/extensions/grammarCheck');

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

// 'The dog run fast.' fills 1..18, so the second paragraph's text starts at 20.
const RUN_A = 10;
const RUN_B = 29;

async function makeEditor() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const editor = new Editor({
    element: el,
    extensions,
    content: { type: 'doc', content: [para('The dog run fast.'), para('The cat run fast.')] },
  });
  // The mount's whole-document pass waits for idle time and for the pagination to be
  // over, so it runs on real timers before the test takes them over.
  for (let i = 0; i < 100 && !grammarErrorAt(editor.state, RUN_B); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  linted.length = 0;
  return editor;
}

// The scheduler waits out the quiet window before it lints again.
async function settle(editor: Editor, until: () => boolean) {
  for (let i = 0; i < 100 && !until(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return editor;
}

afterEach(() => {
  vi.restoreAllMocks();
  stub.server = false;
  stub.batches.length = 0;
  stub.hold = null;
});

describe('grammar recheck after an edit', () => {
  it('re-lints the edited paragraph only and keeps the other finding', async () => {
    const editor = await makeEditor();
    expect(grammarErrorAt(editor.state, RUN_A)?.message).toBe('Verb agreement');

    editor.view.dispatch(editor.state.tr.insertText('s', 31)); // cat run → cat runs
    await settle(editor, () => linted.length > 0);

    expect(linted).toEqual(['The cat runs fast.']);
    expect(grammarErrorAt(editor.state, RUN_B)).toBeNull();
    expect(grammarErrorAt(editor.state, RUN_A)?.message).toBe('Verb agreement');
    editor.destroy();
  });

  it('drops the finding of a paragraph switched to a language without grammar', async () => {
    const editor = await makeEditor();
    editor.chain().setTextSelection(RUN_A).setBlockLanguage('de-DE').run();
    await settle(editor, () => !grammarErrorAt(editor.state, RUN_A));

    expect(grammarErrorAt(editor.state, RUN_A)).toBeNull();
    expect(linted).not.toContain('The dog run fast.');
    expect(grammarErrorAt(editor.state, RUN_B)?.message).toBe('Verb agreement');
    editor.destroy();
  });

  it('drops a finding that touches a run in a language without grammar', async () => {
    const editor = await makeEditor();
    editor.chain().setTextSelection({ from: 9, to: 12 }).setRunLanguage('de-DE').run();
    await settle(editor, () => !grammarErrorAt(editor.state, RUN_A));

    expect(linted).toContain('The dog run fast.');
    expect(grammarErrorAt(editor.state, RUN_A)).toBeNull();
    expect(grammarErrorAt(editor.state, RUN_B)?.message).toBe('Verb agreement');
    editor.destroy();
  });

  it('reads a sentence without its struck text, offsets kept', async () => {
    const editor = await makeEditor();
    const { deletion } = editor.schema.marks;
    editor.view.dispatch(editor.state.tr.addMark(9, 12, deletion.create({ author: 'a', date: '', id: 'r' })));
    await settle(editor, () => !grammarErrorAt(editor.state, RUN_A));

    expect(linted).toContain('The dog \uFFFC\uFFFC\uFFFC fast.');
    expect(grammarErrorAt(editor.state, RUN_B)?.message).toBe('Verb agreement');
    editor.destroy();
  });

  it('carries a finding\'s fixes on the decoration', async () => {
    const editor = await makeEditor();
    const found = grammarErrorAt(editor.state, RUN_A);
    expect(found).toMatchObject({ from: 9, to: 17, text: 'run fast' });
    expect(found?.fixes).toEqual([{ kind: 'replace', text: 'runs fast' }]);
    editor.destroy();
  });

  it('sends the server\'s blocks in one batch, findings mapped back per block', async () => {
    stub.server = true;
    const editor = await makeEditor();
    editor.commands.setContent({ type: 'doc', content: [para('Der Hund run fast.'), para('The dog run fast.'), para('Die Katze run fast.')] });
    editor.chain().setTextSelection(3).setBlockLanguage('de-DE').setTextSelection(42).setBlockLanguage('de-DE').run();
    await settle(editor, () => !!grammarErrorAt(editor.state, 52));

    expect(stub.batches.flat()).toContain('Die Katze run fast.');
    expect(stub.batches.some((b) => b.length === 2)).toBe(true);
    expect(grammarErrorAt(editor.state, 12)).toMatchObject({ from: 10, to: 18, text: 'run fast' });
    expect(grammarErrorAt(editor.state, 52)).toMatchObject({ from: 50, to: 58, text: 'run fast' });
    expect(grammarErrorAt(editor.state, 30)?.message).toBe('Verb agreement');
    editor.destroy();
  });

  it('drops a server\'s answer when the document changed while it was out', async () => {
    stub.server = true;
    let release = () => {};
    const editor = await makeEditor();
    stub.hold = new Promise((resolve) => (release = resolve));
    editor.chain().setTextSelection(RUN_A).setBlockLanguage('de-DE').run();
    await settle(editor, () => stub.batches.length > 0);
    // Typed while the request is out: its answer is for a document that is gone.
    editor.view.dispatch(editor.state.tr.insertText('!', 1));
    stub.hold = null;
    release();
    await settle(editor, () => stub.batches.length > 1 && !!grammarErrorAt(editor.state, RUN_A + 1));

    expect(grammarErrorAt(editor.state, RUN_A + 1)).toMatchObject({ from: 10, to: 18, text: 'run fast' });
    expect(stub.batches.at(-1)).toEqual(['!The dog run fast.']);
    editor.destroy();
  });
});
