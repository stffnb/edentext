// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import { Node as PMNode, type Schema } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import type { HfDoc } from '../storage/headerFooter';
import { shareAuthors } from './authorColors';
import { zoneExtensions } from './extensions';
import { closeGroup } from './undo';
import { StateStep } from './extensions/stateHistory';
import { RECORDING, commentedDoc, revisions, settledDoc, type Revision } from './extensions/trackChanges';

// A header's or footer's changes belong to the document's review, though most zones have no
// editor: they are read from the stored docs, and settled on the body's undo stack.
export type ZoneHost = {
  body: () => Editor | null;
  /** The zones the pages show, under the id the body's history names them by; a linked
   *  one is a copy of the previous section's. */
  list: () => { id: string; doc: HfDoc; linked?: boolean }[];
  /** Opens a zone for editing and hands over its editor. */
  open: (id: string, ready: (editor: Editor) => void) => void;
  /** The zone open for editing, under the same id. */
  live: () => string | null;
  /** Closes the open zone and calls back once the body has the keys. */
  close?: (ready: () => void) => void;
};

/** On a body transaction that wrote zones: they go back into the open zone too. */
export const ZONE_SETTLED = 'zoneSettled';

let host: ZoneHost | null = null;
let schema: Schema | null = null;
const nodes = new WeakMap<object, PMNode | null>();

function nodeOf(doc: HfDoc): PMNode | null {
  if (!doc) return null;
  if (nodes.has(doc)) return nodes.get(doc)!;
  schema ??= getSchema(zoneExtensions());
  let node: PMNode | null = null;
  try { node = PMNode.fromJSON(schema, doc); } catch { /* a stored zone this schema cannot read holds no change */ }
  nodes.set(doc, node);
  return node;
}

export function connectZones(next: ZoneHost): () => void {
  host = next;
  shareAuthors(() => ({ body: next.body()?.state.doc ?? null, zones: next.list().flatMap(({ doc }) => nodeOf(doc) ?? []) }));
  return () => {
    if (host !== next) return;
    host = null;
    shareAuthors(null);
  };
}

export const bodyEditor = () => host?.body() ?? null;

/** The zones the pages show, each read in the zone schema; an empty zone as an empty doc. */
export function zoneNodes(): { id: string; doc: HfDoc; node: PMNode; linked?: boolean }[] {
  schema ??= getSchema(zoneExtensions());
  return (host?.list() ?? []).flatMap(({ id, doc, linked }) => {
    const node = doc ? nodeOf(doc) : schema!.topNodeType.createAndFill();
    return node ? [{ id, doc, node, linked }] : [];
  });
}

/** A file's zone, read in the zone schema; null where it cannot be read. */
export function zoneNodeOf(doc: HfDoc): PMNode | null {
  schema ??= getSchema(zoneExtensions());
  return doc ? nodeOf(doc) : schema.topNodeType.createAndFill();
}

/** Every change in the zones, a zone shared by two sections in each. */
export function zoneRevisions(): Revision[] {
  return (host?.list() ?? []).flatMap(({ id, doc }) => {
    const node = nodeOf(doc);
    return node ? revisions(node).map((r) => ({ ...r, zone: id })) : [];
  });
}

/** Settles the changes named, or every one, within a body transaction. */
export function settleZones(tr: Transaction, accept: boolean, id?: string | string[]): void {
  closeGroup(tr);
  for (const zone of host?.list() ?? []) {
    const node = nodeOf(zone.doc);
    if (!node || !revisions(node).some((r) => id == null || [id].flat().includes(r.id))) continue;
    tr.step(new StateStep(zone.id, zone.doc, settledDoc(node, accept, id).toJSON()));
  }
  tr.setMeta(RECORDING, true).setMeta(ZONE_SETTLED, true);
}

/** Writes one change's comment in every zone that holds it, within a body transaction. */
export function commentZones(tr: Transaction, id: string, comment: string): void {
  for (const zone of host?.list() ?? []) {
    const node = nodeOf(zone.doc);
    if (node && revisions(node).some((r) => r.id === id)) tr.step(new StateStep(zone.id, zone.doc, commentedDoc(node, id, comment).toJSON()));
  }
  tr.setMeta(RECORDING, true).setMeta(ZONE_SETTLED, true);
}

/** Clears what the zones' paragraphs and runs name as their language, within a body transaction. */
export function clearZoneLanguages(tr: Transaction): void {
  for (const { id, doc, node, linked } of zoneNodes()) {
    if (linked) continue;
    const none = { lang: null, langAsian: null };
    const ztr = new Transform(node);
    node.descendants((n, pos) => {
      if (n.attrs.lang || n.attrs.langAsian) ztr.setNodeMarkup(pos, undefined, { ...n.attrs, ...none });
      const style = n.marks.find((m) => m.type.name === 'textStyle' && (m.attrs.lang || m.attrs.langAsian));
      if (!style) return;
      const rest = { ...style.attrs, ...none };
      ztr.removeMark(pos, pos + n.nodeSize, style);
      if (Object.values(rest).some((v) => v != null)) ztr.addMark(pos, pos + n.nodeSize, style.type.create(rest));
    });
    if (ztr.docChanged) tr.step(new StateStep(id, doc, ztr.doc.toJSON())).setMeta(ZONE_SETTLED, true);
  }
}

export const liveZone = () => host?.live() ?? null;

export function openZone(id: string, ready: (editor: Editor) => void): void {
  host?.open(id, ready);
}

/** Leaves the open zone, if any, then calls `ready`. */
export function closeZone(ready: () => void): void {
  if (host?.close && host.live()) host.close(ready);
  else ready();
}
