// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Plain text, Markdown and HTML files opened as a new, unsaved document. Markdown becomes
// HTML here, and HTML goes through the paste path's clean-up (`localPastedHtml`) into the
// schema, so a file reads as the same content copied from a browser would.

import { DOMParser as PMDOMParser, Fragment, Slice, type Schema } from '@tiptap/pm/model';
import { localPastedHtml, plainPastedSpaces, unwrapPastedBoxes } from '../editor/paste';
import { dropChapterNumbers, dropLettersBack } from '../export/textExport';
import type { OutlineNumbering } from '../styles/outlineNumbering';

export type TextFormat = 'text' | 'markdown' | 'html';

/** The text a file holds: a byte order mark decides, else UTF-8, else the charset a page
 *  declares, else Windows-1252 (what an editor on Windows saved as "ANSI"). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { /* not UTF-8 */ }
  const declared = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('windows-1252').decode(bytes.subarray(0, 2048)))?.[1];
  if (declared) {
    try { return new TextDecoder(declared).decode(bytes); } catch { /* unknown label */ }
  }
  return new TextDecoder('windows-1252').decode(bytes);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MONO = `font-family: 'Liberation Mono', 'Courier New', monospace`;
const QUOTE_INDENT_CM = 1.25;

// Inline Markdown: code spans and backslash escapes are set aside first, so nothing in
// them is read as emphasis or a link.
// GitHub's footnotes: `[^label]` in the text, `[^label]: …` defining it; numbered by
// first reference. Set for one file's conversion by `markdownToHtml`.
let footnotes: { defs: Map<string, string[]>; order: string[] } = { defs: new Map(), order: [] };
const noteAttrs = (label: string) => `data-note-id="${esc(label)}" data-note-kind="footnote"`;

function inline(src: string): string {
  const held: string[] = [];
  const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`;
  let s = src.replace(/\[\^([^\]\s]+)\](?!:)/g, (whole, label: string) => {
    if (!footnotes.defs.has(label)) return whole;
    if (!footnotes.order.includes(label)) footnotes.order.push(label);
    const n = footnotes.order.indexOf(label) + 1;
    return hold(`<sup data-note-ref="${esc(label)}" data-note-kind="footnote" data-text="${n}">${n}</sup>`);
  });
  s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _t, code: string) =>
    hold(`<span style="${MONO}">${esc(code.replace(/^ (.*) $/, '$1'))}</span>`));
  s = s.replace(/\\([!-/:-@[-`{-~])/g, (_, ch: string) => hold(esc(ch)));
  s = s.replace(/<(https?:\/\/[^\s>]+|mailto:[^\s>]+)>/g, (_, url: string) => hold(`<a href="${esc(url)}">${esc(url)}</a>`));
  // The inline HTML the Markdown export writes for what Markdown has no mark for.
  s = s.replace(/<br\s*\/?>|<\/?(?:u|sub|sup)>/gi, (tag) => hold(tag.toLowerCase()));
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(\s*(\S+?)(?:\s+&quot;[^&]*&quot;)?\s*\)/g, (_, alt: string, url: string) => hold(`<img src="${url}" alt="${alt}">`));
  s = s.replace(/\[([^\]]+)\]\(\s*(\S+?)(?:\s+&quot;([^&]*)&quot;)?\s*\)/g, (_, text: string, url: string, title?: string) =>
    `<a href="${url}"${title ? ` title="${title}"` : ''}>${text}</a>`);
  s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
  s = s.replace(/\*(?=\S)([\s\S]*?\S)\*/g, '<em>$1</em>');
  s = s.replace(/(^|[^\w])_(?=\S)([\s\S]*?\S)_(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  s = s.replace(/(?: {2,}|\\)\n/g, '<br>').replace(/\n/g, ' ');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => held[+i]);
}

const indentOf = (line: string) => line.replace(/\t/g, '    ').match(/^ */)![0].length;
const LIST_ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

function cells(row: string): string[] {
  const parts = row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/);
  return parts.map((c) => c.trim().replace(/\\\|/g, '|'));
}

