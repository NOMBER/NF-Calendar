import { startupInsertIndex } from "src/core/tabs";
import type { Moment, WeekSpec } from "moment";
import { FileView, Notice, Platform, Plugin, TFile, getLanguage as getObsidianLanguage } from "obsidian";
import type { App, Modal, TAbstractFile, WorkspaceLeaf } from "obsidian";
import { get } from "svelte/store";

import { VIEW_TYPE_CALENDAR, VIEW_TYPE_DAY_COUNTERS, VIEW_TYPE_FULL_CALENDAR } from "./constants";
import { SingletonOpener } from "src/core/fullCalendar";
import {
  addCounterEvent,
  applyCounterPathRename,
  clearEventFromSlots,
  deleteCounterEvent,
  pathTouchesMirror,
  reconcileCounters,
  resolveCounter,
  updateCounterEvent,
  todayIso,
} from "src/core/dayCounters";
import type { CounterEvent, CounterKind } from "src/core/dayCounters";
import {
  applyCounterRestore,
  buildCounterSnapshot,
  previewCounterRestore,
} from "src/core/counterBackup";
import type { ICounterBackupSnapshot, RestoreStrategy } from "src/core/counterBackup";
import {
  checkCounterMirrorStatus,
  readCounterBackupFile,
  resolveLinkedCounterNote,
  syncCounterMirror,
} from "src/io/counterBackup";
import type { IMirrorSyncResult } from "src/io/counterBackup";
import { sanitizeVaultPath } from "src/core/paths";
import { getLanguage, setLanguage, t } from "src/core/i18n";
import {
  adjacentDate,
  contextDate,
  datesForMonthFrom,
  datesFromStartOf,
  datesOfPeriod,
  datesUntilEndOf,
  missingDates,
} from "src/core/dates";
import type { Granularity } from "src/core/dates";
import { errorMessage, isRecord } from "src/core/unknown";
import { applyColorVarsIn } from "src/ui/colors";
import {
  dayKey,
  holidayDismissKey,
  importantDismissKey,
  removeEventFromDay,
} from "src/core/important";
import { planUndo } from "src/core/organize";
import type { DailyFolderLayout } from "src/core/organize";
import { buildOrganizePlan, removeEmptyOrganizeFolders, runMoves } from "src/io/organize";
import { OrganizeModal } from "src/ui/modals/organize";
import type { IImportantDay, UpcomingFilter } from "src/core/important";
import { isEffectivelyEmpty, mergeTemplate } from "src/core/merge";
import type { MergeMode } from "src/core/merge";
import {
  dailyFolderLayout,
  migrateSettings,
  periodicConfig,
  shouldOpenOnStartup,
} from "src/core/settings";
import type { ISettings, IStatsView } from "src/core/settings";
import { otherDailyNoteCreators, readExternalPeriodicSettings } from "src/io/external";
import { holidaysFor, rebuildHolidays, touchesHolidays } from "src/io/holidays";
import {
  chooseTemplateFor,
  createNote,
  findNote,
  getAllNotes,
  getDateFromFile,
  notePaths,
  getNotePath,
  openFile,
  renderTemplateFor,
} from "src/io/notes";
import { describeCandidate, typeLabel } from "src/ui/labels";
import { ApplyTemplateModal } from "src/ui/modals/applyTemplate";
import { BatchCreateModal } from "src/ui/modals/batchCreate";
import type { IBatchItem } from "src/ui/modals/batchCreate";
import { ConfirmationModal } from "src/ui/modals/confirm";
import { DateNavigatorModal } from "src/ui/modals/dateNavigator";
import {
  isBlankDailyNote,
  pickRandomDay,
  pickRandomNonEmptyDay,
  scopesFromPrefs,
} from "src/core/random";
import type { IRandomPrefs, RandomScope } from "src/core/random";
import { ImportantDayModal } from "src/ui/modals/importantDay";
import { ImportantListModal } from "src/ui/modals/importantList";
import { StatsModal } from "src/ui/modals/stats";
import { CalendarSettingsTab } from "src/ui/settingsTab";
import {
  activeFile,
  bindApp,
  dailyNotes,
  monthlyNotes,
  settings,
  weeklyNotes,
} from "src/ui/stores";
import { counterBackupStatus, counterRevision, counterToday } from "src/ui/counterState";
import CalendarView from "src/ui/view";
import FullCalendarView from "src/ui/fullCalendar";
import DayCountersView from "src/ui/dayCountersView";
import { DayCounterModal } from "src/ui/modals/dayCounter";
import { CounterBackupPathModal, RestoreCountersModal } from "src/ui/modals/counterBackup";

declare global {
  interface Window {
    app: App;
    moment: typeof import("moment");
    _bundledLocaleWeekSpec: WeekSpec;
  }
}

/** Plugin entry: lifecycle, commands and the actions behind menus. */
export default class CalendarPlugin extends Plugin {
  public options: ISettings;
  /** Modals opened by the plugin, closed on unload so no callback outlives it. */
  private openModals = new Set<Modal>();
  private batchRunning = false;

