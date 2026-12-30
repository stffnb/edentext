// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A group of frames (`frameGroup`, docs/architecture/frame-groups.md) as JSON: the group
// carries a frame's placement for the union of its members' boxes; each member runs through
// at its offsets (cm) from that box's corner. Shared by the editor, both importers and exports.

export type FrameJson = { type?: string; attrs?: Record<string, unknown>; content?: FrameJson[]; marks?: unknown[]; text?: string };

// What places a frame in the text: a member has the group's instead.
export const FRAME_PLACEMENT = ['wrap', 'wrapOffset', 'wrapOffsetY', 'wrapFromPage', 'wrapFromBody', 'wrapFromCarrier', 'wrapAlign',
  'wrapSide', 'wrapDist', 'anchorPage', 'vAlign'] as const;

// A see-through picture, standing in for a group's box where a format or path has no group.
export const CLEAR_PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// One member at x/y cm from the group's corner, its own placement dropped.
export function memberJson(node: FrameJson, x: number, y: number, inFront: boolean): FrameJson {
  const attrs = { ...node.attrs };
  for (const k of FRAME_PLACEMENT) delete attrs[k];
  return { ...node, attrs: { ...attrs, wrap: 'through', inFront, wrapOffset: r3(x), wrapOffsetY: r3(y) } };
}

// The group node: `place` holds the placement and the box's size (width/height, px).
export function groupJson(place: Record<string, unknown>, members: FrameJson[]): FrameJson {
  const attrs = { ...place };
  delete attrs.rotation;
  delete attrs.src;
  return { type: 'frameGroup', attrs, content: members };
}

const isFree = (a: Record<string, unknown>) => a.wrap === 'through' || (typeof a.anchorPage === 'number' && a.anchorPage > 0);

// The group's members as frames of their own, nothing moving on the page: out of the text
// each takes the group's place plus its offsets; a group the text flows round or that sits
// in the line keeps its box as a clear picture, which the members run over.
export function dissolveGroup(group: FrameJson): FrameJson[] {
  const a = group.attrs ?? {};
  const free = isFree(a);
  const inLine = !free && (!a.wrap || a.wrap === 'inline');
  const page = typeof a.anchorPage === 'number' && a.anchorPage > 0 ? a.anchorPage : null;
  const [gx, gy] = inLine ? [0, 0] : [num(a.wrapOffset), num(a.wrapOffsetY)];
  // A member's rank counts among the members alone: outside each takes the group's, in their order.
  const rank = (m: FrameJson) => num(m.attrs?.zIndex);
  const members = [...(group.content ?? [])].sort((m, n) => rank(m) - rank(n)).map((m): FrameJson => {
    const ma = m.attrs ?? {};
    const attrs: Record<string, unknown> = {
      ...ma, wrap: 'through', wrapOffset: r3(gx + num(ma.wrapOffset)), wrapOffsetY: r3(gy + num(ma.wrapOffsetY)),
      wrapFromPage: a.wrapFromPage === true || (page != null && m.type !== 'image'),
      wrapFromBody: a.wrapFromBody === true, wrapFromCarrier: inLine,
    };
    // A box has no page anchor: it stands on the page its paragraph is on.
    if (page != null && m.type === 'image') attrs.anchorPage = page;
    if (ma.zIndex != null || a.zIndex != null) attrs.zIndex = num(a.zIndex);
    if (!free && ma.inFront == null) attrs.inFront = true;
    return { ...m, attrs, ...(group.marks?.length ? { marks: [...(m.marks ?? []), ...group.marks] } : {}) };
  });
  if (free) return members;
  const carrier: FrameJson = { type: 'image', attrs: { ...a, src: CLEAR_PICTURE }, ...(group.marks?.length ? { marks: group.marks } : {}) };
  // In the line the members count from the next frame in it: the carrier after them.
  return inLine ? [...members, carrier] : [carrier, ...members];
}

// The document with every group dissolved, for a path that writes no groups.
export function withoutGroups<T extends FrameJson>(doc: T): T {
  let found = false;
  const walk = (n: FrameJson): FrameJson => {
    if (!n.content) return n;
    const content: FrameJson[] = [];
    for (const c of n.content) {
      if (c.type === 'frameGroup') { found = true; content.push(...dissolveGroup(c).map(walk)); } else content.push(walk(c));
    }
    return { ...n, content };
  };
  const out = walk(doc);
  return (found ? out : doc) as T;
}

// The upright box round `b` turned by `deg` about its middle, as a turned member counts in its
// group's box.
export function turnedBox(b: { x: number; y: number; w: number; h: number }, deg: number): { x: number; y: number; w: number; h: number } {
  if (!deg) return b;
  const th = (deg * Math.PI) / 180, cos = Math.abs(Math.cos(th)), sin = Math.abs(Math.sin(th));
  const w = b.w * cos + b.h * sin, h = b.w * sin + b.h * cos;
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}

// Members' boxes (cm, in any one space) as a group: its corner and size, each member's
// offsets from that corner.
export function unionOf(boxes: readonly { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number } {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
