/**
 * Day Counters: pure model, calendar-date math, recurrence, states,
 * formatting, slots and sanitising. No Obsidian API and no global moment
 * locale changes (date math uses civil dates via UTC day numbers, so DST
 * never changes the result).
 */
import { IMPORTANT_COLORS, isCustomColor } from "./important";
import type { PresetColor } from "./important";
import { sanitizeVaultPath } from "./paths";
import { isOneOf, isRecord } from "./unknown";
import type { ICounterBackupSnapshot } from "./counterBackup";

export type CounterKind = "countdown" | "countup";
export type CounterColor = PresetColor | `#${string}`;
export type CounterDisplayFormat = "inherit" | "days" | "expanded";
export type CountdownRepeat = "none" | "monthly" | "yearly" | "weekly" | "everyNDays";
export type CountdownAfterReach = "archive" | "countup";
export type CounterAlign = "left" | "center" | "right";
export type CounterStyle = "minimal" | "chips" | "cards";
export type CounterLabelFormat = "emoji" | "emoji-title" | "title";
export type CounterTimeFormat = "days" | "expanded";
export type CounterSort = "manual" | "date" | "days";
export type CounterWidgetPlacement = "auto" | "above" | "below";
export type CounterLang = "en" | "ru";

export const COUNTER_KINDS: readonly CounterKind[] = ["countdown", "countup"];
export const COUNTER_DISPLAY_FORMATS: readonly CounterDisplayFormat[] = [
  "inherit",
  "days",
  "expanded",
];
export const COUNTDOWN_REPEATS: readonly CountdownRepeat[] = [
  "none",
  "monthly",
  "yearly",
  "weekly",
  "everyNDays",
];
export const COUNTDOWN_AFTER_REACH: readonly CountdownAfterReach[] = ["archive", "countup"];
export const COUNTER_ALIGNS: readonly CounterAlign[] = ["left", "center", "right"];
export const COUNTER_STYLES: readonly CounterStyle[] = ["minimal", "chips", "cards"];
export const COUNTER_LABEL_FORMATS: readonly CounterLabelFormat[] = ["emoji", "emoji-title", "title"];
export const COUNTER_TIME_FORMATS: readonly CounterTimeFormat[] = ["days", "expanded"];
export const COUNTER_SORTS: readonly CounterSort[] = ["manual", "date", "days"];
export const COUNTER_WIDGET_PLACEMENTS: readonly CounterWidgetPlacement[] = [
  "auto",
  "above",
  "below",
];

export const MAX_COUNTER_EVENTS = 1000;
export const MAX_SLOTS = 5;
/** Auto/sidebar-header placement shows at most the first three slots. */
export const AUTO_VISIBLE_SLOTS = 3;
export const MAX_COUNTER_TITLE = 200;
export const MAX_COUNTER_EMOJI = 16;
export const MAX_REPEAT_EVERY = 3660;
export const COUNTER_LIMITS = {
  events: MAX_COUNTER_EVENTS,
  title: MAX_COUNTER_TITLE,
  emoji: MAX_COUNTER_EMOJI,
  id: 40,
  repeatEvery: MAX_REPEAT_EVERY,
} as const;

const COUNTER_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;

export interface ICounterBase {
  id: string;
  title: string;
  /** Original anchor date in ISO YYYY-MM-DD (stored as a calendar date). */
  date: string;
  emoji: string;
  color: CounterColor | null;
  /** Vault-relative path of an optional linked Markdown note. */
  notePath: string | null;
  archived: boolean;
  pinned: boolean;
  /** Manual order (0-based, kept across save/reload). */
  order: number;
  displayFormat: CounterDisplayFormat;
}

export interface ICountdownEvent extends ICounterBase {
  kind: "countdown";
  repeat: CountdownRepeat;
  repeatEvery: number;
  afterReach: CountdownAfterReach;
}

export interface ICountupEvent extends ICounterBase {
  kind: "countup";
}

export type CounterEvent = ICountdownEvent | ICountupEvent;

export interface IDayCountersSettings {
  events: CounterEvent[];
  slotCount: number;
  /** Always length 5; only visible slots (up to 3 in Auto) are displayed. */
  slots: Array<string | null>;
  align: CounterAlign;
  style: CounterStyle;
  labelFormat: CounterLabelFormat;
  timeFormat: CounterTimeFormat;
  /** Where the sidebar widget goes: auto (header preferred), above or below grid. */
  widgetPlacement: CounterWidgetPlacement;
  showInSidebar: boolean;
  showInFullCalendar: boolean;
  collapsed: boolean;
  collapsedFull: boolean;
  mirrorEnabled: boolean;
  mirrorPath: string;
  /** Hash of the generated block last written to the meta note. */
  mirrorHash: string;
  mirrorSavedAt: string;
  /** Copy of the catalog before the last full restore (undo). */
  preRestore: ICounterBackupSnapshot | null;
}

export function defaultDayCountersSettings(): IDayCountersSettings {
  return {
    events: [],
    slotCount: 1,
    slots: [null, null, null, null, null],
    align: "center",
    style: "minimal",
    labelFormat: "emoji-title",
    timeFormat: "days",
    widgetPlacement: "auto",
    showInSidebar: false,
    showInFullCalendar: false,
    collapsed: false,
    collapsedFull: false,
    mirrorEnabled: false,
    mirrorPath: "",
    mirrorHash: "",
    mirrorSavedAt: "",
    preRestore: null,
  };
}

// ---------- strict ISO dates / civil day math ----------

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DAY = 86400000;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
}

export interface ICivilDate {
  y: number;
  m: number;
  d: number;
}

