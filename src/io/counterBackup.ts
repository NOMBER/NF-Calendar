/**
 * Vault access for Day Counters meta note (mirror/backup) and linked notes.
 * Uses only app.vault + core/paths guards; never touches arbitrary fs,
 * never creates daily notes, and never overwrites user text around the
 * marked generated block without explicit confirmation.
 */
import { TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";

import {
  appendCounterBackupBlock,
  buildCounterSnapshot,
  counterBlockHash,
  extractCounterBackup,
  newCounterBackupFileContent,
  renderCounterBackupBlock,
  replaceCounterBackupBlock,
} from "src/core/counterBackup";
import type {
  ICounterBackupSnapshot,
  IExtractedBackup,
} from "src/core/counterBackup";
import { relativeNotePath, sanitizeVaultPath, parentFolders, cleanFolder } from "src/core/paths";
import { parseNoteDate } from "src/core/dates";
import type { Granularity } from "src/core/dates";
import { dailyFolderLayout } from "src/core/settings";
import type { ISettings } from "src/core/settings";
import type { IDayCountersSettings } from "src/core/dayCounters";
import { findNote, getAllNotes, getDateFromFile, getNotePath, noteFormat } from "src/io/notes";
import { errorMessage } from "src/core/unknown";

export type MirrorPathError = "unsafe" | "periodic" | "holiday" | "template" | "ext";

export type MirrorPathCheck =
  | { ok: true; path: string }
  | { ok: false; reason: MirrorPathError };

function templatePaths(settings: ISettings): string[] {
  const out: string[] = [];
  const add = (p: string | undefined | null) => {
    if (p && p.trim()) out.push(p.trim());
  };
  add(settings.daily?.template);
  add(settings.weekly?.template);
  add(settings.monthly?.template);
  for (const v of Object.values(settings.weekdayTemplates || {})) add(v);
  for (const r of settings.templateRules || []) add(r?.template);
  return out;
}

function sameNotePath(a: string, b: string): boolean {
  const norm = (p: string) => p.trim().replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const na = norm(a);
  const nb = norm(b);
  return na === nb || na === `${nb}.md` || `${na}.md` === nb;
}

/**
 * Validate a meta note path. Rejects config folder/traversal, non-.md,
 * daily/weekly/monthly notes, holiday folder files and templates.
 */
export function validateMirrorPath(
  app: App,
  settings: ISettings,
  rawPath: string,
): MirrorPathCheck {
  const configDir = app.vault.configDir;
  const safe = sanitizeVaultPath(rawPath, configDir);
  if (!safe) return { ok: false, reason: "unsafe" };
  if (!/\.md$/i.test(safe)) return { ok: false, reason: "ext" };
  // Templates configured in settings.
  if (templatePaths(settings).some((p) => sameNotePath(safe, p))) {
    return { ok: false, reason: "template" };
  }
  // Holidays folder.
  const hf = cleanFolder(settings.holidaysFolder || "");
  if (hf && (safe === hf || safe.startsWith(`${hf}/`))) {
    return { ok: false, reason: "holiday" };
  }
  // Daily/weekly/monthly notes (by existing file or by path+format pattern).
  const byPath = app.vault.getAbstractFileByPath(normalizePath(safe));
  if (byPath instanceof TFile) {
    for (const g of ["day", "week", "month"] as Granularity[]) {
      if (getDateFromFile(byPath, settings, g)) {
        return { ok: false, reason: "periodic" };
      }
    }
  }
  for (const g of ["day", "week", "month"] as Granularity[]) {
    const cfg = g === "day" ? settings.daily : g === "week" ? settings.weekly : settings.monthly;
    const folder = cleanFolder(cfg?.folder || "");
    const rel = relativeNotePath(safe, folder);
    if (rel === null) continue;
    const parsed = parseNoteDate(
      window.moment,
      rel,
      noteFormat(settings, g),
      g,
    );
    if (parsed) return { ok: false, reason: "periodic" };
    // Year folders: basename matching is enough, but only inside the folder.
    if (folder && dailyFolderLayout(cfg) !== "flat") {
      const base = rel.split("/").pop() || "";
      if (base) {
        const fmt = noteFormat(settings, g).split("/").pop() || "";
        if (parseNoteDate(window.moment, base, fmt, g)) {
          return { ok: false, reason: "periodic" };
        }
      }
    }
  }
  return { ok: true, path: safe };
}

/** Resolve daily note link candidate for a date: existing or expected, never creates. */
export function resolveDailyLinkInfo(
  app: App,
  settings: ISettings,
  dateIso: string,
): { path: string | null; exists: boolean } {
  const m = window.moment(dateIso, "YYYY-MM-DD", true);
  if (!m.isValid()) return { path: null, exists: false };
  const existing = findNote(app, settings, m, "day");
  if (existing) return { path: existing.path, exists: true };
  const expected = getNotePath(m, settings, "day", app.vault.configDir);
  return { path: expected, exists: false };
}

/** Build the marked block for current Day Counters settings. */
export function buildMirrorBlock(
  app: App,
  settings: ISettings,
  dc: IDayCountersSettings,
  lang: "en" | "ru",
): string {
  const snapshot = buildCounterSnapshot(dc);
  let index: Record<string, TFile> | null = null;
  return renderCounterBackupBlock(snapshot, {
    lang,
    resolveDaily: (iso) => {
      const m = window.moment(iso, "YYYY-MM-DD", true);
      if (!m.isValid()) return { path: null, exists: false };
      if (!index) index = getAllNotes(app, settings, "day");
      const existing = findNote(app, settings, m, "day", index);
      if (existing) return { path: existing.path, exists: true };
      return {
        path: getNotePath(m, settings, "day", app.vault.configDir),
        exists: false,
      };
    },
  });
}

export type MirrorState =
  | "disabled"
  | "saved"
  | "never"
  | "missing"
  | "unowned"
  | "conflict"
  | "error";

export type MirrorNeedsConfirm = "append" | "overwrite" | "createMissing";

export interface IMirrorSyncResult {
  state: MirrorState;
  path: string;
  hash?: string;
  at?: string;
  wrote: boolean;
  needsConfirm?: MirrorNeedsConfirm;
  error?: string;
  reason?: MirrorPathError;
}

export interface ISyncMirrorOptions {
  mode: "auto" | "explicit";
  confirmAppend?: boolean;
  confirmOverwrite?: boolean;
  confirmCreateMissing?: boolean;
  lang?: "en" | "ru";
}

async function ensureFolders(app: App, path: string): Promise<void> {
  for (const dir of parentFolders(path)) {
    const existing = app.vault.getAbstractFileByPath(dir);
    if (existing instanceof TFolder) continue;
    if (existing) throw new Error(`'${dir}' exists and is not a folder`);
    await app.vault.createFolder(dir);
  }
}

function conflictState(
  path: string,
  state: MirrorState,
  needsConfirm?: MirrorNeedsConfirm,
): IMirrorSyncResult {
  return { state, path, wrote: false, ...(needsConfirm ? { needsConfirm } : {}) };
}

/**
 * Read-only status check (no writes, no file/daily note creation).
 */
export async function checkCounterMirrorStatus(
  app: App,
  settings: ISettings,
  dc: IDayCountersSettings,
): Promise<IMirrorSyncResult> {
  if (!dc.mirrorEnabled || !dc.mirrorPath) {
    return { state: "disabled", path: dc.mirrorPath, wrote: false };
  }
  const checked = validateMirrorPath(app, settings, dc.mirrorPath);
  if (checked.ok === false) {
    return { state: "error", path: dc.mirrorPath, reason: checked.reason, wrote: false };
  }
  const path = normalizePath(checked.path);
  const file = app.vault.getAbstractFileByPath(path);
  if (!file) {
    if (dc.mirrorHash) {
      return { state: "missing", path, wrote: false };
    }
    return { state: "never", path, wrote: false };
  }
  if (!(file instanceof TFile)) {
    return { state: "error", path, wrote: false, error: "not a file" };
  }
  try {
    const content = await app.vault.read(file);
    const ex = extractCounterBackup(content, app.vault.configDir);
    if (!ex.found) return { state: "unowned", path, wrote: false, needsConfirm: "append" };
    if (ex.error) return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
    if (!dc.mirrorHash || ex.hash !== dc.mirrorHash) {
      return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
    }
    return {
      state: "saved",
      path,
      hash: ex.hash,
      at: dc.mirrorSavedAt || undefined,
      wrote: false,
    };
  } catch (err) {
    return { state: "error", path, wrote: false, error: errorMessage(err) };
  }
}

interface WriteAttempt {
  ok: boolean;
  wrote: boolean;
  reason?: "conflict" | "unowned" | "missing";
  expectedHash?: string;
}

async function writeBlock(
  app: App,
  file: TFile,
  block: string,
  kind: "replace" | "append",
  expectedHash?: string,
): Promise<WriteAttempt> {
  const configDir = app.vault.configDir;
  let failed: WriteAttempt | null = null;
  await app.vault.process(file, (current) => {
    const ex = extractCounterBackup(current, configDir);
    if (kind === "append") {
      if (ex.found) {
        failed = { ok: false, wrote: false, reason: "conflict" };
        return current;
      }
      return appendCounterBackupBlock(current, block);
    }
    if (ex.error || !ex.found) {
      failed = { ok: false, wrote: false, reason: "unowned" };
      return current;
    }
    if (expectedHash !== undefined && ex.hash !== expectedHash) {
      failed = { ok: false, wrote: false, reason: "conflict" };
      return current;
    }
    const next = replaceCounterBackupBlock(current, block);
    if (next === null) {
      failed = { ok: false, wrote: false, reason: "conflict" };
      return current;
    }
    return next;
  });
  if (failed) return failed;
  return { ok: true, wrote: true };
}

/**
 * Synchronise the meta note. In "auto" mode conflicts/unowned files/missing
 * previously written files are never overwritten or recreated; explicit mode
 * writes only when the matching confirm flag is passed.
 */
export async function syncCounterMirror(
  app: App,
  settings: ISettings,
  dc: IDayCountersSettings,
  opts: ISyncMirrorOptions,
): Promise<IMirrorSyncResult> {
  if (!dc.mirrorPath || (opts.mode === "auto" && !dc.mirrorEnabled)) {
    return { state: "disabled", path: dc.mirrorPath, wrote: false };
  }
  const checked = validateMirrorPath(app, settings, dc.mirrorPath);
  if (checked.ok === false) {
    return { state: "error", path: dc.mirrorPath, reason: checked.reason, wrote: false };
  }
  const path = normalizePath(checked.path);
  const block = buildMirrorBlock(app, settings, dc, opts.lang || "en");
  const newHash = counterBlockHash(block);
  const now = new Date().toISOString();
  const target = app.vault.getAbstractFileByPath(path);

  if (!target) {
    const mayCreate =
      opts.mode === "auto" ? !dc.mirrorHash : opts.confirmCreateMissing === true;
    if (!mayCreate) {
      return conflictState(path, dc.mirrorHash ? "missing" : "never", "createMissing");
    }
    try {
      await ensureFolders(app, path);
      // Race check right before create.
      const raced = app.vault.getAbstractFileByPath(path);
      if (raced) {
        return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
      }
      await app.vault.create(path, newCounterBackupFileContent(block));
      return { state: "saved", path, hash: newHash, at: now, wrote: true };
    } catch (err) {
      return { state: "error", path, wrote: false, error: errorMessage(err) };
    }
  }
  if (!(target instanceof TFile)) {
    return { state: "error", path, wrote: false, error: "not a file" };
  }

  let content: string;
  try {
    content = await app.vault.read(target);
  } catch (err) {
    return { state: "error", path, wrote: false, error: errorMessage(err) };
  }
  const ex: IExtractedBackup = extractCounterBackup(content, app.vault.configDir);

  if (!ex.found) {
    if (opts.mode === "explicit" && opts.confirmAppend) {
      try {
        const res = await writeBlock(app, target, block, "append");
        if (res.ok) {
          return { state: "saved", path, hash: newHash, at: now, wrote: true };
        }
        return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
      } catch (err) {
        return { state: "error", path, wrote: false, error: errorMessage(err) };
      }
    }
    return conflictState(path, "unowned", "append");
  }

  if (ex.error || !ex.snapshot) {
    // Unknown/duplicate markers or invalid JSON/version: never auto-overwrite.
    return conflictState(path, "conflict");
  }

  const owned = !!dc.mirrorHash && ex.hash === dc.mirrorHash;
  const externalChange = !owned;
  if (externalChange) {
    if (opts.mode === "explicit" && opts.confirmOverwrite) {
      if (ex.error) return conflictState(path, "conflict");
      try {
        const res = await writeBlock(app, target, block, "replace", ex.hash);
        if (res.ok) {
          return { state: "saved", path, hash: newHash, at: now, wrote: true };
        }
        return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
      } catch (err) {
        return { state: "error", path, wrote: false, error: errorMessage(err) };
      }
    }
    return conflictState(path, "conflict", "overwrite");
  }

  // Owned block: rewrite only if generated content actually changed.
  if (ex.block === block) {
    return {
      state: "saved",
      path,
      hash: ex.hash,
      at: dc.mirrorSavedAt || undefined,
      wrote: false,
    };
  }
  try {
    const res = await writeBlock(app, target, block, "replace", ex.hash);
    if (res.ok) {
      return { state: "saved", path, hash: newHash, at: now, wrote: true };
    }
    return { state: "conflict", path, wrote: false, needsConfirm: "overwrite" };
  } catch (err) {
    return { state: "error", path, wrote: false, error: errorMessage(err) };
  }
}

export interface IReadMirrorBackup {
  ok: boolean;
  snapshot: ICounterBackupSnapshot | null;
  error?: string;
  extracted?: IExtractedBackup;
  path?: string;
}

/** Read and validate the snapshot from the configured meta note (no writes). */
export async function readCounterBackupFile(
  app: App,
  settings: ISettings,
  dc: IDayCountersSettings,
): Promise<IReadMirrorBackup> {
  if (!dc.mirrorPath) return { ok: false, snapshot: null, error: "noFile" };
  const checked = validateMirrorPath(app, settings, dc.mirrorPath);
  if (checked.ok === false) {
    return { ok: false, snapshot: null, error: checked.reason };
  }
  const path = normalizePath(checked.path);
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return { ok: false, snapshot: null, error: "noFile", path };
  try {
    const content = await app.vault.read(file);
    const ex = extractCounterBackup(content, app.vault.configDir);
    if (!ex.found || ex.error || !ex.snapshot) {
      return {
        ok: false,
        snapshot: null,
        error: ex.error || "noBlock",
        extracted: ex,
        path,
      };
    }
    return { ok: true, snapshot: ex.snapshot, extracted: ex, path };
  } catch (err) {
    return { ok: false, snapshot: null, error: errorMessage(err), path };
  }
}

/** Open the linked note file if it exists (safe path); never creates. */
export function resolveLinkedCounterNote(app: App, notePath: string | null): TFile | null {
  if (!notePath) return null;
  const safe = sanitizeVaultPath(notePath, app.vault.configDir);
  if (!safe || !/\.md$/i.test(safe)) return null;
  const f = app.vault.getAbstractFileByPath(normalizePath(safe));
  return f instanceof TFile ? f : null;
}


