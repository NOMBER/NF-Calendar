import type { Moment } from "moment";
import { ItemView, Notice, TFile, setIcon } from "obsidian";
import type { TAbstractFile, WorkspaceLeaf } from "obsidian";
import { configureGlobalMomentLocale } from "obsidian-calendar-ui";
import { get } from "svelte/store";

import { VIEW_TYPE_FULL_CALENDAR } from "src/constants";
import { monthGridDates, weekdayOrder } from "src/core/fullCalendar";
import { t } from "src/core/i18n";
import { dayTitle, getDayMarks } from "src/core/important";
import { CoverCache, Generation, TaskQueue, autoCover, dimOpacity, extOf, isImageExtension, thumbTarget } from "src/core/photos";
import type { ICoverEntry } from "src/core/photos";
import type { ISettings } from "src/core/settings";
import { holidayStore, holidaysFor } from "src/io/holidays";
import { getDateFromFile, noteFormat } from "src/io/notes";
import { ThumbnailStore, findCover, setDayCover } from "src/io/photos";
import type CalendarPlugin from "src/main";

import { applyColorVarsIn } from "./colors";
import { createDateField } from "./dateField";
import { isHtmlElement } from "./dom";
import { showDayMenu, showHolidayMenu, showMainMenu } from "./menus";
import { GalleryModal } from "./modals/gallery";
import { ImagePreviewModal } from "./modals/imagePreview";
import { dailyNotes, settings } from "./stores";
import { counterRevision, counterToday } from "./counterState";
import { DayCountersWidget, hasVisibleCounterSlots } from "./dayCounters";

type CoverState = ICoverEntry & { pending: boolean };

interface IDayDesc {
  other: boolean;
  today: boolean;
  selected: boolean;
  weekend: boolean;
  note: string;
  important: { color: string; title: string } | null;
  prepare: string;
  holidays: string[];
  cover: string;
  gallery: number;
  sig: string;
}

interface ICell {
  el: HTMLElement;
  sig: string;
  cover: TFile | null;
  note: TFile | null;
}

const KEY_FORMAT = "YYYY-MM-DD";

/**
 * Full calendar: a big month grid in its own tab, with Photo Memories
 * (a day's first / last image as the card background). Rendering only
 * reads the vault; a note is created only on an explicit click.
 */
export default class FullCalendarView extends ItemView {
  private month: Moment;
  private selected: Moment | null = null;
  private showImages: boolean;
  private settings: ISettings;
  private covers = new CoverCache<CoverState>();
  private thumbs: ThumbnailStore;
  private queue = new TaskQueue(3);
  private gen = new Generation();
  private observer: IntersectionObserver | null = null;
  private cells: ICell[] = [];
  private cellKeys: string[] = [];
  private visibleNotes = new Set<string>();
  private renderTimer: number | null = null;
  private todayKey = "";
  private headerSig = "";