  private applyCustomColors(): void {
    const root = typeof activeDocument === "undefined" ? null : activeDocument;
    applyColorVarsIn(root);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR)) {
      applyColorVarsIn(leaf.view.containerEl);
    }
  }

  onunload(): void {
    this.openModals.forEach((m) => m.close());
    this.openModals.clear();
  }

  /**
   * Open a modal and remember it until it closes.
   * Deferred so Obsidian can finish closing a Menu (delay 0 = one tick) or
   * another Modal (pass MODAL_HANDOFF_MS) first — opening synchronously from
   * Menu.onClick / Modal button handlers often fails or is dismissed silently.
   */
  public show(modal: Modal, delayMs = 0): void {
    // Stash the previous closer so we can invoke it with the modal as `this`.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- previous closer is called with .call(modal)
    const previousClose = modal.onClose;
    modal.onClose = () => {
      this.openModals.delete(modal);
      previousClose?.call(modal);
    };
    this.openModals.add(modal);
    window.setTimeout(() => {
      try {
        modal.open();
      } catch (err) {
        this.openModals.delete(modal);
        console.error("[NF-Calendar] failed to open modal", err);
        new Notice(t("notice.modalFailed"));
      }
    }, delayMs);
  }

  async onload(): Promise<void> {
    bindApp(this.app);
    this.register(
      settings.subscribe((value) => {
        this.options = value;
        setLanguage(value.language, getObsidianLanguage());
        this.applyCustomColors();
      }),
    );

    const raw: unknown = await this.loadData();
    const isV1 = isRecord(raw) && typeof raw.settingsVersion !== "number";
    settings.set(migrateSettings(raw, {}, this.app.vault.configDir).settings);
    if (!isV1) {
      await this.saveData(this.options);
    }

    this.registerView(VIEW_TYPE_CALENDAR, (leaf: WorkspaceLeaf) => new CalendarView(leaf, this));
    this.registerView(VIEW_TYPE_FULL_CALENDAR, (leaf: WorkspaceLeaf) => new FullCalendarView(leaf, this));
    this.registerView(VIEW_TYPE_DAY_COUNTERS, (leaf: WorkspaceLeaf) => new DayCountersView(leaf, this));
    this.registerCommands();
    this.addSettingTab(new CalendarSettingsTab(this.app, this));
    counterToday.set(todayIso());
    this.register(() => {
      if (this.mirrorTimer !== null) window.clearTimeout(this.mirrorTimer);
      if (this.mirrorStatusTimer !== null) window.clearTimeout(this.mirrorStatusTimer);
    });
    // One shared lifecycle for counter date changes (no per-view timers).
    this.registerInterval(window.setInterval(() => this.onCounterDayCheck(), 60 * 1000));
    this.registerDomEvent(activeDocument, "visibilitychange", () => {
      if (!activeDocument.hidden) this.onCounterDayCheck();
    });
    this.registerDomEvent(window, "focus", () => this.onCounterDayCheck());
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => this.onCounterFileRenamed(file, oldPath)),
    );
    this.registerEvent(this.app.vault.on("delete", (file) => this.onCounterFileDeleted(file)));
    this.registerEvent(this.app.vault.on("modify", (file) => this.onCounterFileModified(file)));

    // Captured before onLayoutReady: false only during the app start.
    const layoutReadyAtLoad = this.app.workspace.layoutReady;
    this.app.workspace.onLayoutReady(async () => {
      if (isV1) {
        // v1.0.0 read folder/format/template from Daily Notes / Periodic
        // Notes. Copy them once so nothing changes for the user.
        const migrated = migrateSettings(raw, readExternalPeriodicSettings(this.app), this.app.vault.configDir);
        settings.set(migrated.settings);
        await this.saveData(this.options);
        new Notice(t("notice.migrated"), 8000);
      }
      this.rebuildHolidays();
      const onHolidayEvent = (file: TAbstractFile, oldPath?: string) => {
        if (touchesHolidays(file, oldPath)) {
          this.rebuildHolidays();
        }
      };
      this.registerEvent(this.app.vault.on("create", (f) => onHolidayEvent(f)));
      this.registerEvent(this.app.vault.on("delete", (f) => onHolidayEvent(f)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => onHolidayEvent(f, old)));
      this.registerEvent(this.app.vault.on("create", (f) => this.checkDuplicateDaily(f)));
      for (const f of this.app.vault.getMarkdownFiles()) {
        this.checkDuplicateDaily(f); // a note created by another plugin before we were ready
      }
      this.reindexAll();
      this.initLeaf();
      this.onCounterDayCheck();
      void this.refreshCounterMirrorStatus();
      if (
        shouldOpenOnStartup(
          this.options.openDailyOnStartup,
          layoutReadyAtLoad,
          this.options.daily.enabled !== false,
        )
      ) {
        await this.openTodayOnStartup();
      }
    });
  }

  /** Startup: focus today's note if a tab already shows it, else open / create it (no confirmation). */
  private async openTodayOnStartup(): Promise<void> {
    try {
      const today = window.moment();
      let file = findNote(this.app, this.options, today, "day");
      if (!file) {
        file = await createNote(this.app, today, this.options, "day");
      }
      if (!file) {
        return;
      }
      const path = file.path;
      const leaf = this.app.workspace
        .getLeavesOfType("markdown")
        .find((l) => l.view instanceof FileView && l.view.file?.path === path);
      if (leaf) {
        this.app.workspace.setActiveLeaf(leaf, { focus: true });
      } else {
        await this.openInStartupTab(file);
      }
      activeFile.setFile(file);
      dailyNotes.reindex();
    } catch (err) {
      console.error("[NF-Calendar] open daily note on startup failed", err);
    }
  }

  /**
   * New tab for today's note on startup. "left": a fresh leaf created with the
   * public createLeafInParent() in the active tab group, right after its last
   * pinned tab (first if none). Mobile, "right" or anything unexpected: the
   * old behaviour (current/next tab).
   */
  private async openInStartupTab(file: TFile): Promise<void> {
    if (this.options.startupTabPosition === "left" && !Platform?.isMobile) {
      try {
        const ws = this.app.workspace;
        const ref = ws.getMostRecentLeaf(ws.rootSplit) ?? ws.getMostRecentLeaf();
        const parent = ref?.parent;
        const rawChildren = parent && "children" in parent ? (parent as { children?: unknown }).children : undefined;
        const children = Array.isArray(rawChildren) ? (rawChildren as WorkspaceLeaf[]) : undefined;
        if (parent && children && children.length > 0) {
          const pinned = children.map((l) => {
            try {
              return !!l.getViewState?.().pinned;
            } catch {
              return false;
            }
          });
          // An empty current tab (e.g. a fresh vault) is simply reused.
          const refEmpty = ref?.view?.getViewType?.() === "empty";
          if (!refEmpty) {
            const leaf = ws.createLeafInParent(parent, startupInsertIndex(pinned));
            const mode = this.app.vault.getConfig?.("defaultViewMode");
            const state = typeof mode === "string" && mode ? { mode } : undefined;
            await leaf.openFile(file, { active: true, ...(state ? { state } : {}) });
            ws.setActiveLeaf(leaf, { focus: true });
            return;
          }
        }
      } catch (err) {
        console.warn("[NF-Calendar] startup tab left failed, opening on the right", err);
      }
    }
    await openFile(this.app, file, false);
  }

  private warnedDuplicates = new Set<string>();

  /**
   * Year folders on, and a daily note appears directly in the daily folder
   * while the same date already exists in a year folder: something else
   * (usually the core Daily notes plugin or Periodic Notes) created it.
   * We never delete it; we tell the user which file to check.
   */
  private checkDuplicateDaily(f: TAbstractFile): void {
    if (!(f instanceof TFile) || f.extension !== "md" || dailyFolderLayout(this.options.daily) === "flat") {
      return;
    }
    const date = getDateFromFile(f, this.options, "day");
    if (!date) {
      return;
    }
    const [expected] = notePaths(date, this.options, "day", this.app.vault.configDir);
    if (!expected || expected === f.path || this.warnedDuplicates.has(f.path)) {
      return;
    }
    if (this.app.vault.getAbstractFileByPath(expected) instanceof TFile) {
      this.warnedDuplicates.add(f.path);
      const who = otherDailyNoteCreators(this.app);
      new Notice(
        t("notice.duplicateDaily", {
          dup: f.path,
          main: expected,
          who: who.length ? who.join(", ") : "?",
        }),
        0,
      );
    }
  }

  private registerCommands(): void {
    const cmd = (id: string, name: string, callback: () => unknown, check?: () => boolean) =>
      this.addCommand(
        check
          ? {
              id,
              name,
              checkCallback: (checking: boolean) => {
                if (!check()) {
                  return false;
                }
                if (!checking) {
                  void callback();
                }
                return true;
              },
            }
          : { id, name, callback: () => void callback() },
      );

    cmd(
      "show-calendar-view",
      t("cmd.openView"),
      () => this.initLeaf(),
      () => this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR).length === 0,
    );
    cmd("open-full-calendar", t("cmd.openFull"), () => this.openFullCalendar());
    cmd("open-day-counters", t("cmd.openDayCounters"), () => this.openDayCounters());
    cmd("open-yesterday-daily-note", t("cmd.openYesterday"), () => this.openDailyNoteForOffset(-1));
    cmd("open-today-daily-note", t("cmd.openToday"), () => this.openDailyNoteForOffset(0));
    cmd("open-tomorrow-daily-note", t("cmd.openTomorrow"), () => this.openDailyNoteForOffset(1));
    cmd("organize-daily-notes-by-year", t("cmd.organize"), () => this.organizeDailyNotes("year"));
    cmd("organize-daily-notes-by-year-month", t("cmd.organizeYearMonth"), () =>
      this.organizeDailyNotes("year-month"),
    );
    cmd("organize-daily-notes-flat", t("cmd.organizeFlat"), () => this.organizeDailyNotes("flat"));
    cmd(
      "undo-last-organize",
      t("cmd.undoOrganize"),
      () => this.undoLastOrganize(),
      () => !!this.options.lastOrganize,
    );
    cmd("open-previous-daily-note", t("cmd.prevDaily"), () => this.openAdjacentDailyNote(-1));
    cmd("open-next-daily-note", t("cmd.nextDaily"), () => this.openAdjacentDailyNote(1));
    cmd(
      "open-weekly-note",
      t("cmd.openWeekly"),
      () => this.openPeriodic(window.moment(), "week", false),
      () => this.options.weekly.enabled,
    );
    cmd(
      "open-monthly-note",
      t("cmd.openMonthly"),
      () => this.openPeriodic(window.moment(), "month", false),
      () => this.options.monthly.enabled,
    );
    cmd("create-missing-daily-notes-week", t("cmd.missingWeek"), () =>
      this.createMissingDailyNotes("week"),
    );
    cmd("create-missing-daily-notes-week-back", t("cmd.missingWeekBack"), () =>
      this.createMissingDailyNotes("weekBack"),
    );
    cmd("create-missing-daily-notes-week-full", t("cmd.missingWeekFull"), () =>
      this.createMissingDailyNotes("weekFull"),
    );
    cmd("create-missing-daily-notes-month", t("cmd.missingMonth"), () =>
      this.createMissingDailyNotes("month"),
    );
    cmd(
      "create-missing-daily-notes-displayed-month",
      t("menuItem.missingDisplayedMonth"),
      () => {
        const view = this.getView();
        const month = view ? view.displayedMonth() : window.moment();
        void this.createMissingDailyNotes(month);
      },
    );
    cmd(
      "apply-template-to-active-note",
      t("cmd.applyTemplate"),
      () => this.applyTemplateToActiveNote(),
      () => !!this.app.workspace.getActiveFile(),
    );
    cmd("show-important-days", t("cmd.importantList"), () => this.showImportantDays());
    cmd("open-random-daily-note", t("cmd.randomDaily"), () => this.openRandomFromDefaults());
    cmd("show-statistics", t("cmd.statistics"), () => this.showStatistics());
    cmd("show-date-navigator", t("cmd.dateNavigator"), () => {
      const view = this.getView();
      const month = view ? view.displayedMonth() : window.moment();
      this.showDateNavigator(month, (m) => {
        view?.goToMonth(m);
      });
    });
    cmd("open-plugin-settings", t("cmd.settings"), () => this.openSettings());
    cmd("toggle-holiday-marks", t("cmd.toggleHolidays"), () =>
      this.writeOptions((o) => ({ showHolidayMarks: !(o.showHolidayMarks !== false) })),
    );
    cmd("toggle-important-marks", t("cmd.toggleImportant"), () =>
      this.writeOptions((o) => ({ showImportantMarks: !(o.showImportantMarks !== false) })),
    );
    cmd("reveal-active-note", t("cmd.reveal"), () => this.getView()?.revealActiveNote());
  }

  getView(): CalendarView | null {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR)[0];
    return leaf?.view instanceof CalendarView ? leaf.view : null;
  }

  private fullOpener = new SingletonOpener<WorkspaceLeaf>(
    () => this.app.workspace.getLeavesOfType(VIEW_TYPE_FULL_CALENDAR)[0],
    async () => {
      const leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE_FULL_CALENDAR, active: true });
      return leaf;
    },
  );

  private dayCountersOpener = new SingletonOpener<WorkspaceLeaf>(
    () => this.app.workspace.getLeavesOfType(VIEW_TYPE_DAY_COUNTERS)[0],
    async () => {
      const leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE_DAY_COUNTERS, active: true });
      return leaf;
    },
  );

  /** Day counters manager tab: focus an existing one, never duplicate. */
  async openDayCounters(): Promise<void> {
    try {
      const { leaf } = await this.dayCountersOpener.open();
      await this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof DayCountersView) {
        leaf.view.focus();
      }
    } catch (err) {
      console.error("[NF-Calendar] failed to open day counters", err);
    }
  }

  /**
   * Full calendar tab: an open one is focused (never a duplicate), else a
   * new tab in the main area. Starts at `month` (default: the sidebar
   * calendar's month) when given or newly created.
   */
  async openFullCalendar(month?: Moment): Promise<void> {
    try {
      const { leaf, created } = await this.fullOpener.open();
      await this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      const start = month ?? (created ? this.getView()?.displayedMonth() : undefined);
      if (start && leaf.view instanceof FullCalendarView) {
        leaf.view.goToMonth(start);
      }
    } catch (err) {
      console.error("[NF-Calendar] failed to open full calendar", err);
    }
  }

  initLeaf(): void {
    if (this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR).length) {
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf) {
      void leaf.setViewState({ type: VIEW_TYPE_CALENDAR }).catch((err: unknown) => {
        console.error("[NF-Calendar] failed to open calendar view", err);
      });
    }
  }

  async writeOptions(changeOpts: (settings: ISettings) => Partial<ISettings>): Promise<void> {
    const before = this.options;
    const beforeCounterShot = JSON.stringify(buildCounterSnapshot(before.dayCounters));
    const beforeMirrorKey = this.counterMirrorKey(before);
    settings.update((old) => ({ ...old, ...changeOpts(old) }));
    const after = this.options;
    if (
      before.holidaysFolder !== after.holidaysFolder ||
      before.holidayDateOrder !== after.holidayDateOrder ||
      before.holidayPattern !== after.holidayPattern
    ) {
      this.rebuildHolidays();
    }
    if (
      before.showHolidayMarks !== after.showHolidayMarks ||
      before.showImportantMarks !== after.showImportantMarks
    ) {
      this.getView()?.refresh();
    }
    await this.saveData(this.options);
    if (
      beforeCounterShot !== JSON.stringify(buildCounterSnapshot(after.dayCounters)) ||
      beforeMirrorKey !== this.counterMirrorKey(after)
    ) {
      this.scheduleCounterMirrorSync();
    }
  }

  /** Snapshot-relevant mirror key (mirror path/enabled, language and daily path settings). */
  private counterMirrorKey(options: ISettings): string {
    return JSON.stringify([
      options.dayCounters.mirrorEnabled,
      options.dayCounters.mirrorPath,
      options.language,
      options.daily,
    ]);
  }

  /** Re-read the holidays folder (only on settings change or folder events). */
  rebuildHolidays(): void {
    try {
      rebuildHolidays(this.app, this.options);
    } catch (err) {
      console.warn("[Calendar] holidays index failed", err);
    }
  }

  private organizing = false;

  /** Preview + confirm, then move daily notes into flat / year / year-month layout. */
  organizeDailyNotes(layout: DailyFolderLayout = "year"): void {
    if (this.organizing) {
      new Notice(t("organize.busy"));
      return;
    }
    const plan = buildOrganizePlan(this.app, this.options, layout);
    const folder = this.options.daily.folder || "/";
    this.show(
      new OrganizeModal(
        this.app,
        plan,
        folder,
        layout,
        async (onProgress, opts) => {
          this.organizing = true;
          try {
            const result = await runMoves(this.app, plan.moves, onProgress);
            if (opts.removeEmpty && plan.emptyFolders.length) {
              result.removedFolders = await removeEmptyOrganizeFolders(
                this.app,
                plan.emptyFolders,
                this.options.daily.folder,
              );
            }
            if (result.done.length) {
              await this.writeOptions(() => ({
                lastOrganize: { at: new Date().toISOString(), moves: result.done },
              }));
            }
            return result;
          } finally {
            this.organizing = false;
            this.reindexAll();
          }
        },
        dailyFolderLayout(this.options.daily),
        async () => {
          await this.writeOptions((old) => ({
            daily: {
              ...old.daily,
              folderLayout: layout,
            },
          }));
          this.reindexAll();
          const key =
            layout === "flat"
              ? "organize.enabledFlat"
              : layout === "year-month"
                ? "organize.enabledYearMonth"
                : "organize.enabledYear";
          new Notice(t(key));
        },
      ),
    );
  }

  /** Move the files of the last organize run back (only where safe). */
  async undoLastOrganize(): Promise<void> {
    const journal = this.options.lastOrganize;
    if (!journal || this.organizing) {
      new Notice(t(journal ? "organize.busy" : "organize.nothingToUndo"));
      return;
    }
    const { undo, skipped } = planUndo(
      journal.moves,
      (p) => !!this.app.vault.getAbstractFileByPath(p),
    );
    this.show(
      new ConfirmationModal(this.app, {
        cta: t("organize.undo"),
        title: t("organize.undo"),
        text: t("organize.undoConfirm", { count: undo.length, skipped: skipped.length }),
        onAccept: async () => {
          this.organizing = true;
          const notice = new Notice(t("organize.progress", { done: 0, total: undo.length }), 0);
          try {
            const result = await runMoves(this.app, undo, (done, total) =>
              notice.setMessage(t("organize.progress", { done, total })),
            );
            await this.writeOptions(() => ({ lastOrganize: null }));
            new Notice(
              t("organize.undone", { moved: result.done.length, failed: result.failed.length }),
            );
          } finally {
            notice.hide();
            this.organizing = false;
            this.reindexAll();
          }
        },
      }),
    );
  }

  reindexAll(): void {
    dailyNotes.reindex();
    weeklyNotes.reindex();
    monthlyNotes.reindex();
    this.getView()?.refresh();
  }

  openSettings(): void {
    const setting = this.app.setting;
    setting?.open?.();
    setting?.openTabById?.(this.manifest.id);
  }

  // ---------- notes ----------

  findDailyNote(date: Moment): TFile | null {
    return findNote(this.app, this.options, date, "day", get(dailyNotes));
  }

  /** Open the note of a date; create it (after confirmation, if enabled) when missing. */
  async openPeriodic(date: Moment, g: Granularity, inNewSplit: boolean): Promise<void> {
    const store = g === "day" ? dailyNotes : g === "week" ? weeklyNotes : monthlyNotes;
    const done = (file: TFile) => {
      activeFile.setFile(file);
      store.reindex();
    };
    const existing = findNote(this.app, this.options, date, g, get(store));
    if (existing) {
      await openFile(this.app, existing, inNewSplit);
      done(existing);
      return;
    }
    if (!periodicConfig(this.options, g).enabled) {
      new Notice(t("notice.typeDisabled", { type: typeLabel(g) }));
      return;
    }
    const create = async () => {
      const created = await createNote(this.app, date, this.options, g);
      if (created) {
        await openFile(this.app, created, inNewSplit);
        done(created);
      }
    };
    const path = getNotePath(date, this.options, g, this.app.vault.configDir);
    if (this.options.shouldConfirmBeforeCreate && path) {
      this.show(
        new ConfirmationModal(this.app, {
          cta: t("confirm.create"),
          onAccept: create,
          text: t("confirm.text", { file: path }),
          title: t("confirm.title"),
        }),
      );
    } else {
      await create(); // an unsafe path is reported by createNote
    }
  }

  /** Previous / next EXISTING daily note relative to the active one (never creates). */
  async openAdjacentDailyNote(direction: -1 | 1): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    const current = file ? getDateFromFile(file, this.options, "day") : null;
    if (!current) {
      new Notice(t("notice.notADailyNote"));
      return;
    }
    const index = getAllNotes(this.app, this.options, "day");
    const dates = Object.values(index)
      .map((f) => getDateFromFile(f, this.options, "day"))
      .filter((d): d is Moment => !!d);
    const target = adjacentDate(dates, current, direction);
    const note = target ? findNote(this.app, this.options, target, "day", index) : null;
    if (!note) {
      new Notice(t("notice.noAdjacentNote"));
      return;
    }
    await openFile(this.app, note, false);
    activeFile.setFile(note);
  }

  private lastRandomDay: string | null = null;

  /** Command palette / dice / ⋯ menu: saved Random note prefs (year/month = today's). */
  openRandomFromDefaults(): Promise<boolean> {
    const p = this.options.random;
    const now = window.moment();
    return this.openRandomDailyNote(
      scopesFromPrefs(p, now.format("YYYY-MM-DD"), now.year(), now.month() + 1),
      p.skipEmpty,
    );
  }

  /**
   * Opens a random existing daily note in the (union of) scope(s). Uses the
   * note index (flat + year folders, one file per day); file contents are
   * read only with `skipEmpty`, and then only for the drawn candidates.
   */
  async openRandomDailyNote(
    scope: RandomScope | RandomScope[] = { kind: "all" },
    skipEmpty = false,
  ): Promise<boolean> {
    const byDay = new Map<string, TFile>();
    for (const f of Object.values(getAllNotes(this.app, this.options, "day"))) {
      const d = getDateFromFile(f, this.options, "day");
      if (d) byDay.set(d.format("YYYY-MM-DD"), f);
    }
    const opts = { exclude: this.lastRandomDay };
    const day = skipEmpty
      ? await pickRandomNonEmptyDay(
          byDay.keys(),
          scope,
          async (k) => {
            const note = byDay.get(k);
            return !note || isBlankDailyNote(await this.app.vault.cachedRead(note));
          },
          opts,
        )
      : pickRandomDay(byDay.keys(), scope, opts);
    const file = day ? byDay.get(day) : null;
    if (!day || !file) {
      new Notice(t(skipEmpty ? "notice.randomNoneNonEmpty" : "notice.randomNone"));
      return false;
    }
    this.lastRandomDay = day;
    await openFile(this.app, file, false);
    activeFile.setFile(file);
    return true;
  }

  async openDailyNoteForOffset(daysFromToday: number): Promise<void> {
    const date = window.moment().startOf("day").add(daysFromToday, "day");
    await this.openPeriodic(date, "day", false);
  }

  /**
   * Create missing daily notes for a range relative to the anchor day
   * (open daily note when the setting is on, else today):
   * week / month = from anchor to end of period;
   * weekBack = start of week → anchor; weekFull = whole week;
   * or a Moment = displayed month (from today / month start).
   */
  async createMissingDailyNotes(
    scope: "week" | "weekBack" | "weekFull" | "month" | Moment,
  ): Promise<void> {
    if (this.batchRunning) {
      return;
    }
    if (!this.options.daily.enabled) {
      new Notice(t("notice.typeDisabled", { type: typeLabel("day") }));
      return;
    }
    const today = window.moment().startOf("day");
    const active = this.app.workspace.getActiveFile();
    const anchor = contextDate(
      active && this.options.missingFromOpenNote
        ? getDateFromFile(active, this.options, "day")
        : null,
      null,
      today,
    );
    const dates =
      scope === "week"
        ? datesUntilEndOf(anchor, "week")
        : scope === "weekBack"
          ? datesFromStartOf(anchor, "week")
          : scope === "weekFull"
            ? datesOfPeriod(anchor, "week")
            : scope === "month"
              ? datesUntilEndOf(anchor, "month")
              : datesForMonthFrom(today, scope);
    if (!dates.length) {
      return;
    }
    const index = getAllNotes(this.app, this.options, "day");
    const missing = missingDates(dates, (d) => !!findNote(this.app, this.options, d, "day", index));
    if (!missing.length) {
      new Notice(
        t("notice.nothingMissing", {
          from: dates[0].format("LL"),
          to: dates[dates.length - 1].format("LL"),
        }),
      );
      return;
    }
    const items: IBatchItem[] = missing.map((d) => {
      const res = chooseTemplateFor(this.app, d, this.options, "day");
      let label = res.chosen
        ? `${res.chosen.path} — ${describeCandidate(res.chosen)}`
        : t("batch.empty");
      if (res.missing.length) {
        label += ` (${t("source.missing", { paths: res.missing.map((m) => m.path).join(", ") })})`;
      }
      return {
        dateLabel: d.format("dd, D MMM YYYY"),
        path: d.format(this.options.daily.format),
        templateLabel: label,
      };
    });
    const existingCount = dates.length - missing.length;
    const range = t("batch.range", {
      from: dates[0].format("LL"),
      to: dates[dates.length - 1].format("LL"),
      count: missing.length,
    });
    this.show(
      new BatchCreateModal(this.app, items, existingCount, () => this.runBatch(missing), range),
    );
  }

  /** Sequential on purpose: predictable order and no parallel writes. */
  private async runBatch(dates: Moment[]): Promise<void> {
    if (this.batchRunning) {
      return;
    }
    this.batchRunning = true;
    const progress = dates.length > 5 ? new Notice(t("batch.running"), 0) : null;
    let created = 0;
    let failed = 0;
    try {
      for (const d of dates) {
        // A note created meanwhile (sync, a click) is skipped, never overwritten.
        if (this.findDailyNote(d)) {
          continue;
        }
        const file = await createNote(this.app, d, this.options, "day", {
          notifyMissing: false,
          carryover: false,
        });
        if (file) {
          created++;
        } else {
          failed++;
        }
      }
    } finally {
      this.batchRunning = false;
      progress?.hide();
    }
    dailyNotes.reindex();
    this.getView()?.refresh();
    new Notice(
      t("notice.batchDone", { created, total: dates.length }) +
        (failed ? `\n${t("notice.batchFailed", { failed })}` : ""),
    );
  }

  // ---------- templates on existing notes ----------

  /** Granularity + date of a note of this plugin, if it is one. */
  noteDateOf(file: TFile): { date: Moment; g: Granularity } | null {
    for (const g of ["day", "week", "month"] as Granularity[]) {
      const date = getDateFromFile(file, this.options, g);
      if (date) {
        return { date, g };
      }
    }
    return null;
  }

  async applyTemplateToActiveNote(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    const info = file ? this.noteDateOf(file) : null;
    if (!file || !info) {
      new Notice(t("notice.noActiveDailyNote"));
      return;
    }
    await this.applyTemplateToNote(file, info.date, info.g);
  }

  async applyTemplateToNote(file: TFile, date: Moment, g: Granularity = "day"): Promise<void> {
    const { contents, resolution } = await renderTemplateFor(this.app, date, this.options, g);
    if (!resolution.chosen) {
      new Notice(t("notice.noTemplate", { date: date.format("LL") }));
      return;
    }
    const write = async (mode: MergeMode) => {
      // Re-read right before writing so nothing typed meanwhile is lost.
      await this.app.vault.process(file, (current) => mergeTemplate(current, contents, mode));
      new Notice(t("notice.templateApplied", { file: file.basename }));
      this.getView()?.refresh();
    };
    const existing = await this.app.vault.read(file);
    if (isEffectivelyEmpty(existing)) {
      await write("replace");
      return;
    }
    this.show(
      new ApplyTemplateModal(
        this.app,
        file.basename,
        t("apply.desc", {
          path: resolution.chosen.path,
          reason: describeCandidate(resolution.chosen),
        }),
        write,
        () => new Notice(t("notice.templateSkipped", { file: file.basename })),
      ),
    );
  }

  // ---------- important days ----------

  openImportantDayModal(date: Moment, after?: () => void, addEvent = false): void {
    const key = dayKey(date);
    const existing = this.options.importantDays[key] ?? null;
    this.show(
      new ImportantDayModal(
        this.app,
        date.format("dddd, LL"),
        existing,
        async (day: IImportantDay) => {
          await this.writeOptions((old) => ({
            importantDays: { ...old.importantDays, [key]: day },
          }));
          after?.();
        },
        existing
          ? async () => {
              await this.removeImportantDay(date);
              after?.();
            }
          : null,
        addEvent,
      ),
    );
  }

  async removeImportantDay(date: Moment): Promise<void> {
    const key = dayKey(date);
    await this.writeOptions((old) => {
      const next = { ...old.importantDays };
      delete next[key];
      return { importantDays: next };
    });
  }

  async dismissImportantEvent(dateKey: string, eventId: string): Promise<void> {
    await this.writeOptions((old) => {
      const day = old.importantDays[dateKey];
      if (!day) {
        return {};
      }
      const nextDay = removeEventFromDay(day, eventId);
      const importantDays = { ...old.importantDays };
      if (nextDay) {
        importantDays[dateKey] = nextDay;
      } else {
        delete importantDays[dateKey];
      }
      // Drop a matching dismiss key if any (event is gone).
      const key = importantDismissKey(dateKey, eventId);
      const dismissedUpcoming = old.dismissedUpcoming.filter((k) => k !== key);
      return { importantDays, dismissedUpcoming };
    });
  }

  async dismissHolidayUpcoming(dateKey: string, path: string): Promise<void> {
    const key = holidayDismissKey(dateKey, path);
    await this.writeOptions((old) => {
      if (old.dismissedUpcoming.includes(key)) {
        return {};
      }
      return { dismissedUpcoming: [...old.dismissedUpcoming, key] };
    });
  }

  async setUpcomingFilter(filter: UpcomingFilter): Promise<void> {
    await this.writeOptions(() => ({ upcomingFilter: filter }));
  }

  showImportantDays(): void {
    this.show(
      new ImportantListModal(
        this.app,
        () => this.options.importantDays,
        (date) => void this.openPeriodic(window.moment(date, "YYYY-MM-DD"), "day", false),
        (date, refresh) => this.openImportantDayModal(window.moment(date, "YYYY-MM-DD"), refresh),
      ),
    );
  }

  showStatistics(month?: Moment): void {
    try {
      dailyNotes.reindex();
      this.show(
        new StatsModal(
          this.app,
          {
            findDailyNote: (d) => this.findDailyNote(d),
            importantDays: () => this.options.importantDays,
            openDay: (d) => void this.openPeriodic(d, "day", false),
            holidays: (d) => holidaysFor(d),
            view: () => this.options.statsView,
            saveView: (v) => void this.writeOptions(() => ({ statsView: v })),
          },
          month,
        ),
      );
    } catch (err) {
      console.error("[NF-Calendar] showStatistics failed", err);
      new Notice(t("notice.statsFailed"));
    }
  }

  /** Quick jump: year / month grid and a "go to date" field. */
  showDateNavigator(month: Moment, goToMonth: (m: Moment) => void): void {
    const stats = {
      findDailyNote: (d: Moment) => this.findDailyNote(d),
      importantDays: () => this.options.importantDays,
      openDay: (d: Moment) => void this.openPeriodic(d, "day", false),
      holidays: (d: Moment) => holidaysFor(d),
      view: () => this.options.statsView,
      saveView: (v: IStatsView) => void this.writeOptions(() => ({ statsView: v })),
    };
    this.show(
      new DateNavigatorModal(this.app, {
        month,
        goToMonth,
        openDay: (d) => void this.openPeriodic(d, "day", false),
        hasNote: (d) => !!this.findDailyNote(d),
        openRandom: (scope, skipEmpty) => this.openRandomDailyNote(scope, skipEmpty),
        randomDefaults: this.options.random,
        saveRandom: (prefs: IRandomPrefs) =>
          void this.writeOptions(() => ({ random: prefs })),
        dateFormat: this.options.dateFieldFormat,
        stats,
      }),
    );
  }

  /** Open a holiday note by its vault path. */
  async openHoliday(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(file);
    }
  }

  // ---------- day counters ----------

  private mirrorTimer: number | null = null;
  private mirrorStatusTimer: number | null = null;
  private mirrorQueue: Promise<void> = Promise.resolve();
  private mirrorBusy = false;

  /** Shared date check: updates local "today" and applies idempotent auto archive. */
  private onCounterDayCheck(): void {
    const today = todayIso();
    if (get(counterToday) !== today) {
      counterToday.set(today);
    }
    const rec = reconcileCounters(this.options.dayCounters, today);
    if (rec.changed) {
      void this.writeOptions((old) => ({
        dayCounters: reconcileCounters(old.dayCounters, today).settings,
      })).catch((err: unknown) => console.warn("[NF-Calendar] counter transition failed", err));
    }
  }

  openCounterEditor(existing: CounterEvent | null, kind: CounterKind = "countdown"): void {
    this.show(
      new DayCounterModal(
        this.app,
        {
          dateFormat: this.options.dateFieldFormat,
          configDir: this.app.vault.configDir,
          today: get(counterToday),
          onSave: (event) => this.saveCounterEvent(event),
        },
        existing,
        kind,
      ),
    );
  }

  private async saveCounterEvent(event: CounterEvent): Promise<void> {
    await this.writeOptions((old) => {
      const dc = old.dayCounters;
      const exists = dc.events.some((e) => e.id === event.id);
      let events = exists
        ? updateCounterEvent(dc.events, event)
        : addCounterEvent(dc.events, event);
      let next = { ...dc, events };
      if (event.archived) {
        next = clearEventFromSlots(next, event.id);
      }
      return { dayCounters: next };
    });
    void this.refreshCounterMirrorStatus();
  }

  async deleteCounter(id: string): Promise<void> {
    await this.writeOptions((old) => {
      const dc = old.dayCounters;
      const events = deleteCounterEvent(dc.events, id);
      return { dayCounters: clearEventFromSlots({ ...dc, events }, id) };
    });
    new Notice(t("notice.dc.deleted"));
  }

  async setCounterArchived(id: string, archived: boolean): Promise<void> {
    const today = get(counterToday);
    await this.writeOptions((old) => {
      const dc = old.dayCounters;
      const events = dc.events.map((e) => {
        if (e.id !== id) return e;
        if (archived) return { ...e, archived: true };
        const restored = { ...e, archived: false };
        // An expired one-time countdown restored from the archive becomes a
        // count up from its original date instead of re-archiving itself.
        if (
          restored.kind === "countdown" &&
          restored.repeat === "none" &&
          restored.afterReach === "archive" &&
          restored.date < today
        ) {
          return { ...restored, afterReach: "countup" as const };
        }
        return restored;
      });
      let next = { ...dc, events };
      if (archived) {
        next = clearEventFromSlots(next, id);
      }
      return { dayCounters: next };
    });
  }

  /** Open the linked note (if it exists) or the corresponding daily note. */
  async openCounterNote(event: CounterEvent): Promise<void> {
    const resolved = resolveCounter(event, get(counterToday));
    const m = window.moment(resolved.targetDate, "YYYY-MM-DD", true);
    if (event.notePath) {
      const file = resolveLinkedCounterNote(this.app, event.notePath);
      if (file) {
        await openFile(this.app, file, false);
        activeFile.setFile(file);
        return;
      }
      new Notice(t("notice.dc.linkedMissing", { path: event.notePath }));
    }
    if (m.isValid()) {
      await this.openPeriodic(m, "day", false);
    }
  }

  /** Show a date in the sidebar calendar without creating any note. */
  async revealDateInCalendar(dateIso: string): Promise<void> {
    const m = window.moment(dateIso, "YYYY-MM-DD", true);
    if (!m.isValid()) return;
    const existing = this.getView();
    if (existing) {
      existing.goToMonth(m);
      await this.app.workspace.revealLeaf(existing.leaf);
      return;
    }
    try {
      const leaf = this.app.workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_CALENDAR });
      if (leaf.view instanceof CalendarView) {
        leaf.view.goToMonth(m);
        await this.app.workspace.revealLeaf(leaf);
      }
    } catch (err) {
      console.error("[NF-Calendar] failed to reveal date in calendar", err);
    }
  }

  // ---------- meta note mirror / restore ----------

  private scheduleCounterMirrorSync(): void {
    if (this.mirrorTimer !== null) window.clearTimeout(this.mirrorTimer);
    this.mirrorTimer = window.setTimeout(() => {
      this.mirrorTimer = null;
      this.mirrorQueue = this.mirrorQueue
        .then(() => this.runCounterMirrorAuto())
        .catch((err: unknown) => console.error("[NF-Calendar] counter mirror failed", err));
    }, 350);
  }

  private async runCounterMirrorAuto(): Promise<void> {
    const dc = this.options.dayCounters;
    if (!dc.mirrorEnabled || !dc.mirrorPath) {
      counterBackupStatus.set({ state: "disabled", path: dc.mirrorPath, wrote: false });
      return;
    }
    this.mirrorBusy = true;
    try {
      const res = await syncCounterMirror(this.app, this.options, this.options.dayCounters, {
        mode: "auto",
        lang: getLanguage(),
      });
      counterBackupStatus.set(res);
      if (res.state === "saved" && res.wrote && res.hash && res.at) {
        await this.persistCounterMirrorMeta(res.hash, res.at);
      }
    } finally {
      this.mirrorBusy = false;
    }
  }

  private async persistCounterMirrorMeta(hash: string, at: string): Promise<void> {
    await this.writeOptions((old) => ({
      dayCounters: { ...old.dayCounters, mirrorHash: hash, mirrorSavedAt: at },
    }));
  }

  async refreshCounterMirrorStatus(): Promise<void> {
    const dc = this.options.dayCounters;
    if (!dc.mirrorEnabled || !dc.mirrorPath) {
      counterBackupStatus.set({ state: "disabled", path: dc.mirrorPath, wrote: false });
      return;
    }
    if (this.mirrorBusy) return;
    try {
      const res = await checkCounterMirrorStatus(
        this.app,
        this.options,
        dc,
        getLanguage(),
      );
      counterBackupStatus.set(res);
    } catch (err) {
      counterBackupStatus.set({
        state: "error",
        path: dc.mirrorPath,
        wrote: false,
        error: errorMessage(err),
      });
    }
  }

  /** Explicit "Update now" / confirmed write from settings. */
  syncCounterMirrorExplicit(
    flags: { confirmAppend?: boolean; confirmOverwrite?: boolean; confirmCreateMissing?: boolean } = {},
  ): Promise<IMirrorSyncResult> {
    return new Promise((resolve) => {
      this.mirrorQueue = this.mirrorQueue
        .then(async () => {
          this.mirrorBusy = true;
          let res: IMirrorSyncResult;
          try {
            res = await syncCounterMirror(this.app, this.options, this.options.dayCounters, {
              mode: "explicit",
              lang: getLanguage(),
              ...flags,
            });
            counterBackupStatus.set(res);
            if (res.state === "saved" && res.wrote && res.hash && res.at) {
              await this.persistCounterMirrorMeta(res.hash, res.at);
            }
          } catch (err) {
            res = {
              state: "error",
              path: this.options.dayCounters.mirrorPath,
              wrote: false,
              error: errorMessage(err),
            };
            counterBackupStatus.set(res);
          } finally {
            this.mirrorBusy = false;
          }
          resolve(res);
        })
        .catch((err: unknown) => {
          resolve({
            state: "error",
            path: this.options.dayCounters.mirrorPath,
            wrote: false,
            error: errorMessage(err),
          });
        });
    });
  }

  chooseCounterBackupPath(onApplied?: () => void): void {
    this.show(
      new CounterBackupPathModal(this.app, this, async (path) => {
        await this.setCounterMirrorConfig({ path });
        onApplied?.();
      }),
    );
  }

  async setCounterMirrorConfig(patch: { path?: string; enabled?: boolean }): Promise<void> {
    await this.writeOptions((old) => {
      const cur = old.dayCounters;
      const next = { ...cur };
      if (patch.path !== undefined) {
        const safe = patch.path
          ? sanitizeVaultPath(patch.path, this.app.vault.configDir) ?? ""
          : "";
        if (safe !== cur.mirrorPath) {
          next.mirrorPath = safe;
          next.mirrorHash = "";
          next.mirrorSavedAt = "";
        }
      }
      if (patch.enabled !== undefined) {
        next.mirrorEnabled = patch.enabled && !!next.mirrorPath;
      }
      return { dayCounters: next };
    });
    await this.refreshCounterMirrorStatus();
  }

  showRestoreCountersFromBackup(): void {
    const dc = this.options.dayCounters;
    if (!dc.mirrorPath) {
      new Notice(t("dc.restore.noFile"));
      return;
    }
    void (async () => {
      const read = await readCounterBackupFile(this.app, this.options, dc);
      if (!read.ok || !read.snapshot) {
        const err = read.error || "noFile";
        const key = `dc.mirror.err.${err}` as Parameters<typeof t>[0];
        const known = ["unsafe", "periodic", "holiday", "template", "ext"];
        const reason =
          err === "noFile"
            ? t("dc.restore.noFile")
            : known.includes(err)
              ? t(key)
              : t("dc.restore.noBlock", { error: err });
        new Notice(t("dc.restore.failed", { error: reason }));
        return;
      }
      const preview = previewCounterRestore(dc.events, read.snapshot.events);
      this.show(new RestoreCountersModal(this.app, this, read.snapshot, preview));
    })();
  }

  async restoreCounters(
    snapshot: ICounterBackupSnapshot,
    strategy: RestoreStrategy,
    saveCurrent = true,
  ): Promise<void> {
    await this.writeOptions((old) => {
      const res = applyCounterRestore(
        old.dayCounters,
        snapshot,
        strategy,
        todayIso(),
        this.app.vault.configDir,
      );
      const next = { ...res.settings };
      if (strategy === "replace" && !saveCurrent) {
        next.preRestore = null;
      }
      return { dayCounters: next };
    });
    counterRevision.update((n) => n + 1);
  }

  async undoLastCounterRestore(): Promise<void> {
    const dc = this.options.dayCounters;
    const prev = dc.preRestore;
    if (!prev) {
      new Notice(t("dc.restore.nothing"));
      return;
    }
    await this.writeOptions((old) => {
      const res = applyCounterRestore(
        old.dayCounters,
        prev,
        "replace",
        todayIso(),
        this.app.vault.configDir,
      );
      return {
        dayCounters: {
          ...res.settings,
          mirrorEnabled: old.dayCounters.mirrorEnabled,
          mirrorPath: old.dayCounters.mirrorPath,
          mirrorHash: old.dayCounters.mirrorHash,
          mirrorSavedAt: old.dayCounters.mirrorSavedAt,
          preRestore: null,
        },
      };
    });
    counterRevision.update((n) => n + 1);
    new Notice(t("dc.restore.undoDone"));
  }

  private onCounterFileRenamed(file: TAbstractFile, oldPath: string): void {
    const newPath = file.path;
    const dc = this.options.dayCounters;
    const mirrorTouched = pathTouchesMirror(dc.mirrorPath, oldPath);
    const moved = applyCounterPathRename(dc, oldPath, newPath);
    if (moved.changed) {
      void this.writeOptions((old) => ({
        dayCounters: applyCounterPathRename(old.dayCounters, oldPath, newPath).settings,
      }))
        .then(() => {
          counterRevision.update((n) => n + 1);
          if (mirrorTouched) void this.refreshCounterMirrorStatus();
        })
        .catch((err: unknown) => console.warn("[NF-Calendar] counter rename update failed", err));
    } else if (mirrorTouched) {
      counterRevision.update((n) => n + 1);
    }
  }

  private onCounterFileDeleted(file: TAbstractFile): void {
    const dc = this.options.dayCounters;
    const touchesMirror = !!dc.mirrorPath && pathTouchesMirror(dc.mirrorPath, file.path);
    const touchesNote = dc.events.some(
      (e) =>
        !!e.notePath &&
        (e.notePath === file.path || e.notePath.startsWith(`${file.path}/`)),
    );
    if (!touchesMirror && !touchesNote) return;
    if (touchesMirror) void this.refreshCounterMirrorStatus();
    counterRevision.update((n) => n + 1);
  }

  private onCounterFileModified(file: TAbstractFile): void {
    if (this.mirrorBusy) return;
    const dc = this.options.dayCounters;
    if (!dc.mirrorEnabled || !dc.mirrorPath) return;
    if (file.path.toLowerCase() !== dc.mirrorPath.toLowerCase()) return;
    if (this.mirrorStatusTimer !== null) window.clearTimeout(this.mirrorStatusTimer);
    this.mirrorStatusTimer = window.setTimeout(() => {
      this.mirrorStatusTimer = null;
      void this.refreshCounterMirrorStatus();
    }, 400);
  }
}
