// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document of the collaboration video on edentext.app/about: a one-page plan two
// neighbours finish together. collab-video.mjs writes it with the app's own exporter.
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { T, P, H, type Showcase } from '../showcase/lib';

export async function build(): Promise<Showcase> {
  const doc = { type: 'doc', content: [
    P({ styleName: 'Title' }, T('Community Garden Plan')),
    P({ styleName: 'Subtitle' }, T('Draft for the neighborhood meeting on 14 March')),
    H(1, T('Why a garden')),
    P(null, T('The empty lot behind the library has been fenced off for three years. We propose to turn it into a shared garden with raised beds, a tool shed and a small meadow for bees. Anyone who lives nearby can rent a bed for the season.')),
    H(1, T('What we need')),
    P(null, T('The city has agreed to lease the lot for a token rent of one euro a year, provided the garden stays open to the public in daylight hours.')),
    P(null, T('A local hardware store has offered timber at cost. The remaining expenses, about 2,400 euros, are to be covered by the first year of bed rents and a summer fair.')),
    H(1, T('Next steps')),
    P(null, T('Before the meeting we will walk the lot with the city gardener and mark where the beds, the shed and the water connection go.')),
  ] };
  const styles = builtinStyleSheet();
  styles.paragraph.Standard.para.spaceAfter = 8;
  return {
    name: 'community-garden-plan', doc, styles,
    language: { language: 'en', country: 'US' },
    props: { title: 'Community Garden Plan', subject: '', author: 'Maya', keywords: '', description: '' },
    shots: [],
  };
}
