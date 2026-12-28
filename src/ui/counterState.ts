/**
 * Small Day Counters state stores, kept separate from stores.ts (which pulls
 * Obsidian/vault modules) so the widget can be mounted in lightweight tests
 * and never creates timers per view.
 */
import { writable } from "svelte/store";

import { todayIso } from "src/core/dayCounters";
import type { IMirrorSyncResult } from "src/io/counterBackup";

export const counterToday = writable<string>(todayIso());
export const counterRevision = writable<number>(0);
export const counterBackupStatus = writable<IMirrorSyncResult>({
  state: "disabled",
  path: "",
  wrote: false,
});
