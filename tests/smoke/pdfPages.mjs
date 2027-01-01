// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A PDF's pages as the smoke test checks them: each page's size in points and the text
// it shows, its drawing operators (`paints`), and where its links lead (`jumps`: name and page) (a space between text objects; Chromium sets a margin box glyph by glyph). Enough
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
    const hex = (h) => String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((c) => parseInt(c, 16)));
    for (const [, block] of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, src, dst] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map.set(src.toUpperCase(), hex(dst));
    }
    for (const [, block] of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const [, a, b, dst] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        // The last unit counts up; a letter past U+FFFF, as a formula's are, has two.
        const from = parseInt(a, 16), lead = dst.slice(0, -4), base = parseInt(dst.slice(-4), 16);
        for (let c = from; c <= parseInt(b, 16); c++) {
          map.set(c.toString(16).toUpperCase().padStart(a.length, '0'), hex(lead + (base + c - from).toString(16).padStart(4, '0')));
        }
      }
    }
    map.width = text.match(/begincodespacerange\s*<([0-9A-Fa-f]+)>/)?.[1].length ?? 4;
    cmaps.set(fontId, map);
    return map;
  };
  const literal = (t) => t.slice(1, -1).replace(/\\([0-7]{1,3}|.)/g, (_, e) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : ({ n: '\n', r: '\r', t: '\t' })[e] ?? e);

  const pages = [], order = [];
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
    // Where each string is drawn, in points from the page's top left (`runs`): q, Q, cm, Tm and Td.
    const runs = [], stack = [];
    let ctm = [1, 0, 0, 1, 0, 0], tm = ctm;
    const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l];
    const put = (t) => { const [, , , , x, y] = times(tm, ctm); runs.push({ text: t, x: x - box[0], y: box[3] - y }); return t; };
    for (const [tok, name] of stream.matchAll(/\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf|\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>|\bT\*|\bET\b|\bBT\b|(?<![\w/.])[qQ](?![\w.])|(?:-?[\d.]+\s+){6}(?:cm|Tm)\b|(?:-?[\d.]+\s+){2}Td\b/g)) {
      const nums = /(cm|Tm|Td)$/.test(tok) && tok[0] !== '(' && tok.split(/\s+/).slice(0, -1).map(Number);
      if (nums) {
        if (tok.endsWith('cm')) ctm = times(nums, ctm);
        else tm = tok.endsWith('Tm') ? nums : times([1, 0, 0, 1, ...nums], tm);
      } else if (tok === 'q') stack.push(ctm);
      else if (tok === 'Q') ctm = stack.pop() ?? ctm;
      else if (tok === 'BT') tm = [1, 0, 0, 1, 0, 0];
      else if (name) font = fonts.get(name);
      else if (tok[0] === '(') text += put(literal(tok));
      else if (tok[0] === '<') {
        const map = font ? cmapOf(font) : new Map();
        const h = tok.slice(1, -1).replace(/\s/g, '').toUpperCase();
        const w = map.width ?? 4;
        let t = '';
        for (let i = 0; i < h.length; i += w) t += map.get(h.slice(i, i + w)) ?? '';
        text += put(t);
      } else text += ' ';
    }
    pages.push({ w: box[2] - box[0], h: box[3] - box[1], text: text.replace(/\s+/g, ' '), runs, paints: stream, own: o });
    order.push(+id);
  };
  const catalog = [...objs.values()].find((o) => /\/Type\s*\/Catalog\b/.test(o.dict));
  walk(ref(catalog.dict, 'Pages'));
  const dests = new Map([...objs.values()].flatMap((o) => [...o.dict.matchAll(/\/([^\s/[\]<>]+)\s*\[\s*(\d+) 0 R\s*\/XYZ/g)].map(([, name, at]) => [name, order.indexOf(+at) + 1])));
  for (const page of pages) {
    const { dict } = page.own, annots = objs.get(+ref(dict, 'Annots'))?.dict ?? dict.match(/\/Annots\s*\[[^\]]*\]/)?.[0] ?? '';
    page.jumps = [...annots.matchAll(/(\d+) 0 R/g)].map(([, a]) => objs.get(+a)?.dict.match(/\/Dest\s*\/([^\s/>]+)/)?.[1]).filter(Boolean).map((name) => [name, dests.get(name)]);
    delete page.own;
  }
  return pages;
}

