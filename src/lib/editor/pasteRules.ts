// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { PasteRule } from '@tiptap/core';

/** Paste rules that leave struck text alone: a paste recorded over a selection strikes it,
 *  and TipTap reads all that a paste changed, the struck text with it. */
export function besideStruck(rules: PasteRule[] = []): PasteRule[] {
  return rules.map((rule) => new PasteRule({
    find: rule.find,
    handler: (props) => {
      const { state: { doc, schema }, range } = props;
      return doc.rangeHasMark(range.from, range.to, schema.marks.deletion) ? undefined : rule.handler(props);
    },
  }));
}
