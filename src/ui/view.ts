import type { Moment } from "moment";
import { ItemView, setIcon } from "obsidian";
import type { TFile, WorkspaceLeaf } from "obsidian";
import { get } from "svelte/store";

import { TRIGGER_ON_OPEN, VIEW_TYPE_CALENDAR } from "src/constants";
import { getWeeklyNote } from "src/core/dates";
import { getLanguage, t } from "src/core/i18n";
import type { ISettings } from "src/core/settings";
import { holidayStore, holidaysFor } from "src/io/holidays";
import { getDateFromFile, noteFormat } from "src/io/notes";
import type CalendarPlugin from "src/main";

import Calendar from "./Calendar.svelte";
import { isHtmlElement } from "./dom";
import { showMainMenu, showDayMenu, showHolidayMenu, showWeekMenu } from "./menus";
import {
  customTagsSource,
  holidaysSource,
  importantDaysSource,
  streakSource,
  dotsSource,
} from "./sources";
import { activeFile, dailyNotes, monthlyNotes, settings, weeklyNotes } from "./stores";
import { counterRevision, counterToday } from "./counterState";
import { applyColorVarsIn } from "./colors";
import { TemplatePreview } from "./templatePreview";
import { renderUpcoming } from "./upcoming";
import { DayCountersWidget, hasVisibleCounterSlots } from "./dayCounters";
import {
  COMPACT_TITLE_MARGIN,
  chooseCompactPlacement,
  estimateCompactStripWidth,
  placeCounterHeaderItem,
  placeCounterWidget,
  resolveCounterPlacement,
} from "./dayCountersLayout";
import type { CounterPlacement } from "./dayCountersLayout";
import {
  counterLabel,
  formatCompactSignedDays,
  formatCounterFor,
  resolveCounter,
  slotEvents,
} from "src/core/dayCounters";

interface CalendarHandle {
  tick: () => void;
  getDisplayedMonth: () => Moment;
  $destroy: () => void;
  $set: (props: Record<string, unknown>) => void;
}

