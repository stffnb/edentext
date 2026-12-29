// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t, uiRtl } from '../i18n/i18n.svelte';
import type { TemplateData, TemplateEntry } from './types';
import { BOLD, H, P, PLH, ROW, T, TBL, TC, THC, dateField, type N } from './builders';

// Meeting minutes: under the title a facts table (date, place, time, participants,
// recorder), the numbered agenda, the decisions, a table of who does what by when.
const LABEL_W = [2400];
const VALUE_W = [7600];
// Proportional column weights: task, responsible, due.
const TASK_COLS = [5400, 2800, 1800];

function buildMinutes(): TemplateData {
  const L = t().templates.letter;
  const M = t().templates.minutes;
  const factsRow = (label: string, ...value: N[]): N =>
    ROW(
      TC({ colwidth: LABEL_W }, P(null, T(label, BOLD))),
      TC({ colwidth: VALUE_W }, P(null, ...value)),
    );
  const taskRow = (cell: typeof TC, ...parts: N[]): N =>
    ROW(...parts.map((part, i) => cell({ colwidth: [TASK_COLS[i]] }, P(null, part))));
  const list = (type: string, ...items: N[][]): N => ({ type, content: items.map((content) => ({ type: 'listItem', content })) });
  const topic = [P(null, PLH(M.itemTopic, BOLD)), P(null, PLH(M.discussion))];
  const decision = [P(null, PLH(M.decisionText))];
  const task = () => taskRow(TC, PLH(M.actionTask), PLH(M.ownerName), PLH(M.dueDate));
  return {
    margins: { top: 2, bottom: 2, left: 2, right: 2 },
    rtl: uiRtl(),
    content: {
      type: 'doc',
      content: [
        P({ styleName: 'Title' }, T(M.title), PLH(M.topic)),
        TBL({ tableStyle: 'Simple Grid', tableLook: 'firstColumn' },
          factsRow(M.dateLabel, dateField()),
          factsRow(M.place, PLH(L.place)),
          factsRow(M.time, PLH(M.timeValue)),
          factsRow(M.participants, PLH(M.participantNames)),
          factsRow(M.recorder, PLH(M.recorderName)),
        ),
        H(1, T(M.agenda)),
        list('orderedList', topic, topic, topic),
        H(1, T(M.decisions)),
        list('bulletList', decision, decision),
        H(1, T(M.actions)),
        TBL({ tableStyle: 'Simple Grid', tableLook: 'headerRow' },
          taskRow(THC, T(M.actionTask), T(M.responsible), T(M.due)),
          task(), task(), task(),
        ),
        P(null),
        P(null, T(M.next, BOLD), PLH(M.dueDate), T(' · '), PLH(L.place)),
      ],
    },
  };
}

export const minutes: TemplateEntry = {
  id: 'minutes',
  name: () => t().templates.minutes.name,
  description: () => t().templates.minutes.description,
  build: buildMinutes,
};
