/**
 * Day Counters meta note: versioned snapshot, safe generated block with
 * explicit markers and human-readable lists. Pure (no Obsidian API).
 *
 * The machine-readable JSON snapshot inside the marked block is the source
 * for restore; human Markdown is only a readable projection and is never
 * parsed back for data.
 */
import { sanitizeVaultPath } from "./paths";
import { isRecord } from "./unknown";
import {
  COUNTER_ALIGNS,
  COUNTER_LABEL_FORMATS,
  COUNTER_STYLES,
  COUNTER_TIME_FORMATS,
  COUNTER_WIDGET_PLACEMENTS,
  MAX_COUNTER_EMOJI,
  MAX_COUNTER_EVENTS,
  MAX_COUNTER_TITLE,
  MAX_SLOTS,
  orderedCounters,
  parseIsoDate,
  repeatDescription,
  sanitizeDayCounters,
  splitGraphemes,
  validateCounterEventShape,
} from "./dayCounters";
import type {
  CounterAlign,
  CounterEvent,
  CounterLabelFormat,
  CounterStyle,
  CounterTimeFormat,
  CounterLang,
  CounterWidgetPlacement,
  IDayCountersSettings,
} from "./dayCounters";

export const COUNTER_BACKUP_FORMAT = "nf-calendar-day-counters";
export const COUNTER_BACKUP_VERSION = 1;
export const MAX_COUNTER_BACKUP_BYTES = 512 * 1024;
export const COUNTER_BACKUP_START = "<!-- nf-calendar-day-counters:start -->";
export const COUNTER_BACKUP_END = "<!-- nf-calendar-day-counters:end -->";

export interface ICounterBackupSnapshot {
  format: typeof COUNTER_BACKUP_FORMAT;
  version: number;
  events: CounterEvent[];
  slotCount: number;
  slots: Array<string | null>;
  align: CounterAlign;
  style: CounterStyle;
  labelFormat: CounterLabelFormat;
  timeFormat: CounterTimeFormat;
  /** Added in 1.3.1; missing in older snapshots means "auto". */
  widgetPlacement: CounterWidgetPlacement;
  showInSidebar: boolean;
  showInFullCalendar: boolean;
  collapsed: boolean;
  collapsedFull: boolean;
}

export function buildCounterSnapshot(settings: IDayCountersSettings): ICounterBackupSnapshot {
  const events = orderedCounters(settings.events).map((e, i) => ({ ...e, order: i }));
  return {
    format: COUNTER_BACKUP_FORMAT,
    version: COUNTER_BACKUP_VERSION,
    events,
    slotCount: settings.slotCount,
    slots: Array.from({ length: MAX_SLOTS }, (_, i) => settings.slots[i] ?? null),
    align: settings.align,
    style: settings.style,
    labelFormat: settings.labelFormat,
    timeFormat: settings.timeFormat,
    widgetPlacement: settings.widgetPlacement,
    showInSidebar: settings.showInSidebar,
    showInFullCalendar: settings.showInFullCalendar,
    collapsed: settings.collapsed,
    collapsedFull: settings.collapsedFull,
  };
}

export type CounterSnapshotError =
  | "format"
  | "version"
  | "limit"
  | "invalid"
  | "marker"
  | "unterminated"
  | "duplicate"
  | "json";

export type CounterSnapshotValidation =
  | { ok: true; snapshot: ICounterBackupSnapshot }
  | { ok: false; error: CounterSnapshotError };

function isCounterColorValue(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (typeof v !== "string") return false;
  if (["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"].includes(v)) {
    return true;
  }
  return /^#[0-9a-f]{6}$/i.test(v);
}

/**
 * Strict validation of a parsed snapshot object (before it can replace
 * plugin data): format, version, limits, unique ids, real dates, safe paths.
 */
