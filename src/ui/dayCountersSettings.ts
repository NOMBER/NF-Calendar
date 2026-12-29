import {
  AUTO_VISIBLE_SLOTS,
  MAX_SLOTS,
  normalizeSlotCount,
} from "src/core/dayCounters";
import type { CounterWidgetPlacement } from "src/core/dayCounters";

/** Order of the Day Counters widget settings in Settings. */
export const DAY_COUNTER_WIDGET_SETTING_ORDER = [
  "showSidebar",
  "showFull",
  "placement",
  "align",
  "slots",
  "slotAssignments",
  "style",
  "labelFormat",
  "timeFormat",
] as const;

export type DayCounterWidgetSettingId =
  (typeof DAY_COUNTER_WIDGET_SETTING_ORDER)[number];

export interface IWidgetSettingsCapabilities {
  /** Maximum number of visible slots for the chosen sidebar placement. */
  visibleSlotLimit: number;
  /** Alignment is fixed by the Auto header layout and editable only Above/Below. */
  alignEditable: boolean;
  /** Widget style only applies outside Auto (Auto uses the minimal header look). */
  showStyle: boolean;
}

export function widgetSettingsCapabilities(
  placement: CounterWidgetPlacement,
): IWidgetSettingsCapabilities {
  const auto = placement === "auto";
  return {
    visibleSlotLimit: auto ? AUTO_VISIBLE_SLOTS : MAX_SLOTS,
    alignEditable: !auto,
    showStyle: !auto,
  };
}

/** Visible slot count after applying the placement cap and stored slotCount. */
export function visibleSlotCountFor(
  placement: CounterWidgetPlacement,
  slotCount: number,
): number {
  const limit = widgetSettingsCapabilities(placement).visibleSlotLimit;
  return Math.min(limit, normalizeSlotCount(slotCount));
}
