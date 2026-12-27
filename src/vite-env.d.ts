// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

/// <reference types="svelte" />
/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_EMBED_ORIGINS?: string;
  readonly VITE_COLLAB_RELAY?: string;
}

// The module a build was given, else src/lib/modules/none.ts (vite.config.ts).
declare module '#module' {
  const module: import('./lib/modules/slot').EditorModule | null;
  export default module;
}
