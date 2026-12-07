// A PDF's pages as the smoke test checks them: each page's size in points and the text
// it shows (a space between text objects; Chromium sets a margin box glyph by glyph). Enough
// of the format for jsPDF's and Chromium's output: plain objects, Flate streams, literal
// strings, and hex glyph strings mapped back through a ToUnicode CMap.
import { inflateSync, constants } from 'node:zlib';

export function pdfPages(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  const objs = new Map();
  const re = /(\d+) 0 obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const endAt = s.indexOf('endobj', start);
    const streamAt = s.indexOf('stream', start);
    if (streamAt >= 0 && streamAt < endAt) {
      let p = streamAt + 6;
      if (s[p] === '\r') p++;
      if (s[p] === '\n') p++;
      const end = s.indexOf('endstream', p);
      objs.set(+m[1], { dict: s.slice(start, streamAt), raw: Buffer.from(s.slice(p, end), 'latin1') });
      re.lastIndex = end;
    } else objs.set(+m[1], { dict: s.slice(start, endAt) });
  }
  const data = (o) => {
    if (!o?.raw) return '';
    if (!/FlateDecode/.test(o.dict)) return o.raw.toString('latin1');
    return inflateSync(o.raw, { finishFlush: constants.Z_SYNC_FLUSH }).toString('latin1');
  };
  const ref = (dict, key) => dict.match(new RegExp(`/${key}\\s+(\\d+) 0 R`))?.[1];
  // A key a page leaves to its parent, as MediaBox and Resources may be.
  const inherited = (o, key) => {
    for (let at = o; at; at = objs.get(+ref(at.dict, 'Parent'))) if (new RegExp(`/${key}\\b`).test(at.dict)) return at;
    return null;
  };
  const cmaps = new Map();
  const cmapOf = (fontId) => {
    if (cmaps.has(fontId)) return cmaps.get(fontId);
    const map = new Map();
    const tu = ref(objs.get(+fontId)?.dict ?? '', 'ToUnicode');
    const text = tu ? data(objs.get(+tu)) : '';
    const hex = (h) => String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map((c) => parseInt(c, 16)));
    for (const [, block] of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, src, dst] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map.set(src.toUpperCase(), hex(dst));
    }
    for (const [, block] of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const [, a, b, dst] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const from = parseInt(a, 16), base = parseInt(dst, 16);
        for (let c = from; c <= parseInt(b, 16); c++) {
          map.set(c.toString(16).toUpperCase().padStart(a.length, '0'), String.fromCodePoint(base + c - from));
        }
      }
    }
    map.width = text.match(/begincodespacerange\s*<([0-9A-Fa-f]+)>/)?.[1].length ?? 4;
    cmaps.set(fontId, map);
    return map;
  };
  const literal = (t) => t.slice(1, -1).replace(/\\([0-7]{1,3}|.)/g, (_, e) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : ({ n: '\n', r: '\r', t: '\t' })[e] ?? e);

  const pages = [];
  const walk = (id) => {
    const o = objs.get(+id);
    if (!o) return;
    if (/\/Type\s*\/Pages\b/.test(o.dict)) {
      for (const [, kid] of (o.dict.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/(\d+) 0 R/g)) walk(kid);
      return;
    }
    const box = inherited(o, 'MediaBox').dict.match(/\/MediaBox\s*\[([^\]]*)\]/)[1].trim().split(/\s+/).map(Number);
    const resHolder = inherited(o, 'Resources');
    const resId = resHolder && ref(resHolder.dict, 'Resources');
    const res = resId ? objs.get(+resId).dict : resHolder?.dict ?? '';
    const fontDict = ref(res, 'Font') ? objs.get(+ref(res, 'Font')).dict : res.match(/\/Font\s*<<([^>]*)>>/)?.[1] ?? '';
    const fonts = new Map([...fontDict.matchAll(/\/([^\s/]+)\s+(\d+) 0 R/g)].map(([, name, fid]) => [name, fid]));
    const contents = o.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/)?.[1] ?? '';
    const stream = [...contents.matchAll(/(\d+) 0 R/g)].map(([, cid]) => data(objs.get(+cid))).join('\n');
    let font = null;
    let text = '';
    for (const [tok, name] of stream.matchAll(/\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf|\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>|\bT\*|\bET\b/g)) {
      if (name) font = fonts.get(name);
      else if (tok[0] === '(') text += literal(tok);
      else if (tok[0] === '<') {
        const map = font ? cmapOf(font) : new Map();
        const h = tok.slice(1, -1).replace(/\s/g, '').toUpperCase();
        const w = map.width ?? 4;
        for (let i = 0; i < h.length; i += w) text += map.get(h.slice(i, i + w)) ?? '';
      } else text += ' ';
    }
    pages.push({ w: box[2] - box[0], h: box[3] - box[1], text: text.replace(/\s+/g, ' ') });
  };
  const catalog = [...objs.values()].find((o) => /\/Type\s*\/Catalog\b/.test(o.dict));
  walk(ref(catalog.dict, 'Pages'));
  return pages;
}
