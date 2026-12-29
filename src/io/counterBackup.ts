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
  CounterNoteLinkResolver,
  ICounterBackupSnapshot,
  ICounterNoteLinkTarget,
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
  const resolveNoteLink = makeCounterNoteLinkResolver(app, dc.mirrorPath);
  return renderCounterBackupBlock(snapshot, {
    lang,
    resolveNoteLink,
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

function noteBaseName(path: string): string {
  const clean = (path || "").replace(/\\/g, "/");
  const base = clean.split("/").pop() || clean;
  return base.replace(/\.md$/i, "");
}

function markdownFiles(app: App): TFile[] {
  try {
    if (typeof app.vault.getMarkdownFiles === "function") {
      return app.vault.getMarkdownFiles();
    }
    if (typeof app.vault.getAllLoadedFiles === "function") {
      return app.vault
        .getAllLoadedFiles()
        .filter((f): f is TFile => f instanceof TFile && /\.md$/i.test(f.path));
    }
  } catch {
    /* fall back to exact target */
  }
  return [];
}

/**
 * Pick the short wikilink form using Obsidian's current resolver:
 * - unique basename -> [[Name]]
 * - same-name collision -> [[Folder/Name|Name]]
 * - missing target -> null (caller falls back to the full path).
 */
export function resolveCounterNoteLinkTarget(
  app: App,
  notePath: string,
  sourcePath = "",
): ICounterNoteLinkTarget | null {
  const safe = sanitizeVaultPath(notePath, app.vault.configDir);
  if (!safe || !/\.md$/i.test(safe)) return null;
  const target = resolveLinkedCounterNote(app, safe);
  if (!target) return null;
  const basename = target.basename || noteBaseName(target.path);
  const allMd = markdownFiles(app);
  const sameName = allMd.filter(
    (f) => (f.basename || noteBaseName(f.path)).toLowerCase() === basename.toLowerCase(),
  );
  const exactTarget = (f: TFile): boolean =>
    f.path.toLowerCase() === target.path.toLowerCase();
  const metadata = app.metadataCache;
  const uniqueName =
    (allMd.length === 0 || (sameName.length === 1 && exactTarget(sameName[0]))) &&
    basename.length > 0;
  if (uniqueName) {
    const dest = metadata?.getFirstLinkpathDest?.(basename, sourcePath);
    if (typeof metadata?.getFirstLinkpathDest !== "function") {
      return { target: basename, alias: null };
    }
    if (dest instanceof TFile && exactTarget(dest)) {
      return { target: basename, alias: null };
    }
  }
  return { target: target.path.replace(/\.md$/i, ""), alias: basename };
}

export function makeCounterNoteLinkResolver(
  app: App,
  sourcePath = "",
): CounterNoteLinkResolver {
  return (notePath) => resolveCounterNoteLinkTarget(app, notePath, sourcePath);
}

function extractWikiTargets(block: string): string[] {
  const out: string[] = [];
  const re = /\[\[([^\]\r\n]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    const raw = match[1];
    let target = "";
    let escaped = false;
    for (const ch of raw) {
      if (escaped) {
        target += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === "|") break;
      target += ch;
    }
    out.push(target.trim());
  }
  return out;
}

function stripWikiLinks(block: string): string {
  return block.replace(/\[\[[^\]\r\n]*\]\]/g, "[[LINK]]");
}

function resolveWikiTargetPath(app: App, target: string, sourcePath: string): string | null {
  if (!target) return null;
  const metadata = app.metadataCache;
  if (typeof metadata?.getFirstLinkpathDest === "function") {
    const dest = metadata.getFirstLinkpathDest(target, sourcePath);
    if (dest instanceof TFile) return normalizePath(dest.path).toLowerCase();
    // Fall through to a direct vault lookup while the cache is settling
    // after a rename.
  }
  const clean = target.replace(/^\/+/, "");
  const candidates = /\.md$/i.test(clean) ? [clean] : [`${clean}.md`, clean];
  for (const candidate of candidates) {
    const file = app.vault.getAbstractFileByPath(normalizePath(candidate));
    if (file instanceof TFile) return normalizePath(file.path).toLowerCase();
  }
  if (!clean.includes("/")) {
    const matches = markdownFiles(app).filter(
      (f) => (f.basename || noteBaseName(f.path)).toLowerCase() === clean.toLowerCase(),
    );
    if (matches.length === 1) return normalizePath(matches[0].path).toLowerCase();
  }
  return null;
}

function linkTargetsMatch(
  app: App,
  currentBlock: string,
  expectedBlock: string,
  sourcePath: string,
): boolean {
  const current = extractWikiTargets(currentBlock);
  const expected = extractWikiTargets(expectedBlock);
  if (current.length !== expected.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] === expected[i]) continue;
    const curPath = resolveWikiTargetPath(app, current[i], sourcePath);
    const expPath = resolveWikiTargetPath(app, expected[i], sourcePath);
    if (!curPath || !expPath || curPath !== expPath) return false;
  }
  return true;
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(src).sort()) out[key] = sortDeep(src[key]);
    return out;
  }
  return value;
}

