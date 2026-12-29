// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Schema } from '@tiptap/pm/model';
import { getSchema, type JSONContent } from '@tiptap/core';
import { zoneExtensions } from '../editor/extensions';
import { HF_ZONE_KEYS, type HfSet } from '../storage/headerFooter';
import { withoutPictureSquares } from '../editor/paste';
import { repairContent } from './repairNode';

export { repairContent };

let zoneSchema: Schema | undefined;
export const schemaOfZones = (): Schema => (zoneSchema ??= getSchema(zoneExtensions()));

// A section's zones, each refitted to the zone schema, without the grey squares of a paste
// nobody present will fill; errors collects what was rejected.
export function repairZones<T extends Partial<HfSet>>(set: T, errors: string[] = []): T {
  const zoneSchema = schemaOfZones();
  const out = { ...set };
  for (const k of HF_ZONE_KEYS) {
    const doc = set[k];
    if (!doc) continue;
    const r = repairContent(withoutPictureSquares(doc as JSONContent, zoneSchema, true), zoneSchema);
    if (r.error) errors.push(r.error);
    out[k] = r.content as T[typeof k];
  }
  return out;
}