export default class CalendarView extends ItemView {
  private calendar: CalendarHandle;
  private settings: ISettings;
  private toolbarEl: HTMLElement;
  private calendarEl: HTMLElement;
  private menuButton: HTMLElement;
  private fullButton: HTMLElement | null = null;
  private upcomingEl: HTMLElement;
  private preview: TemplatePreview;
  private dayCountersWidget: DayCountersWidget | null = null;
  private dayCountersRow: HTMLElement | null = null;
  private counterLayoutFrame: number | null = null;
  private lastCounterPanelWidth = -1;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: CalendarPlugin,
  ) {
    super(leaf);

    this.preview = new TemplatePreview(this.app, () => this.settings);

    this.registerEvent(this.app.vault.on("create", this.onFileCreated));
    this.registerEvent(this.app.vault.on("delete", this.onFileDeleted));
    this.registerEvent(this.app.vault.on("modify", this.onFileModified));
    this.registerEvent(this.app.vault.on("rename", this.onFileRenamed));
    this.registerEvent(this.app.workspace.on("file-open", this.onFileOpen));

    this.settings = null;
    this.register(
      settings.subscribe((val) => {
        const prev = this.settings;
        this.settings = val;
        // Day Counters-only changes must not re-render calendar cells or the
        // upcoming list; only the widget itself is updated.
        if (!prev || settingsWithoutDayCounters(prev) !== settingsWithoutDayCounters(val)) {
          this.calendar?.tick();
          this.placeMenuButton();
          this.renderUpcoming();
        }
        this.layoutDayCounters(true);
      }),
    );
    this.register(counterToday.subscribe(() => this.layoutDayCounters(true)));
    this.register(counterRevision.subscribe(() => this.layoutDayCounters(true)));
    this.register(
      holidayStore.subscribe(() => {
        this.calendar?.tick();
        this.renderUpcoming();
      }),
    );
    // Midnight: keep "upcoming" counters right.
    this.registerInterval(window.setInterval(() => this.renderUpcoming(), 1000 * 60 * 10));
  }

  getViewType(): string {
    return VIEW_TYPE_CALENDAR;
  }

  getDisplayText(): string {
    return t("view.title");
  }

  getIcon(): string {
    return "calendar-with-checkmark";
  }

  onClose(): Promise<void> {
    this.preview.hide();
    this.cancelCounterLayout();
    this.calendar?.$destroy();
    this.dayCountersWidget?.destroy();
    this.dayCountersWidget = null;
    this.dayCountersRow?.detach();
    this.dayCountersRow = null;
    return Promise.resolve();
  }

  async onOpen(): Promise<void> {
    // Integration point: external plugins can listen for `calendar:open`
    // to feed in additional sources.
    const sources = [
      customTagsSource,
      streakSource,
      dotsSource,
      importantDaysSource,
      holidaysSource,
    ];
    this.app.workspace.trigger(TRIGGER_ON_OPEN, sources);

    const root = this.contentEl;
    root.empty();
    root.addClass("cwt-view");

    this.toolbarEl = root.createDiv("cwt-toolbar");
    this.menuButton = createEl("button", {
      cls: "clickable-icon cwt-menu-button",
      attr: { "aria-label": t("menu.header") },
    });
    setIcon(this.menuButton, "more-horizontal");
    this.menuButton.addEventListener("click", (e) => {
      this.preview.hide();
      showMainMenu(this.plugin, this.displayedMonth(), e, { toggle: true });
    });

    this.fullButton = createEl("button", {
      cls: "clickable-icon cwt-menu-button cwt-full-button",
      attr: { "aria-label": t("cmd.openFull") },
    });
    setIcon(this.fullButton, "maximize-2");
    this.fullButton.addEventListener("click", () => {
      this.preview.hide();
      void this.plugin.openFullCalendar(this.displayedMonth());
    });

    const calendarEl = root.createDiv("cwt-calendar");
    this.calendarEl = calendarEl;
    this.calendar = new Calendar({
      target: calendarEl,
      props: {
        onClickDay: this.onClickDay,
        onClickWeek: this.onClickWeek,
        onHoverDay: this.onHoverDay,
        onHoverWeek: this.onHoverWeek,
        onContextMenuDay: this.onContextMenuDay,
        onContextMenuWeek: this.onContextMenuWeek,
        sources,
      },
    }) as unknown as CalendarHandle;
    this.placeMenuButton();
    applyColorVarsIn(this.containerEl);
    this.dayCountersWidget = new DayCountersWidget(this.plugin, "sidebar");
    this.dayCountersRow = createDiv({ cls: "cwt-dc-row" });
    this.layoutDayCounters(true);
    if (typeof ResizeObserver !== "undefined") {
      const resizeObserver = new ResizeObserver((entries) => {
        const width =
          entries[0]?.contentRect?.width ?? calendarEl.clientWidth;
        if (Math.abs(width - this.lastCounterPanelWidth) < 1) return;
        this.lastCounterPanelWidth = width;
        this.scheduleCounterLayout();
      });
      resizeObserver.observe(calendarEl);
      this.register(() => resizeObserver.disconnect());
    }
    // Put the button back if the calendar ever re-creates its header.
    const observer = new MutationObserver(() => {
      const wantFull = !!this.settings?.fullCalendar?.showOpenButton;
      if (!this.menuButton.isConnected || (wantFull && !this.fullButton?.isConnected)) {
        this.placeMenuButton();
      }
      const activeWidget = this.dayCountersWidget;
      if (
        activeWidget &&
        this.dayCounterActive() &&
        (!activeWidget.compactEl.isConnected ||
          (activeWidget.isExpanded() &&
            activeWidget.contentEl.childElementCount > 0 &&
            !activeWidget.contentEl.isConnected))
      ) {
        this.layoutDayCounters(false);
      }
      applyColorVarsIn(this.containerEl);
    });
    observer.observe(calendarEl, { childList: true, subtree: true });
    this.register(() => observer.disconnect());

    // Capture phase: runs before calendar-ui's own handlers.
    this.registerDomEvent(
      calendarEl,
      "click",
      (e: MouseEvent) => {
        const target = isHtmlElement(e.target) ? e.target : null;
        if (target?.closest?.(".nav .title")) {
          // Title click opens the quick navigator (instead of "jump to today";
          // the Today button still does that).
          e.preventDefault();
          e.stopPropagation();
          this.preview.hide();
          this.plugin.showDateNavigator(this.displayedMonth(), (m) => this.goToMonth(m));
          return;
        }
        const found = target?.closest?.(".day.cwt-holiday");
        const dayEl = isHtmlElement(found) ? found : null;
        if (dayEl && isOnHolidayMark(dayEl, e)) {
          const date = this.dateOfDayEl(dayEl);
          if (date) {
            e.preventDefault();
            e.stopPropagation();
            this.preview.hide();
            showHolidayMenu(this.plugin, date, e);
          }
        }
      },
      { capture: true },
    );

    // Right click on the "Month Year" title opens the main menu, scoped to
    // the displayed month.
    this.registerDomEvent(calendarEl, "contextmenu", (e: MouseEvent) => {
      const title = (e.target as HTMLElement)?.closest?.(".nav .title");
      if (!title) {
        return;
      }
      e.preventDefault();
      this.preview.hide();
      showMainMenu(this.plugin, this.displayedMonth(), e);
    });

    this.upcomingEl = root.createDiv("cwt-upcoming-container");
    this.renderUpcoming();
  }

  private placeMenuButton(): void {
    this.placeMenuButtonOnly();
    this.placeFullButton();
  }

  /** Optional "open full calendar" button, just before ⋯ (off by default: sidebar unchanged). */
  private placeFullButton(): void {
    const fb = this.fullButton;
    if (!fb || !this.calendarEl) {
      return;
    }
    if (!this.settings?.fullCalendar?.showOpenButton) {
      fb.detach();
      return;
    }
    const btn = this.menuButton;
    if (btn && !btn.hidden && btn.parentElement) {
      btn.before(fb);
    } else {
      const right = this.calendarEl.querySelector(".nav .right-nav");
      if (right) {
        right.append(fb);
      } else {
        fb.detach();
      }
    }
    fb.toggleClass("cwt-in-nav", fb.parentElement !== this.toolbarEl);
  }

  /** Put the ⋯ button where the setting says (falls back to the toolbar). */
  private placeMenuButtonOnly(): void {
    if (!this.menuButton || !this.calendarEl || !this.toolbarEl) {
      return;
    }
    const pos = this.settings?.menuPosition ?? "navRight";
    const nav = this.calendarEl.querySelector(".nav");
    const right = nav?.querySelector(".right-nav");
    const btn = this.menuButton;
    let placed = false;
    // "hidden": the button stays in the (hidden) toolbar so the observer
    // below does not keep re-adding it; right click on the title still works.
    btn.hidden = pos === "hidden";
    if (pos === "hidden") {
      this.toolbarEl.append(btn);
      this.toolbarEl.toggleClass("is-empty", true);
      return;
    }
    if (pos === "navLeft" && right) {
      right.prepend(btn);
      placed = true;
    } else if (pos === "navRight" && right) {
      right.append(btn);
      placed = true;
    } else if (pos === "titleLeft" && nav) {
      nav.prepend(btn);
      placed = true;
    } else if (pos === "titleRight" && nav) {
      const title = nav.querySelector(".title");
      if (title) {
        title.after(btn);
        placed = true;
      }
    }
    if (!placed) {
      this.toolbarEl.append(btn);
    }
    btn.toggleClass("cwt-in-nav", placed);
    this.toolbarEl.toggleClass("is-empty", placed);
  }

  goToMonth(month: Moment): void {
    this.calendar?.$set({ displayedMonth: month.clone().startOf("month") });
  }

  /** The day cell's date: its position in the displayed grid. */
  private dateOfDayEl(dayEl: HTMLElement): Moment | null {
    const cells = Array.from(this.calendarEl.querySelectorAll(".calendar tbody .day"));
    const index = cells.indexOf(dayEl);
    if (index < 0) {
      return null;
    }
    const month = this.displayedMonth().clone().startOf("month");
    const gridStart = month.clone().startOf("week");
    return gridStart.add(index, "day");
  }

  displayedMonth(): Moment {
    return this.calendar?.getDisplayedMonth?.() ?? window.moment();
  }

  /** Re-render metadata (important marks, dots) and the upcoming block. */
  refresh(): void {
    this.calendar?.tick();
    this.renderUpcoming();
    this.layoutDayCounters(false);
  }

  private dayCounterActive(): boolean {
    return !!this.settings &&
      hasVisibleCounterSlots(this.settings.dayCounters, get(counterToday), "sidebar");
  }

  private scheduleCounterLayout(): void {
    if (this.counterLayoutFrame !== null) return;
    const run = () => {
      this.counterLayoutFrame = null;
      this.layoutDayCounters(false);
    };
    if (typeof window.requestAnimationFrame === "function") {
      this.counterLayoutFrame = window.requestAnimationFrame(run);
    } else {
      this.counterLayoutFrame = window.setTimeout(run, 0);
    }
  }

  private cancelCounterLayout(): void {
    if (this.counterLayoutFrame === null) return;
    if (typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(this.counterLayoutFrame);
    } else {
      window.clearTimeout(this.counterLayoutFrame);
    }
    this.counterLayoutFrame = null;
  }

  private measureNavReservedWidth(
    nav: HTMLElement | null,
    exclude: HTMLElement[],
  ): number {
    if (!nav) return 0;
    let width = 0;
    for (const child of Array.from(nav.children)) {
      if (exclude.includes(child as HTMLElement) || !isHtmlElement(child)) continue;
      width += child.offsetWidth || 0;
    }
    // Nav padding/gaps (Nav.svelte padding: 0 8px) + widget margins.
    return width + 16;
  }

  /**
   * Stable placement: persistent compact values sit right after the month
   * title when they fit, otherwise in a compact row above the grid (or
   * below when explicitly chosen). Expanded rich controls are separate:
   * header if extra space is available, otherwise their own row above the
   * grid. The compact values never turn into an icon/count summary and do
   * not move when toggling expansion.
   */
  private layoutDayCounters(updateWidget: boolean): void {
    const widget = this.dayCountersWidget;
    const row = this.dayCountersRow;
    if (!widget || !row || !this.calendarEl || !this.settings) {
      return;
    }
    const dc = this.settings.dayCounters;
    const today = get(counterToday);
    const lang = getLanguage();
    const active = hasVisibleCounterSlots(dc, today, "sidebar");
    if (!active) {
      widget.compactEl.detach();
      widget.contentEl.detach();
      row.detach();
      return;
    }
    if (updateWidget || widget.compactEl.childElementCount === 0) {
      widget.update();
    }
    const nav = this.calendarEl.querySelector<HTMLElement>(".nav");
    const panelWidth =
      nav?.clientWidth || this.calendarEl.clientWidth || this.contentEl.clientWidth || 0;
    this.lastCounterPanelWidth = this.calendarEl.clientWidth || panelWidth;
    const entries = slotEvents(dc, today);
    const compactItems = entries.map(({ event }) => {
      const resolved = resolveCounter(event, today);
      return {
        label: event.emoji || event.title,
        emojiOnly: !!event.emoji,
        valueText: formatCompactSignedDays(resolved, lang),
      };
    });
    const headerTitle = nav?.querySelector<HTMLElement>(".title");
    const headerAvailable = !!nav && !!headerTitle && headerTitle.parentElement === nav;
    let compactPlacement: CounterPlacement;
    if (!headerAvailable) {
      compactPlacement = dc.widgetPlacement === "below" ? "below" : "above";
    } else if (dc.widgetPlacement === "above" || dc.widgetPlacement === "below") {
      compactPlacement = dc.widgetPlacement;
    } else {
      compactPlacement = chooseCompactPlacement({
        panelWidth,
        reservedWidth: this.measureNavReservedWidth(nav, [
          widget.compactEl,
          widget.contentEl,
        ]),
        items: compactItems,
      });
    }
    const expanded = !dc.collapsed;

    if (compactPlacement !== "header" || !headerAvailable) {
      // Compact values and (when expanded) rich content share the chosen row.
      if (widget.compactEl.parentElement !== row) {
        row.prepend(widget.compactEl);
      } else if (row.firstElementChild !== widget.compactEl) {
        row.prepend(widget.compactEl);
      }
      if (expanded) {
        if (widget.contentEl.parentElement !== row) {
          row.append(widget.contentEl);
        }
      } else {
        widget.contentEl.detach();
      }
      placeCounterWidget({
        widget: widget.compactEl,
        calendarEl: this.calendarEl,
        row,
        placement: compactPlacement === "below" ? "below" : "above",
      });
      return;
    }

    // Compact values in the header, directly after the month title.
    placeCounterHeaderItem(this.calendarEl, widget.compactEl);
    if (!expanded) {
      widget.contentEl.detach();
      row.detach();
      return;
    }

    const compactWidth =
      widget.compactEl.offsetWidth || estimateCompactStripWidth(compactItems);
    const contentPlacement = resolveCounterPlacement(dc.widgetPlacement, {
      panelWidth,
      reservedWidth:
        this.measureNavReservedWidth(nav, [widget.compactEl, widget.contentEl]) +
        compactWidth +
        COMPACT_TITLE_MARGIN,
      slots: entries.map(({ event }) => {
        const resolved = resolveCounter(event, today);
        return {
          label: counterLabel(event, dc.labelFormat),
          emojiOnly: dc.labelFormat === "emoji" && !!event.emoji,
          valueText: formatCounterFor(
            resolved,
            event.displayFormat,
            dc.timeFormat,
            lang,
          ),
        };
      }),
      style: dc.style,
      collapsed: false,
    });
    placeCounterWidget({
      widget: widget.contentEl,
      calendarEl: this.calendarEl,
      row,
      placement: contentPlacement,
      after: widget.compactEl,
    });
  }

  private renderUpcoming(): void {
    if (!this.upcomingEl || !this.settings) {
      return;
    }
    renderUpcoming(this.upcomingEl, this.settings, {
      onOpenDay: (date) =>
        void this.plugin.openPeriodic(window.moment(date, "YYYY-MM-DD"), "day", false),
      onToggle: (collapsed) => {
        if (collapsed !== this.settings.upcomingCollapsed) {
          void this.plugin.writeOptions(() => ({ upcomingCollapsed: collapsed }));
        }
      },
      onOpenHoliday: (path) => void this.plugin.openHoliday(path),
      onFilterChange: (filter) => void this.plugin.setUpcomingFilter(filter),
      onDismissImportant: (date, eventId) => void this.plugin.dismissImportantEvent(date, eventId),
      onDismissHoliday: (date, path) => void this.plugin.dismissHolidayUpcoming(date, path),
    });
  }

  private onClickDay = async (date: Moment, inNewSplit: boolean): Promise<void> => {
    this.preview.hide();
    await this.plugin.openPeriodic(date, "day", inNewSplit);
  }

  private onClickWeek = async (date: Moment, inNewSplit: boolean): Promise<void> => {
    await this.plugin.openPeriodic(date, "week", inNewSplit);
  }

  onHoverDay = (date: Moment, targetEl: EventTarget, isMetaPressed: boolean): void => {
    const note = this.plugin.findDailyNote(date);
    if (isMetaPressed) {
      this.preview.hide();
      this.app.workspace.trigger(
        "link-hover",
        this,
        targetEl,
        date.format(noteFormat(this.settings, "day")),
        note?.path,
      );
      return;
    }
    if (!note && this.settings.showTemplatePreview && this.settings.daily.enabled) {
      this.preview.schedule(date, targetEl);
    } else if (this.settings.showHolidayMarks !== false && holidaysFor(date).length) {
      this.preview.schedule(date, targetEl, true);
    } else {
      this.preview.hide();
    }
  }

  onHoverWeek = (date: Moment, targetEl: EventTarget, isMetaPressed: boolean): void => {
    if (!isMetaPressed) {
      return;
    }
    const note = getWeeklyNote(date, get(weeklyNotes));
    this.app.workspace.trigger(
      "link-hover",
      this,
      targetEl,
      date.format(noteFormat(this.settings, "week")),
      note?.path,
    );
  }

  private onContextMenuDay = (date: Moment, event: MouseEvent): void => {
    this.preview.hide();
    showDayMenu(this.plugin, date, event);
  }

  private onContextMenuWeek = (date: Moment, event: MouseEvent): void => {
    const note = getWeeklyNote(date, get(weeklyNotes));
    if (!note) {
      return;
    }
    showWeekMenu(this.app, note, event);
  }

  private isPeriodicFile(file: TFile): boolean {
    if (!this.settings || !file.extension) {
      return false;
    }
    return (
      !!getDateFromFile(file, this.settings, "day") ||
      !!getDateFromFile(file, this.settings, "week") ||
      !!getDateFromFile(file, this.settings, "month")
    );
  }

  private reindex(): void {
    dailyNotes.reindex();
    weeklyNotes.reindex();
    monthlyNotes.reindex();
  }

  private onFileDeleted = (file: TFile): void => {
    if (this.isPeriodicFile(file)) {
      this.reindex();
      this.updateActiveFile();
    }
  }

  private onFileRenamed = (file: TFile, oldPath: string): void => {
    const wasNote =
      Object.values(get(dailyNotes)).some((f) => f === file || f.path === oldPath) ||
      Object.values(get(weeklyNotes)).some((f) => f === file || f.path === oldPath);
    if (wasNote || this.isPeriodicFile(file)) {
      this.reindex();
      this.updateActiveFile();
    }
  }

  private onFileModified = (file: TFile): void => {
    if (this.calendar && this.isPeriodicFile(file)) {
      this.calendar.tick();
    }
  }

  private onFileCreated = (file: TFile): void => {
    if (this.app.workspace.layoutReady && this.calendar && this.isPeriodicFile(file)) {
      this.reindex();
      this.calendar.tick();
    }
  }

  public onFileOpen = (_file: TFile): void => {
    if (this.app.workspace.layoutReady) {
      this.updateActiveFile();
    }
  }

  private updateActiveFile(): void {
    activeFile.setFile(this.app.workspace.getActiveFile());
    this.calendar?.tick();
  }

  public revealActiveNote(): void {
    const file = this.app.workspace.getActiveFile();
    if (!file) {
      return;
    }
    const info = this.plugin.noteDateOf(file);
    if (info) {
      this.calendar.$set({ displayedMonth: info.date });
    }
  }
}

/** The 🎉 mark sits in the top-right corner of the day (see styles.css). */
export function isOnHolidayMark(dayEl: HTMLElement, e: MouseEvent): boolean {
  const rect = dayEl.getBoundingClientRect();
  const size = Math.max(14, rect.height * 0.5);
  return e.clientX >= rect.right - size && e.clientY <= rect.top + size;
}

/** Everything except Day Counters (a counter change must not tick the grid). */
function settingsWithoutDayCounters(s: ISettings): string {
  const { dayCounters: _dayCounters, ...rest } = s;
  void _dayCounters;
  return JSON.stringify(rest);
}
