// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a file says of a link beside its address: the tooltip (the mark's `title`), the frame
// its target opens in, whether it is drawn like the text round it (ODF has no word for that) and, in DOCX only, a place in the target.

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Mark = { type: string; attrs?: Record<string, unknown> };
type Details = { title?: string | null; frame?: string | null; location?: string | null; plain?: boolean };

/** Adds the stated details to the link marks of a link's nodes. */
export function addLinkDetails(nodes: { marks?: Mark[] }[], details: Details): void {
  const said = Object.fromEntries(Object.entries(details).filter(([, v]) => v));
  if (!Object.keys(said).length) return;
  for (const node of nodes) node.marks = node.marks?.map((m) => (m.type === 'link' ? { ...m, attrs: { ...m.attrs, ...said } } : m));
}

const attrsOf = (marks: Mark[] | undefined, names: Record<string, string>): string => {
  const link = marks?.find((m) => m.type === 'link')?.attrs ?? {};
  return Object.entries(names).map(([k, name]) => (typeof link[k] === 'string' && link[k] ? ` ${name}="${escapeXml(link[k] as string)}"` : '')).join('');
};
/** The attributes of a w:hyperlink. */
export const docxLinkAttrs = (marks?: Mark[]): string => attrsOf(marks, { frame: 'w:tgtFrame', title: 'w:tooltip', location: 'w:docLocation' });

// The ODT library writes only the address, so a mark on its end carries the rest to the last pass.
const MARK = '\uE047';
export function markOdfLinks<T extends { type?: string; marks?: Mark[]; content?: T[] }>(node: T): T {
  const marks = node.type !== 'text' ? node.marks : node.marks?.map((m) => {
    const { title, frame, plain, ...rest } = m.attrs ?? {};
    return m.type === 'link' && (title || frame || plain) ? { ...m, attrs: { ...rest, href: `${rest.href}${MARK}${title ?? ''}${MARK}${frame ?? ''}${MARK}${plain ? 'true' : ''}` } } : m;
  });
  return { ...node, ...(marks ? { marks } : {}), ...(node.content ? { content: node.content.map(markOdfLinks) } : {}) };
}
/** Turns the marks on the addresses into the attributes of their text:a. */
export const placeOdfLinkDetails = (xml: string): string => (!xml.includes(MARK) ? xml
  : xml.replace(new RegExp(`${MARK}([^"${MARK}]*)${MARK}([^"${MARK}]*)${MARK}([^"]*)"`, 'g'), (_, title: string, frame: string, plain: string) =>
    `"${title && ` office:title="${title}"`}${frame && ` office:target-frame-name="${frame}"`}${plain && ' edentext:plain="true"'}`));