export function validateCounterSnapshot(
  raw: unknown,
  configDir = "",
): CounterSnapshotValidation {
  if (!isRecord(raw) || raw.format !== COUNTER_BACKUP_FORMAT) {
    return { ok: false, error: "format" };
  }
  if (typeof raw.version !== "number" || !Number.isInteger(raw.version)) {
    return { ok: false, error: "version" };
  }
  if (raw.version > COUNTER_BACKUP_VERSION || raw.version < 1) {
    return { ok: false, error: "version" };
  }
  if (!Array.isArray(raw.events)) {
    return { ok: false, error: "invalid" };
  }
  if (raw.events.length > MAX_COUNTER_EVENTS) {
    return { ok: false, error: "limit" };
  }
  if (raw.slots !== undefined && !Array.isArray(raw.slots)) {
    return { ok: false, error: "invalid" };
  }
  if (
    raw.widgetPlacement !== undefined &&
    !(COUNTER_WIDGET_PLACEMENTS as readonly unknown[]).includes(raw.widgetPlacement)
  ) {
    return { ok: false, error: "invalid" };
  }
  const ids = new Set<string>();
  for (const ev of raw.events) {
    if (!isRecord(ev)) return { ok: false, error: "invalid" };
    if (typeof ev.id !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(ev.id) || ids.has(ev.id)) {
      return { ok: false, error: "invalid" };
    }
    ids.add(ev.id);
    if (typeof ev.title !== "string" || !ev.title.trim() || ev.title.length > MAX_COUNTER_TITLE) {
      return { ok: false, error: "invalid" };
    }
    if (!parseIsoDate(ev.date)) return { ok: false, error: "invalid" };
    if (ev.kind !== "countdown" && ev.kind !== "countup") {
      return { ok: false, error: "invalid" };
    }
    if (!validateCounterEventShape(ev)) {
      return { ok: false, error: "invalid" };
    }
    if (ev.notePath !== undefined && ev.notePath !== null && ev.notePath !== "") {
      if (typeof ev.notePath !== "string") return { ok: false, error: "invalid" };
      const safe = sanitizeVaultPath(ev.notePath, configDir);
      if (!safe || !/\.md$/i.test(safe)) return { ok: false, error: "invalid" };
    }
    if (!isCounterColorValue(ev.color)) return { ok: false, error: "invalid" };
    if (
      ev.emoji !== undefined &&
      (typeof ev.emoji !== "string" || splitGraphemes(ev.emoji).length > MAX_COUNTER_EMOJI)
    ) {
      return { ok: false, error: "invalid" };
    }
  }
  const settings = sanitizeDayCounters(raw, configDir);
  // Strict shape for optional display settings: unknown values fall back silently.
  const snapshot: ICounterBackupSnapshot = buildCounterSnapshot(settings);
  return { ok: true, snapshot };
}

export function sanitizeCounterSnapshot(
  raw: unknown,
  configDir = "",
): ICounterBackupSnapshot | null {
  const checked = validateCounterSnapshot(raw, configDir);
  return checked.ok ? checked.snapshot : null;
}

