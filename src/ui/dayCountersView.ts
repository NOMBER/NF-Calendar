import { ItemView, setIcon } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { get } from "svelte/store";

import { VIEW_TYPE_DAY_COUNTERS } from "src/constants";
import { getLanguage, t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import {
  COUNTER_SORTS,
  formatCounterCardValue,
  formatCounterDetails,
  formatDaysLong,
  isAutoArchived,
  repeatDescription,
  resolveCounter,
  setCounterPinned,
  sortCounters,
} from "src/core/dayCounters";
import type {
  CounterEvent,
  CounterKind,
  CounterSort,
} from "src/core/dayCounters";
import { clearEventFromSlots } from "src/core/dayCounters";
import { resolveLinkedCounterNote } from "src/io/counterBackup";
import { ConfirmationModal } from "src/ui/modals/confirm";
import { SlotConflictModal } from "src/ui/modals/slotConflict";
import {
  applySlotAssignment,
  slotEventLabel,
  slotMenuState,
} from "src/ui/dayCounterSlotMenu";
import type { ISlotMenuEntry, ISlotMenuState } from "src/ui/dayCounterSlotMenu";
import { showExclusiveMenu } from "src/ui/exclusiveMenu";
import { counterRevision, counterToday } from "src/ui/counterState";
import { settings } from "src/ui/stores";
import { setColorAttr } from "src/ui/colors";
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

type KindFilter = CounterKind | "all";
type StatusFilter = "active" | "archived";

/** Central manager tab for the Day Counters catalog. */
export default class DayCountersView extends ItemView {
  private kind: KindFilter = "all";
  private status: StatusFilter = "active";
  private search = "";
  private sort: CounterSort = "manual";
  private tabsEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private searchEl!: HTMLInputElement;
  private sortEl!: HTMLSelectElement;
  private listEl!: HTMLElement;
  private shellReady = false;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: CalendarPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_DAY_COUNTERS;
  }

  getDisplayText(): string {
    return t("view.dayCountersTitle");
  }

  getIcon(): string {
    return "hourglass";
  }

  onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("cwt-dc-manager");
    this.buildShell();
    this.register(settings.subscribe(() => this.refresh()));
    this.register(counterToday.subscribe(() => this.refresh()));
    this.register(counterRevision.subscribe(() => this.refresh()));
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? 0;
        this.contentEl.toggleClass("is-narrow", w > 0 && w < 560);
      });
      ro.observe(this.contentEl);
      this.register(() => ro.disconnect());
    }
    this.refresh();
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.contentEl.empty();
    this.shellReady = false;
    return Promise.resolve();
  }

  /** Called when an existing manager is focused again. */
  focus(): void {
    this.searchEl?.focus();
  }

  private buildShell(): void {
    const root = this.contentEl;
    const header = root.createDiv("cwt-dc-manager-header");
    const title = header.createEl("h2", { cls: "cwt-dc-manager-title", text: t("manager.title") });
    void title;
    const actions = header.createDiv("cwt-dc-manager-actions");
    const addBtn = (kind: CounterKind, key: I18nKey) => {
      const b = actions.createEl("button", {
        cls: "mod-cta cwt-dc-new",
        text: t(key),
        attr: { type: "button" },
      });
      b.addEventListener("click", () => this.plugin.openCounterEditor(null, kind));
    };
    addBtn("countdown", "settings.dcAddCountdown");
    addBtn("countup", "settings.dcAddCountup");

    const toolbar = root.createDiv("cwt-dc-toolbar");
    this.tabsEl = toolbar.createDiv("cwt-dc-tabs");
    this.tabsEl.setAttr("role", "tablist");
    const tab = (value: KindFilter, key: I18nKey) => {
      const b = this.tabsEl.createEl("button", {
        cls: "cwt-dc-tab",
        text: t(key),
        attr: { type: "button", role: "tab", "data-kind": value },
      });
      b.addEventListener("click", () => {
        this.kind = value;
        this.refresh();
      });
    };
    tab("all", "manager.all");
    tab("countdown", "manager.countdown");
    tab("countup", "manager.countup");

    this.statusEl = toolbar.createDiv("cwt-dc-status-filter");
    const statusBtn = (value: StatusFilter, key: I18nKey) => {
      const b = this.statusEl.createEl("button", {
        cls: "cwt-dc-status-btn",
        text: t(key),
        attr: { type: "button", "data-status": value },
      });
      b.addEventListener("click", () => {
        this.status = value;
        this.refresh();
      });
    };
    statusBtn("active", "manager.active");
    statusBtn("archived", "manager.archived");

    const searchWrap = toolbar.createDiv("cwt-dc-toolbar-search");
    this.searchEl = searchWrap.createEl("input", {
      cls: "cwt-dc-search",
      attr: {
        type: "search",
        placeholder: t("manager.searchPlaceholder"),
        "aria-label": t("manager.searchPlaceholder"),
      },
    });
    this.searchEl.addEventListener("input", () => {
      this.search = this.searchEl.value;
      this.renderList();
    });

    const sortWrap = toolbar.createDiv("cwt-dc-toolbar-sort");
    sortWrap.createSpan({ cls: "cwt-dc-sort-label", text: t("manager.sort") });
    this.sortEl = sortWrap.createEl("select", {
      cls: "dropdown cwt-dc-sort",
      attr: { "aria-label": t("manager.sort") },
    });
    for (const s of COUNTER_SORTS) {
      this.sortEl.createEl("option", { value: s, text: t(`manager.sort.${s}` as I18nKey) });
    }
    this.sortEl.value = this.sort;
    this.sortEl.addEventListener("change", () => {
      const v = this.sortEl.value as CounterSort;
      if (COUNTER_SORTS.includes(v)) {
        this.sort = v;
        this.renderList();
      }
    });

    this.listEl = root.createDiv("cwt-dc-list");
    this.shellReady = true;
  }

  private refresh(): void {
    if (!this.shellReady) return;
    // Drop filters that no longer have events? They stay usable with empty state.
    this.tabsEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-tab").forEach((b) => {
      b.toggleClass("is-active", b.getAttr("data-kind") === this.kind);
      b.setAttr("aria-selected", String(b.getAttr("data-kind") === this.kind));
    });
    this.statusEl.querySelectorAll<HTMLButtonElement>(".cwt-dc-status-btn").forEach((b) => {
      b.toggleClass("is-active", b.getAttr("data-status") === this.status);
    });
    this.sortEl.value = this.sort;
    this.searchEl.placeholder = t("manager.searchPlaceholder");
    this.renderList();
  }

  private renderList(): void {
    const dc = this.plugin.options.dayCounters;
    const today = get(counterToday);
    const lang = getLanguage();
    this.listEl.empty();
    const q = this.search.trim().toLowerCase();
    const filtered = dc.events.filter((ev) => {
      if (this.kind !== "all" && ev.kind !== this.kind) return false;
      const archived = ev.archived || isAutoArchived(ev, today);
      if (archived !== (this.status === "archived")) return false;
      if (q && !ev.title.toLowerCase().includes(q) && !(ev.emoji || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    if (!dc.events.length) {
      this.listEl.createDiv({ cls: "cwt-dc-empty", text: t("manager.empty") });
      return;
    }
    if (!filtered.length) {
      this.listEl.createDiv({ cls: "cwt-dc-empty", text: t("manager.emptyFiltered") });
      return;
    }
    const sorted = sortCounters(filtered, this.sort, today, false);
    for (const ev of sorted) {
      this.renderCard(ev, dc, today, lang);
    }
  }

  private renderCard(
    ev: CounterEvent,
    dc: CalendarPlugin["options"]["dayCounters"],
    today: string,
    lang: "en" | "ru",
  ): void {
    const resolved = resolveCounter(ev, today);
    const card = this.listEl.createEl("article", {
      cls: "cwt-dc-card",
      attr: { "data-id": ev.id, "data-kind": resolved.direction },
    });
    card.toggleClass("is-archived", resolved.archived);
    card.toggleClass("is-pinned", ev.pinned);
    if (ev.color) setColorAttr(card, "data-cwt-color", ev.color);

    const head = card.createDiv("cwt-dc-card-head");
    const titleWrap = head.createDiv("cwt-dc-card-title-wrap");
    const title = titleWrap.createDiv({ cls: "cwt-dc-card-title" });
    if (ev.emoji) title.createSpan({ cls: "cwt-dc-emoji", text: ev.emoji });
    title.createSpan({ cls: "cwt-dc-name", text: ev.title });
    const badges = titleWrap.createDiv("cwt-dc-badges");
    const dirBadge = badges.createSpan({
      cls: "cwt-dc-badge cwt-dc-dir-badge",
      attr: { "data-kind": resolved.direction },
    });
    const dirIcon = dirBadge.createSpan({ cls: "cwt-dc-badge-icon", attr: { "aria-hidden": "true" } });
    setIcon(dirIcon, resolved.direction === "countdown" ? "hourglass" : "history");
    dirBadge.createSpan({
      text: t(
        resolved.direction === "countdown"
          ? "dc.widget.directionCountdown"
          : "dc.widget.directionCountup",
      ),
    });
    if (ev.pinned) {
      const pin = badges.createSpan({ cls: "cwt-dc-badge cwt-dc-pin-badge" });
      const icon = pin.createSpan({ attr: { "aria-hidden": "true" } });
      setIcon(icon, "pin");
      pin.createSpan({ text: t("manager.pinned") });
    }
    if (resolved.archived) {
      badges.createSpan({ cls: "cwt-dc-badge", text: t("manager.inArchive") });
    }
    const slotState = slotMenuState(dc, ev.id);
    const slotIdx = slotState.currentSlot;
    if (slotIdx >= 0) {
      const hidden = dc.widgetPlacement === "auto" && slotIdx >= slotState.visibleLimit;
      badges.createSpan({
        cls: `cwt-dc-badge cwt-dc-slot-badge${hidden ? " is-hidden-slot" : ""}`,
        text: hidden
          ? `${t("dc.widget.slotN", { n: slotIdx + 1 })} · ${t("dc.slotMenu.hidden")}`
          : t("dc.widget.slotN", { n: slotIdx + 1 }),
      });
    }

    const value = card.createDiv({ cls: "cwt-dc-card-value" });
    value.createSpan({
      cls: "cwt-dc-card-number",
      text: formatCounterCardValue(resolved, ev.displayFormat, dc.timeFormat, lang),
    });

    const dateLine = card.createDiv({ cls: "cwt-dc-card-date" });
    const dateFmt = window.moment(ev.date, "YYYY-MM-DD", true);
    dateLine.createSpan({
      cls: "cwt-dc-card-date-label",
      text: `${t("manager.date")}: ${dateFmt.isValid() ? dateFmt.format("LL") : ev.date}`,
    });
    if (
      resolved.direction === "countdown" &&
      resolved.targetDate !== ev.date &&
      resolved.status !== "archived"
    ) {
      dateLine.createSpan({ cls: "cwt-dc-card-target", text: ` → ${resolved.targetDate}` });
    }

    const meta = card.createDiv("cwt-dc-card-meta");
    if (resolved.status === "notStarted") {
      meta.createDiv({
        cls: "cwt-dc-meta-line",
        text: t("manager.notStarted", { value: formatDaysLong(resolved.days, lang) }),
      });
    }
    if (ev.kind === "countdown") {
      if (ev.repeat !== "none") {
        meta.createDiv({
          cls: "cwt-dc-meta-line",
          text: t("manager.repeat", { text: repeatDescription(ev.repeat, ev.repeatEvery, lang) }),
        });
      } else {
        meta.createDiv({
          cls: "cwt-dc-meta-line",
          text: t(ev.afterReach === "countup" ? "manager.afterCountup" : "manager.afterArchive"),
        });
      }
    }
    if (resolved.direction === "countup" && resolved.status !== "archived") {
      const details = formatCounterDetails(resolved, lang);
      meta.createDiv({
        cls: "cwt-dc-meta-line",
        text: t("manager.totalDays", { value: details.days }),
      });
      meta.createDiv({
        cls: "cwt-dc-meta-line",
        text: t("manager.weeks", { value: details.weeks }),
      });
      meta.createDiv({
        cls: "cwt-dc-meta-line",
        text: t("manager.calendar", { value: details.calendar }),
      });
    }

    if (ev.notePath) {
      const noteLine = card.createDiv({ cls: "cwt-dc-card-note" });
      const linked = resolveLinkedCounterNote(this.plugin.app, ev.notePath);
      const exists = !!linked;
      const name = linked?.basename || noteBasename(ev.notePath);
      noteLine.toggleClass("is-missing", !exists);
      noteLine.setText(exists ? name : `${name} — ${t("manager.missingNote")}`);
      noteLine.setAttr("title", ev.notePath);
    }

    const actions = card.createDiv("cwt-dc-card-actions");
    const action = (
      icon: string,
      label: string,
      fn: (button: HTMLButtonElement) => void | Promise<void>,
      opts: { disabled?: boolean; cls?: string } = {},
    ) => {
      const b = actions.createEl("button", {
        cls: `cwt-dc-action clickable-icon ${opts.cls || ""}`,
        attr: { type: "button", "aria-label": label },
      });
      setIcon(b, icon);
      b.disabled = !!opts.disabled;
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        launch(() => fn(b));
      });
      return b;
    };
    action(
      "file-text",
      t("dc.action.openNote"),
      () => this.plugin.openCounterNote(ev),
    );
    action(
      "calendar",
      t("dc.action.goToDate"),
      () => this.plugin.revealDateInCalendar(resolved.targetDate),
    );
    action("pencil", t("dc.action.edit"), () => this.plugin.openCounterEditor(ev));
    action(
      ev.pinned ? "pin-off" : "pin",
      t(ev.pinned ? "dc.action.unpin" : "dc.action.pin"),
      async () => {
        await this.plugin.writeOptions((old) => ({
          dayCounters: {
            ...old.dayCounters,
            events: setCounterPinned(old.dayCounters.events, ev.id, !ev.pinned),
          },
        }));
      },
    );
    action(
      "calendar-plus",
      t("dc.action.placeInCalendar"),
      (button) => this.openSlotMenu(ev, button),
      { disabled: resolved.archived },
    );
    action(
      "minus-circle",
      t("dc.action.removeSlot"),
      async () => {
        await this.plugin.writeOptions((old) => ({
          dayCounters: clearEventFromSlots(old.dayCounters, ev.id),
        }));
      },
      { disabled: slotIdx < 0 },
    );
    action(
      resolved.archived ? "archive-restore" : "archive",
      t(resolved.archived ? "dc.action.unarchive" : "dc.action.archive"),
      () => this.plugin.setCounterArchived(ev.id, !resolved.archived),
    );
    action(
      "trash-2",
      t("dc.action.delete"),
      () => this.confirmDelete(ev),
      { cls: "cwt-dc-action-danger" },
    );
  }

  private openSlotMenu(ev: CounterEvent, anchor: HTMLElement): void {
    const dc = this.plugin.options.dayCounters;
    const state = slotMenuState(dc, ev.id);
    const rect = anchor.getBoundingClientRect();
    showExclusiveMenu(
      `dc-manager-slot-${ev.id}`,
      (menu) => {
        for (const entry of state.visibleEntries) {
          const n = entry.slot + 1;
          const title = entry.current
            ? t("dc.slotMenu.slotCurrent", { n, event: slotEventLabel(ev) })
            : entry.occupant
              ? t("dc.slotMenu.slotOccupied", {
                  n,
                  event: slotEventLabel(entry.occupant),
                })
              : t("dc.slotMenu.slotEmpty", { n });
          menu.addItem((item) => {
            item
              .setTitle(title)
              .setIcon(entry.current ? "check" : entry.occupant ? "repeat" : "calendar-plus")
              .setDisabled(entry.current)
              .onClick(() => this.chooseSlot(ev, entry, state));
          });
        }
        if (state.hiddenEntries.length) {
          menu.addSeparator();
          for (const entry of state.hiddenEntries) {
            const n = entry.slot + 1;
            const title = entry.occupant
              ? entry.current
                ? t("dc.slotMenu.hiddenCurrent", {
                    n,
                    event: slotEventLabel(entry.occupant),
                  })
                : t("dc.slotMenu.slotHidden", {
                    n,
                    event: slotEventLabel(entry.occupant),
                  })
              : t("dc.slotMenu.slotHiddenEmpty", { n });
            menu.addItem((item) => {
              item.setTitle(title).setIcon("eye-off").setDisabled(true);
            });
          }
        }
        menu.addSeparator();
        menu.addItem((item) => {
          item
            .setTitle(t("dc.action.removeSlot"))
            .setIcon("minus-circle")
            .setDisabled(state.currentSlot < 0)
            .onClick(() => {
              launch(() =>
                this.plugin.writeOptions((old) => ({
                  dayCounters: clearEventFromSlots(old.dayCounters, ev.id),
                })),
              );
            });
        });
      },
      { x: Math.round(rect.left), y: Math.round(rect.bottom + 4) },
    );
  }

  private chooseSlot(ev: CounterEvent, entry: ISlotMenuEntry, state: ISlotMenuState): void {
    if (entry.current) return;
    if (!entry.occupant) {
      launch(() => this.assignEventToSlot(ev, entry.slot, "assign", state.currentSlot));
      return;
    }
    const occupant = entry.occupant;
    const canSwap = state.currentSlot >= 0 && state.currentSlot !== entry.slot;
    this.plugin.show(
      new SlotConflictModal(this.plugin.app, {
        slotNumber: entry.slot + 1,
        incomingLabel: slotEventLabel(ev),
        occupantLabel: slotEventLabel(occupant),
        canSwap,
        onReplace: () =>
          this.assignEventToSlot(ev, entry.slot, "replace", state.currentSlot),
        onSwap: canSwap
          ? () => this.assignEventToSlot(ev, entry.slot, "swap", state.currentSlot)
          : undefined,
      }),
    );
  }

  private async assignEventToSlot(
    ev: CounterEvent,
    slot: number,
    action: "assign" | "replace" | "swap",
    currentSlot: number,
  ): Promise<void> {
    await this.plugin.writeOptions((old) => ({
      dayCounters: applySlotAssignment(
        old.dayCounters,
        ev.id,
        slot,
        action,
        currentSlot,
      ),
    }));
  }

  private confirmDelete(ev: CounterEvent): void {
    this.plugin.show(
      new ConfirmationModal(this.plugin.app, {
        title: t("dc.confirmDelete.title"),
        text: t("dc.confirmDelete.text", { title: ev.title }),
        cta: t("dc.confirmDelete.cta"),
        warning: true,
        onAccept: async () => {
          await this.plugin.deleteCounter(ev.id);
        },
      }),
    );
  }
}

function noteBasename(path: string): string {
  const clean = (path || "").replace(/\\/g, "/");
  const base = clean.split("/").pop() || clean;
  return base.replace(/\.md$/i, "");
}