export function isoToCivil(iso: unknown): ICivilDate | null {
  if (typeof iso !== "string") return null;
  const m = ISO_RE.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1000 || y > 9999 || mo < 1 || mo > 12 || d < 1) return null;
  if (d > daysInMonth(y, mo)) return null;
  return { y, m: mo, d };
}

export function isValidIsoDate(v: unknown): v is string {
  return isoToCivil(v) !== null;
}

/** Strict ISO date or null. */
export function parseIsoDate(v: unknown): string | null {
  const c = isoToCivil(v);
  return c ? formatIso(c.y, c.m, c.d) : null;
}

export function formatIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function civilToDayNumber(c: ICivilDate): number {
  return Math.floor(Date.UTC(c.y, c.m - 1, c.d) / MS_DAY);
}

function dayNumberToCivil(n: number): ICivilDate {
  const dt = new Date(n * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** Whole calendar days from `fromIso` to `toIso` (positive if to is later). */
export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = isoToCivil(fromIso);
  const b = isoToCivil(toIso);
  if (!a || !b) return NaN;
  return civilToDayNumber(b) - civilToDayNumber(a);
}

export function addDaysIso(iso: string, days: number): string | null {
  const c = isoToCivil(iso);
  if (!c || !Number.isFinite(days)) return null;
  const r = dayNumberToCivil(civilToDayNumber(c) + Math.trunc(days));
  return formatIso(r.y, r.m, r.d);
}

/** Clamp day to the last day of the month and add months; anchor day is kept by caller. */
export function addMonthsClamped(iso: string, months: number): string | null {
  const c = isoToCivil(iso);
  if (!c) return null;
  const total = c.y * 12 + (c.m - 1) + Math.trunc(months);
  if (!Number.isFinite(total)) return null;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  if (y < 1000 || y > 9999) return null;
  return formatIso(y, m, Math.min(c.d, daysInMonth(y, m)));
}

export function addYearsClamped(iso: string, years: number): string | null {
  return addMonthsClamped(iso, Math.trunc(years) * 12);
}

/** Local calendar date of a JS Date (never UTC). */
export function todayIso(now: Date = new Date()): string {
  return formatIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// ---------- recurrence ----------

/**
 * Next occurrence on or after `today`. A future anchor is returned first
 * (cycles are never counted before the first event). Monthly/yearly
 * occurrences clamp to the last day of a short month while keeping the
 * anchor day (31 Jan -> 28/29 Feb -> 31 Mar; 29 Feb stays 29 Feb).
 */
export function nextCountdownOccurrence(
  event: Pick<ICountdownEvent, "date" | "repeat" | "repeatEvery">,
  today: string,
): string | null {
  const anchor = parseIsoDate(event.date);
  const day = parseIsoDate(today);
  if (!anchor || !day) return null;
  if (event.repeat === "none" || day <= anchor) return anchor;
  const a = isoToCivil(anchor);
  const t = isoToCivil(day);
  if (!a || !t) return null;
  if (event.repeat === "yearly") {
    let years = t.y - a.y;
    if (years < 0) return anchor;
    let occ = addYearsClamped(anchor, years);
    if (occ && occ < day) {
      years++;
      occ = addYearsClamped(anchor, years);
    }
    return occ;
  }
  if (event.repeat === "monthly") {
    let months = (t.y - a.y) * 12 + (t.m - a.m);
    if (months < 0) return anchor;
    let occ = addMonthsClamped(anchor, months);
    if (occ && occ < day) {
      months++;
      occ = addMonthsClamped(anchor, months);
    }
    return occ;
  }
  const stepDays = event.repeat === "weekly" ? 7 : clampRepeatEvery(event.repeatEvery);
  const delta = diffDaysIso(anchor, day);
  if (!Number.isFinite(delta) || delta <= 0) return anchor;
  const k = Math.ceil(delta / stepDays);
  return addDaysIso(anchor, k * stepDays);
}

export function clampRepeatEvery(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_REPEAT_EVERY, Math.max(1, Math.round(n)));
}

// ---------- resolved states ----------

export type CounterStatus = "upcoming" | "today" | "passed" | "counting" | "notStarted" | "archived";

export interface IResolvedCounter {
  event: CounterEvent;
  /** Effective direction for display (a passed countdown may show countup). */
  direction: CounterKind;
  status: CounterStatus;
  archived: boolean;
  /** Absolute number of calendar days (0 = today). */
  days: number;
  /** Countdown: next/target date. Countup: anchor date. */
  targetDate: string;
  originalKind: CounterKind;
}

/** True when a one-time countdown should be archived automatically. */
export function isAutoArchived(event: CounterEvent, today: string): boolean {
  if (event.kind !== "countdown" || event.repeat !== "none" || event.afterReach !== "archive") {
    return false;
  }
  return isValidIsoDate(today) && today > event.date;
}

export function resolveCounter(event: CounterEvent, today: string): IResolvedCounter {
  const day = parseIsoDate(today) ?? todayIso();
  if (event.kind === "countup") {
    const archived = event.archived;
    const diff = diffDaysIso(event.date, day);
    if (archived) {
      return {
        event,
        direction: "countup",
        status: "archived",
        archived: true,
        days: Math.max(0, diff),
        targetDate: event.date,
        originalKind: "countup",
      };
    }
    if (diff >= 0) {
      return {
        event,
        direction: "countup",
        status: "counting",
        archived: false,
        days: diff,
        targetDate: event.date,
        originalKind: "countup",
      };
    }
    return {
      event,
      direction: "countup",
      status: "notStarted",
      archived: false,
      days: Math.abs(diff),
      targetDate: event.date,
      originalKind: "countup",
    };
  }
  // countdown
  if (event.archived) {
    return {
      event,
      direction: "countdown",
      status: "archived",
      archived: true,
      days: Math.max(0, diffDaysIso(event.date, day)),
      targetDate: event.date,
      originalKind: "countdown",
    };
  }
  if (event.repeat !== "none") {
    const target = nextCountdownOccurrence(event, day) ?? event.date;
    const days = Math.max(0, diffDaysIso(day, target));
    return {
      event,
      direction: "countdown",
      status: days === 0 ? "today" : "upcoming",
      archived: false,
      days,
      targetDate: target,
      originalKind: "countdown",
    };
  }
  if (day <= event.date) {
    const days = Math.max(0, diffDaysIso(day, event.date));
    return {
      event,
      direction: "countdown",
      status: days === 0 ? "today" : "upcoming",
      archived: false,
      days,
      targetDate: event.date,
      originalKind: "countdown",
    };
  }
  // passed one-time countdown
  if (event.afterReach === "countup") {
    return {
      event,
      direction: "countup",
      status: "passed",
      archived: false,
      days: Math.max(0, diffDaysIso(event.date, day)),
      targetDate: event.date,
      originalKind: "countdown",
    };
  }
  return {
    event,
    direction: "countdown",
    status: "archived",
    archived: true,
    days: Math.max(0, diffDaysIso(event.date, day)),
    targetDate: event.date,
    originalKind: "countdown",
  };
}

export function isEffectivelyArchived(event: CounterEvent, today: string): boolean {
  return event.archived || isAutoArchived(event, today);
}

/**
 * Idempotent automatic transitions: one-time countdowns withafterReach
 * "archive" become archived from the next calendar day. Also drops slot
 * references to missing/archived/duplicate events. Pure; returns the same
 * object reference when nothing changes.
 */
export function reconcileCounters(
  settings: IDayCountersSettings,
  today: string,
): { settings: IDayCountersSettings; changed: boolean } {
  let changed = false;
  const events = settings.events.map((ev) => {
    if (!ev.archived && isAutoArchived(ev, today)) {
      changed = true;
      return { ...ev, archived: true };
    }
    return ev;
  });
  const ids = new Set(events.filter((e) => !e.archived).map((e) => e.id));
  const slots = settings.slots.slice(0, MAX_SLOTS);
  const seen = new Set<string>();
  let slotsChanged = false;
  const nextSlots: Array<string | null> = [null, null, null, null, null];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const id = slots[i] ?? null;
    if (id && ids.has(id) && !seen.has(id)) {
      nextSlots[i] = id;
      seen.add(id);
    } else if (id !== null && nextSlots[i] === null) {
      slotsChanged = true;
    }
  }
  if (slotsChanged || nextSlots.some((v, i) => v !== (settings.slots[i] ?? null))) {
    changed = true;
  }
  return {
    settings: changed ? { ...settings, events, slots: nextSlots } : settings,
    changed,
  };
}

