// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Clipboard HTML from Microsoft Word: its lists are paragraphs with a typed marker, its
// pictures point at files on the copying machine. Both are put back into the shape a
// browser's own HTML has, before the schema reads it (`localPastedHtml`).
import { defaultOrderedType, type OrderedListType } from '../utils/orderedListTypes';

const MSO_LIST = /mso-list:\s*(l\d+)\s+level(\d+)/i;
const MSO_IGNORE = /mso-list:\s*ignore/i;

type LevelDef = { bullet: boolean; type: OrderedListType; start: number };

const FORMATS: Record<string, OrderedListType> = {
  'alpha-lower': 'lower-alpha', 'alpha-upper': 'upper-alpha', 'roman-lower': 'lower-roman', 'roman-upper': 'upper-roman',
};

// `@list l0:level1 { mso-level-number-format: bullet; … }` from the style block; a level
// without a format counts in decimal, as Word writes nothing for that one.
function listDefs(doc: Document): Map<string, LevelDef> {
  const css = Array.from(doc.querySelectorAll('style'), (s) => s.textContent ?? '').join('\n');
  const defs = new Map<string, LevelDef>();
  for (const [, id, level, body] of css.matchAll(/@list\s+(l\d+):level(\d+)\s*\{([^}]*)\}/gi)) {
    const format = /mso-level-number-format:\s*([\w-]+)/i.exec(body)?.[1].toLowerCase() ?? 'decimal';
    const text = /mso-level-text:\s*([^;]*)/i.exec(body)?.[1] ?? '';
    const paren = /%\d\\?\)/.test(text) && !/\\?\(\s*%/.test(text);
    const base = FORMATS[format] ?? 'decimal';
    defs.set(`${id.toLowerCase()}:${level}`, {
      bullet: format === 'bullet' || format === 'image',
      type: paren ? (`${base}-paren` as OrderedListType) : base,
      start: +(/mso-level-start-at:\s*(\d+)/i.exec(body)?.[1] ?? 1),
    });
  }
  return defs;
}

// Without the style block, the marker itself says what the level counts in.
function guessed(marker: string): LevelDef {
  const m = /^\s*(?:(\d+)|([ivxlc]+)|([IVXLC]+)|([a-z])|([A-Z]))[.)]/.exec(marker);
  if (!m) return { bullet: true, type: 'decimal', start: 1 };
  const type: OrderedListType = m[1] ? 'decimal' : m[2] ? 'lower-roman' : m[3] ? 'upper-roman' : m[4] ? 'lower-alpha' : 'upper-alpha';
  return { bullet: false, type: /\)\s*$/.test(marker.trim()) ? (`${type}-paren` as OrderedListType) : type, start: 1 };
}

// Takes the typed marker out of a list paragraph: the `mso-list:Ignore` span and what
// `<!--[if !supportLists]-->` … `<!--[endif]-->` encloses. Returns its text.
function takeMarker(p: HTMLElement): string {
  let text = '';
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_COMMENT);
  const opens: Comment[] = [];
  while (walker.nextNode()) if (/^\[if !supportLists\]$/i.test((walker.currentNode as Comment).data.trim())) opens.push(walker.currentNode as Comment);
  for (const open of opens) {
    let n = open.nextSibling;
    while (n && !(n.nodeType === Node.COMMENT_NODE && /^\[endif\]$/i.test((n as Comment).data.trim()))) {
      const next = n.nextSibling;
      text += n.textContent ?? '';
      n.remove();
      n = next;
    }
    n?.remove();
    open.remove();
  }
  for (const el of Array.from(p.querySelectorAll<HTMLElement>('[style]'))) {
    if (!p.contains(el) || !MSO_IGNORE.test(el.getAttribute('style') ?? '')) continue;
    text += el.textContent ?? '';
    el.remove();
  }
  return text.replace(/ /g, ' ');
}

/**
 * Word's list paragraphs (`mso-list:l0 level1 lfo1`) as nested `ul`/`ol` lists: the kind,
 * numbering and start per level from the `@list` definitions, a list id met again after
 * other blocks counting on where it stopped. True where the HTML held any.
 */
