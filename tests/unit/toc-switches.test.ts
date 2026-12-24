// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';

it('a list of captions in ODT names its rows whole, as the page has them', async () => {
  const doc = { type: 'doc', content: [{ type: 'tableOfContents', attrs: { index: 'figures', title: '', entries: [] } }] };
  expect(strFromU8(unzipSync(await buildOdt(doc as never))['content.xml'])).toContain('caption-sequence-format="text"');
});