// A PDF's navigation, read through its newest objects (incremental updates included):
// bookmarks with nesting depth and 0-based target page, link annotations per page, the
// info strings and the catalog's language. `xrefOk`: every xref section points at its objects.
export function pdfNavigation(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  const objs = new Map();
  for (const m of s.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) objs.set(+m[1], m[2].replace(/stream[\s\S]*endstream/, ''));
  const ref = (d, k) => +(new RegExp(`/${k}\\s+(\\d+) 0 R`).exec(d ?? '')?.[1] ?? NaN);
  const str = (v) => {
    if (!v) return undefined;
    if (v[0] === '(') return v.slice(1, -1).replace(/\\(.)/g, '$1');
    const hex = v.slice(1, -1).replace(/\s/g, '');
    if (!/^FEFF/i.test(hex)) return Buffer.from(hex, 'hex').toString('latin1');
    return String.fromCharCode(...(hex.slice(4).match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)));
  };
  const val = (d, k) => str(new RegExp(`/${k}\\s*(<[0-9A-Fa-f\\s]*>|\\((?:\\\\.|[^\\\\)])*\\))`).exec(d ?? '')?.[1]);
  let xrefOk = true;
  let trailer = '';
  for (let at = +(/startxref\s+(\d+)\s*%%EOF\s*$/.exec(s)?.[1] ?? NaN), hops = 0; !Number.isNaN(at) && hops < 64; hops++) {
    if (s.slice(at, at + 4) !== 'xref') { xrefOk = false; break; }
    const end = s.indexOf('trailer', at);
    let id = 0;
    for (const line of s.slice(at + 4, end).split(/\r?\n/)) {
      const head = /^(\d+) (\d+)\s*$/.exec(line.trim());
      const used = /^(\d{10}) \d{5} n/.exec(line);
      if (head) id = +head[1];
      else if (used) { if (!s.startsWith(`${id} 0 obj`, +used[1])) xrefOk = false; id++; } else if (/^\d{10} \d{5} f/.test(line)) id++;
    }
    const own = s.slice(end, s.indexOf('startxref', end));
    trailer ||= own;
    at = +(/\/Prev (\d+)/.exec(own)?.[1] ?? NaN);
  }
  const root = objs.get(ref(trailer, 'Root'));
  const pages = [];
  const walk = (id) => {
    const d = objs.get(id) ?? '';
    if (/\/Type\s*\/Pages\b/.test(d)) for (const [, k] of (/\/Kids\s*\[([^\]]*)\]/.exec(d)?.[1] ?? '').matchAll(/(\d+) 0 R/g)) walk(+k);
    else pages.push(id);
  };
  walk(ref(root, 'Pages'));
  const destPage = (d) => { const m = /\/Dest\s*\[\s*(\d+) 0 R/.exec(d ?? ''); return m ? pages.indexOf(+m[1]) : null; };
  const outline = [];
  const items = (first, depth) => {
    for (let id = first, n = 0; !Number.isNaN(id) && n < 10_000; id = ref(objs.get(id), 'Next'), n++) {
      outline.push({ title: val(objs.get(id), 'Title'), depth, page: destPage(objs.get(id)) });
      items(ref(objs.get(id), 'First'), depth + 1);
    }
  };
  items(ref(objs.get(ref(root, 'Outlines')), 'First'), 1);
  const links = pages.flatMap((pid, page) => [...(/\/Annots\s*\[([^\]]*)\]/.exec(objs.get(pid))?.[1] ?? '').matchAll(/(\d+) 0 R/g)]
    .map(([, id]) => ({ page, url: val(objs.get(+id), 'URI'), dest: destPage(objs.get(+id)) })));
  const info = objs.get(ref(trailer, 'Info'));
  return {
    xrefOk, pages: pages.length, outline, links, lang: val(root, 'Lang'),
    info: Object.fromEntries(['Title', 'Author', 'Subject', 'Keywords'].map((k) => [k.toLowerCase(), val(info, k)])),
  };
}
