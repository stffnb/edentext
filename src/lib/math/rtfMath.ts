// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A formula in RTF: OMML spelled as control words (`\mmath`, RTF 1.9), one group per element
// (`<m:f>` is `{\mf …}`), an `m:val` as the group's text, a run's text right in its `{\mr …}`.
// Both directions go through the OMML face (omml.ts), so the AST stays the one model.

import { astToOmml, OMML_NS, parseOmml } from './omml';
import { astToLatex, type MathNode } from './latex';

const unescapeXml = (s: string) => s.replace(/&(lt|gt|quot|amp);/g, (_m, e: string) => ({ lt: '<', gt: '>', quot: '"', amp: '&' })[e]!);

/** The formula as an `\mmath` group; `text` writes RTF text (escaped, non-ASCII as `\u`),
 *  `pict` an `\mmathPict` group for a reader without math, inside it after the math;
 *  `color` gives a colour's (RRGGBB) index in the document's colour table. */
export function rtfMath(ast: MathNode, display: boolean, text: (s: string) => string, pict = '', color?: (hex: string) => number): string {
  let out = '';
  // A run's colour (w:rPr) is its `\cf`, the document's colour table's entry.
  const omml = astToOmml(ast).replace(/<w:rPr><w:color w:val="([0-9A-Fa-f]{6})"\/><\/w:rPr>/g,
    (_m, hex: string) => (color ? `<m:cf m:val="${color(hex.toLowerCase())}"/>` : ''));
  for (const m of omml.replace(/<\/?w:[^>]*>/g, '').matchAll(/<(\/?)m:(\w+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const [, close, name, attrs, empty, chars] = m;
    if (chars !== undefined) { out += text(unescapeXml(chars)); continue; }
    // A run's text sits in the run itself; the control properties carry nothing here.
    if (name === 't' || name === 'ctrlPr') continue;
    if (name === 'cf') { out += `\\cf${/m:val="(\d+)"/.exec(attrs)?.[1] ?? 0} `; continue; }
    if (close) { out += '}'; continue; }
    const val = /m:val="([^"]*)"/.exec(attrs)?.[1];
    out += `{\\m${name}${val !== undefined ? ` ${text(unescapeXml(val))}` : empty ? '' : ' '}${empty ? '}' : ''}`;
  }
  const math = `{\\*\\moMath ${out}}`;
  return `{\\mmath ${display ? `{\\*\\moMathPara ${math}}` : math}${pict}}`;
}

// Elements whose group text is a value (`m:val`), not a run's text.
const isRun = (name: string) => name === 'r';

/**
 * An `\mmath` group's inside (as RTF source) back to the formula, or null where it holds none.
 * `decode` turns a stretch of RTF text (escapes, `\u`, `\'hh`) into characters, `colors`
 * is the colour table (`#RRGGBB` by `\cf` index).
 */
export function mathFromRtf(src: string, decode: (rtf: string) => string, colors: (string | null | undefined)[] = []): { latex: string; display: boolean } | null {
  const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const stack: { name: string; text: string; kids: boolean }[] = [];
  let xml = '';
  let i = 0;
  let pendingText = '';
  const flushText = () => {
    const top = stack[stack.length - 1];
    if (pendingText && top) top.text += pendingText;
    pendingText = '';
  };
  // Opening tags are written when the element's first child or its end shows what it is.
  const openTag = (e: { name: string; text: string; kids: boolean }) => `<m:${e.name}>`;
  const written = new WeakSet<object>();
  const ensureOpen = () => {
    for (const e of stack) if (!written.has(e)) { written.add(e); xml += openTag(e); }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '{') {
      const m = /^\{(\\\*)?\s*\\m([A-Za-z]+) ?/.exec(src.slice(i, i + 40));
      if (!m) { i++; stack.push({ name: '', text: '', kids: false }); continue; }
      // The picture for a reader without math is no part of the formula.
      if (m[2] === 'mathPict') {
        let depth = 0;
        for (; i < src.length; i++) {
          if (src[i] === '\\') i++;
          else if (src[i] === '{') depth++;
          else if (src[i] === '}' && --depth === 0) break;
        }
        i++;
        continue;
      }
      flushText();
      if (stack.length) { const top = stack[stack.length - 1]; top.kids = true; }
      ensureOpen();
      stack.push({ name: m[2], text: '', kids: false });
      i += m[0].length;
      continue;
    }
    if (c === '}') {
      flushText();
      const e = stack.pop();
      i++;
      if (!e || !e.name) continue;
      const text = decode(e.text);
      const cf = isRun(e.name) ? colors[+(/\\cf(\d+)/.exec(e.text)?.[1] ?? 0)] : null;
      const rpr = cf ? `<w:rPr><w:color w:val="${cf.replace('#', '')}"/></w:rPr>` : '';
      if (written.has(e)) {
        if (isRun(e.name) && text) xml += `${rpr}<m:t xml:space="preserve">${xmlEsc(text)}</m:t>`;
        xml += `</m:${e.name}>`;
      } else if (isRun(e.name)) xml += `<m:r>${rpr}<m:t xml:space="preserve">${xmlEsc(text)}</m:t></m:r>`;
      else xml += text ? `<m:${e.name} m:val="${xmlEsc(text)}"/>` : `<m:${e.name}/>`;
      continue;
    }
    // Text and other control words (character formatting) up to the next group edge.
    const end = src.slice(i).search(/[{}]/);
    pendingText += src.slice(i, end < 0 ? undefined : i + end);
    i = end < 0 ? src.length : i + end;
  }
  if (!/<m:oMath\b/.test(xml)) return null;
  try {
    const doc = new DOMParser().parseFromString(`<m:root xmlns:m="${OMML_NS}" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${xml}</m:root>`, 'application/xml');
    const el = doc.getElementsByTagNameNS(OMML_NS, 'oMath')[0];
    if (!el || doc.getElementsByTagName('parsererror').length) return null;
    const { ast } = parseOmml(el);
    return { latex: astToLatex(ast), display: /<m:oMathPara\b/.test(xml) };
  } catch {
    return null;
  }
}
