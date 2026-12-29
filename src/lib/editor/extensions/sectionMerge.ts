// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import type { Step } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { removedSections, sectionOpeners } from '../../utils/sectionOpener';
import { takeStateSteps } from './stateHistory';

// A section break deleted by this client's own edit: the app merges the page setup
// (`onRemoved`, which hands back its zone changes as steps), and those ride the edit as an
// appended transaction, so one undo step brings back text, setup and zones.
export const SectionMerge = Extension.create<{ onRemoved: (sections: number[]) => Step[] }>({
  name: 'sectionMerge',
  // After the page break plugin, which moves the break of a replaced block onto the new one.
  priority: 50,

  addOptions() {
    return { onRemoved: () => [] };
  },

  addProseMirrorPlugins() {
    const { onRemoved } = this.options;
    return [new Plugin({
      appendTransaction(trs, _old, state) {
        const steps: Step[] = [];
        if (!trs.length || sectionOpeners(state.doc).length >= sectionOpeners(trs[0].before).length) return null;
        for (const tr of trs) {
          if (!tr.docChanged || isUndoRedo(tr) || tr.getMeta(ySyncPluginKey)) continue;
          const gone = removedSections(tr);
          if (gone.length) steps.push(...onRemoved(gone), ...takeStateSteps());
        }
        if (!steps.length) return null;
        const out = state.tr;
        for (const step of steps) out.step(step);
        return out;
      },
    })];
  },
});
