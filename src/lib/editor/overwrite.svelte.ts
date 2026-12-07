// Overwrite mode (the Insert key in both word processors): one switch for the app, as
// Word and LibreOffice keep it per window; the status bar shows it while it is on.
let on = $state(false);

export const overwriteOn = (): boolean => on;
export function setOverwrite(next: boolean): void { on = next; }
export function toggleOverwrite(): boolean { on = !on; return true; }