function blocks(lines: string[], quote: number): string {
  const out: string[] = [];
  const para = (tag: string, html: string) => out.push(`<${tag}${quote ? ` data-indent="${quote * QUOTE_INDENT_CM}"` : ''}>${html}</${tag}>`);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = FENCE.exec(line);
    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trimStart().startsWith(fence[1]); i++) code.push(lines[i]);
      i++;
      out.push(`<pre${quote ? ` data-indent="${quote * QUOTE_INDENT_CM}"` : ''}><span style="${MONO}">${esc(code.join('\n')) || ' '}</span></pre>`);
      continue;
    }
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (heading) { para(`h${heading[1].length}`, inline(heading[2] ?? '')); i++; continue; }
    if (HR.test(line)) { out.push('<p></p>'); i++; continue; }
    if (/^ {0,3}>/.test(line)) {
      const inner: string[] = [];
      for (; i < lines.length && lines[i].trim() && (/^ {0,3}>/.test(lines[i]) || inner.length); i++) inner.push(lines[i].replace(/^ {0,3}> ?/, ''));
      out.push(blocks(inner, quote + 1));
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || /\d/.test(m[2]) !== ordered) break;
        const width = indentOf(m[0]) || m[0].length;
        const body = [lines[i].slice(m[0].length)];
        // Lines indented to the item's text, or a paragraph's lazy continuation, belong to it.
        for (i++; i < lines.length; i++) {
          const next = lines[i];
          if (!next.trim()) {
            const after = lines.slice(i + 1).find((l) => l.trim());
            if (after === undefined || indentOf(after) < width) break;
            body.push('');
          } else if (indentOf(next) >= width) body.push(next.replace(/^\s+/, (ws) => ' '.repeat(Math.max(0, indentOf(ws) - width))));
          else if (!LIST_ITEM.test(next) && body[body.length - 1].trim() && !FENCE.test(next) && !HR.test(next) && !/^ {0,3}[#>]/.test(next)) body.push(next);
          else break;
        }
        const task = /^\[([ xX])\][ \t]+/.exec(body[0]);
        if (task) body[0] = `${task[1] === ' ' ? '☐' : '☒'} ${body[0].slice(task[0].length)}`;
        items.push(`<li>${blocks(body, 0) || '<p></p>'}</li>`);
      }
      const start = ordered ? parseInt(item[2], 10) : 1;
      out.push(ordered ? `<ol${start !== 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : null));
      const row = (src: string, tag: string) => `<tr>${align.map((a, k) =>
        `<${tag}${tag === 'th' ? ' data-plain' : ''}><p${a ? ` style="text-align: ${a}"` : ''}>${inline(cells(src)[k] ?? '')}</p></${tag}>`).join('')}</tr>`;
      const rows = [row(line, 'th')];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) rows.push(row(lines[i], 'td'));
      out.push(`<table>${rows.join('')}</table>`);
      continue;
    }
    if (indentOf(line) >= 4 && !quote) {
      const code: string[] = [];
      for (; i < lines.length && (indentOf(lines[i]) >= 4 || !lines[i].trim()); i++) code.push(lines[i].replace(/^(?: {4}|\t)/, ''));
      while (code.length && !code[code.length - 1].trim()) code.pop();
      out.push(`<pre><span style="${MONO}">${esc(code.join('\n'))}</span></pre>`);
      continue;
    }
    const text: string[] = [line.trim()];
    for (i++; i < lines.length; i++) {
      const next = lines[i];
      const setext = /^ {0,3}(=+|-+)[ \t]*$/.exec(next);
      if (setext) { i++; para(setext[1][0] === '=' ? 'h1' : 'h2', inline(text.join('\n'))); text.length = 0; break; }
      if (!next.trim() || FENCE.test(next) || HR.test(next) || /^ {0,3}[#>]/.test(next) || LIST_ITEM.test(next)) break;
      text.push(next.replace(/^\s+/, '').replace(/(\S)[ \t]+$/, (m, c: string) => (m.length > 2 ? `${c}  ` : c)));
    }
    if (text.length) para('p', inline(text.join('\n')));
  }
  return out.join('');
}

/** Markdown (CommonMark's blocks with GitHub's tables, strikethrough and task lists) as HTML. */
export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  // Footnote definitions leave the text: a paragraph each, its indented lines continuing it.
  footnotes = { defs: new Map(), order: [] };
  const text: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const def = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?(.*)$/.exec(lines[i]);
    if (!def) { text.push(lines[i]); continue; }
    const paras = [[def[2]]];
    for (; i + 1 < lines.length; i++) {
      const next = lines[i + 1];
      if (!next.trim()) {
        if (indentOf(lines.slice(i + 1).find((l) => l.trim()) ?? '') < 4) break;
        if (paras[paras.length - 1].length) paras.push([]);
      } else if (indentOf(next) >= 4 || (paras[paras.length - 1].length && !/^ {0,3}\[\^/.test(next))) paras[paras.length - 1].push(next.trim());
      else break;
    }
    if (!footnotes.defs.has(def[1])) footnotes.defs.set(def[1], paras.filter((p) => p.length).map((p) => p.join('\n')));
  }
  const body = blocks(text, 0);
  const notes = footnotes.order.map((label, k) => footnotes.defs.get(label)!.map((p, j) =>
    `<div ${noteAttrs(label)} data-note-num="${j ? '' : k + 1}">${inline(p)}</div>`).join('')).join('');
  return notes ? `${body}<div data-notes="true">${notes}</div>` : body;
}

// A page's notes: a raised link (`<a href="#n"><sup>1</sup></a>`, `<sup><a>[1]</a></sup>`)
// to an element that links back to it is a note's anchor, that element its text (each block
// in it a paragraph) without the link back; `data-note-kind` (our export's) tells an endnote.
function linkedNotes(body: HTMLElement): void {
  const notes: HTMLElement[] = [];
  const doc = body.ownerDocument;
  for (const a of Array.from(body.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))) {
    const sup = a.closest('sup') ?? (a.firstElementChild?.tagName === 'SUP' && a.childElementCount === 1 ? a.firstElementChild : null);
    const mark = (a.textContent ?? '').trim().replace(/^\[(.*)\]$/, '$1');
    if (!sup || !mark || mark.length > 4 || !a.isConnected) continue;
    let target: HTMLElement | null = null;
    try { target = doc.getElementById(decodeURIComponent(a.getAttribute('href')!.slice(1))); } catch { continue; }
    const from = [a.id, sup.id].filter(Boolean);
    const back = target && from.length ? Array.from(target.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
      .filter((b) => from.includes(b.getAttribute('href')!.slice(1))) : [];
    if (!target || !back.length || target.contains(a) || a.contains(target)) continue;
    const id = `html-${notes.length + 1}`;
    const kind = (a.querySelector('[data-note-kind]') ?? target.querySelector('[data-note-kind]'))?.getAttribute('data-note-kind') === 'endnote' ? 'endnote' : 'footnote';
    const running = /^(\d+|[ivxlcdm]+|[a-z])$/i.test(mark);
    for (const b of back) {
      const up = b.parentElement;
      b.remove();
      if (up?.tagName === 'SUP' && !up.textContent?.trim()) up.remove();
    }
    const blocks = Array.from(target.children).filter((c) => /^(P|DIV|H\d+)$/.test(c.tagName));
    const paras = blocks.length ? blocks : [target];
    paras.forEach((p, i) => {
      const div = doc.createElement('div');
      div.setAttribute('data-note-id', id);
      div.setAttribute('data-note-kind', kind);
      div.setAttribute('data-note-num', i ? '' : mark);
      if (!i && !running) div.setAttribute('data-note-label', mark);
      div.innerHTML = p.innerHTML.replace(/^\s+/, '');
      notes.push(div);
    });
    const ref = doc.createElement('sup');
    ref.setAttribute('data-note-ref', id);
    ref.setAttribute('data-note-kind', kind);
    ref.setAttribute('data-text', mark);
    ref.textContent = mark;
    (a.closest('sup') ?? a).replaceWith(ref);
    // The emptied container goes, and the rule that led it.
    let gone: Element = target;
    while (gone.parentElement && gone.parentElement !== body && gone.parentElement.textContent!.trim() === (gone.textContent ?? '').trim()) gone = gone.parentElement;
    const rule = gone.previousElementSibling;
    gone.remove();
    if (rule?.tagName === 'HR' && !rule.nextElementSibling?.textContent?.trim()) rule.remove();
  }
  if (!notes.length) return;
  const section = doc.createElement('div');
  section.setAttribute('data-notes', 'true');
  section.append(...notes);
  body.appendChild(section);
}

/** The document a text, Markdown or HTML file holds, as the editor's JSON; `outline`: the numbering of
 *  the document it goes into, which draws its own chapter numbers. */
export function textFileContent(bytes: Uint8Array, format: TextFormat, schema: Schema, outline?: OutlineNumbering | null): Record<string, unknown> {
  const text = decodeText(bytes);
  if (format === 'text') {
    // Every line a paragraph, an empty one too, as both word processors open it.
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    return schema.nodes.doc.create(null, lines.map((line) => {
      const clean = line.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
      return schema.nodes.paragraph.create(null, clean ? schema.text(clean) : null);
    })).toJSON();
  }
  const html = localPastedHtml(format === 'markdown' ? markdownToHtml(text) : text);
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  if (format === 'html') { linkedNotes(body); dropChapterNumbers(body, outline); dropLettersBack(body); }
  const parsed = PMDOMParser.fromSchema(schema).parse(body);
  const fitted = plainPastedSpaces(unwrapPastedBoxes(new Slice(parsed.content, 0, 0))).content;
  return schema.nodes.doc.create(null, fitted.childCount ? fitted : Fragment.from(schema.nodes.paragraph.create())).toJSON();
}