export function wordLists(doc: Document): boolean {
  const items = Array.from(doc.body.querySelectorAll<HTMLElement>('p')).filter((p) => MSO_LIST.test(p.getAttribute('style') ?? ''));
  if (!items.length) return false;
  const defs = listDefs(doc);
  const joined = items.map((p, i) => i > 0 && p.previousElementSibling === items[i - 1]);
  const counts = new Map<string, number[]>();
  let stack: { level: number; id: string; list: HTMLElement }[] = [];
  items.forEach((p, i) => {
    const [, rawId, rawLevel] = MSO_LIST.exec(p.getAttribute('style')!)!;
    const id = rawId.toLowerCase();
    const level = Math.max(1, +rawLevel);
    const def = defs.get(`${id}:${level}`) ?? guessed(takeMarker(p.cloneNode(true) as HTMLElement));
    takeMarker(p);
    if (!joined[i]) stack = [];
    while (stack.length && (stack.at(-1)!.level > level || (stack.at(-1)!.level === level && stack.at(-1)!.id !== id))) stack.pop();
    const count = counts.get(id) ?? [];
    counts.set(id, count);
    const seen = count[level] ?? 0;
    count[level] = seen + 1;
    count.length = level + 1;
    let top = stack.at(-1);
    // A level the item skips opens with an item without a label, as both formats draw it.
    for (let l = top && top.level < level ? top.level + 1 : top ? level + 1 : 1; l <= level; l++) {
      const d = l === level ? def : defs.get(`${id}:${l}`) ?? { ...def, type: defaultOrderedType(stack.length) };
      const list = doc.createElement(d.bullet ? 'ul' : 'ol');
      if (!d.bullet) {
        if (d.type !== defaultOrderedType(stack.length)) list.setAttribute('data-list-style', d.type);
        if (l === level && d.start + seen !== 1) list.setAttribute('start', String(d.start + seen));
      }
      const holder = top?.list.lastElementChild;
      if (holder) holder.append(list);
      else p.before(list);
      if (l < level) list.append(doc.createElement('li'));
      top = { level: l, id, list };
      stack.push(top);
    }
    const li = doc.createElement('li');
    const para = doc.createElement('p');
    if (p.style.textAlign) para.style.textAlign = p.style.textAlign;
    para.append(...Array.from(p.childNodes));
    li.append(para);
    top!.list.append(li);
    p.remove();
  });
  return true;
}

let clipboard: DataTransfer | null = null;
// The clipboard of the paste under way: ProseMirror hands its transform the HTML alone.
if (typeof window !== 'undefined') {
  window.addEventListener('paste', (e) => {
    const dt = e.clipboardData;
    clipboard = dt;
    setTimeout(() => { if (clipboard === dt) clipboard = null; });
  }, true);
}

function hexToBase64(hex: string): string {
  let bin = '';
  for (let i = 0; i + 1 < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return btoa(bin);
}

// The extent of the group opening at `start` (a `{`), escaped braces skipped.
export function groupEnd(rtf: string, start: number): number {
  let depth = 0;
  for (let i = start; i < rtf.length; i++) {
    const c = rtf[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return rtf.length;
}

/**
 * The pictures of an RTF clipboard flavour as data URLs, in document order: each `\pict`
 * group's PNG or JPEG bytes (`\pngblip`, `\jpegblip`), null for another format. The
 * metafile copies Word writes beside them (`\nonshppict`) are skipped.
 */
export function rtfPictures(rtf: string): (string | null)[] {
  const out: (string | null)[] = [];
  const re = /\{\s*(?:\\\*\s*)?\\(nonshppict|pict)(?![a-z])/g;
  for (let m = re.exec(rtf); m; m = re.exec(rtf)) {
    const end = groupEnd(rtf, m.index);
    re.lastIndex = end;
    if (m[1] === 'nonshppict') continue;
    let body = rtf.slice(m.index + m[0].length, end - 1);
    const kind = /\\pngblip(?![a-z])/.test(body) ? 'image/png' : /\\jpegblip(?![a-z])/.test(body) ? 'image/jpeg' : null;
    // Nested groups (picture properties, the blip's id) hold no picture bytes.
    for (let at = body.indexOf('{'); at >= 0; at = body.indexOf('{')) body = body.slice(0, at) + body.slice(groupEnd(body, at));
    const hex = body.replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[^0-9a-f]/gi, '');
    out.push(kind && hex.length > 16 ? `data:${kind};base64,${hexToBase64(hex)}` : null);
  }
  return out;
}

/**
 * Word's pictures, which its HTML names as files on the copying machine, from the
 * clipboard's RTF, matched in order. Only where the counts agree: a picture set on
 * the wrong `img` is worse than its alt text.
 */
export function wordPictures(imgs: HTMLImageElement[], rtf?: string): boolean {
  const files = imgs.filter((img) => /^file:/i.test(img.getAttribute('src')?.trim() ?? ''));
  rtf ??= files.length ? clipboard?.getData('text/rtf') ?? '' : '';
  if (!rtf) return false;
  const pictures = rtfPictures(rtf);
  if (pictures.length !== files.length) return false;
  files.forEach((img, i) => { if (pictures[i]) img.setAttribute('src', pictures[i]!); });
  return pictures.some(Boolean);
}