/** JSON with `<`/`>` escaped so markers or HTML cannot break the fenced block. */
export function serializeCounterSnapshot(snapshot: ICounterBackupSnapshot): string {
  return JSON.stringify(snapshot)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** FNV-1a 32-bit hex checksum of the generated block (conflict detection). */
export function counterBlockHash(block: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < block.length; i++) {
    h ^= block.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export interface IDailyLinkInfo {
  /** Safe vault path of the daily note (existing or expected), or null. */
  path: string | null;
  /** Whether the file currently exists. */
  exists: boolean;
}

function escapeMdText(s: string): string {
  return s
    .replace(/[\r\n]+/g, " ")
    // eslint-disable-next-line no-control-regex -- strip C0 controls and DEL
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/([\\`*_{}[\]()#+\-.!|<>])/g, "\\$1")
    .slice(0, 300);
}

function escapeWikiTarget(path: string): string {
  return path
    .replace(/\.md$/i, "")
    .replace(/[|#^[\]]/g, (m) => `\\${m}`)
    .replace(/[\r\n]/g, "");
}

function escapeWikiAlias(text: string): string {
  return text.replace(/[|[\r\n]/g, " ").trim();
}

export interface ICounterNoteLinkTarget {
  /** Wikilink target without .md (basename for unique names, path when ambiguous). */
  target: string;
  /** Optional display alias for unambiguous path links. */
  alias?: string | null;
}

/**
 * Resolve how a linked note should be rendered in the human-readable backup
 * block. The Obsidian-aware IO layer supplies the resolver; pure callers get
 * the safe full-path fallback.
 */
export type CounterNoteLinkResolver = (notePath: string) => ICounterNoteLinkTarget | null;

export function formatCounterNoteWikiLink(
  path: string,
  resolveNoteLink?: CounterNoteLinkResolver,
): string {
  const resolved = resolveNoteLink ? resolveNoteLink(path) : null;
  if (resolved && resolved.target.trim()) {
    const target = escapeWikiTarget(resolved.target.trim());
    const alias = resolved.alias ? escapeWikiAlias(resolved.alias) : "";
    return alias ? `[[${target}|${alias}]]` : `[[${target}]]`;
  }
  return `[[${escapeWikiTarget(path)}]]`;
}

export function dailyWikiLink(info: IDailyLinkInfo | null, dateIso: string, lang: CounterLang): string {
  if (info?.path) {
    return `[[${escapeWikiTarget(info.path)}|${dateIso}]]`;
  }
  return lang === "ru" ? `${dateIso} (⚠️ путь ежедневника небезопасен)` : `${dateIso} (⚠️ daily note path is unsafe)`;
}

function noteWikiLink(path: string, resolveNoteLink?: CounterNoteLinkResolver): string {
  return formatCounterNoteWikiLink(path, resolveNoteLink);
}

function eventHumanLine(
  ev: CounterEvent,
  lang: CounterLang,
  resolveDaily: (iso: string) => IDailyLinkInfo | null,
  resolveNoteLink: CounterNoteLinkResolver | undefined,
  slotNumber?: number,
): string {
  const parts: string[] = [];
  const emoji = ev.emoji ? `${ev.emoji} ` : "";
  parts.push(`${emoji}**${escapeMdText(ev.title)}**`);
  parts.push(dailyWikiLink(resolveDaily(ev.date), ev.date, lang));
  if (ev.kind === "countdown") {
    if (ev.repeat !== "none") {
      parts.push(
        `${lang === "ru" ? "повтор" : "repeat"}: ${repeatDescription(ev.repeat, ev.repeatEvery, lang)}`,
      );
    } else if (ev.afterReach === "countup") {
      parts.push(lang === "ru" ? "после даты: прямой отсчёт" : "after date: count up");
    } else {
      parts.push(lang === "ru" ? "в архив после даты" : "archive after date");
    }
  }
  if (ev.notePath) {
    parts.push(noteWikiLink(ev.notePath, resolveNoteLink));
  }
  if (ev.archived) {
    parts.push(lang === "ru" ? "архив" : "archived");
  }
  if (slotNumber) {
    parts.push(lang === "ru" ? `слот ${slotNumber}` : `slot ${slotNumber}`);
  }
  return `- ${parts.join(" — ")}`;
}

/** Name of a snapshot section in the given language. */
export function backupSectionTitle(
  section: "countdown" | "countup" | "archive" | "title",
  lang: CounterLang,
): string {
  if (section === "title") {
    return lang === "ru" ? "NF-Calendar — Счётчики дней" : "NF-Calendar — Day counters";
  }
  if (section === "archive") return lang === "ru" ? "Архив" : "Archive";
  if (section === "countup") return lang === "ru" ? "С момента события" : "Count up";
  return lang === "ru" ? "До события" : "Countdown";
}

/**
 * Generate the complete marked block (heading + readable lists + fenced
 * JSON). The same snapshot always produces the same text (no timestamps).
 */
export function renderCounterBackupBlock(
  snapshot: ICounterBackupSnapshot,
  opts: {
    lang: CounterLang;
    resolveDaily: (iso: string) => IDailyLinkInfo | null;
    /** Optional Obsidian-resolver-backed short wikilink formatter. */
    resolveNoteLink?: CounterNoteLinkResolver;
  },
): string {
  const lang = opts.lang;
  const events = orderedCounters(snapshot.events);
  const countdowns = events.filter((e) => !e.archived && e.kind === "countdown");
  const countups = events.filter((e) => !e.archived && e.kind === "countup");
  const archived = events.filter((e) => e.archived);
  const lines: string[] = [];
  lines.push(COUNTER_BACKUP_START);
  lines.push(`# ${backupSectionTitle("title", lang)}`);
  lines.push("");
  const slotNumbers = new Map<string, number>();
  for (let i = 0; i < Math.min(MAX_SLOTS, snapshot.slotCount); i++) {
    const id = snapshot.slots[i];
    if (id && !slotNumbers.has(id)) slotNumbers.set(id, i + 1);
  }
  lines.push(`## ${backupSectionTitle("countdown", lang)}`);
  if (countdowns.length) {
    for (const ev of countdowns) {
      lines.push(
        eventHumanLine(
          ev,
          lang,
          opts.resolveDaily,
          opts.resolveNoteLink,
          slotNumbers.get(ev.id),
        ),
      );
    }
  } else {
    lines.push(lang === "ru" ? "_Нет событий._" : "_No events._");
  }
  lines.push("");
  lines.push(`## ${backupSectionTitle("countup", lang)}`);
  if (countups.length) {
    for (const ev of countups) {
      lines.push(
        eventHumanLine(
          ev,
          lang,
          opts.resolveDaily,
          opts.resolveNoteLink,
          slotNumbers.get(ev.id),
        ),
      );
    }
  } else {
    lines.push(lang === "ru" ? "_Нет событий._" : "_No events._");
  }
  lines.push("");
  lines.push(`## ${backupSectionTitle("archive", lang)}`);
  if (archived.length) {
    for (const ev of archived) {
      lines.push(
        eventHumanLine(ev, lang, opts.resolveDaily, opts.resolveNoteLink),
      );
    }
  } else {
    lines.push(lang === "ru" ? "_Нет событий._" : "_No events._");
  }
  lines.push("");
  lines.push("```json");
  lines.push(serializeCounterSnapshot(snapshot));
  lines.push("```");
  lines.push(COUNTER_BACKUP_END);
  return lines.join("\n");
}

export interface IExtractedBackup {
  found: boolean;
  block: string | null;
  start: number;
  end: number;
  hash: string | null;
  snapshot: ICounterBackupSnapshot | null;
  error: CounterSnapshotError | "none" | null;
  count: number;
  countdownCount: number;
  countupCount: number;
  archivedCount: number;
}

function countOccurrences(text: string, needle: string): number {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at < 0) break;
    count++;
    from = at + needle.length;
  }
  return count;
}

/** Parse a marked block from arbitrary Markdown; never throws. */
export function extractCounterBackup(content: string, configDir = ""): IExtractedBackup {
  const empty: IExtractedBackup = {
    found: false,
    block: null,
    start: -1,
    end: -1,
    hash: null,
    snapshot: null,
    error: "none",
    count: 0,
    countdownCount: 0,
    countupCount: 0,
    archivedCount: 0,
  };
  if (typeof content !== "string") return empty;
  const starts = countOccurrences(content, COUNTER_BACKUP_START);
  const ends = countOccurrences(content, COUNTER_BACKUP_END);
  if (starts === 0 && ends === 0) return empty;
  if (starts !== 1 || ends !== 1) {
    return { ...empty, found: true, error: starts > 1 || ends > 1 ? "duplicate" : "marker", count: starts };
  }
  const start = content.indexOf(COUNTER_BACKUP_START);
  const endMarker = content.indexOf(COUNTER_BACKUP_END);
  if (endMarker < start) {
    return { ...empty, found: true, error: "marker", count: starts };
  }
  const end = endMarker + COUNTER_BACKUP_END.length;
  const block = content.slice(start, end);
  if (block.length > MAX_COUNTER_BACKUP_BYTES) {
    return { ...empty, found: true, error: "limit", block, start, end, count: starts };
  }
  const hash = counterBlockHash(block);
  const fence = /```json\s*\n([\s\S]*?)\n```/.exec(block);
  if (!fence) {
    return { ...empty, found: true, error: "json", block, start, end, hash, count: starts };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fence[1]);
  } catch {
    return { ...empty, found: true, error: "json", block, start, end, hash, count: starts };
  }
  const checked = validateCounterSnapshot(raw, configDir);
  if (checked.ok === false) {
    return {
      ...empty,
      found: true,
      error: checked.error,
      block,
      start,
      end,
      hash,
      count: starts,
    };
  }
  const snap = checked.snapshot;
  return {
    found: true,
    block,
    start,
    end,
    hash,
    snapshot: snap,
    error: null,
    count: starts,
    countdownCount: snap.events.filter((e) => e.kind === "countdown" && !e.archived).length,
    countupCount: snap.events.filter((e) => e.kind === "countup" && !e.archived).length,
    archivedCount: snap.events.filter((e) => e.archived).length,
  };
}

/** Replace only the marked block, keeping all user text before/after it. */
export function replaceCounterBackupBlock(content: string, block: string): string | null {
  if (typeof content !== "string") return null;
  const starts = countOccurrences(content, COUNTER_BACKUP_START);
  const ends = countOccurrences(content, COUNTER_BACKUP_END);
  if (starts !== 1 || ends !== 1) return null;
  const start = content.indexOf(COUNTER_BACKUP_START);
  const endMarker = content.indexOf(COUNTER_BACKUP_END);
  if (endMarker < start) return null;
  const end = endMarker + COUNTER_BACKUP_END.length;
  return content.slice(0, start) + block + content.slice(end);
}

/** Append a marked block to an existing file without touching its text. */
export function appendCounterBackupBlock(content: string, block: string): string {
  if (!content) return block;
  const trimmed = content.replace(/\s+$/, "");
  return `${trimmed}\n\n${block}\n`;
}

export function newCounterBackupFileContent(block: string): string {
  return `${block}\n`;
}

export interface ICounterBackupPreview {
  countdownCount: number;
  countupCount: number;
  archivedCount: number;
  added: string[];
  replaced: string[];
  conflicts: string[];
}

export function previewCounterRestore(
  current: CounterEvent[],
  incoming: CounterEvent[],
): ICounterBackupPreview {
  const cur = new Map(current.map((e) => [e.id, e]));
  const added: string[] = [];
  const replaced: string[] = [];
  const conflicts: string[] = [];
  let countdownCount = 0;
  let countupCount = 0;
  let archivedCount = 0;
  for (const ev of incoming) {
    if (ev.archived) archivedCount++;
    else if (ev.kind === "countdown") countdownCount++;
    else countupCount++;
    const old = cur.get(ev.id);
    if (!old) {
      added.push(ev.id);
    } else if (JSON.stringify(old) !== JSON.stringify(ev)) {
      conflicts.push(ev.id);
      replaced.push(ev.id);
    }
  }
  return { countdownCount, countupCount, archivedCount, added, replaced, conflicts };
}

export type RestoreStrategy = "merge" | "preferIncoming" | "replace";

export interface IRestoreResult {
  settings: IDayCountersSettings;
  preRestore: ICounterBackupSnapshot | null;
}

/**
 * Apply a snapshot to current settings. Only the Day Counters fields are
 * touched. Merge adds new IDs, keeps current on conflicts, cleans slot refs;
 * preferIncoming replaces conflicting events; replace swaps the whole catalog
 * and keeps a copy of the previous one in preRestore.
 */
export function applyCounterRestore(
  current: IDayCountersSettings,
  snapshot: ICounterBackupSnapshot,
  strategy: RestoreStrategy,
  today: string,
  configDir = "",
): IRestoreResult {
  const merged = new Map<string, CounterEvent>();
  if (strategy !== "replace") {
    for (const ev of current.events) merged.set(ev.id, ev);
  }
  for (const ev of snapshot.events) {
    if (strategy === "replace") {
      merged.set(ev.id, { ...ev });
    } else if (!merged.has(ev.id)) {
      merged.set(ev.id, { ...ev });
    } else if (strategy === "preferIncoming") {
      merged.set(ev.id, { ...ev });
    }
  }
  let events = orderedCounters(Array.from(merged.values())).map((e, i) => ({ ...e, order: i }));
  events = events.slice(0, MAX_COUNTER_EVENTS);

  let base: IDayCountersSettings;
  if (strategy === "replace") {
    base = {
      ...current,
      events,
      slotCount: snapshot.slotCount,
      slots: snapshot.slots.slice(0, MAX_SLOTS),
      align: snapshot.align,
      style: snapshot.style,
      labelFormat: snapshot.labelFormat,
      timeFormat: snapshot.timeFormat,
      widgetPlacement: snapshot.widgetPlacement,
      showInSidebar: snapshot.showInSidebar,
      showInFullCalendar: snapshot.showInFullCalendar,
      collapsed: snapshot.collapsed,
      collapsedFull: snapshot.collapsedFull,
    };
  } else {
    // Merge keeps current slots, but fills empty slots from the backup when
    // the referenced event exists after merging (no duplicates).
    const activeIds = new Set(events.filter((e) => !e.archived).map((e) => e.id));
    const slots: Array<string | null> = [null, null, null, null, null];
    const used = new Set<string>();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const cur = current.slots[i] ?? null;
      if (cur && activeIds.has(cur) && !used.has(cur)) {
        slots[i] = cur;
        used.add(cur);
      }
    }
    for (let i = 0; i < MAX_SLOTS; i++) {
      if (slots[i]) continue;
      const inc = snapshot.slots[i] ?? null;
      if (inc && activeIds.has(inc) && !used.has(inc)) {
        slots[i] = inc;
        used.add(inc);
      }
    }
    base = {
      ...current,
      events,
      slots,
    };
  }

  // Re-sanitise slots against active events and validate enum fields.
  const safe = sanitizeDayCounters(
    {
      ...base,
      align: COUNTER_ALIGNS.includes(base.align) ? base.align : "center",
      style: COUNTER_STYLES.includes(base.style) ? base.style : "minimal",
      labelFormat: COUNTER_LABEL_FORMATS.includes(base.labelFormat)
        ? base.labelFormat
        : "emoji-title",
      timeFormat: COUNTER_TIME_FORMATS.includes(base.timeFormat) ? base.timeFormat : "days",
      widgetPlacement: COUNTER_WIDGET_PLACEMENTS.includes(base.widgetPlacement)
        ? base.widgetPlacement
        : "auto",
    },
    configDir,
  );
  void today;
  return {
    settings: {
      ...safe,
      // Preserve mirror configuration and preRestore from the current settings.
      mirrorEnabled: current.mirrorEnabled,
      mirrorPath: current.mirrorPath,
      mirrorHash: current.mirrorHash,
      mirrorSavedAt: current.mirrorSavedAt,
      preRestore:
        strategy === "replace" ? buildCounterSnapshot(current) : current.preRestore,
    },
    preRestore: strategy === "replace" ? buildCounterSnapshot(current) : current.preRestore,
  };
}

/** Build settings from a snapshot for tests / preview (no vault). */
export function snapshotToDayCountersSettings(
  snapshot: ICounterBackupSnapshot,
  current: IDayCountersSettings,
): IDayCountersSettings {
  return {
    ...current,
    events: snapshot.events.map((e, i) => ({ ...e, order: i })),
    slotCount: snapshot.slotCount,
    slots: Array.from({ length: MAX_SLOTS }, (_, i) => snapshot.slots[i] ?? null),
    align: snapshot.align,
    style: snapshot.style,
    labelFormat: snapshot.labelFormat,
    timeFormat: snapshot.timeFormat,
    widgetPlacement: snapshot.widgetPlacement,
    showInSidebar: snapshot.showInSidebar,
    showInFullCalendar: snapshot.showInFullCalendar,
    collapsed: snapshot.collapsed,
    collapsedFull: snapshot.collapsedFull,
  };
}
