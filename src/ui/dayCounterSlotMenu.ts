import { MAX_SLOTS, assignSlot, normalizeSlotCount } from "src/core/dayCounters";
import type { CounterEvent, IDayCountersSettings } from "src/core/dayCounters";
import { visibleSlotCountFor } from "src/ui/dayCountersSettings";

export interface ISlotMenuEntry {
  /** 0-based slot index. */
  slot: number;
  /** True for stored 4th/5th slots hidden by Auto placement. */
  hidden: boolean;
  /** True when the current event is assigned to this slot. */
  current: boolean;
  occupant: CounterEvent | null;
}

export interface ISlotMenuState {
  entries: ISlotMenuEntry[];
  visibleEntries: ISlotMenuEntry[];
  hiddenEntries: ISlotMenuEntry[];
  /** 0-based current slot of the event, or -1 when it is not in calendar. */
  currentSlot: number;
  visibleLimit: number;
}

/** Human label for a menu/conflict/dialog: emoji + title. */
export function slotEventLabel(event: Pick<CounterEvent, "emoji" | "title">): string {
  return `${event.emoji ? `${event.emoji} ` : ""}${event.title}`;
}

/**
 * Build the slot chooser model for a manager event. Auto exposes up to 3
 * visible slots; Above/Below up to 5. Stored slots 4/5 in Auto are returned
 * separately as hidden entries so they are preserved and clearly marked.
 */
export function slotMenuState(dc: IDayCountersSettings, eventId: string): ISlotMenuState {
  const byId = new Map(dc.events.map((e) => [e.id, e] as const));
  const currentSlot = dc.slots.slice(0, MAX_SLOTS).findIndex((id) => id === eventId);
  let lastOccupied = -1;
  for (let i = 0; i < MAX_SLOTS; i++) {
    if (dc.slots[i]) lastOccupied = i;
  }
  const stored = normalizeSlotCount(dc.slotCount);
  const visibleLimit = visibleSlotCountFor(dc.widgetPlacement, dc.slotCount);
  const total = Math.max(visibleLimit, stored, lastOccupied + 1, currentSlot + 1);
  const entries: ISlotMenuEntry[] = [];
  for (let slot = 0; slot < Math.min(MAX_SLOTS, total); slot++) {
    const id = dc.slots[slot] ?? null;
    const occupant = id ? (byId.get(id) ?? null) : null;
    entries.push({
      slot,
      hidden: dc.widgetPlacement === "auto" && slot >= visibleLimit,
      current: slot === currentSlot,
      occupant,
    });
  }
  return {
    entries,
    visibleEntries: entries.filter((e) => !e.hidden),
    hiddenEntries: entries.filter((e) => e.hidden),
    currentSlot,
    visibleLimit,
  };
}

/**
 * Apply a slot assignment, optionally swapping with the occupant of an
 * occupied target. Uses assignSlot for both operations (no duplicate
 * assignment logic) and never removes events from the catalog.
 */
export function applySlotAssignment(
  dc: IDayCountersSettings,
  eventId: string,
  targetSlot: number,
  action: "assign" | "replace" | "swap",
  currentSlot = -1,
): IDayCountersSettings {
  if (action === "swap" && currentSlot >= 0 && currentSlot !== targetSlot) {
    const occupantId = dc.slots[targetSlot] ?? null;
    if (occupantId) {
      const moved = assignSlot(dc, targetSlot, eventId);
      return assignSlot(moved, currentSlot, occupantId);
    }
  }
  return assignSlot(dc, targetSlot, eventId);
}
