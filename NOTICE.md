# Additional terms

EdenText is licensed under the GNU Affero General Public License, version 3 only
(AGPL-3.0-only), see [`LICENSE`](./LICENSE). Under sections 7(b) and 7(c) of that
license, the additional terms below apply to every version of EdenText after 0.17.0,
and to every state of this repository that contains this notice, whether or not it has
been released as a version. They cover all material in this repository whose copyright
Steffen Becker holds or which he may license under the contributor license agreement
([`CLA.md`](./CLA.md)), except the files named under
[Embed helper and npm tooling](#embed-helper-and-npm-tooling). They are part of the
license of that material and apply to every copy and every modified version of it.

## Author attributions

“Embed mode” means any use in which the editor is shown as part of another program or
web page that is not itself part of the material. It includes opening the editor with
the `embed` URL parameter, as `public/embed.js` does. The desktop application in
`desktop/` is part of the material: running the editor in it is not embed mode.

### Term 1: the attribution notice

When the material runs in embed mode, it displays the text **“Powered by EdenText”**,
linked to `https://edentext.app/`. The material adds a query string to that address,
such as `?from=embed`; the query string may be kept or left out.

Every copy and every modified version of the material that runs in embed mode must
preserve this notice:
- it must stay displayed to the user, legible and unaltered, and its link must keep
  working;
- it must be shown where the unmodified material shows it, or in an equally visible
  place;
- it may not be removed, hidden, covered or changed.

### Term 2: the logo

Next to the notice of term 1, the material displays the **EdenText logo**. Every copy
and every modified version of the material that runs in embed mode must preserve the
logo under the same conditions as the notice.

### Term 3: the name while loading

Whenever the material runs, embedded or on its own (in a browser, as a desktop
application, from a container or any other installation), its loading screen displays
the name **“EdenText”** until the editor is ready for input. In embed mode it displays
it as the words **“Powered by EdenText”**. Every copy and every modified version of the
material must keep displaying the name while it loads:
- it must stay legible until the editor is ready for input, and be shown where the
  loading screen of the unmodified material shows it, or in an equally visible place;
- it may not be removed, hidden or covered.

A modified version is marked as different from the original (term 4). On its loading
screen it keeps the name in one of two ways, as it chooses:
- it shows what the unmodified material shows there, followed by the words “modified
  version” or words to the same effect; or
- it shows its own name, with its own logo if it has one, and with them the words
  “Powered by EdenText”.

The design of the loading screen may otherwise be changed, and the logo shown there is
not required by this term. The term requires no minimum display time: it never asks
that the editor be delayed or that input be held back.

### Term 4: marking modified versions

This term is made under section 7(c) of the AGPL. It applies to every modified version
of the material, in embed mode or not.
- A modified version may not be presented as the original EdenText.
- Its About window, or the place where the material shows its legal notices, states
  that it is based on EdenText, in words of its choice, for example “Tradium Editor,
  based on EdenText”.
- In embed mode, it displays the words “modified version”, or words to the same effect,
  right after the notice of term 1, so that it reads for example **“Powered by EdenText
  · modified version”**. The notice itself and its link stay unaltered, as term 1
  requires.

A copy is not a modified version for this term when it differs from the released
material only by choices the material provides for: selecting spell-check languages,
for example with `edentext-copy --languages`; the build settings the material
documents; the options a host passes in `init`
or `configure`; and serving the material from another address or path.

### Relation between the terms

The four terms are separate. Each applies on its own: if one of them is held invalid,
or is removed under section 7 of the AGPL, the others continue to apply in full. In
particular, term 1 applies regardless of terms 2, 3 and 4.

### Name and logo

Displaying the name “EdenText” and the EdenText logo as these terms require is
permitted. Beyond that, and as section 7(e) of the AGPL allows, no rights under
trademark law are granted to the name or the logo.

### What the attributions mean

The notice, the logo and the name while loading state where the editor comes from. They
do not mean that the copyright holder endorses, operates or supports the program or web
page that shows the editor, or any content created or shown with it.

Terms 1 to 3 are requirements to preserve author attributions within the meaning of
section 7(b) of the AGPL; term 4 is a requirement within the meaning of section 7(c).
They do not restrict any other right the AGPL grants, and they concern no other part of
the interface than the notice, the logo, the name while loading, and the marking of
modified versions.

## Embed helper and npm tooling

These files are under neither the AGPL nor the terms above. Their copyright holder,
Steffen Becker, licenses them under the MIT License ([`packages/LICENSE`](./packages/LICENSE)):

- `public/embed.js` and `public/embed.d.ts`, the helper a host page loads;
- every file in `packages/embed/` and `packages/app/`: the custom element, the React
  component, the copy tool and the Vite plugin.

They are the parts that run in a host's own page or build. As published on npm, that is
all of `@edentext/embed` and `edentext`, and in `@edentext/app` every file outside its
`dist/` folder other than the license and notice files. The `dist/` folder is the
editor: it stays under the AGPL with the terms above, the copy of the helper in it stays
under the MIT License, and its fonts and language data keep their own licenses.

## Host applications

A “host” is a program or web page that shows the editor in an iframe and exchanges data
with it only through messages, as `docs/architecture/embed.md` describes, whether it
uses the helper or code of its own.

The copyright holder treats a host as a work separate from the editor. For the material
this notice covers, he grants the following as an additional permission under section 7
of the AGPL, as far as a permission is needed: neither the AGPL nor the terms above
apply to a host's own code because the host shows and drives the editor. This holds
whatever license the host has, and also when host and editor are served from the same
server or the same origin or are delivered together.

Nothing in this section changes the terms of the editor itself. Every copy of it that
the host's operator serves or passes on stays under the AGPL and the terms above: it keeps
its license files and its author attributions, and a modified version offers its source
to its users as section 13 of the AGPL requires. Third-party components keep their own
terms ([`THIRD-PARTY-NOTICES.md`](./THIRD-PARTY-NOTICES.md)).
The permission does not cover hiding, covering or altering the author attributions
from the host: whoever serves or passes on a copy of the editor stays responsible
that it shows them as the terms above require.

## Commercial license

Holders of a separate commercial license from the copyright holder
([`LICENSE.commercial.md`](./LICENSE.commercial.md)) are exempt from these terms as far
as that license provides. The material has no setting that leaves out the author
attributions. Leaving them out takes a change to the material that these terms do not
permit; a commercial license can permit it.

## Earlier versions

Versions up to and including 0.13.0 were released under the AGPL-3.0-only without
additional terms. Versions 0.14.0 to 0.17.0 carry a single additional term that
required the notice “Powered by EdenText” and the EdenText logo together; it stays the
license of those versions. Version 0.14.0 released the embed helper under the AGPL with
that term; the MIT License and the section on host applications apply to every later
version.
