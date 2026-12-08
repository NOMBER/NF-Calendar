/** Full calendar: month grid, its settings and the "one tab only" opener. Pure logic. */
import type { Moment } from "moment";

import { COVER_PICKS, DIM_DEFAULT, clampDim } from "./photos";
import type { CoverPick } from "./photos";
import { isOneOf, isRecord } from "./unknown";

export interface IFullCalendarSettings {
  /** Photo mode on (start value of the toggle; updated by it when `rememberImages`). */
  showImages: boolean;
  coverPick: CoverPick;
  /** The toggle in the view is saved, so the next open starts the same way. */
  rememberImages: boolean;
  /** `calendar-cover` front matter wins over the automatic choice. */
  useCoverProperty: boolean;
  /** Small "open full calendar" button in the sidebar calendar (off: sidebar unchanged). */
  showOpenButton: boolean;
  /** v14: fade of days outside the displayed month, 0..90 %. Text stays readable. */
  dimOtherMonths: number;
}

export function defaultFullCalendarSettings(): IFullCalendarSettings {
  return {
    showImages: true,
    coverPick: "first",
    rememberImages: true,
    useCoverProperty: true,
    showOpenButton: false,
    dimOtherMonths: DIM_DEFAULT,
  };
}

export function sanitizeFullCalendar(raw: unknown): IFullCalendarSettings {
  const d = defaultFullCalendarSettings();
  if (!isRecord(raw)) return d;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    showImages: bool(raw.showImages, d.showImages),
    coverPick: isOneOf(raw.coverPick, COVER_PICKS) ? raw.coverPick : d.coverPick,
    rememberImages: bool(raw.rememberImages, d.rememberImages),
    useCoverProperty: bool(raw.useCoverProperty, d.useCoverProperty),
    showOpenButton: bool(raw.showOpenButton, d.showOpenButton),
    dimOtherMonths: clampDim(raw.dimOtherMonths),
  };
}

/**
 * Days shown for a month: whole weeks from the locale's first weekday
 * (set globally from the "Week start" setting), 28–42 dates.
 */
export function monthGridDates(month: Moment): Moment[] {
  const start = month.clone().startOf("month").startOf("week");
  const end = month.clone().endOf("month").endOf("week");
  const out: Moment[] = [];
  for (const d = start.clone(); !d.isAfter(end, "day"); d.add(1, "day")) {
    out.push(d.clone());
    if (out.length > 42) break;
  }
  return out;
}

/** Weekday indexes (0 = Sunday) in display order for a first weekday. */
export function weekdayOrder(firstDay: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (((firstDay + i) % 7) + 7) % 7);
}

/**
 * Opens a view at most once: reuses an open one, and concurrent calls
 * (double click on the command) share a single creation.
 */
export class SingletonOpener<L> {
  private inFlight: Promise<L> | null = null;

  constructor(
    private readonly find: () => L | null | undefined,
    private readonly create: () => Promise<L>,
  ) {}

  async open(): Promise<{ leaf: L; created: boolean }> {
    const existing = this.find();
    if (existing) return { leaf: existing, created: false };
    if (this.inFlight !== null) return { leaf: await this.inFlight, created: false };
    this.inFlight = this.create();
    try {
      return { leaf: await this.inFlight, created: true };
    } finally {
      this.inFlight = null;
    }
  }
}
