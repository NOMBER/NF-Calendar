import { getLanguage } from "../core/i18n";
import { createDateField } from "./dateField";
import { DATE_FIELD_FORMATS, dateFieldPlaceholder } from "../core/dateField";
import type { DateFieldFormat } from "../core/dateField";
import { STARTUP_TAB_POSITIONS } from "../core/tabs";
import type { StartupTabPosition } from "../core/tabs";
import { preserveView } from "./preserveView";
import { launch } from "./launch";
import {
  MAX_RANDOM_DAYS,
  MAX_RANDOM_RANGES,
  RANDOM_KINDS,
  defaultRandomRange,
  isDayKey,
} from "../core/random";
import type { IRandomPrefs, IRandomRange, RandomKind } from "../core/random";
import {
  defaultMenuItems,
  moveMenuItem,
  sanitizeMenuItems,
  setMenuItemVisible,
} from "../core/menuItems";
import type { IMenuItemPref, MenuItemId } from "../core/menuItems";
import { Notice, PluginSettingTab, Setting, TFile, setIcon } from "obsidian";
import type { SliderComponent, TextComponent } from "obsidian";
import type { App } from "obsidian";
import { get } from "svelte/store";
import type { IWeekStartOption } from "obsidian-calendar-ui";

import type { Granularity } from "src/core/dates";
import { dailyFolderLayout , sanitizeLocale } from "src/core/settings";
import {
  defaultCondition,
  EMPTY_WEEKDAY_TEMPLATES,
  isConditionValid,
  newRuleId,
  orderedWeekdays,
  RULE_CONDITION_GROUPS,
  WEEKDAY_KEYS,
} from "src/core/rules";
import { DOTS_MODES, sanitizeDotsMode } from "src/core/dots";
import { t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import type { ITemplateRule, RuleCondition, RuleConditionType } from "src/core/rules";
import { isValidHolidayPattern } from "src/core/holidays";
import type { HolidayDateOrder } from "src/core/holidays";
import {
  clampHorizon,
  HORIZON_MAX,
  HORIZON_MIN,
  MENU_POSITIONS,
  mergeExternal,
} from "src/core/settings";
import type { IPeriodicConfig, ISettings, Language, MenuPosition } from "src/core/settings";
import { readExternalPeriodicSettings } from "src/io/external";
import { holidayStore } from "src/io/holidays";
import { getNotePath, resolveTemplateFile } from "src/io/notes";
import type CalendarPlugin from "src/main";
import { FileSuggest } from "./fileSuggest";
import { typeLabel } from "./labels";
import { COVER_PICKS, DIM_MAX, clampDim } from "src/core/photos";
import type { IFullCalendarSettings } from "src/core/fullCalendar";
import { isOneOf } from "src/core/unknown";
import {
  COUNTER_ALIGNS,
  COUNTER_LABEL_FORMATS,
  COUNTER_STYLES,
  COUNTER_TIME_FORMATS,
  COUNTER_WIDGET_PLACEMENTS,
  assignSlot,
  clearEventFromSlots,
  isAutoArchived,
  moveCounterOrder,
  orderedCounters,
  setCounterPinned,
  setSlotCount,
} from "src/core/dayCounters";
import type { CounterEvent, CounterWidgetPlacement } from "src/core/dayCounters";
import type { IMirrorSyncResult } from "src/io/counterBackup";
import { counterBackupStatus, counterToday } from "src/ui/counterState";
import { ConfirmationModal } from "src/ui/modals/confirm";
import { SETTINGS_NAV_GROUPS, scrollSettingsTo } from "./settingsNav";
import {
  visibleSlotCountFor,
  widgetSettingsCapabilities,
} from "./dayCountersSettings";

const pad = (n: number) => String(n).padStart(2, "0");

const WEEK_START_KEYS = WEEKDAY_KEYS; // sunday..saturday, same as calendar-ui

export class CalendarSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: CalendarPlugin,
  ) {
    super(app, plugin);
  }

  private get options(): ISettings {
    return this.plugin.options;
  }

  private write(fn: (s: ISettings) => Partial<ISettings>): Promise<void> {
    return this.plugin.writeOptions(fn);
  }

  display(): void {
    const { containerEl } = this;
    this.statusUnsub?.();
    this.statusUnsub = null;
    containerEl.empty();
    containerEl.addClass("cwt-settings");
    this.sections = [];
    const nav = containerEl.createDiv("cwt-settings-nav");
    nav.setAttr("role", "navigation");
    nav.setAttr("aria-label", t("settings.navLabel"));
    this.navEl = nav;

    this.heading(t("settings.general"), "general", t("nav.general"));
    this.addLanguage();
    this.addDotsMode();
    this.addWeekStart();
    this.addConfirm();
    this.addPreview();
    this.addMenuPosition();
    this.addDateFieldFormat();

    this.heading(t("settings.fullSection"), "full", t("nav.full"));
    this.addFullCalendar();

    this.heading(t("settings.importantSection"), "important", t("nav.important"));
    this.addUpcoming();

    this.heading(t("settings.dayCountersSection"), "counters", t("nav.counters"));
    this.addDayCounters();

    this.addPeriodicSection("day");
    this.addPeriodicSection("week");
    this.addPeriodicSection("month");
    this.addImport();

    this.heading(t("settings.holidays"), "holidays", t("nav.holidays"));
    this.addHolidays();

    this.heading(t("settings.weekdayTemplates"), "weekday", t("nav.weekday"));
    this.addWeekdayTemplates();

    this.heading(t("settings.rules"), "rules", t("nav.rules"));
    this.addRules();

    this.heading(t("settings.randomSection"), "random", t("nav.random"));
    this.addRandom();

    this.heading(t("settings.advanced"), "advanced", t("nav.advanced"));
    this.addLocaleOverride();

    this.heading(t("settings.menuSection"), "menu", t("nav.menu"));
    this.addMenuItems();

    this.fillNav(nav);
  }

  private sections: { id: string; label: string; el: HTMLElement }[] = [];
  private navEl: HTMLElement | null = null;

  /** Three compact themed columns of section links (no sticky overlay). */
  private fillNav(nav: HTMLElement): void {
    const byId = new Map(this.sections.map((s) => [s.id, s]));
    const addLink = (parent: HTMLElement, id: string) => {
      const s = byId.get(id);
      if (!s) return;
      const a = parent.createEl("a", { cls: "cwt-settings-nav-link", text: s.label, href: "#" });
      a.addEventListener("click", (e) => {
        e.preventDefault();
        scrollSettingsTo(this.containerEl, s.el);
      });
    };
    for (const group of SETTINGS_NAV_GROUPS) {
      const groupEl = nav.createDiv({
        cls: "cwt-settings-nav-group",
        attr: { "data-group": group.id },
      });
      groupEl.createDiv({
        cls: "cwt-settings-nav-group-title",
        text: t(group.titleKey),
      });
      for (const id of group.sections) addLink(groupEl, id);
    }
  }

  private scrollToNav(): void {
    if (!this.navEl) return;
    scrollSettingsTo(this.containerEl, this.navEl);
  }

  /**
   * Re-render after a change that alters other rows (add/remove/reorder),
   * keeping the scroll position and, where possible, the focused control.
   */
  private redraw(): void {
    preserveView(this.containerEl, () => this.display());
  }

  private heading(text: string, id?: string, navLabel?: string): void {
    const s = new Setting(this.containerEl).setName(text).setHeading();
    s.settingEl.addClass("cwt-settings-section");
    if (id) {
      s.settingEl.setAttr("data-section", id);
      const control = s.controlEl ?? s.settingEl;
      const back = control.createEl("button", {
        cls: "clickable-icon cwt-settings-back-top",
        attr: {
          type: "button",
          "aria-label": t("settings.backToTop"),
        },
      });
      setIcon(back, "arrow-up");
      back.addEventListener("click", () => this.scrollToNav());
      this.sections.push({ id, label: navLabel || text, el: s.settingEl });
    }
  }

  // ---------- random note ----------

  private addRandom(): void {
    const r = this.options.random;
    const save = (next: IRandomPrefs, rerender = false) =>
      launch(() =>
        this.write(() => ({ random: next })).then(() => {
          if (rerender) this.redraw();
        }),
      );
    const ranges = r.ranges?.length ? r.ranges.map((x) => ({ ...x })) : [defaultRandomRange()];

    new Setting(this.containerEl).setName(t("settings.randomKind")).setDesc(t("settings.randomKindDesc"));

    const list = this.containerEl.createDiv({ cls: "cwt-random-ranges" });
    ranges.forEach((range, idx) => {
      this.renderRandomRangeSetting(list, ranges, range, idx, () =>
        void save({ ranges: ranges.map((x) => ({ ...x })), skipEmpty: r.skipEmpty }, true),
      );
    });

    const addRow = this.containerEl.createDiv({ cls: "cwt-button-row" });
    const addBtn = addRow.createEl("button", {
      text: t("navigator.randomAdd"),
      attr: { type: "button" },
    });
    addBtn.disabled = ranges.length >= MAX_RANDOM_RANGES;
    addBtn.addEventListener("click", () => {
      if (ranges.length >= MAX_RANDOM_RANGES) return;
      ranges.push(defaultRandomRange());
      void save({ ranges, skipEmpty: r.skipEmpty }, true);
    });

    new Setting(this.containerEl)
      .setName(t("navigator.randomSkipEmpty"))
      .setDesc(t("settings.randomSkipDesc"))
      .addToggle((tg) =>
        tg.setValue(r.skipEmpty).onChange((v) =>
          void save({ ranges: this.options.random.ranges, skipEmpty: v }),
        ),
      );
  }

  private renderRandomRangeSetting(
    list: HTMLElement,
    ranges: IRandomRange[],
    range: IRandomRange,
    idx: number,
    onChange: () => void,
  ): void {
    const wrap = list.createDiv({ cls: "cwt-random-range" });
    const head = new Setting(wrap)
      .setName(t("settings.randomRangeN", { n: String(idx + 1) }))
      .addDropdown((d) => {
        RANDOM_KINDS.forEach((k) => {
          d.addOption(k, t(`randomKind.${k}` as I18nKey));
        });
        d.setValue(range.kind);
        d.onChange((v) => {
          range.kind = v as RandomKind;
          onChange();
        });
      });
    if (ranges.length > 1) {
      head.addExtraButton((b) =>
        b
          .setIcon("x")
          .setTooltip(t("navigator.randomRemove"))
          .onClick(() => {
            ranges.splice(idx, 1);
            onChange();
          }),
      );
    }
    if (range.kind === "month") {
      new Setting(wrap).setName(t("navigator.randomMonthPick")).addDropdown((d) => {
        for (let m = 1; m <= 12; m++) {
          d.addOption(
            String(m),
            window.moment({ year: 2026, month: m - 1, day: 1 }).format("MMMM"),
          );
        }
        d.setValue(String(range.month >= 1 && range.month <= 12 ? range.month : 1));
        d.onChange((v) => {
          range.month = Number(v) || 1;
          onChange();
        });
      });
    }
    if (range.kind === "lastDays") {
      new Setting(wrap).setName(t("navigator.randomDays")).addText((tx) => {
        tx.inputEl.type = "number";
        tx.inputEl.min = "1";
        tx.inputEl.max = String(MAX_RANDOM_DAYS);
        tx.setValue(String(range.days));
        tx.onChange((v) => {
          const n = Math.floor(Number(v));
          if (n >= 1 && n <= MAX_RANDOM_DAYS) {
            range.days = n;
            onChange();
          }
        });
      });
    }
    if (range.kind === "range") {
      const date = (key: "from" | "to", name: string) => {
        const s = new Setting(wrap).setName(name);
        createDateField(s.controlEl, {
          value: range[key],
          format: this.options.dateFieldFormat,
          label: name,
          onChange: (v) => {
            if (v === "" || isDayKey(v)) {
              range[key] = v;
              onChange();
            }
          },
        });
      };
      date("from", t("navigator.randomFrom"));
      date("to", t("navigator.randomTo"));
    }
  }

  // ---------- ⋯ menu ----------

  private addMenuItems(): void {
    const list = sanitizeMenuItems(this.options.menuItems);
    const save = async (next: IMenuItemPref[]) => {
      await this.write(() => ({ menuItems: next }));
      this.redraw();
    };
    const label: Record<MenuItemId, string> = {
      openYesterday: t("cmd.openYesterday"),
      openToday: t("cmd.openToday"),
      openTomorrow: t("cmd.openTomorrow"),
      openWeekly: t("cmd.openWeekly"),
      openMonthly: t("menuItem.openMonthly"),
      toggleHolidays: t("settings.showHolidayMarks"),
      toggleImportant: t("settings.showImportantMarks"),
      missingWeek: t("cmd.missingWeek"),
      missingWeekBack: t("menuItem.missingWeekBack"),
      missingWeekFull: t("menuItem.missingWeekFull"),
      missingMonth: t("cmd.missingMonth"),
      missingDisplayedMonth: t("menuItem.missingDisplayedMonth"),
      prevDaily: t("cmd.prevDaily"),
      nextDaily: t("cmd.nextDaily"),
      applyTemplate: t("cmd.applyTemplate"),
      openFullCalendar: t("cmd.openFull"),
      dayCounters: t("cmd.openDayCounters"),
      importantList: t("cmd.importantList"),
      statistics: t("cmd.statistics"),
      openRandomSaved: t("menuItem.openRandomSaved"),
      settings: t("cmd.settings"),
    };
    const conditional: MenuItemId[] = [
      "openWeekly",
      "openMonthly",
      "missingDisplayedMonth",
      "prevDaily",
      "nextDaily",
      "applyTemplate",
    ];
    new Setting(this.containerEl)
      .setDesc(t("settings.menuSectionDesc"))
      .addButton((b) =>
        b.setButtonText(t("settings.menuReset")).onClick(() => launch(() => save(defaultMenuItems()))),
      );
    if (this.options.menuPosition === "hidden") {
      new Setting(this.containerEl).setDesc(t("settings.menuHiddenHint"));
    }
    if (!list.some((p) => p.visible)) {
      new Setting(this.containerEl).setDesc(t("settings.menuAllHidden"));
    }
    list.forEach((p, idx) => {
      const row = new Setting(this.containerEl).setName(label[p.id]);
      if (conditional.includes(p.id)) row.setDesc(t("settings.menuOnlyWhen"));
      row
        .addExtraButton((b) => {
          b.setIcon("arrow-up").setTooltip(t("settings.menuUp"));
          b.setDisabled(idx === 0);
          b.onClick(() => launch(() => save(moveMenuItem(list, p.id, -1))));
        })
        .addExtraButton((b) => {
          b.setIcon("arrow-down").setTooltip(t("settings.menuDown"));
          b.setDisabled(idx === list.length - 1);
          b.onClick(() => launch(() => save(moveMenuItem(list, p.id, 1))));
        })
        .addToggle((tg) =>
          tg.setValue(p.visible).onChange((v) => launch(() => save(setMenuItemVisible(list, p.id, v)))),
        );
    });
  }

  // ---------- general ----------

  private addLanguage(): void {
    new Setting(this.containerEl)
      .setName(t("settings.language"))
      .setDesc(t("settings.languageDesc"))
      .addDropdown((d) => {
        d.addOption("auto", t("settings.langAuto"));
        d.addOption("en", "English");
        d.addOption("ru", "Русский");
        d.setValue(this.options.language);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ language: v as Language }));
          this.plugin.getView()?.refresh();
          this.redraw();
        });
        });
      });
  }

  private addDotsMode(): void {
    new Setting(this.containerEl)
      .setName(t("settings.dotsMode"))
      .setDesc(t("settings.dotsModeDesc"))
      .addDropdown((d) => {
        for (const mode of DOTS_MODES) {
          d.addOption(mode, t(`dots.${mode}` as I18nKey));
        }
        d.setValue(sanitizeDotsMode(this.options.dotsMode));
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ dotsMode: sanitizeDotsMode(v) }));
          this.plugin.getView()?.refresh();
        });
        });
      });
  }

  private addWeekStart(): void {
    const { moment } = window;
    const names = moment.weekdays();
    const localeDow = window._bundledLocaleWeekSpec?.dow ?? moment.localeData().firstDayOfWeek();
    new Setting(this.containerEl)
      .setName(t("settings.weekStart"))
      .setDesc(t("settings.weekStartDesc"))
      .addDropdown((d) => {
        d.addOption("locale", t("settings.localeDefault", { day: names[localeDow] }));
        names.forEach((day, i) => {
          d.addOption(WEEK_START_KEYS[i], day);
        });
        d.setValue(this.options.weekStart);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ weekStart: v as IWeekStartOption }));
          this.redraw(); // weekday order below depends on it
        });
        });
      });
  }

  private addConfirm(): void {
    this.toggle(t("settings.confirm"), t("settings.confirmDesc"), "shouldConfirmBeforeCreate");
  }

  private addFullCalendar(): void {
    const fc = () => this.options.fullCalendar;
    const write = (patch: Partial<IFullCalendarSettings>) =>
      this.write((o) => ({ fullCalendar: { ...o.fullCalendar, ...patch } }));
    this.containerEl.createEl("p", { cls: "setting-item-description", text: t("settings.fullSectionDesc") });
    const toggle = (name: I18nKey, desc: I18nKey, key: "showImages" | "rememberImages" | "useCoverProperty" | "showOpenButton") =>
      new Setting(this.containerEl)
        .setName(t(name))
        .setDesc(t(desc))
        .addToggle((tg) => {
          tg.setValue(fc()[key]);
          tg.onChange((v) => launch(() => write({ [key]: v })));
        });
    toggle("settings.fullShowImages", "settings.fullShowImagesDesc", "showImages");
    toggle("settings.fullRemember", "settings.fullRememberDesc", "rememberImages");
    new Setting(this.containerEl)
      .setName(t("settings.fullCoverPick"))
      .setDesc(t("settings.fullCoverPickDesc"))
      .addDropdown((d) => {
        for (const p of COVER_PICKS) {
          d.addOption(p, t(`coverPick.${p}`));
        }
        d.setValue(fc().coverPick);
        d.onChange((v) => {
          if (isOneOf(v, COVER_PICKS)) launch(() => write({ coverPick: v }));
        });
      });
    toggle("settings.fullCoverProperty", "settings.fullCoverPropertyDesc", "useCoverProperty");
    toggle("settings.fullButton", "settings.fullButtonDesc", "showOpenButton");
    new Setting(this.containerEl)
      .setName(t("settings.fullDim"))
      .setDesc(t("settings.fullDimDesc"))
      .addSlider((sl) => {
        sl.setLimits(0, DIM_MAX, 5)
          .setValue(fc().dimOtherMonths)
          .setDynamicTooltip()
          .onChange((v) => launch(() => write({ dimOtherMonths: clampDim(v) })));
      });
  }

  private addPreview(): void {
    this.toggle(t("settings.preview"), t("settings.previewDesc"), "showTemplatePreview");
  }

  private addUpcoming(): void {
    this.toggle(
      t("settings.showImportantMarks"),
      t("settings.showImportantMarksDesc"),
      "showImportantMarks",
    );
    this.toggle(t("settings.upcoming"), t("settings.upcomingDesc"), "showUpcoming");
    this.toggle(
      t("settings.hideUpcomingFilter"),
      t("settings.hideUpcomingFilterDesc"),
      "hideUpcomingFilter",
    );
    const setting = new Setting(this.containerEl)
      .setName(t("settings.horizon"))
      .setDesc(t("settings.horizonDesc"));
    let slider: SliderComponent | null = null;
    let input: TextComponent | null = null;
    const save = async (v: unknown, from: "slider" | "input" | "blur") => {
      const n = clampHorizon(v);
      if (from !== "slider") {
        slider?.setValue(n);
      }
      if (from !== "input" || String(n) !== input?.getValue()) {
        input?.setValue(String(n));
      }
      await this.write(() => ({ upcomingHorizonDays: n }));
    };
    setting.addSlider((s) => {
      slider = s;
      s.setLimits(HORIZON_MIN, HORIZON_MAX, 1)
        .setValue(this.options.upcomingHorizonDays)
        .setDynamicTooltip()
        .onChange((v) => launch(() => save(v, "slider")));
    });
    setting.addText((text) => {
      input = text;
      text.inputEl.type = "number";
      text.inputEl.min = String(HORIZON_MIN);
      text.inputEl.max = String(HORIZON_MAX);
      text.inputEl.addClass("cwt-number-input");
      text.setValue(String(this.options.upcomingHorizonDays));
      // Clamp on blur / Enter, so a partial number is not forced to the minimum mid-typing.
      const commit = () => {
        if (text.getValue().trim() !== "") {
          void save(text.getValue(), "blur");
        } else {
          text.setValue(String(this.options.upcomingHorizonDays));
        }
      };
      text.inputEl.addEventListener("blur", commit);
      text.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          commit();
        }
      });
    });
  }

  private firstDayOfWeek(): number {
    const weekStart = this.options.weekStart;
    const firstDay =
      weekStart && weekStart !== "locale"
        ? WEEK_START_KEYS.indexOf(weekStart)
        : (window._bundledLocaleWeekSpec?.dow ?? window.moment.localeData().firstDayOfWeek());
    return firstDay < 0 ? 1 : firstDay;
  }

  private addDateFieldFormat(): void {
    new Setting(this.containerEl)
      .setName(t("settings.dateFieldFormat"))
      .setDesc(t("settings.dateFieldFormatDesc"))
      .addDropdown((d) => {
        DATE_FIELD_FORMATS.forEach((f) => {
          d.addOption(f, dateFieldPlaceholder(f, getLanguage()));
        });
        d.setValue(this.options.dateFieldFormat);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ dateFieldFormat: v as DateFieldFormat }));
          this.redraw();
        });
        });
      });
  }

  private addMenuPosition(): void {
    new Setting(this.containerEl)
      .setName(t("settings.menuPosition"))
      .setDesc(t("settings.menuPositionDesc"))
      .addDropdown((d) => {
        MENU_POSITIONS.forEach((p) => {
          d.addOption(p, t(`menuPos.${p}` as I18nKey));
        });
        d.setValue(this.options.menuPosition);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ menuPosition: v as MenuPosition }));
          this.redraw();
        });
        });
      });
    if (this.options.menuPosition === "hidden") {
      new Setting(this.containerEl).setDesc(t("settings.menuHiddenHint"));
    }
  }

  private addHolidays(): void {
    const { folder, index, unrecognized } = get(holidayStore);
    this.toggle(
      t("settings.showHolidayMarks"),
      t("settings.showHolidayMarksDesc"),
      "showHolidayMarks",
    );
    const folderSetting = new Setting(this.containerEl)
      .setName(t("settings.holidaysFolder"))
      .setDesc(
        folder
          ? t("settings.holidaysFound", {
              count: Object.values(index).reduce((n, l) => n + l.length, 0),
              bad: unrecognized.length,
            })
          : t("settings.holidaysFolderDesc"),
      );
    if (unrecognized.length) {
      folderSetting.descEl.createDiv({
        cls: "cwt-muted",
        text: t("settings.holidaysUnrecognized", {
          names: unrecognized.slice(0, 5).join(", ") + (unrecognized.length > 5 ? "…" : ""),
        }),
      });
    }
    folderSetting.addText((text) => {
      text.setPlaceholder("Meta/Dates");
      text.setValue(this.options.holidaysFolder);
      text.inputEl.addEventListener("blur", () => this.display());
      text.onChange((v) => {
          launch(async () => {
        await this.write(() => ({ holidaysFolder: v.trim() }));
      });
        });
    });
    new Setting(this.containerEl)
      .setName(t("settings.holidayOrder"))
      .setDesc(t("settings.holidayOrderDesc"))
      .addDropdown((d) => {
        d.addOption("dayFirst", t("settings.dayFirst"));
        d.addOption("monthFirst", t("settings.monthFirst"));
        d.setValue(this.options.holidayDateOrder);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ holidayDateOrder: v as HolidayDateOrder }));
          this.redraw();
        });
        });
      });
    const pattern = new Setting(this.containerEl)
      .setName(t("settings.holidayPattern"))
      .setDesc(t("settings.holidayPatternDesc"));
    pattern.addText((text) => {
      text.setPlaceholder("DD.MM");
      text.setValue(this.options.holidayPattern);
      text.onChange((v) => {
          launch(async () => {
        const value = v.trim();
        const ok = !value || isValidHolidayPattern(value);
        pattern.descEl.toggleClass("cwt-template-missing", !ok);
        pattern.setDesc(ok ? t("settings.holidayPatternDesc") : t("settings.holidayPatternBad"));
        if (ok) {
          await this.write(() => ({ holidayPattern: value }));
        }
      });
        });
    });
  }

  private toggle(
    name: string,
    desc: string,
    key:
      | "shouldConfirmBeforeCreate"
      | "openDailyOnStartup"
      | "missingFromOpenNote"
      | "showTemplatePreview"
      | "showUpcoming"
      | "hideUpcomingFilter"
      | "showHolidayMarks"
      | "showImportantMarks"
      | "useWeekdayTemplates",
    rerender = false,
  ): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addToggle((tg) => {
        tg.setValue(!!this.options[key]);
        tg.onChange((v) => {
          launch(async () => {
          await this.write(() => {
            const next: Partial<ISettings> = {};
            next[key] = v;
            return next;
          });
          if (rerender) {
            this.redraw();
          }
        });
        });
      });
  }

  // ---------- daily / weekly / monthly ----------

  private configKey(g: Granularity): "daily" | "weekly" | "monthly" {
    return g === "day" ? "daily" : g === "week" ? "weekly" : "monthly";
  }

  private async writePeriodic(g: Granularity, patch: Partial<IPeriodicConfig>): Promise<void> {
    const key = this.configKey(g);
    await this.write((old) => {
      const next: Partial<ISettings> = {};
      next[key] = { ...old[key], ...patch };
      return next;
    });
    this.plugin.reindexAll();
  }

  private addPeriodicSection(g: Granularity): void {
    const key = this.configKey(g);
    const cfg = this.options[key];
    this.heading(t(`settings.${key}` as I18nKey), g, t(`nav.${g}` as I18nKey));

    new Setting(this.containerEl)
      .setName(t("settings.enabled"))
      .setDesc(t(`settings.${key}EnabledDesc` as I18nKey))
      .addToggle((tg) => {
        tg.setValue(cfg.enabled);
        tg.onChange((v) => {
          launch(async () => {
          await this.writePeriodic(g, { enabled: v });
          this.redraw();
        });
        });
      });
    if (!cfg.enabled) {
      return;
    }

    const folderSetting = new Setting(this.containerEl).setName(t("settings.folder"));
    // Folder and format together decide the path; warn if it leaves the vault.
    const checkPath = () => {
      const unsafe =
        getNotePath(window.moment(), this.options, g, this.app.vault.configDir) === null;
      folderSetting.setDesc(unsafe ? t("settings.unsafePath") : t("settings.folderDesc"));
      folderSetting.descEl.toggleClass("cwt-template-missing", unsafe);
    };
    folderSetting.addText((text) => {
      text.setPlaceholder("/");
      text.setValue(cfg.folder);
      text.onChange((v) => {
          launch(async () => {
        await this.writePeriodic(g, { folder: v.trim() });
        checkPath();
      });
        });
    });
    checkPath();

    const formatSetting = new Setting(this.containerEl).setName(t("settings.format"));
    const updateSample = (format: string) =>
      formatSetting.setDesc(
        t("settings.formatDesc", { sample: window.moment().format(format || "YYYY-MM-DD") }),
      );
    updateSample(cfg.format);
    formatSetting.addText((text) => {
      text.setValue(cfg.format);
      text.onChange((v) => {
          launch(async () => {
        updateSample(v.trim());
        if (v.trim()) {
          await this.writePeriodic(g, { format: v.trim() });
          checkPath();
        }
      });
        });
    });

    const tplSetting = new Setting(this.containerEl).setName(t("settings.template"));
    const baseDesc = t("settings.templateDesc");
    tplSetting.setDesc(baseDesc);
    tplSetting.addSearch((search) => {
      new FileSuggest(this.app, search.inputEl);
      search.setPlaceholder("Templates/…");
      search.setValue(cfg.template);
      search.onChange((v) => {
          launch(async () => {
        await this.writePeriodic(g, { template: v.trim() });
        this.validateTemplate(tplSetting, v, baseDesc);
      });
        });
      this.validateTemplate(tplSetting, cfg.template, baseDesc);
    });

    if (g === "day") {
      this.toggle(
        t("settings.openOnStartup"),
        t("settings.openOnStartupDesc"),
        "openDailyOnStartup",
      );
      this.toggle(
        t("settings.missingFromOpenNote"),
        t("settings.missingFromOpenNoteDesc"),
        "missingFromOpenNote",
      );
      new Setting(this.containerEl)
        .setName(t("settings.startupTab"))
        .setDesc(t("settings.startupTabDesc"))
        .addDropdown((d) => {
          STARTUP_TAB_POSITIONS.forEach((p) => {
            d.addOption(p, t(`startupTab.${p}` as I18nKey));
          });
          d.setValue(this.options.startupTabPosition);
          d.onChange((v) => {
          launch(async () => {
            await this.write(() => ({ startupTabPosition: v as StartupTabPosition }));
          });
        });
        });
      new Setting(this.containerEl)
        .setName(t("settings.folderLayout"))
        .setDesc(t("settings.folderLayoutDesc"))
        .addDropdown((d) => {
          (["flat", "year", "year-month"] as const).forEach((v) => {
            d.addOption(v, t(`settings.folderLayout.${v}` as I18nKey));
          });
          d.setValue(dailyFolderLayout(cfg));
          d.onChange((v) => {
            if (v === "flat" || v === "year" || v === "year-month") {
              launch(() => this.writePeriodic(g, { folderLayout: v }));
            }
          });
        });
      new Setting(this.containerEl)
        .setName(t("cmd.organize"))
        .setDesc(t("settings.organizeDesc"));
      // Plain wrapping row — Obsidian Setting.controlEl flex was stretching tall and overflowing.
      const row = this.containerEl.createDiv({ cls: "cwt-button-row" });
      const mk = (label: string, onClick: () => void, disabled = false) => {
        const b = row.createEl("button", { text: label, attr: { type: "button" } });
        b.disabled = disabled;
        b.addEventListener("click", onClick);
        return b;
      };
      mk(t("cmd.organize"), () => launch(() => this.plugin.organizeDailyNotes("year")));
      mk(t("cmd.organizeYearMonth"), () => launch(() => this.plugin.organizeDailyNotes("year-month")));
      mk(t("cmd.organizeFlat"), () => launch(() => this.plugin.organizeDailyNotes("flat")));
      mk(t("cmd.undoOrganize"), () => launch(() => this.plugin.undoLastOrganize()), !this.options.lastOrganize);
    }
  }

  private addImport(): void {
    new Setting(this.containerEl)
      .setName(t("settings.import"))
      .setDesc(t("settings.importDesc"))
      .addButton((b) =>
        b.setButtonText(t("settings.importButton")).onClick(() => {
          launch(async () => {
          const ext = readExternalPeriodicSettings(this.app);
          const found: string[] = [];
          await this.write((old) => {
            const patch: Partial<ISettings> = {};
            if (ext.daily) {
              patch.daily = mergeExternal(old.daily, ext.daily, "day");
              found.push(typeLabel("day"));
            }
            if (ext.weekly) {
              patch.weekly = mergeExternal(old.weekly, ext.weekly, "week");
              found.push(typeLabel("week"));
            }
            if (ext.monthly) {
              patch.monthly = mergeExternal(old.monthly, ext.monthly, "month");
              found.push(typeLabel("month"));
            }
            return patch;
          });
          new Notice(
            found.length
              ? t("notice.importDone", { what: found.join(", ") })
              : t("notice.importNothing"),
          );
          this.plugin.reindexAll();
          this.redraw();
        });
        }),
      );
  }

  // ---------- weekday templates ----------

  private addWeekdayTemplates(): void {
    this.toggle(
      t("settings.useWeekday"),
      t("settings.useWeekdayDesc"),
      "useWeekdayTemplates",
      true,
    );
    if (!this.options.useWeekdayTemplates) {
      return;
    }
    const { moment } = window;
    const firstDay = this.firstDayOfWeek();
    const names = moment.weekdays();
    const desc = t("settings.weekdayTemplateDesc");
    for (const day of orderedWeekdays(firstDay)) {
      const name = names[WEEKDAY_KEYS.indexOf(day)];
      const setting = new Setting(this.containerEl)
        .setName(t("settings.weekdayTemplate", { weekday: name }))
        .setDesc(desc);
      setting.addSearch((search) => {
        new FileSuggest(this.app, search.inputEl);
        search.setPlaceholder(`Templates/${name}`);
        search.setValue(this.options.weekdayTemplates?.[day] || "");
        search.onChange((v) => {
          launch(async () => {
          await this.write((old) => ({
            weekdayTemplates: {
              ...EMPTY_WEEKDAY_TEMPLATES,
              ...(old.weekdayTemplates || {}),
              [day]: v.trim(),
            },
          }));
          this.validateTemplate(setting, v, desc);
        });
        });
        this.validateTemplate(setting, search.getValue(), desc);
      });
    }
  }

  private validateTemplate(setting: Setting, value: string, desc: string): void {
    const path = (value || "").trim();
    const missing = !!path && !resolveTemplateFile(this.app, path);
    setting.setDesc(missing ? t("settings.fileMissing") : desc);
    setting.descEl.toggleClass("cwt-template-missing", missing);
  }

  // ---------- special rules ----------

  private async writeRules(
    fn: (rules: ITemplateRule[]) => ITemplateRule[],
    rerender = false,
  ): Promise<void> {
    await this.write((old) => ({ templateRules: fn(old.templateRules.map((r) => ({ ...r }))) }));
    if (rerender) {
      this.redraw();
    }
  }

  private updateRule(id: string, patch: Partial<ITemplateRule>, rerender = false): Promise<void> {
    return this.writeRules(
      (rules) => rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      rerender,
    );
  }

  private addRules(): void {
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: t("settings.rulesDesc"),
    });
    const rules = this.options.templateRules;
    rules.forEach((rule, index) => this.renderRule(rule, index, rules.length));
    new Setting(this.containerEl).addButton((b) =>
      b
        .setButtonText(t("settings.addRule"))
        .setCta()
        .onClick(() =>
          launch(() =>
            this.writeRules(
              (rs) => [
                ...rs,
                {
                  id: newRuleId(),
                  name: "",
                  enabled: true,
                  condition: defaultCondition("annual"),
                  template: "",
                  appliesTo: ["day"],
                },
              ],
              true,
            ),
          ),
        ),
    );
  }

  private renderRule(rule: ITemplateRule, index: number, count: number): void {
    const box = this.containerEl.createDiv("cwt-rule");
    if (!rule.enabled) {
      box.addClass("is-disabled");
    }

    new Setting(box)
      .setName(`${index + 1}.`)
      .addText((text) => {
        text.setPlaceholder(t("settings.ruleName"));
        text.setValue(rule.name);
        text.onChange((v) => launch(() => this.updateRule(rule.id, { name: v })));
      })
      .addToggle((tg) => {
        tg.setTooltip(t("settings.ruleEnabled"));
        tg.setValue(rule.enabled);
        tg.onChange((v) => launch(() => this.updateRule(rule.id, { enabled: v }, true)));
      })
      .addExtraButton((b) => {
        b.setIcon("arrow-up")
          .setTooltip(t("settings.ruleUp"))
          .setDisabled(index === 0);
        b.onClick(() => launch(() => this.writeRules((rs) => move(rs, index, index - 1), true)));
      })
      .addExtraButton((b) => {
        b.setIcon("arrow-down")
          .setTooltip(t("settings.ruleDown"))
          .setDisabled(index === count - 1);
        b.onClick(() => launch(() => this.writeRules((rs) => move(rs, index, index + 1), true)));
      })
      .addExtraButton((b) => {
        b.setIcon("trash").setTooltip(t("settings.ruleDelete"));
        b.onClick(() => launch(() => this.writeRules((rs) => rs.filter((r) => r.id !== rule.id), true)));
      });

    const cond = new Setting(box).setName(t("settings.ruleCondition"));
    if (!isConditionValid(rule.condition)) {
      cond.setDesc(t("settings.ruleInvalid"));
      cond.descEl.addClass("cwt-template-missing");
    }
    cond.addDropdown((d) => {
      // Compact grouped picker: <optgroup> per family of conditions.
      for (const { group, types } of RULE_CONDITION_GROUPS) {
        const og = d.selectEl.createEl("optgroup", {
          attr: { label: t(`cond.group.${group}` as I18nKey) },
        });
        types.forEach((type) =>
          og.createEl("option", { value: type, text: t(`cond.${type}` as I18nKey) }),
        );
      }
      d.setValue(rule.condition.type);
      d.onChange((v) =>
        launch(() =>
          this.updateRule(rule.id, { condition: defaultCondition(v as RuleConditionType) }, true),
        ),
      );
    });
    this.renderConditionParams(cond, rule);

    const applies = new Setting(box).setName(t("settings.ruleAppliesTo"));
    const current = rule.appliesTo?.length ? rule.appliesTo : ["day"];
    (["day", "week", "month"] as Granularity[]).forEach((g) => {
      const label = applies.controlEl.createEl("label", { cls: "cwt-check" });
      const cb = label.createEl("input", { type: "checkbox" });
      cb.checked = current.includes(g);
      label.appendText(typeLabel(g));
      cb.addEventListener("change", () => {
        const next = (["day", "week", "month"] as Granularity[]).filter((x) =>
          x === g ? cb.checked : current.includes(x),
        );
        launch(() => this.updateRule(rule.id, { appliesTo: next.length ? next : ["day"] }, true));
      });
    });

    const tpl = new Setting(box).setName(t("settings.ruleTemplate"));
    tpl.addSearch((search) => {
      new FileSuggest(this.app, search.inputEl);
      search.setPlaceholder("Templates/…");
      search.setValue(rule.template);
      search.onChange((v) => {
          launch(async () => {
        await this.updateRule(rule.id, { template: v.trim() });
        this.validateTemplate(tpl, v, "");
      });
        });
      this.validateTemplate(tpl, rule.template, "");
    });
  }

  private renderConditionParams(setting: Setting, rule: ITemplateRule): void {
    const c = rule.condition;
    const set = (condition: RuleCondition, rerender = false) =>
      launch(() => this.updateRule(rule.id, { condition }, rerender));
    const dateInput = (value: string, onChange: (v: string) => void, label?: string) => {
      if (label) {
        setting.controlEl.createSpan({ cls: "cwt-cond-label", text: label });
      }
      createDateField(setting.controlEl, {
        value,
        format: this.options.dateFieldFormat,
        label,
        onChange,
      });
    };

    const numberInput = (
      value: number,
      min: number,
      max: number,
      onChange: (n: number) => void,
      label?: string,
    ) => {
      if (label) {
        setting.controlEl.createSpan({ cls: "cwt-cond-label", text: label });
      }
      const input = setting.controlEl.createEl("input", {
        type: "number",
        cls: "cwt-number-input",
        attr: { min, max, step: 1 },
      });
      input.value = String(value);
      input.addEventListener("change", () => {
        const n = Math.round(Number(input.value));
        if (Number.isFinite(n) && n >= min && n <= max) {
          onChange(n);
        }
      });
    };

    switch (c.type) {
      case "date":
        dateInput(c.date, (v) => set({ type: "date", date: v }, true));
        break;
      case "range":
        dateInput(c.from, (v) => set({ ...c, from: v }, true), t("cond.from"));
        dateInput(c.to, (v) => set({ ...c, to: v }, true), t("cond.to"));
        break;
      case "annual": {
        const [mm, dd] = c.monthDay.split("-");
        setting.addDropdown((d) => {
          for (let i = 1; i <= 31; i++) {
            d.addOption(pad(i), String(i));
          }
          d.setValue(dd || "01");
          d.onChange((v) => set({ type: "annual", monthDay: `${mm || "01"}-${v}` }, true));
        });
        setting.addDropdown((d) => {
          window.moment.months().forEach((name, i) => {
            d.addOption(pad(i + 1), name);
          });
          d.setValue(mm || "01");
          d.onChange((v) => set({ type: "annual", monthDay: `${v}-${dd || "01"}` }, true));
        });
        break;
      }
      case "monthDays":
        numberInput(c.from, 1, 31, (n) => set({ ...c, from: n }, true), t("cond.from"));
        numberInput(c.to, 1, 31, (n) => set({ ...c, to: n }, true), t("cond.to"));
        break;
      case "lastDays":
        numberInput(c.count, 1, 31, (n) => set({ ...c, count: n }, true), t("cond.lastCount"));
        break;
      case "monthEdge":
        setting.addDropdown((d) => {
          d.addOption("first", t("cond.edgeFirst"));
          d.addOption("last", t("cond.edgeLast"));
          d.setValue(c.edge);
          d.onChange((v) => set({ type: "monthEdge", edge: v as "first" | "last" }));
        });
        break;
      case "quarterEdge":
        setting.addDropdown((d) => {
          d.addOption("start", t("cond.quarterStart"));
          d.addOption("end", t("cond.quarterEnd"));
          d.setValue(c.edge);
          d.onChange((v) => set({ type: "quarterEdge", edge: v as "start" | "end" }));
        });
        break;
      case "weekdays": {
        const box = setting.controlEl.createDiv("cwt-weekday-checks");
        const names = window.moment.weekdaysShort();
        const order = orderedWeekdays(this.firstDayOfWeek()).map((k) => WEEKDAY_KEYS.indexOf(k));
        for (const i of order) {
          const label = box.createEl("label", { cls: "cwt-check" });
          const cb = label.createEl("input", { type: "checkbox" });
          cb.checked = c.days.includes(i);
          label.appendText(names[i]);
          cb.addEventListener("change", () => {
            const days = cb.checked ? [...c.days, i] : c.days.filter((x) => x !== i);
            void set({ type: "weekdays", days: days.sort() }, true);
          });
        }
        const presets = setting.controlEl.createDiv("cwt-weekday-presets");
        const preset = (label: string, days: number[]) =>
          presets
            .createEl("button", { text: label, cls: "cwt-small-button" })
            .addEventListener("click", () => void set({ type: "weekdays", days }, true));
        preset(t("cond.workdays"), [1, 2, 3, 4, 5]);
        preset(t("cond.weekend"), [0, 6]);
        break;
      }
      case "weekOfMonth":
        setting.addDropdown((d) => {
          [1, 2, 3, 4, 5, 6].forEach((n) => {
            d.addOption(String(n), t("cond.weekN", { n }));
          });
          d.addOption("-1", t("cond.weekLast"));
          d.setValue(String(c.week));
          d.onChange((v) => set({ type: "weekOfMonth", week: Number(v) }));
        });
        break;
      case "everyNDays":
        numberInput(c.every, 1, 3660, (n) => set({ ...c, every: n }, true), t("cond.every"));
        dateInput(c.start, (v) => set({ ...c, start: v }, true), t("cond.startingFrom"));
        break;
      case "holiday":
        setting.controlEl.createSpan({ cls: "cwt-muted", text: t("cond.holidayHint") });
        break;
      case "important":
        setting.controlEl.createSpan({ cls: "cwt-muted", text: t("cond.importantHint") });
        break;
      case "nthWeekday":
        setting.addDropdown((d) => {
          [1, 2, 3, 4, 5].forEach((n) => {
            d.addOption(String(n), t(`cond.nth${n}` as I18nKey));
          });
          d.addOption("-1", t("cond.nthLast"));
          d.setValue(String(c.nth));
          d.onChange((v) => set({ ...c, nth: Number(v) }));
        });
        setting.addDropdown((d) => {
          window.moment.weekdays().forEach((name, i) => {
            d.addOption(String(i), name);
          });
          d.setValue(String(c.weekday));
          d.onChange((v) => set({ ...c, weekday: Number(v) }));
        });
        break;
      case "weekParity":
        setting.addDropdown((d) => {
          d.addOption("even", t("cond.even"));
          d.addOption("odd", t("cond.odd"));
          d.setValue(c.parity);
          d.onChange((v) => set({ type: "weekParity", parity: v as "even" | "odd" }));
        });
        break;
    }
  }

  // ---------- day counters (1.3.0) ----------

  private statusUnsub: (() => void) | null = null;

  hide(): void {
    this.statusUnsub?.();
    this.statusUnsub = null;
    super.hide();
  }

  private counterWrite(
    fn: (dc: ISettings["dayCounters"]) => ISettings["dayCounters"],
    rerender = false,
  ): Promise<void> {
    return this.write((old) => ({ dayCounters: fn(old.dayCounters) })).then(() => {
      if (rerender) this.redraw();
    });
  }

  private mirrorStatusText(res: IMirrorSyncResult): string {
    switch (res.state) {
      case "saved": {
        const when = res.at ? window.moment(res.at).format("LLL") : "";
        return t("dc.mirror.status.saved", { time: when || "—" });
      }
      case "never":
        return t("dc.mirror.status.never");
      case "missing":
        return t("dc.mirror.status.missing");
      case "unowned":
        return t("dc.mirror.status.unowned");
      case "conflict":
        return t("dc.mirror.status.conflict");
      case "error": {
        if (res.reason) return t(`dc.mirror.err.${res.reason}` as I18nKey);
        return t("dc.mirror.status.error", { message: res.error || "?" });
      }
      default:
        return t("dc.mirror.status.disabled");
    }
  }

  private addDayCounters(): void {
    const dc = () => this.options.dayCounters;
    void this.plugin.refreshCounterMirrorStatus();
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: t("settings.dayCountersIntro"),
    });

    const toggle = (
      name: I18nKey,
      key: "showInSidebar" | "showInFullCalendar",
      desc = false,
    ) => {
      const setting = new Setting(this.containerEl)
        .setName(t(name))
        .setDesc(desc ? t("settings.dcShowDesc") : "");
      setting.settingEl.toggleClass("cwt-dc-toggle", true);
      setting.addToggle((tg) => {
        tg.setValue(dc()[key]);
        tg.onChange((v) =>
          launch(() => this.counterWrite((d) => ({ ...d, [key]: v }))),
        );
      });
    };
    toggle("settings.dcShowSidebar", "showInSidebar", true);
    toggle("settings.dcShowFull", "showInFullCalendar");

    const placement = dc().widgetPlacement;
    const capabilities = widgetSettingsCapabilities(placement);
    const visibleSlots = visibleSlotCountFor(placement, dc().slotCount);

    new Setting(this.containerEl)
      .setName(t("settings.dcPlacement"))
      .setDesc(t("settings.dcPlacementDesc"))
      .addDropdown((d) => {
        for (const p of COUNTER_WIDGET_PLACEMENTS) {
          d.addOption(p, t(`placement.${p}` as I18nKey));
        }
        d.setValue(placement);
        d.onChange((v) =>
          launch(() =>
            this.counterWrite(
              (s) => ({
                ...s,
                widgetPlacement: COUNTER_WIDGET_PLACEMENTS.includes(v as CounterWidgetPlacement)
                  ? (v as CounterWidgetPlacement)
                  : s.widgetPlacement,
              }),
              true,
            ),
          ),
        );
      });

    new Setting(this.containerEl)
      .setName(t("settings.dcAlign"))
      .setDesc(capabilities.alignEditable ? "" : t("settings.dcAlignAutoDesc"))
      .addDropdown((d) => {
        for (const a of COUNTER_ALIGNS) d.addOption(a, t(`align.${a}` as I18nKey));
        d.setValue(dc().align);
        d.setDisabled(!capabilities.alignEditable);
        d.onChange((v) =>
          launch(() =>
            this.counterWrite((s) => ({
              ...s,
              align: COUNTER_ALIGNS.includes(v as (typeof COUNTER_ALIGNS)[number])
                ? (v as (typeof COUNTER_ALIGNS)[number])
                : s.align,
            })),
          ),
        );
      });

    new Setting(this.containerEl)
      .setName(t("settings.dcSlots"))
      .setDesc(t("settings.dcSlotsDesc"))
      .addDropdown((d) => {
        for (let n = 1; n <= capabilities.visibleSlotLimit; n++) {
          d.addOption(String(n), String(n));
        }
        d.setValue(String(visibleSlots));
        d.onChange((v) =>
          launch(() => this.counterWrite((s) => setSlotCount(s, Number(v)), true)),
        );
      });

    const today = get(counterToday);
    const activeEvents = orderedCounters(dc().events).filter(
      (ev) => !ev.archived && !isAutoArchived(ev, today),
    );
    for (let i = 0; i < visibleSlots; i++) {
      new Setting(this.containerEl)
        .setName(t("settings.dcSlotN", { n: i + 1 }))
        .addDropdown((d) => {
          d.addOption("", t("settings.dcSlotEmpty"));
          for (const ev of activeEvents) {
            const dir = ev.kind === "countdown" ? t("manager.countdown") : t("manager.countup");
            d.addOption(ev.id, `${ev.emoji ? `${ev.emoji} ` : ""}${ev.title} — ${ev.date} · ${dir}`);
          }
          d.setValue(dc().slots[i] || "");
          d.onChange((v) =>
            launch(() => this.counterWrite((s) => assignSlot(s, i, v || null), true)),
          );
        });
    }

    if (capabilities.showStyle) {
      new Setting(this.containerEl)
        .setName(t("settings.dcStyle"))
        .addDropdown((d) => {
          for (const s of COUNTER_STYLES) d.addOption(s, t(`style.${s}` as I18nKey));
          d.setValue(dc().style);
          d.onChange((v) =>
            launch(() =>
              this.counterWrite((s) => ({
                ...s,
                style: COUNTER_STYLES.includes(v as (typeof COUNTER_STYLES)[number])
                  ? (v as (typeof COUNTER_STYLES)[number])
                  : s.style,
              })),
            ),
          );
        });
    }

    new Setting(this.containerEl)
      .setName(t("settings.dcLabelFormat"))
      .addDropdown((d) => {
        for (const f of COUNTER_LABEL_FORMATS) {
          d.addOption(f, t(`labelFormat.${f}` as I18nKey));
        }
        d.setValue(dc().labelFormat);
        d.onChange((v) =>
          launch(() =>
            this.counterWrite((s) => ({
              ...s,
              labelFormat: COUNTER_LABEL_FORMATS.includes(v as (typeof COUNTER_LABEL_FORMATS)[number])
                ? (v as (typeof COUNTER_LABEL_FORMATS)[number])
                : s.labelFormat,
            })),
          ),
        );
      });

    new Setting(this.containerEl)
      .setName(t("settings.dcTimeFormat"))
      .addDropdown((d) => {
        for (const f of COUNTER_TIME_FORMATS) {
          d.addOption(f, t(`timeFormat.${f}` as I18nKey));
        }
        d.setValue(dc().timeFormat);
        d.onChange((v) =>
          launch(() =>
            this.counterWrite((s) => ({
              ...s,
              timeFormat: COUNTER_TIME_FORMATS.includes(v as (typeof COUNTER_TIME_FORMATS)[number])
                ? (v as (typeof COUNTER_TIME_FORMATS)[number])
                : s.timeFormat,
            })),
          ),
        );
      });

    // catalog
    new Setting(this.containerEl)
      .setName(t("settings.dcCatalog"))
      .setDesc(t("settings.dcCatalogDesc"))
      .addButton((b) =>
        b.setButtonText(t("settings.dcOpenManager")).onClick(() => launch(() => this.plugin.openDayCounters())),
      )
      .addButton((b) =>
        b.setButtonText(t("settings.dcAddCountdown")).onClick(() => this.plugin.openCounterEditor(null, "countdown")),
      )
      .addButton((b) =>
        b.setButtonText(t("settings.dcAddCountup")).onClick(() => this.plugin.openCounterEditor(null, "countup")),
      );

    const events = orderedCounters(dc().events);
    if (!events.length) {
      new Setting(this.containerEl).setDesc(t("settings.dcEventsEmpty"));
    } else {
      const list = this.containerEl.createDiv("cwt-dc-settings-list");
      events.forEach((ev, idx) => this.renderCounterSettingRow(list, ev, idx, events.length));
    }

    // meta note mirror
    new Setting(this.containerEl)
      .setName(t("settings.dcMirror"))
      .setHeading()
      .settingEl.addClass("cwt-settings-subheading");
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: t("settings.dcMirrorDesc"),
    });
    new Setting(this.containerEl)
      .setName(t("settings.dcMirrorEnable"))
      .setDesc(t("settings.dcMirrorPathDesc"))
      .addToggle((tg) => {
        tg.setValue(dc().mirrorEnabled);
        tg.onChange((v) => {
          launch(async () => {
            if (v && !this.options.dayCounters.mirrorPath) {
              new Notice(t("dc.mirror.needPath"));
              this.redraw();
              return;
            }
            await this.plugin.setCounterMirrorConfig({ enabled: v });
            this.redraw();
          });
        });
      });

    const currentPath = dc().mirrorPath;
    new Setting(this.containerEl)
      .setName(t("settings.dcMirrorPath"))
      .setDesc(currentPath || t("settings.dcMirrorPathPlaceholder"));

    const mirrorRow = this.containerEl.createDiv({
      cls: "cwt-button-row cwt-dc-mirror-actions",
    });
    const addMirrorButton = (label: string, onClick: () => void) => {
      const b = mirrorRow.createEl("button", { text: label, attr: { type: "button" } });
      b.addEventListener("click", onClick);
      return b;
    };
    addMirrorButton(t("settings.dcMirrorChoose"), () => {
      this.plugin.chooseCounterBackupPath(() => this.redraw());
    });
    addMirrorButton(t("settings.dcMirrorOpen"), () => {
      launch(async () => {
        const path = this.options.dayCounters.mirrorPath;
        if (!path) {
          new Notice(t("dc.restore.noFile"));
          return;
        }
        const file = this.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
          await this.app.workspace.getLeaf(false).openFile(file);
        } else {
          new Notice(t("dc.mirror.status.missing"));
        }
      });
    });
    addMirrorButton(t("settings.dcMirrorUpdate"), () => {
      launch(() => this.updateCounterMirrorFromSettings());
    });
    addMirrorButton(t("settings.dcMirrorRestore"), () => {
      this.plugin.showRestoreCountersFromBackup();
    });
    if (dc().preRestore) {
      addMirrorButton(t("dc.action.undoRestore"), () => {
        launch(async () => {
          await this.plugin.undoLastCounterRestore();
          this.redraw();
        });
      });
    }

    const statusSetting = new Setting(this.containerEl).setName(t("settings.dcMirrorStatus"));
    const statusEl = statusSetting.descEl.createDiv({ cls: "cwt-dc-mirror-status" });
    statusEl.setText(this.mirrorStatusText(get(counterBackupStatus)));
    this.statusUnsub = counterBackupStatus.subscribe((st) => {
      statusEl.setText(this.mirrorStatusText(st));
    });
  }

  private renderCounterSettingRow(
    list: HTMLElement,
    ev: CounterEvent,
    idx: number,
    count: number,
  ): void {
    const today = get(counterToday);
    const archived = ev.archived || isAutoArchived(ev, today);
    const row = list.createDiv({ cls: "cwt-dc-settings-row" });
    if (archived) row.addClass("is-archived");
    row.createSpan({
      cls: "cwt-dc-settings-title",
      text: `${ev.emoji ? `${ev.emoji} ` : ""}${ev.title}`,
    });
    row.createSpan({
      cls: "cwt-dc-settings-meta",
      text: `${ev.kind === "countdown" ? t("manager.countdown") : t("manager.countup")} · ${ev.date}${
        archived ? ` · ${t("manager.inArchive")}` : ""
      }`,
    });
    const btns = row.createDiv("cwt-dc-settings-actions");
    const btn = (
      icon: string,
      label: string,
      fn: () => void | Promise<void>,
      disabled = false,
      cls = "",
    ) => {
      const b = btns.createEl("button", {
        cls: `clickable-icon cwt-dc-action ${cls}`,
        attr: { type: "button", "aria-label": label },
      });
      setIcon(b, icon);
      b.disabled = disabled;
      b.addEventListener("click", () => launch(fn));
    };
    btn("pencil", t("dc.action.edit"), () => this.plugin.openCounterEditor(ev));
    btn(
      ev.pinned ? "pin-off" : "pin",
      t(ev.pinned ? "dc.action.unpin" : "dc.action.pin"),
      () =>
        this.counterWrite((s) => ({
          ...s,
          events: setCounterPinned(s.events, ev.id, !ev.pinned),
        })),
    );
    btn("arrow-up", t("settings.menuUp"), () =>
      this.counterWrite((s) => ({ ...s, events: moveCounterOrder(s.events, ev.id, -1) }), true),
      idx === 0,
    );
    btn("arrow-down", t("settings.menuDown"), () =>
      this.counterWrite((s) => ({ ...s, events: moveCounterOrder(s.events, ev.id, 1) }), true),
      idx === count - 1,
    );
    btn(
      archived ? "archive-restore" : "archive",
      t(archived ? "dc.action.unarchive" : "dc.action.archive"),
      async () => {
        await this.plugin.setCounterArchived(ev.id, !archived);
        this.redraw();
      },
    );
    if (!archived && this.options.dayCounters.slots.includes(ev.id)) {
      btn("minus-circle", t("dc.action.removeSlot"), () =>
        this.counterWrite((s) => clearEventFromSlots(s, ev.id)),
      );
    }
  }

  private async updateCounterMirrorFromSettings(): Promise<void> {
    if (!this.options.dayCounters.mirrorPath) {
      new Notice(t("dc.mirror.needPath"));
      return;
    }
    const res = await this.plugin.syncCounterMirrorExplicit();
    if (res.state === "saved") {
      new Notice(t("dc.mirror.done"));
      this.redraw();
      return;
    }
    if (res.needsConfirm) {
      const path = res.path;
      const title = t("dc.mirror.confirmTitle");
      const text =
        res.needsConfirm === "append"
          ? t("dc.mirror.confirmAppend", { path })
          : res.needsConfirm === "overwrite"
            ? t("dc.mirror.confirmOverwrite", { path })
            : t("dc.mirror.confirmRecreate", { path });
      const flags =
        res.needsConfirm === "append"
          ? { confirmAppend: true }
          : res.needsConfirm === "overwrite"
            ? { confirmOverwrite: true }
            : { confirmCreateMissing: true };
      this.plugin.show(
        new ConfirmationModal(this.app, {
          title,
          text,
          cta: t("dc.mirror.ack"),
          warning: true,
          onAccept: async () => {
            const second = await this.plugin.syncCounterMirrorExplicit(flags);
            if (second.state === "saved") new Notice(t("dc.mirror.done"));
            this.redraw();
          },
        }),
      );
      return;
    }
    new Notice(this.mirrorStatusText(res));
    this.redraw();
  }

  // ---------- advanced ----------

  private addLocaleOverride(): void {
    const sysLocale = navigator.language?.toLowerCase();
    new Setting(this.containerEl)
      .setName(t("settings.locale"))
      .setDesc(t("settings.localeDesc"))
      .addDropdown((d) => {
        d.addOption("system-default", t("settings.localeSystem", { locale: sysLocale }));
        window.moment.locales().forEach((l) => {
          d.addOption(l, l);
        });
        d.setValue(this.options.localeOverride);
        d.onChange((v) => {
          launch(async () => {
          await this.write(() => ({ localeOverride: sanitizeLocale(v) }));
        });
        });
      });
  }
}

function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) {
    return arr;
  }
  const copy = arr.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}
