/** @jest-environment jsdom */
import {
  sanitizeDayCounters,
  slotEvents,
} from "src/core/dayCounters";
import type { CounterEvent, IDayCountersSettings } from "src/core/dayCounters";
import {
  applySlotAssignment,
  slotEventLabel,
  slotMenuState,
} from "../dayCounterSlotMenu";

function event(id: string, order: number, emoji = "", title = id): CounterEvent {
  return {
    kind: "countdown",
    id,
    title,
    date: "2027-01-01",
    emoji,
    color: null,
    notePath: null,
    archived: false,
    pinned: false,
    order,
    displayFormat: "inherit",
    repeat: "none",
    repeatEvery: 1,
    afterReach: "archive",
  };
}

const events = [
  event("e1", 0, "🎄", "New Year"),
  event("e2", 1, "🐇", "Start"),
  event("e3", 2, "🎂", "Birthday"),
  event("e4", 3, "👨‍👩‍👧‍👦", "Family"),
  event("e5", 4, "✈️", "Trip"),
];

function fiveSlots(placement: "auto" | "above" | "below" = "above"): IDayCountersSettings {
  return sanitizeDayCounters({
    events,
    slotCount: 5,
    slots: ["e1", "e2", "e3", "e4", "e5"],
    widgetPlacement: placement,
    showInSidebar: true,
    showInFullCalendar: true,
  });
}

describe("Day Counters manager slot assignment model", () => {
  it("assigns all five slots through assignSlot and survives a settings reload", () => {
    let dc = sanitizeDayCounters({
      events,
      slotCount: 5,
      slots: [null, null, null, null, null],
      widgetPlacement: "below",
    });
    for (let i = 0; i < 5; i++) {
      dc = applySlotAssignment(dc, `e${i + 1}`, i, "assign");
    }
    expect(dc.slots).toEqual(["e1", "e2", "e3", "e4", "e5"]);
    expect(slotEvents(dc, "2026-05-10").map((x) => x.event.id)).toEqual([
      "e1",
      "e2",
      "e3",
      "e4",
      "e5",
    ]);
    // Simulated restart: serialized -> sanitized settings keep all 5.
    const reloaded = sanitizeDayCounters(JSON.parse(JSON.stringify(dc)));
    expect(reloaded.slotCount).toBe(5);
    expect(reloaded.slots).toEqual(["e1", "e2", "e3", "e4", "e5"]);
    expect(slotEvents(reloaded, "2026-05-10")).toHaveLength(5);
  });

  it("keeps hidden Auto slots 4–5 marked and restores them for Above/Below", () => {
    const auto = fiveSlots("auto");
    const state = slotMenuState(auto, "e5");
    expect(state.visibleEntries.map((e) => e.slot)).toEqual([0, 1, 2]);
    expect(state.hiddenEntries.map((e) => e.slot)).toEqual([3, 4]);
    expect(state.hiddenEntries.every((e) => e.hidden)).toBe(true);
    expect(state.hiddenEntries[0].occupant).toMatchObject({ id: "e4" });
    expect(state.hiddenEntries[1].occupant).toMatchObject({ id: "e5" });
    expect(state.hiddenEntries[1].current).toBe(true);
    expect(state.currentSlot).toBe(4);
    expect(slotEventLabel(state.hiddenEntries[1].occupant!)).toBe("✈️ Trip");

    // Moving the hidden event to a visible free slot uses assignSlot and
    // leaves the hidden slot empty (catalog event itself is untouched).
    const dc = applySlotAssignment(auto, "e5", 0, "assign", state.currentSlot);
    expect(dc.slots).toEqual(["e5", "e2", "e3", "e4", null]);
    expect(dc.events.map((e) => e.id)).toEqual(["e1", "e2", "e3", "e4", "e5"]);

    const above = slotMenuState({ ...dc, widgetPlacement: "above" }, "e5");
    expect(above.hiddenEntries).toEqual([]);
    expect(above.visibleEntries.map((e) => e.slot)).toEqual([0, 1, 2, 3, 4]);
    const below = slotMenuState({ ...dc, widgetPlacement: "below" }, "e5");
    expect(below.visibleEntries).toHaveLength(5);
    expect(below.hiddenEntries).toEqual([]);
    // Auto with only two configured slots shows two selectable entries.
    const two = slotMenuState(
      { ...auto, slotCount: 2, slots: ["e1", "e2", null, null, null] },
      "e1",
    );
    expect(two.visibleEntries.map((e) => e.slot)).toEqual([0, 1]);
    expect(two.hiddenEntries).toEqual([]);
  });

  it("replaces or swaps occupied slots through assignSlot without deleting events", () => {
    const dc = fiveSlots("above");
    // e5 is unassigned; assigning to occupied slot 0 requires replace.
    const unassigned = applySlotAssignment(
      { ...dc, slots: ["e1", "e2", "e3", "e4", null] },
      "e5",
      0,
      "replace",
      -1,
    );
    expect(unassigned.slots).toEqual(["e5", "e2", "e3", "e4", null]);
    expect(unassigned.events).toHaveLength(5);
    expect(unassigned.events.find((e) => e.id === "e1")?.archived).toBe(false);

    // Replace slot 0 with event currently in slot 2; no duplicate id remains.
    const replaced = applySlotAssignment(dc, "e3", 0, "replace", 2);
    expect(replaced.slots).toEqual(["e3", "e2", null, "e4", "e5"]);
    expect(replaced.events).toHaveLength(5);

    // Swap positions between current slot 4 and occupied slot 1.
    const swapped = applySlotAssignment(dc, "e5", 1, "swap", 4);
    expect(swapped.slots).toEqual(["e1", "e5", "e3", "e4", "e2"]);
    expect(swapped.events).toHaveLength(5);
    expect(swapped.events.map((e) => e.id)).toEqual(["e1", "e2", "e3", "e4", "e5"]);

    // Swap from a hidden Auto slot into a visible occupied slot preserves both.
    const auto = fiveSlots("auto");
    const swappedHidden = applySlotAssignment(auto, "e5", 0, "swap", 4);
    expect(swappedHidden.slots).toEqual(["e5", "e2", "e3", "e4", "e1"]);
    expect(slotMenuState(swappedHidden, "e1").hiddenEntries[1].occupant?.id).toBe("e1");
  });
});