  private headerEl: HTMLElement;
  private titleEl: HTMLElement;
  private monthSel: HTMLSelectElement;
  private yearInput: HTMLInputElement;
  private imagesBtn: HTMLElement;
  private weekdaysEl: HTMLElement;
  private gridEl: HTMLElement;
  private countersHostEl: HTMLElement;
  private countersWidget: DayCountersWidget | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: CalendarPlugin,
  ) {
    super(leaf);
    this.settings = plugin.options;
    this.showImages = this.settings.fullCalendar.showImages;
    this.month = window.moment().startOf("month");
    this.thumbs = new ThumbnailStore(this.app);
  }

  getViewType(): string {
    return VIEW_TYPE_FULL_CALENDAR;
  }

  getDisplayText(): string {
    return t("view.fullTitle");
  }

  getIcon(): string {
    return "calendar-days";
  }

  displayedMonth(): Moment {
    return this.month.clone();
  }

  goToMonth(month: Moment): void {
    this.month = month.clone().startOf("month");
    this.scheduleRender(0);
  }

  goToDate(date: Moment): void {
    this.selected = date.clone().startOf("day");
    this.goToMonth(date);
  }

  onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("cwt-full");
    this.headerEl = root.createDiv("cwt-fc-header");
    this.countersHostEl = root.createDiv("cwt-dc-fc-host");
    this.countersWidget = new DayCountersWidget(this.plugin, "full");
    this.weekdaysEl = root.createDiv({ cls: "cwt-fc-weekdays", attr: { "aria-hidden": "true" } });
    this.gridEl = root.createDiv({ cls: "cwt-fc-grid", attr: { role: "grid" } });

    this.observer = new IntersectionObserver((entries) => this.onVisible(entries), {
      root: this.gridEl,
      rootMargin: "200px",
    });
    this.register(() => this.observer?.disconnect());

    const active = this.app.workspace.getActiveFile();
    const activeDate = active ? getDateFromFile(active, this.settings, "day") : null;
    if (activeDate) this.selected = activeDate;

    this.registerGridEvents();
    this.registerVaultEvents();

    let prev = this.settings;
    this.register(
      settings.subscribe((s) => {
        const before = prev;
        prev = s;
        this.settings = s;
        const countersOnly = settingsWithoutCounters(before) === settingsWithoutCounters(s);
        if (countersOnly) {
          this.updateCountersWidget();
          return;
        }
        if (s.fullCalendar.showImages !== before.fullCalendar.showImages) {
          this.showImages = s.fullCalendar.showImages;
        }
        if (coverKey(s) !== coverKey(before)) {
          this.covers.clear();
        }
        this.updateCountersWidget();
        this.scheduleRender();
      }),
    );
    this.register(dailyNotes.subscribe(() => this.scheduleRender()));
    this.register(holidayStore.subscribe(() => this.scheduleRender()));
    this.register(counterToday.subscribe(() => this.updateCountersWidget()));
    this.register(counterRevision.subscribe(() => this.updateCountersWidget()));
    // Keep "today" right across midnight.
    this.registerInterval(
      window.setInterval(() => {
        if (window.moment().format(KEY_FORMAT) !== this.todayKey) this.scheduleRender(0);
      }, 60 * 1000),
    );
    this.register(() => {
      if (this.renderTimer !== null) window.clearTimeout(this.renderTimer);
    });
    dailyNotes.reindex();
    this.render();
    this.updateCountersWidget();
    return Promise.resolve();
  }

  private updateCountersWidget(): void {
    const widget = this.countersWidget;
    const host = this.countersHostEl;
    if (!widget || !host) return;
    const active = hasVisibleCounterSlots(
      this.settings.dayCounters,
      get(counterToday),
      "full",
    );
    if (!active) {
      widget.compactEl.detach();
      widget.contentEl.detach();
      host.removeClass("has-widget");
      return;
    }
    host.addClass("has-widget");
    widget.update();
    if (widget.compactEl.parentElement !== host) {
      host.append(widget.compactEl);
    }
    if (widget.isExpanded()) {
      if (widget.contentEl.parentElement !== host) {
        host.append(widget.contentEl);
      }
    } else {
      widget.contentEl.detach();
    }
  }

  onClose(): Promise<void> {
    this.gen.next();
    this.queue.cancelPending();
    this.observer?.disconnect();
    this.observer = null;
    this.thumbs.clear();
    this.covers.clear();
    this.cells = [];
    this.cellKeys = [];
    this.countersWidget?.destroy();
    this.countersWidget = null;
    this.contentEl.empty();
    return Promise.resolve();
  }

  // ---------- events ----------

  private registerVaultEvents(): void {
    const { vault, metadataCache, workspace } = this.app;
    const isImage = (f: TAbstractFile) => f instanceof TFile && isImageExtension(f.extension);
    const isMd = (f: TAbstractFile) => f instanceof TFile && f.extension === "md";
    const isDaily = (f: TAbstractFile) => f instanceof TFile && !!getDateFromFile(f, this.settings, "day");
    const wasDaily = (path: string) => Object.values(get(dailyNotes)).some((f) => f.path === path);

    this.registerEvent(
      vault.on("create", (f) => {
        if (!workspace.layoutReady) return;
        if (isImage(f)) {
          if (this.covers.onImageAdded().length) this.scheduleRender();
        } else if (isMd(f) && isDaily(f)) {
          dailyNotes.reindex();
        }
      }),
    );
    this.registerEvent(
      vault.on("delete", (f) => {
        if (isImage(f)) {
          this.thumbs.drop(f.path);
          if (this.covers.onImageRemoved(f.path).length) this.scheduleRender();
        } else if (isMd(f)) {
          this.covers.invalidateNote(f.path);
          if (wasDaily(f.path)) dailyNotes.reindex();
        }
      }),
    );
    this.registerEvent(
      vault.on("rename", (f, oldPath) => {
        if (isImage(f) || isImageExtension(extOf(oldPath))) {
          this.thumbs.drop(oldPath);
          const a = this.covers.onImageRemoved(oldPath);
          const b = this.covers.onImageAdded();
          if (a.length || b.length) this.scheduleRender();
        } else if (isMd(f)) {
          this.covers.invalidateNote(oldPath);
          this.covers.invalidateNote(f.path);
          if (wasDaily(oldPath) || isDaily(f)) dailyNotes.reindex();
        }
      }),
    );
    this.registerEvent(
      vault.on("modify", (f) => {
        if (isImage(f)) {
          this.thumbs.drop(f.path);
          if (this.covers.onImageRemoved(f.path).length) this.scheduleRender();
        }
      }),
    );
    // Note content changed (embeds, calendar-cover): only that day is recomputed.
    this.registerEvent(
      metadataCache.on("changed", (file) => {
        if (this.visibleNotes.has(file.path)) {
          this.covers.invalidateNote(file.path);
          this.scheduleRender();
        }
      }),
    );
    this.registerEvent(
      metadataCache.on("resolved", () => {
        let any = false;
        for (const path of this.visibleNotes) {
          if (this.covers.get(path)?.pending) {
            this.covers.invalidateNote(path);
            any = true;
          }
        }
        if (any) this.scheduleRender();
      }),
    );
    this.registerEvent(
      workspace.on("file-open", (file) => {
        const date = file ? getDateFromFile(file, this.settings, "day") : null;
        if (date && !date.isSame(this.selected, "day")) {
          this.selected = date;
          this.scheduleRender();
        }
      }),
    );
  }

  private registerGridEvents(): void {
    const grid = this.gridEl;
    const cellOf = (e: Event): { el: HTMLElement; date: Moment } | null => {
      const target = isHtmlElement(e.target) ? e.target : null;
      const found = target?.closest(".cwt-fc-day");
      if (!isHtmlElement(found)) return null;
      const key = found.getAttr("data-date");
      return key ? { el: found, date: window.moment(key, KEY_FORMAT, true) } : null;
    };
    this.registerDomEvent(grid, "click", (e: MouseEvent) => {
      const c = cellOf(e);
      if (!c) return;
      const target = isHtmlElement(e.target) ? e.target : null;
      if (target?.closest(".cwt-fc-gallery")) {
        e.stopPropagation();
        this.openGallery(c.date);
        return;
      }
      if (target?.closest(".cwt-fc-zoom")) {
        e.stopPropagation();
        this.zoom(c.date);
        return;
      }
      if (target?.closest(".cwt-fc-holiday")) {
        e.stopPropagation();
        showHolidayMenu(this.plugin, c.date, e);
        return;
      }
      this.openDay(c.date, e.ctrlKey || e.metaKey);
    });
    this.registerDomEvent(grid, "keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const target = isHtmlElement(e.target) ? e.target : null;
      if (!target?.hasClass("cwt-fc-day")) return; // buttons inside handle themselves
      const c = cellOf(e);
      if (!c) return;
      e.preventDefault();
      this.openDay(c.date, e.ctrlKey || e.metaKey);
    });
    this.registerDomEvent(grid, "contextmenu", (e: MouseEvent) => {
      const c = cellOf(e);
      if (!c) return;
      e.preventDefault();
      showDayMenu(this.plugin, c.date, e);
    });
    this.registerDomEvent(grid, "mouseover", (e: MouseEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const c = cellOf(e);
      const note = c ? this.plugin.findDailyNote(c.date) : null;
      if (c && note) {
        this.app.workspace.trigger("link-hover", this, c.el, c.date.format(noteFormat(this.settings, "day")), note.path);
      }
    });
  }

  private openDay(date: Moment, inNewSplit: boolean): void {
    this.selected = date.clone();
    this.scheduleRender();
    void this.plugin.openPeriodic(date, "day", inNewSplit);
  }

  private zoom(date: Moment): void {
    const cell = this.cells[this.cellKeys.indexOf(date.format(KEY_FORMAT))];
    if (!cell?.cover) return;
    if (cell.note && this.galleryOf(cell.note).length > 1) {
      this.openGallery(date);
      return;
    }
    new ImagePreviewModal(this.app, {
      file: cell.cover,
      title: date.format("LL"),
      openNote: () => this.openDay(date, false),
    }).open();
  }

  /** All photos of the day; opened from the badge, never opens the note by itself. */
  private openGallery(date: Moment): void {
    const cell = this.cells[this.cellKeys.indexOf(date.format(KEY_FORMAT))];
    const note = cell?.note;
    if (!note) return;
    const files = this.galleryOf(note);
    if (!files.length) return;
    const entry = this.covers.get(note.path);
    const canSet = this.settings.fullCalendar.useCoverProperty;
    new GalleryModal(this.app, {
      files,
      start: Math.max(0, files.findIndex((f) => f.path === cell.cover?.path)),
      title: date.format("LL"),
      coverSet: entry?.coverSet ? entry.cover : null,
      canSetCover: canSet,
      thumb: (f) => this.thumbs.get(f, 256),
      setCover: (f) => this.saveCover(note, f),
      restoreAuto: () => this.saveCover(note, null),
      openNote: () => this.openDay(date, false),
    }).open();
  }

  /** Explicit button press only: writes calendar-cover, then shows the result at once. */
  private async saveCover(note: TFile, file: TFile | null): Promise<void> {
    try {
      await setDayCover(this.app, note, file);
    } catch (err) {
      new Notice(t("gallery.saveFailed"));
      throw err;
    }
    // The metadata cache "changed" event recomputes it later; don't wait for it.
    const entry = this.covers.get(note.path);
    if (entry) {
      const auto = autoCover(entry.images ?? [], this.settings.fullCalendar.coverPick);
      this.covers.set(note.path, { ...entry, cover: file ? file.path : auto, coverSet: !!file });
    } else {
      this.covers.invalidateNote(note.path);
    }
    this.scheduleRender(0);
  }

  private galleryOf(note: TFile): TFile[] {
    const paths = this.covers.get(note.path)?.images ?? [];
    return paths
      .map((p) => this.app.vault.getAbstractFileByPath(p))
      .filter((f): f is TFile => f instanceof TFile);
  }

  private toggleImages(): void {
    this.showImages = !this.showImages;
    if (this.settings.fullCalendar.rememberImages) {
      const value = this.showImages;
      void this.plugin.writeOptions((o) => ({ fullCalendar: { ...o.fullCalendar, showImages: value } }));
    }
    this.scheduleRender(0);
  }

  // ---------- rendering ----------

  private scheduleRender(delay = 50): void {
    if (this.renderTimer !== null) window.clearTimeout(this.renderTimer);
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null;
      this.render();
    }, delay);
  }

  private render(): void {
    if (!this.gridEl) return;
    const s = this.settings;
    configureGlobalMomentLocale(s.localeOverride, s.weekStart);
    this.month = window.moment(this.month.format(KEY_FORMAT), KEY_FORMAT); // re-read with the current locale
    const sig = [window.moment.locale(), s.dateFieldFormat, s.language, window.moment.localeData().firstDayOfWeek()].join("|");
    if (sig !== this.headerSig) {
      this.headerSig = sig;
      this.buildHeader();
      this.buildWeekdays();
    }
    this.updateHeader();

    const today = window.moment();
    this.todayKey = today.format(KEY_FORMAT);
    const token = this.gen.next();
    this.queue.cancelPending();
    this.observer?.disconnect();

    const dates = monthGridDates(this.month);
    const keys = dates.map((d) => d.format(KEY_FORMAT));
    const sameGrid = keys.length === this.cellKeys.length && keys.every((k, i) => k === this.cellKeys[i]);
    if (!sameGrid) {
      this.gridEl.empty();
      this.cells = [];
    }
    this.gridEl.setCssProps({
      "--cwt-fc-rows": String(dates.length / 7),
      "--cwt-fc-dim": dimOpacity(s.fullCalendar.dimOtherMonths),
    });
    this.gridEl.toggleClass("is-photos", this.showImages);
    this.visibleNotes.clear();

    dates.forEach((date, i) => {
      const note = this.plugin.findDailyNote(date);
      if (note) this.visibleNotes.add(note.path);
      const cover = this.showImages && note ? this.coverOf(note) : null;
      const gallery = cover && note ? this.galleryOf(note).length : 0;
      const desc = this.describe(date, today, note, cover, gallery);
      const old = sameGrid ? this.cells[i] : undefined;
      if (old && old.sig === desc.sig) {
        old.cover = cover;
        old.note = note;
        return;
      }
      const el = this.buildCell(date, desc, note, cover);
      if (old) {
        old.el.replaceWith(el);
      } else {
        this.gridEl.append(el);
      }
      this.cells[i] = { el, sig: desc.sig, cover, note };
    });
    this.cellKeys = keys;
    this.covers.retain(this.visibleNotes);
    applyColorVarsIn(this.gridEl);

    // Start (or restart) loading of photos not shown yet; only visible cells load.
    for (const cell of this.cells) {
      if (cell.cover && !cell.el.hasClass("is-loaded")) this.observer?.observe(cell.el);
    }
    this.loadToken = token;
  }

  private loadToken = 0;

  private onVisible(entries: IntersectionObserverEntry[]): void {
    const token = this.loadToken;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      this.observer?.unobserve(el);
      const cell = this.cells.find((c) => c.el === el);
      if (!cell?.cover) continue;
      const file = cell.cover;
      const img = cell.el.querySelector("img.cwt-fc-photo");
      if (!img?.instanceOf(HTMLImageElement)) continue;
      const target = thumbTarget(Math.max(cell.el.clientWidth, cell.el.clientHeight), activeWindow.devicePixelRatio);
      const ready = this.thumbs.peek(file, target);
      if (ready) {
        img.src = ready;
        continue;
      }
      this.queue.push(async () => {
        if (!this.gen.isCurrent(token) || !img.isConnected) return; // month changed meanwhile
        const url = await this.thumbs.get(file, target);
        if (img.isConnected) img.src = url;
      });
    }
  }

  private coverOf(note: TFile): TFile | null {
    let entry = this.covers.get(note.path);
    if (!entry) {
      const fc = this.settings.fullCalendar;
      entry = findCover(this.app, note, fc.coverPick, fc.useCoverProperty);
      this.covers.set(note.path, entry);
    }
    if (!entry.cover) return null;
    const file = this.app.vault.getAbstractFileByPath(entry.cover);
    return file instanceof TFile ? file : null;
  }

  private describe(date: Moment, today: Moment, note: TFile | null, cover: TFile | null, gallery: number): IDayDesc {
    const s = this.settings;
    const marks = s.showImportantMarks === false ? null : getDayMarks(window.moment, date, s.importantDays);
    const important = marks?.important ?? null;
    const prepare = !important && marks?.preparingFor.length ? marks.preparingFor[0].day.color : "";
    const holidays = s.showHolidayMarks === false ? [] : holidaysFor(date).map((h) => h.name);
    const d = {
      other: !date.isSame(this.month, "month"),
      today: date.isSame(today, "day"),
      selected: !!this.selected && date.isSame(this.selected, "day"),
      weekend: date.day() === 0 || date.day() === 6,
      note: note?.path ?? "",
      important: important ? { color: important.color, title: dayTitle(important) } : null,
      prepare,
      holidays,
      cover: cover ? `${cover.path}|${cover.stat.mtime}` : "",
      gallery,
    };
    return { ...d, sig: JSON.stringify(d) };
  }

  private buildCell(date: Moment, d: IDayDesc, note: TFile | null, cover: TFile | null): HTMLElement {
    const label = date.format("LL") + (note ? `, ${t("full.hasNote")}` : "");
    const el = createDiv({
      cls: "cwt-fc-day",
      attr: { role: "button", tabindex: "0", "data-date": date.format(KEY_FORMAT), "aria-label": label },
    });
    el.toggleClass("is-other-month", d.other);
    el.toggleClass("is-today", d.today);
    el.toggleClass("is-selected", d.selected);
    el.toggleClass("is-weekend", d.weekend);
    el.toggleClass("has-note", !!note);
    if (d.important) {
      el.addClass("cwt-important");
      el.setAttr("data-cwt-important", d.important.color);
    } else if (d.prepare) {
      el.addClass("cwt-prepare");
      el.setAttr("data-cwt-prepare", d.prepare);
    }
    if (cover) {
      el.addClass("has-photo");
      const media = el.createDiv("cwt-fc-media");
      const img = media.createEl("img", {
        cls: "cwt-fc-photo",
        attr: { alt: t("full.cover", { date: date.format("LL") }), decoding: "async", draggable: "false" },
      });
      img.addEventListener("load", () => el.addClass("is-loaded"));
      img.addEventListener("error", () => {
        el.removeClass("has-photo");
        media.remove();
        el.querySelector(".cwt-fc-zoom")?.remove();
      });
      const zoom = el.createEl("button", {
        cls: "clickable-icon cwt-fc-zoom",
        attr: { type: "button", "aria-label": t("full.zoom") },
      });
      setIcon(zoom, "maximize-2");
      if (d.gallery > 1) {
        const badge = el.createEl("button", {
          cls: "cwt-fc-gallery",
          attr: { type: "button", "aria-label": t("gallery.badge", { count: d.gallery }) },
        });
        setIcon(badge.createSpan("cwt-fc-gallery-icon"), "images");
        badge.createSpan({ text: String(d.gallery) });
      }
    }
    const head = el.createDiv("cwt-fc-head");
    head.createSpan({ cls: "cwt-fc-num", text: date.format("D") });
    if (note) head.createSpan({ cls: "cwt-fc-dot", attr: { "aria-hidden": "true" } });
    if (d.holidays.length) {
      head.createEl("button", {
        cls: "cwt-fc-holiday",
        text: "🎉",
        attr: { type: "button", "aria-label": `${t("full.holidays")}: ${d.holidays.join(", ")}` },
      });
    }
    const labels = [d.important?.title ?? "", ...d.holidays].filter(Boolean);
    if (labels.length) {
      const box = el.createDiv("cwt-fc-labels");
      labels.forEach((text, i) =>
        box.createDiv({ cls: i === 0 && d.important?.title ? "cwt-fc-label is-important" : "cwt-fc-label", text }),
      );
    }
    return el;
  }

  private buildHeader(): void {
    const h = this.headerEl;
    h.empty();
    const nav = h.createDiv("cwt-fc-nav");
    const iconBtn = (parent: HTMLElement, icon: string, label: string, fn: (e: MouseEvent) => void) => {
      const b = parent.createEl("button", { cls: "clickable-icon", attr: { type: "button", "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("click", fn);
      return b;
    };
    iconBtn(nav, "chevron-left", t("full.prev"), () => this.goToMonth(this.month.clone().subtract(1, "month")));
    const todayBtn = nav.createEl("button", { cls: "cwt-fc-today", text: t("full.today"), attr: { type: "button" } });
    todayBtn.addEventListener("click", () => this.goToDate(window.moment()));
    iconBtn(nav, "chevron-right", t("full.next"), () => this.goToMonth(this.month.clone().add(1, "month")));

    this.titleEl = h.createEl("button", { cls: "cwt-fc-title", attr: { type: "button", "aria-label": t("cmd.dateNavigator") } });
    this.titleEl.addEventListener("click", () =>
      this.plugin.showDateNavigator(this.month.clone(), (m) => this.goToMonth(m)),
    );

    const pickers = h.createDiv("cwt-fc-pickers");
    this.monthSel = pickers.createEl("select", { cls: "dropdown", attr: { "aria-label": t("full.month") } });
    for (let i = 0; i < 12; i++) {
      this.monthSel.createEl("option", { value: String(i), text: window.moment().month(i).format("MMMM") });
    }
    this.monthSel.addEventListener("change", () => {
      this.goToMonth(this.month.clone().month(Number(this.monthSel.value)));
    });
    this.yearInput = pickers.createEl("input", {
      cls: "cwt-fc-year",
      attr: { type: "number", min: "1000", max: "9999", "aria-label": t("full.year") },
    });
    this.yearInput.addEventListener("change", () => {
      const y = Number(this.yearInput.value);
      if (Number.isInteger(y) && y >= 1000 && y <= 9999) this.goToMonth(this.month.clone().year(y));
    });
    createDateField(pickers, {
      value: "",
      format: this.settings.dateFieldFormat,
      label: t("full.goTo"),
      onChange: (iso) => {
        if (iso) this.goToDate(window.moment(iso, KEY_FORMAT, true));
      },
    });

    const tools = h.createDiv("cwt-fc-tools");
    this.imagesBtn = tools.createEl("button", { cls: "cwt-fc-images", attr: { type: "button" } });
    setIcon(this.imagesBtn.createSpan("cwt-fc-images-icon"), "image");
    this.imagesBtn.createSpan({ cls: "cwt-fc-images-text", text: t("full.showImages") });
    this.imagesBtn.addEventListener("click", () => this.toggleImages());
    iconBtn(tools, "more-horizontal", t("menu.header"), (e) =>
      showMainMenu(this.plugin, this.month.clone(), e, { toggle: true }),
    );
  }

  private updateHeader(): void {
    this.titleEl.setText(this.month.format("MMMM YYYY"));
    this.monthSel.value = String(this.month.month());
    this.yearInput.value = String(this.month.year());
    this.imagesBtn.toggleClass("is-active", this.showImages);
    this.imagesBtn.setAttr("aria-pressed", String(this.showImages));
  }

  private buildWeekdays(): void {
    this.weekdaysEl.empty();
    const data = window.moment.localeData();
    for (const day of weekdayOrder(data.firstDayOfWeek())) {
      const cell = this.weekdaysEl.createDiv({ cls: "cwt-fc-weekday", text: data.weekdaysShort()[day] });
      cell.toggleClass("is-weekend", day === 0 || day === 6);
    }
  }
}

/** Settings that change which image a note gets. */
function coverKey(s: ISettings): string {
  return JSON.stringify([s.fullCalendar.coverPick, s.fullCalendar.useCoverProperty, s.daily]);
}

/** Everything except Day Counters (a counter change must not re-render day cells). */
function settingsWithoutCounters(s: ISettings): string {
  const { dayCounters: _dayCounters, ...rest } = s;
  void _dayCounters;
  return JSON.stringify(rest);
}