function humanBlockPart(block: string): string {
  return block.replace(/```json[\s\S]*?```/g, "```json\n```");
}

/** Old path disappeared and new path exists: consistent with a real rename. */
function isRenamedNotePath(app: App, oldPath: unknown, newPath: unknown): boolean {
  if (typeof oldPath !== "string" || typeof newPath !== "string") return false;
  if (!oldPath || !newPath || oldPath === newPath) return false;
  const oldFile = app.vault.getAbstractFileByPath(normalizePath(oldPath));
  const newFile = app.vault.getAbstractFileByPath(normalizePath(newPath));
  return !oldFile && newFile instanceof TFile;
}

function snapshotsMatchExceptRenamedNotes(
  app: App,
  oldSnap: ICounterBackupSnapshot,
  newSnap: ICounterBackupSnapshot,
): boolean {
  if (oldSnap.events.length !== newSnap.events.length) return false;
  for (let i = 0; i < oldSnap.events.length; i++) {
    const oldEv = oldSnap.events[i];
    const newEv = newSnap.events[i];
    if (oldEv.id !== newEv.id) return false;
    if (oldEv.notePath !== newEv.notePath) {
      if (!isRenamedNotePath(app, oldEv.notePath, newEv.notePath)) return false;
    }
  }
  const withoutNotePaths = (snap: ICounterBackupSnapshot) => ({
    ...snap,
    events: snap.events.map(({ notePath: _notePath, ...rest }) => rest),
  });
  return (
    JSON.stringify(sortDeep(withoutNotePaths(oldSnap))) ===
    JSON.stringify(sortDeep(withoutNotePaths(newSnap)))
  );
}

/**
 * True when the meta note differs from the new generated block only because
 * Obsidian automatically rewrote wikilink targets after a note/folder rename.
 * The readable non-link content must match the newly expected block, every
 * wikilink must resolve to the same destination, and the stored snapshot must
 * match the new one except for renamed note paths; any other text/JSON edit
 * stays a conflict.
 */
function isBenignLinkRewrite(
  app: App,
  ex: IExtractedBackup,
  expectedBlock: string,
  sourcePath: string,
): boolean {
  if (!ex.block || !ex.snapshot || ex.error) return false;
  const expected = extractCounterBackup(expectedBlock, app.vault.configDir);
  if (!expected.found || expected.error || !expected.snapshot) return false;
  if (!linkTargetsMatch(app, ex.block, expectedBlock, sourcePath)) return false;
  if (
    stripWikiLinks(humanBlockPart(ex.block)) !==
    stripWikiLinks(humanBlockPart(expectedBlock))
  ) {
    return false;
  }
  return snapshotsMatchExceptRenamedNotes(app, ex.snapshot, expected.snapshot);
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
  lang?: "en" | "ru",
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
      const expected = buildMirrorBlock(app, settings, dc, lang ?? "en");
      if (
        dc.mirrorHash &&
        ex.snapshot &&
        isBenignLinkRewrite(app, ex, expected, path)
      ) {
        return {
          state: "saved",
          path,
          hash: ex.hash,
          at: dc.mirrorSavedAt || undefined,
          wrote: false,
        };
      }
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

  const ownedHash = !!dc.mirrorHash && ex.hash === dc.mirrorHash;
  const benignRewrite =
    !ownedHash &&
    !!dc.mirrorHash &&
    !!ex.snapshot &&
    isBenignLinkRewrite(app, ex, block, path);
  const owned = ownedHash || benignRewrite;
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