// ---------- formatting ----------

function pluralEn(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export function formatDaysCompact(n: number, lang: CounterLang): string {
  const v = Math.max(0, Math.trunc(n));
  return lang === "ru" ? `${v} д.` : `${v} d`;
}

export function formatDaysLong(n: number, lang: CounterLang): string {
  const v = Math.max(0, Math.trunc(n));
  if (lang === "ru") {
    return `${v} ${pluralRu(v, "день", "дня", "дней")}`;
  }
  return `${v} ${pluralEn(v, "day", "days")}`;
}

export function formatWeeksDays(n: number, lang: CounterLang): string {
  const total = Math.max(0, Math.trunc(n));
  const weeks = Math.floor(total / 7);
  const days = total % 7;
  const parts: string[] = [];
  if (lang === "ru") {
    if (weeks > 0) parts.push(`${weeks} ${pluralRu(weeks, "неделя", "недели", "недель")}`);
    if (days > 0 || weeks === 0) parts.push(`${days} ${pluralRu(days, "день", "дня", "дней")}`);
  } else {
    if (weeks > 0) parts.push(`${weeks} ${pluralEn(weeks, "week", "weeks")}`);
    if (days > 0 || weeks === 0) parts.push(`${days} ${pluralEn(days, "day", "days")}`);
  }
  return parts.join(" ");
}

export interface ICalendarBreakdown {
  years: number;
  months: number;
  days: number;
  totalDays: number;
}

/**
 * Calendar decomposition from `fromIso` to `toIso` (from <= to). A year is
 * the same month/day next year clamped to the month end (29 Feb -> 28 Feb);
 * months are calendar months clamped the same way; the rest is days.
 */
export function calendarBreakdown(fromIso: string, toIso: string): ICalendarBreakdown {
  const totalDays = Math.max(0, diffDaysIso(fromIso, toIso) || 0);
  if (totalDays === 0) return { years: 0, months: 0, days: 0, totalDays: 0 };
  const from = isoToCivil(fromIso);
  const to = isoToCivil(toIso);
  if (!from || !to || fromIso > toIso) {
    return { years: 0, months: 0, days: totalDays, totalDays };
  }
  let years = to.y - from.y;
  let cursor = addYearsClamped(fromIso, years) ?? fromIso;
  while (years > 0 && cursor > toIso) {
    years--;
    cursor = addYearsClamped(fromIso, years) ?? fromIso;
  }
  const cursorCivil = isoToCivil(cursor);
  if (!cursorCivil) {
    return { years: 0, months: 0, days: totalDays, totalDays };
  }
  let months = (to.y - cursorCivil.y) * 12 + (to.m - cursorCivil.m);
  let next = addMonthsClamped(cursor, months) ?? cursor;
  while (months > 0 && next > toIso) {
    months--;
    next = addMonthsClamped(cursor, months) ?? cursor;
  }
  const days = Math.max(0, diffDaysIso(next, toIso));
  return { years, months, days, totalDays };
}

export function formatCalendarBreakdown(b: ICalendarBreakdown, lang: CounterLang): string {
  const parts: string[] = [];
  if (lang === "ru") {
    if (b.years > 0) parts.push(`${b.years} ${pluralRu(b.years, "год", "года", "лет")}`);
    if (b.months > 0) parts.push(`${b.months} ${pluralRu(b.months, "месяц", "месяца", "месяцев")}`);
    if (b.days > 0 || !parts.length) {
      parts.push(`${b.days} ${pluralRu(b.days, "день", "дня", "дней")}`);
    }
  } else {
    if (b.years > 0) parts.push(`${b.years} ${pluralEn(b.years, "year", "years")}`);
    if (b.months > 0) parts.push(`${b.months} ${pluralEn(b.months, "month", "months")}`);
    if (b.days > 0 || !parts.length) {
      parts.push(`${b.days} ${pluralEn(b.days, "day", "days")}`);
    }
  }
  return parts.join(" ");
}

function todayWord(lang: CounterLang): string {
  return lang === "ru" ? "Сегодня" : "Today";
}

export function formatCounterCompact(r: IResolvedCounter, lang: CounterLang): string {
  if (r.status === "archived") return lang === "ru" ? "В архиве" : "Archived";
  if (r.direction === "countdown") {
    if (r.status === "today" || r.days === 0) return todayWord(lang);
    return formatDaysCompact(r.days, lang);
  }
  if (r.status === "notStarted") {
    return lang === "ru"
      ? `через ${formatDaysCompact(r.days, lang)}`
      : `in ${formatDaysCompact(r.days, lang)}`;
  }
  return formatDaysCompact(r.days, lang);
}

/**
 * Persistent compact header value: signed calendar days with localized d/д.
 * Countdown = minus, countup = plus; zero is shown as plain 0 (never -0/+0).
 */
export function formatCompactSignedDays(r: IResolvedCounter, lang: CounterLang): string {
  if (r.status === "archived") return lang === "ru" ? "архив" : "archive";
  const n = Math.max(0, Math.trunc(r.days));
  const unit = lang === "ru" ? " д" : "d";
  if (n === 0) return `0${unit}`;
  return r.direction === "countdown" ? `−${n}${unit}` : `+${n}${unit}`;
}

export function formatCounterExpanded(r: IResolvedCounter, lang: CounterLang): string {
  if (r.status === "archived") return formatCounterCompact(r, lang);
  if (r.direction === "countdown") {
    if (r.status === "today" || r.days === 0) return `${todayWord(lang)} · ${r.targetDate}`;
    return `${formatDaysLong(r.days, lang)} · ${r.targetDate}`;
  }
  if (r.status === "notStarted") {
    const until = formatCalendarBreakdown(
      calendarBreakdown(todayFromResolved(r), r.targetDate),
      lang,
    );
    return lang === "ru"
      ? `начнётся через ${until} (${r.targetDate})`
      : `starts in ${until} (${r.targetDate})`;
  }
  const today = todayFromResolved(r);
  return formatCalendarBreakdown(calendarBreakdown(r.targetDate, today), lang);
}

/** Derive "today" back from a resolved state (target anchor + days + direction). */
function todayFromResolved(r: IResolvedCounter): string {
  if (r.direction === "countdown" && (r.status === "upcoming" || r.status === "today")) {
    return addDaysIso(r.targetDate, -r.days) ?? r.targetDate;
  }
  if (r.direction === "countup" && r.status === "notStarted") {
    return addDaysIso(r.targetDate, -r.days) ?? r.targetDate;
  }
  return addDaysIso(r.targetDate, r.days) ?? r.targetDate;
}

export function formatCounterFor(
  r: IResolvedCounter,
  format: CounterDisplayFormat,
  globalTime: CounterTimeFormat,
  lang: CounterLang,
): string {
  const effective = format === "inherit" ? globalTime : format;
  return effective === "expanded" ? formatCounterExpanded(r, lang) : formatCounterCompact(r, lang);
}

/**
 * Widget value formatting: Days keeps the signed compact form (-3d/+5d),
 * Expanded uses the calendar breakdown / explicit date. A per-event
 * displayFormat overrides the global Time format setting.
 */
export function formatWidgetCounterValue(
  r: IResolvedCounter,
  format: CounterDisplayFormat,
  globalTime: CounterTimeFormat,
  lang: CounterLang,
): string {
  const effective = format === "inherit" ? globalTime : format;
  return effective === "expanded"
    ? formatCounterExpanded(r, lang)
    : formatCompactSignedDays(r, lang);
}

/**
 * Manager card main value: adds explicit direction signs to active day values
 * (countdown −3 d, countup +992 d) while preserving zero/today, future
 * countups, archived events, repeats and expanded calendar/time formats.
 */
export function formatCounterCardValue(
  r: IResolvedCounter,
  format: CounterDisplayFormat,
  globalTime: CounterTimeFormat,
  lang: CounterLang,
): string {
  const effective = format === "inherit" ? globalTime : format;
  if (effective === "expanded") return formatCounterExpanded(r, lang);
  if (r.status === "archived") return formatCounterCompact(r, lang);
  if (r.direction === "countdown") {
    if (r.status === "today" || r.days === 0) return formatCounterCompact(r, lang);
    return `−${formatDaysCompact(r.days, lang)}`;
  }
  if (r.status === "notStarted") return formatCounterCompact(r, lang);
  if (r.days === 0) return formatDaysCompact(0, lang);
  return `+${formatDaysCompact(r.days, lang)}`;
}

/** Manager details: total days, full weeks + days, calendar years/months/days. */
export function formatCounterDetails(r: IResolvedCounter, lang: CounterLang): {
  days: string;
  weeks: string;
  calendar: string;
} {
  const days = formatDaysLong(r.days, lang);
  const weeks = formatWeeksDays(r.days, lang);
  if (r.direction === "countup" && r.status === "notStarted") {
    const from = todayFromResolved(r);
    const calendar = formatCalendarBreakdown(calendarBreakdown(from, r.targetDate), lang);
    return { days, weeks, calendar };
  }
  if (r.direction === "countup" && r.status !== "notStarted") {
    const end = todayFromResolved(r);
    const calendar = formatCalendarBreakdown(calendarBreakdown(r.targetDate, end), lang);
    return { days, weeks, calendar };
  }
  if (r.direction === "countdown" && r.status !== "archived") {
    const calendar = formatCalendarBreakdown(
      calendarBreakdown(r.status === "today" ? r.targetDate : todayFromResolved(r), r.targetDate),
      lang,
    );
    return { days, weeks, calendar };
  }
  return { days, weeks, calendar: days };
}

export function repeatDescription(
  repeat: CountdownRepeat,
  every: number,
  lang: CounterLang,
): string {
  switch (repeat) {
    case "monthly":
      return lang === "ru" ? "ежемесячно" : "monthly";
    case "yearly":
      return lang === "ru" ? "ежегодно" : "yearly";
    case "weekly":
      return lang === "ru" ? "еженедельно" : "weekly";
    case "everyNDays": {
      const n = clampRepeatEvery(every);
      return lang === "ru"
        ? `каждые ${n} ${pluralRu(n, "день", "дня", "дней")}`
        : `every ${n} ${pluralEn(n, "day", "days")}`;
    }
    default:
      return lang === "ru" ? "однократно" : "once";
  }
}

// ---------- sanitising ----------

function str(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex -- strip C0 controls and DEL from persisted strings
  return v.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}

export function sanitizeCounterColor(v: unknown): CounterColor | null {
  if (v === null || v === undefined || v === "") return null;
  if ((IMPORTANT_COLORS as readonly unknown[]).includes(v)) return v as PresetColor;
  if (isCustomColor(v)) return v.toLowerCase() as `#${string}`;
  return null;
}

/** Split text into user-perceived characters (keeps ZWJ/modifier/VS sequences whole). */
export function splitGraphemes(text: string): string[] {
  if (typeof text !== "string" || text === "") return [];
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: "grapheme" },
      ) => { segment(input: string): Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Segmenter) {
    const seg = new Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(seg.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

/** Keep whole emoji sequences; never slice surrogate pairs or ZWJ sequences. */
export function sanitizeCounterEmoji(raw: unknown): string {
  if (typeof raw !== "string") return "";
  // eslint-disable-next-line no-control-regex -- strip C0 controls and DEL from persisted strings
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned) return "";
  return splitGraphemes(cleaned).slice(0, MAX_COUNTER_EMOJI).join("");
}

/** Label shown on a counter chip/card according to the label format setting. */
export function counterLabel(
  event: Pick<CounterEvent, "emoji" | "title">,
  format: CounterLabelFormat,
): string {
  if (format === "title") return event.title;
  if (format === "emoji") return event.emoji || event.title;
  return event.emoji ? `${event.emoji} ${event.title}` : event.title;
}

/** Split label according to labelFormat, keeping emoji/title as separate DOM parts. */
export function counterLabelParts(
  event: Pick<CounterEvent, "emoji" | "title">,
  format: CounterLabelFormat,
): { emoji: string | null; title: string | null } {
  if (format === "title") return { emoji: null, title: event.title };
  if (format === "emoji") {
    return event.emoji
      ? { emoji: event.emoji, title: null }
      : { emoji: null, title: event.title };
  }
  return event.emoji
    ? { emoji: event.emoji, title: event.title }
    : { emoji: null, title: event.title };
}

export function newCounterId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function uniqueId(raw: unknown, taken: Set<string>): string {
  let id = typeof raw === "string" && COUNTER_ID_RE.test(raw) ? raw : "";
  if (!id || taken.has(id)) {
    do {
      id = newCounterId();
    } while (taken.has(id));
  }
  taken.add(id);
  return id;
}

/** Light structural check for strict restore validation. */
export function validateCounterEventShape(raw: Record<string, unknown>): boolean {
  if (raw.kind === "countdown") {
    if (raw.repeat !== undefined && !isOneOf(raw.repeat, COUNTDOWN_REPEATS)) return false;
    if (raw.repeatEvery !== undefined) {
      if (typeof raw.repeatEvery !== "number" || !Number.isFinite(raw.repeatEvery)) return false;
      if (raw.repeatEvery < 1 || raw.repeatEvery > MAX_REPEAT_EVERY) return false;
    }
    if (raw.afterReach !== undefined && !isOneOf(raw.afterReach, COUNTDOWN_AFTER_REACH)) return false;
  }
  if (raw.displayFormat !== undefined && !isOneOf(raw.displayFormat, COUNTER_DISPLAY_FORMATS)) {
    return false;
  }
  if (raw.archived !== undefined && typeof raw.archived !== "boolean") return false;
  if (raw.pinned !== undefined && typeof raw.pinned !== "boolean") return false;
  if (raw.order !== undefined && (typeof raw.order !== "number" || !Number.isFinite(raw.order))) {
    return false;
  }
  return true;
}

/** One sanitised event, or null when the required title/date/kind is missing. */
export function sanitizeCounterEvent(  raw: unknown,
  takenIds: Set<string> = new Set(),
  configDir = "",
): CounterEvent | null {
  if (!isRecord(raw)) return null;
  const kind: CounterKind | null = raw.kind === "countdown" || raw.kind === "countup" ? raw.kind : null;
  if (!kind) return null;
  const title = str(raw.title, MAX_COUNTER_TITLE).trim();
  const date = parseIsoDate(raw.date);
  if (!title || !date) return null;
  const id = uniqueId(raw.id, takenIds);
  const safeNote = (() => {
    const p = typeof raw.notePath === "string" ? raw.notePath.trim() : "";
    if (!p) return null;
    const safe = sanitizeVaultPath(p, configDir);
    return safe && /\.md$/i.test(safe) ? safe : null;
  })();
  const base: ICounterBase = {
    id,
    title,
    date,
    emoji: sanitizeCounterEmoji(raw.emoji),
    color: sanitizeCounterColor(raw.color),
    notePath: safeNote,
    archived: raw.archived === true,
    pinned: raw.pinned === true,
    order: typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : 0,
    displayFormat: isOneOf(raw.displayFormat, COUNTER_DISPLAY_FORMATS)
      ? raw.displayFormat
      : "inherit",
  };
  if (kind === "countup") {
    return { ...base, kind: "countup" };
  }
  const repeat = isOneOf(raw.repeat, COUNTDOWN_REPEATS) ? raw.repeat : "none";
  const afterReach: CountdownAfterReach =
    repeat === "none" && isOneOf(raw.afterReach, COUNTDOWN_AFTER_REACH)
      ? raw.afterReach
      : "archive";
  return {
    ...base,
    kind: "countdown",
    repeat,
    repeatEvery: clampRepeatEvery(raw.repeatEvery),
    afterReach,
  };
}

function sanitizeOrderedEvents(raw: unknown, configDir: string): CounterEvent[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set<string>();
  const out: Array<{ ev: CounterEvent; rawOrder: number; index: number }> = [];
  raw.slice(0, MAX_COUNTER_EVENTS * 2).forEach((item, index) => {
    const rawOrder =
      isRecord(item) && typeof item.order === "number" && Number.isFinite(item.order)
        ? item.order
        : index;
    const ev = sanitizeCounterEvent(item, taken, configDir);
    if (ev && out.length < MAX_COUNTER_EVENTS) {
      out.push({ ev, rawOrder, index });
    }
  });
  out.sort((a, b) => a.rawOrder - b.rawOrder || a.index - b.index);
  return out.map((x, i) => ({ ...x.ev, order: i }));
}

/** Normalise slot count into the supported 1..MAX_SLOTS range. */
export function normalizeSlotCount(value: unknown): number {
  const raw = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 1;
  return Math.min(MAX_SLOTS, Math.max(1, raw));
}

/** Visible slots: Auto is capped at 3; Above/Below up to 5. */
export function sidebarVisibleSlotLimit(
  settings: Pick<IDayCountersSettings, "slotCount" | "widgetPlacement">,
): number {
  const count = normalizeSlotCount(settings.slotCount);
  return settings.widgetPlacement === "auto" ? Math.min(count, AUTO_VISIBLE_SLOTS) : count;
}

/** Auto always uses the minimal header look; Above/Below use the chosen style. */
export function effectiveCounterStyle(
  settings: Pick<IDayCountersSettings, "style" | "widgetPlacement">,
): CounterStyle {
  return settings.widgetPlacement === "auto" ? "minimal" : settings.style;
}

/** Auto alignment is determined by the header; Above/Below use the chosen alignment. */
export function effectiveCounterAlign(
  settings: Pick<IDayCountersSettings, "align" | "widgetPlacement">,
): CounterAlign {
  return settings.widgetPlacement === "auto" ? "left" : settings.align;
}

export function sanitizeDayCounters(raw: unknown, configDir = ""): IDayCountersSettings {
  const d = defaultDayCountersSettings();
  if (!isRecord(raw)) return d;
  const events = sanitizeOrderedEvents(raw.events, configDir);
  const activeIds = new Set(events.filter((e) => !e.archived).map((e) => e.id));
  const slotCountRaw = typeof raw.slotCount === "number" ? Math.round(raw.slotCount) : d.slotCount;
  const slotCount = normalizeSlotCount(Number.isFinite(slotCountRaw) ? slotCountRaw : 1);
  const rawSlots: unknown[] = Array.isArray(raw.slots) ? raw.slots : [];
  const slots: Array<string | null> = [null, null, null, null, null];
  const seen = new Set<string>();
  for (let i = 0; i < MAX_SLOTS; i++) {
    const id = rawSlots[i];
    if (typeof id === "string" && activeIds.has(id) && !seen.has(id)) {
      slots[i] = id;
      seen.add(id);
    }
  }
  const mirrorPathRaw = str(raw.mirrorPath, 512).trim();
  const mirrorPathSafe = mirrorPathRaw ? sanitizeVaultPath(mirrorPathRaw, configDir) : null;
  const mirrorPath = mirrorPathSafe && /\.md$/i.test(mirrorPathSafe) ? mirrorPathSafe : "";
  return {
    events,
    slotCount,
    slots,
    align: isOneOf(raw.align, COUNTER_ALIGNS) ? raw.align : d.align,
    style: isOneOf(raw.style, COUNTER_STYLES) ? raw.style : d.style,
    labelFormat: isOneOf(raw.labelFormat, COUNTER_LABEL_FORMATS)
      ? raw.labelFormat
      : d.labelFormat,
    timeFormat: isOneOf(raw.timeFormat, COUNTER_TIME_FORMATS) ? raw.timeFormat : d.timeFormat,
    widgetPlacement: isOneOf(raw.widgetPlacement, COUNTER_WIDGET_PLACEMENTS)
      ? raw.widgetPlacement
      : d.widgetPlacement,
    showInSidebar: raw.showInSidebar === true,
    showInFullCalendar: raw.showInFullCalendar === true,
    collapsed: raw.collapsed === true,
    collapsedFull: raw.collapsedFull === true,
    mirrorEnabled: raw.mirrorEnabled === true && mirrorPath !== "",
    mirrorPath,
    mirrorHash: str(raw.mirrorHash, 128).trim(),
    mirrorSavedAt: str(raw.mirrorSavedAt, 40).trim(),
    preRestore: null,
  };
}

// ---------- CRUD, order, slots ----------

export function emptyCounterEvent(kind: CounterKind, today: string, order = 0): CounterEvent {
  const base: ICounterBase = {
    id: newCounterId(),
    title: "",
    date: isValidIsoDate(today) ? today : todayIso(),
    emoji: "",
    color: null,
    notePath: null,
    archived: false,
    pinned: false,
    order,
    displayFormat: "inherit",
  };
  if (kind === "countup") {
    return { ...base, kind: "countup" };
  }
  return { ...base, kind: "countdown", repeat: "none", repeatEvery: 1, afterReach: "archive" };
}

/** Switch direction preserving id/title/date/color/note; incompatible fields reset. */
export function changeCounterKind(event: CounterEvent, kind: CounterKind): CounterEvent {
  if (event.kind === kind) return event;
  const base: ICounterBase = {
    id: event.id,
    title: event.title,
    date: event.date,
    emoji: event.emoji,
    color: event.color,
    notePath: event.notePath,
    archived: event.archived,
    pinned: event.pinned,
    order: event.order,
    displayFormat: event.displayFormat,
  };
  if (kind === "countup") {
    return { ...base, kind: "countup" };
  }
  return { ...base, kind: "countdown", repeat: "none", repeatEvery: 1, afterReach: "archive" };
}

export function addCounterEvent(events: CounterEvent[], event: CounterEvent): CounterEvent[] {
  if (events.length >= MAX_COUNTER_EVENTS) return events.slice();
  const order = events.reduce((m, e) => Math.max(m, e.order), -1) + 1;
  return [...events, { ...event, order }];
}

export function updateCounterEvent(events: CounterEvent[], event: CounterEvent): CounterEvent[] {
  return events.map((e) => (e.id === event.id ? { ...event, order: e.order } : e));
}

export function deleteCounterEvent(events: CounterEvent[], id: string): CounterEvent[] {
  return events
    .filter((e) => e.id !== id)
    .sort((a, b) => a.order - b.order)
    .map((e, i) => ({ ...e, order: i }));
}

export function setCounterArchived(events: CounterEvent[], id: string, archived: boolean): CounterEvent[] {
  return events.map((e) => (e.id === id ? { ...e, archived } : e));
}

export function setCounterPinned(events: CounterEvent[], id: string, pinned: boolean): CounterEvent[] {
  return events.map((e) => (e.id === id ? { ...e, pinned } : e));
}

export function orderedCounters(events: CounterEvent[]): CounterEvent[] {
  return events.slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function moveCounterOrder(events: CounterEvent[], id: string, dir: -1 | 1): CounterEvent[] {
  const list = orderedCounters(events);
  const i = list.findIndex((e) => e.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return orderedCounters(events);
  [list[i], list[j]] = [list[j], list[i]];
  return list.map((e, idx) => ({ ...e, order: idx }));
}

export function reorderCounterIds(events: CounterEvent[], idsInOrder: string[]): CounterEvent[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const out: CounterEvent[] = [];
  for (const id of idsInOrder) {
    const ev = byId.get(id);
    if (ev && !seen.has(id)) {
      out.push(ev);
      seen.add(id);
    }
  }
  for (const ev of orderedCounters(events)) {
    if (!seen.has(ev.id)) out.push(ev);
  }
  return out.map((e, i) => ({ ...e, order: i }));
}

export function sortCounters(
  events: CounterEvent[],
  by: CounterSort,
  today: string,
  pinnedFirst = false,
): CounterEvent[] {
  const list = orderedCounters(events);
  if (by === "manual" && !pinnedFirst) return list;
  const resolved = new Map(events.map((e) => [e.id, resolveCounter(e, today)]));
  return list.sort((a, b) => {
    if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (by === "date") {
      return a.date.localeCompare(b.date) || a.order - b.order;
    }
    if (by === "days") {
      return (
        (resolved.get(a.id)?.days ?? 0) - (resolved.get(b.id)?.days ?? 0) || a.order - b.order
      );
    }
    return a.order - b.order;
  });
}

/** Events shown for the visible slots, in slot order (invalid/archived filtered). */
export function slotEvents(
  settings: IDayCountersSettings,
  today?: string,
  maxVisible: number = MAX_SLOTS,
): Array<{ slot: number; event: CounterEvent }> {
  const byId = new Map(settings.events.map((e) => [e.id, e]));
  const out: Array<{ slot: number; event: CounterEvent }> = [];
  const seen = new Set<string>();
  const cap =
    typeof maxVisible === "number" && Number.isFinite(maxVisible)
      ? Math.max(0, Math.round(maxVisible))
      : MAX_SLOTS;
  const visible = Math.min(MAX_SLOTS, sidebarVisibleSlotLimit(settings), cap);
  for (let i = 0; i < visible; i++) {
    const id = settings.slots[i];
    if (!id || seen.has(id)) continue;
    const ev = byId.get(id);
    if (!ev || ev.archived) continue;
    if (today && isAutoArchived(ev, today)) continue;
    seen.add(id);
    out.push({ slot: i, event: ev });
  }
  return out;
}

export function assignSlot(
  settings: IDayCountersSettings,
  slotIndex: number,
  eventId: string | null,
): IDayCountersSettings {
  if (slotIndex < 0 || slotIndex >= MAX_SLOTS) return settings;
  const slots: Array<string | null> = [null, null, null, null, null];
  for (let i = 0; i < MAX_SLOTS; i++) {
    slots[i] = settings.slots[i] ?? null;
  }
  if (eventId) {
    const ev = settings.events.find((e) => e.id === eventId);
    if (!ev || ev.archived) {
      slots[slotIndex] = null;
    } else {
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (slots[i] === eventId) slots[i] = null;
      }
      slots[slotIndex] = eventId;
    }
  } else {
    slots[slotIndex] = null;
  }
  return { ...settings, slots };
}

export function clearEventFromSlots(settings: IDayCountersSettings, eventId: string): IDayCountersSettings {
  const slots: Array<string | null> = [null, null, null, null, null];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const id = settings.slots[i] ?? null;
    slots[i] = id === eventId ? null : id;
  }
  return {
    ...settings,
    slots,
  };
}

export function reorderSlots(
  settings: IDayCountersSettings,
  fromSlot: number,
  toSlot: number,
): IDayCountersSettings {
  if (
    fromSlot === toSlot ||
    fromSlot < 0 ||
    toSlot < 0 ||
    fromSlot >= MAX_SLOTS ||
    toSlot >= MAX_SLOTS
  ) {
    return settings;
  }
  const slots = settings.slots.slice(0, MAX_SLOTS);
  while (slots.length < MAX_SLOTS) slots.push(null);
  [slots[fromSlot], slots[toSlot]] = [slots[toSlot], slots[fromSlot]];
  return { ...settings, slots };
}

export function moveSlot(
  settings: IDayCountersSettings,
  slotIndex: number,
  dir: -1 | 1,
): IDayCountersSettings {
  return reorderSlots(settings, slotIndex, slotIndex + dir);
}

export function setSlotCount(settings: IDayCountersSettings, count: number): IDayCountersSettings {
  const n = normalizeSlotCount(count);
  const slots = settings.slots.slice(0, MAX_SLOTS);
  while (slots.length < MAX_SLOTS) slots.push(null);
  for (let i = n; i < MAX_SLOTS; i++) {
    slots[i] = null;
  }
  return { ...settings, slotCount: n, slots };
}

export function counterById(settings: IDayCountersSettings, id: string): CounterEvent | null {
  return settings.events.find((e) => e.id === id) ?? null;
}

export function countersOfKind(
  settings: IDayCountersSettings,
  kind: CounterKind | "all",
  archived: boolean,
  today?: string,
): CounterEvent[] {
  return settings.events.filter((e) => {
    if (kind !== "all" && e.kind !== kind) return false;
    const isArch = e.archived || (today ? isAutoArchived(e, today) : false);
    return isArch === archived;
  });
}

/** Does a renamed/deleted vault path affect the configured mirror note? */
export function pathTouchesMirror(mirrorPath: string, oldPath: string): boolean {
  if (!mirrorPath || !oldPath) return false;
  const mp = mirrorPath.toLowerCase();
  const op = oldPath.toLowerCase();
  return mp === op || mp.startsWith(`${op}/`);
}

export function replaceMirrorPathPrefix(mirrorPath: string, oldPath: string, newPath: string): string {
  if (!mirrorPath || !oldPath) return mirrorPath;
  if (mirrorPath === oldPath) return newPath;
  if (mirrorPath.startsWith(`${oldPath}/`)) {
    return `${newPath}${mirrorPath.slice(oldPath.length)}`;
  }
  return mirrorPath;
}

/**
 * Update linked note paths and the mirror path after a vault rename
 * (files and folders). Missing/deleted notes keep their path on purpose.
 */
export function applyCounterPathRename(
  dc: IDayCountersSettings,
  oldPath: string,
  newPath: string,
): { settings: IDayCountersSettings; changed: boolean } {
  let changed = false;
  const events = dc.events.map((ev) => {
    if (!ev.notePath) return ev;
    if (ev.notePath === oldPath) {
      changed = true;
      return { ...ev, notePath: newPath };
    }
    if (ev.notePath.startsWith(`${oldPath}/`)) {
      changed = true;
      return { ...ev, notePath: `${newPath}${ev.notePath.slice(oldPath.length)}` };
    }
    return ev;
  });
  let mirrorPath = dc.mirrorPath;
  if (pathTouchesMirror(dc.mirrorPath, oldPath)) {
    const next = replaceMirrorPathPrefix(dc.mirrorPath, oldPath, newPath);
    if (next !== dc.mirrorPath) {
      changed = true;
      mirrorPath = next;
    }
  }
  if (!changed) return { settings: dc, changed: false };
  return { settings: { ...dc, events, mirrorPath }, changed: true };
}


