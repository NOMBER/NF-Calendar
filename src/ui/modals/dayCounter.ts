import { Modal, Setting, setIcon } from "obsidian";
import type { App } from "obsidian";

import { createDateField } from "src/ui/dateField";
import type { IDateField } from "src/ui/dateField";
import { FileSuggest } from "src/ui/fileSuggest";
import { launch } from "src/ui/launch";
import { EmojiPicker, readEmojiInputValue } from "src/ui/emojiPicker";
import { t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import type { DateFieldFormat } from "src/core/dateField";
import {
  COUNTDOWN_AFTER_REACH,
  COUNTDOWN_REPEATS,
  COUNTER_DISPLAY_FORMATS,
  changeCounterKind,
  clampRepeatEvery,
  emptyCounterEvent,
  sanitizeCounterColor,
  sanitizeCounterEmoji,
  todayIso,
  validateCounterEventShape,
} from "src/core/dayCounters";
import type {
  CounterDisplayFormat,
  CounterColor,
  CounterEvent,
  CounterKind,
  CountdownAfterReach,
  CountdownRepeat,
} from "src/core/dayCounters";
import { IMPORTANT_COLORS, isCustomColor } from "src/core/important";
import { sanitizeVaultPath } from "src/core/paths";

/** Shared create/edit dialog for countdown and countup events. */
export class DayCounterModal extends Modal {
  private draft: CounterEvent;
  private readonly isNew: boolean;
  private titleInput!: HTMLInputElement;
  private titleError!: HTMLElement;
  private dateField!: IDateField;
  private dateError!: HTMLElement;
  private noteValue: string;
  private noteError!: HTMLElement;
  private noteDescEl!: HTMLElement;
  private emojiInput: HTMLInputElement | null = null;
  private emojiPicker = new EmojiPicker();

  constructor(
    app: App,
    private options: {
      dateFormat: DateFieldFormat;
      configDir: string;
      today?: string;
      onSave: (event: CounterEvent) => Promise<void> | void;
    },
    existing: CounterEvent | null,
    kind: CounterKind = "countdown",
  ) {
    super(app);
    this.isNew = !existing;
    this.draft = existing
      ? { ...existing }
      : emptyCounterEvent(kind, options.today ?? todayIso(), 0);
    this.noteValue = this.draft.notePath ?? "";
  }

  onOpen(): void {
    this.modalEl.addClass("cwt-dc-editor-modal");
    this.render();
  }

  private render(): void {
    this.emojiPicker.close(false);
    this.emojiInput = null;
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("cwt-dc-editor");
    this.titleEl.setText(
      this.isNew
        ? t(this.draft.kind === "countdown" ? "dc.editor.newCountdown" : "dc.editor.newCountup")
        : t("dc.editor.edit"),
    );

    // direction
    new Setting(contentEl)
      .setName(t("dc.editor.kind"))
      .addDropdown((d) => {
        d.addOption("countdown", t("dc.editor.countdown"));
        d.addOption("countup", t("dc.editor.countup"));
        d.setValue(this.draft.kind);
        d.onChange((v) => {
          if (v === "countdown" || v === "countup") {
            const liveEmoji = sanitizeCounterEmoji(
              readEmojiInputValue(this.emojiInput, this.draft.emoji),
            );
            this.draft = changeCounterKind({ ...this.draft, emoji: liveEmoji }, v);
            this.render();
          }
        });
      });

    // title
    const titleSetting = new Setting(contentEl).setName(t("dc.editor.title"));
    titleSetting.addText((text) => {
      text.setPlaceholder(t("dc.editor.title"));
      text.setValue(this.draft.title);
      this.titleInput = text.inputEl;
      text.inputEl.setAttr("aria-label", t("dc.editor.title"));
      text.onChange((v) => {
        this.draft.title = v;
        if (v.trim()) this.hideError(this.titleError);
      });
    });
    this.titleError = contentEl.createDiv({ cls: "cwt-dc-field-error" });
    this.hideError(this.titleError);

    // date
    const dateSetting = new Setting(contentEl).setName(t("dc.editor.date"));
    this.dateField = createDateField(dateSetting.controlEl, {
      value: this.draft.date,
      format: this.options.dateFormat,
      label: t("dc.editor.date"),
      className: "cwt-dc-field-group cwt-dc-date-field",
      iconLeading: true,
      onChange: (iso) => {
        if (iso) {
          this.draft.date = iso;
          this.hideError(this.dateError);
        }
      },
    });
    this.dateError = contentEl.createDiv({ cls: "cwt-dc-field-error" });
    this.hideError(this.dateError);

    // emoji: picker button on the left + free text input (paste/system panel work)
    const emojiSetting = new Setting(contentEl)
      .setName(t("dc.editor.emoji"))
      .setDesc(t("dc.editor.emojiDesc"));
    const emojiGroup = emojiSetting.controlEl.createDiv({
      cls: "cwt-dc-field-group cwt-dc-emoji-field",
    });
    const emojiBtn = emojiGroup.createEl("button", {
      cls: "clickable-icon cwt-dc-emoji-btn",
      attr: {
        type: "button",
        "aria-label": t("dc.editor.emojiPick"),
        title: t("dc.editor.emojiPick"),
      },
    });
    setIcon(emojiBtn, "smile");
    const emojiInput = emojiGroup.createEl("input", {
      cls: "cwt-dc-emoji-input",
      attr: {
        type: "text",
        placeholder: t("dc.editor.emojiPlaceholder"),
        "aria-label": t("dc.editor.emoji"),
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    emojiInput.value = this.draft.emoji;
    this.emojiInput = emojiInput;
    const syncEmoji = () => {
      this.draft.emoji = sanitizeCounterEmoji(emojiInput.value);
    };
    emojiInput.addEventListener("input", syncEmoji);
    emojiInput.addEventListener("change", syncEmoji);
    emojiInput.addEventListener("compositionend", syncEmoji);
    emojiInput.addEventListener("blur", syncEmoji);
    emojiBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      syncEmoji();
      this.emojiPicker.toggle(emojiBtn, {
        onSelect: (emoji) => {
          emojiInput.value = emoji;
          this.draft.emoji = sanitizeCounterEmoji(emoji);
          emojiInput.dispatchEvent(new Event("input", { bubbles: true }));
          emojiInput.focus();
        },
      });
    });

    // color
    const colorSetting = new Setting(contentEl).setName(t("dc.editor.color"));
    this.renderPalette(colorSetting.controlEl);

    // linked note
    const noteSetting = new Setting(contentEl).setName(t("dc.editor.note"));
    this.noteDescEl = noteSetting.descEl;
    noteSetting.setDesc(t("dc.editor.note"));
    noteSetting.addSearch((search) => {
      new FileSuggest(this.app, search.inputEl);
      search.setPlaceholder("Notes/…");
      search.setValue(this.noteValue);
      search.inputEl.setAttr("aria-label", t("dc.editor.note"));
      search.onChange((v) => {
        this.noteValue = v.trim();
        this.updateNoteHint();
      });
    });
    noteSetting.addExtraButton((b) => {
      b.setIcon("x")
        .setTooltip(t("dc.editor.clear"))
        .onClick(() => {
          this.noteValue = "";
          const input = noteSetting.controlEl.querySelector("input");
          if (input?.instanceOf(HTMLInputElement)) input.value = "";
          this.updateNoteHint();
        });
    });
    this.noteError = contentEl.createDiv({ cls: "cwt-dc-field-error" });
    this.hideError(this.noteError);
    this.updateNoteHint();

    // display format
    new Setting(contentEl)
      .setName(t("dc.editor.display"))
      .addDropdown((d) => {
        for (const f of COUNTER_DISPLAY_FORMATS) {
          d.addOption(f, t(`dc.editor.display.${f}` as I18nKey));
        }
        d.setValue(this.draft.displayFormat);
        d.onChange((v) => {
          if (COUNTER_DISPLAY_FORMATS.includes(v as CounterDisplayFormat)) {
            this.draft.displayFormat = v as CounterDisplayFormat;
          }
        });
      });

    // countdown-only settings
    if (this.draft.kind === "countdown") {
      new Setting(contentEl)
        .setName(t("dc.editor.repeat"))
        .addDropdown((d) => {
          for (const r of COUNTDOWN_REPEATS) {
            d.addOption(r, t(`repeat.${r}` as I18nKey));
          }
          d.setValue(this.draft.kind === "countdown" ? this.draft.repeat : "none");
          d.onChange((v) => {
            if (this.draft.kind !== "countdown" || !COUNTDOWN_REPEATS.includes(v as CountdownRepeat)) return;
            this.draft.repeat = v as CountdownRepeat;
            if (this.draft.repeat === "none") {
              this.draft.afterReach = "archive";
            } else {
              this.draft.afterReach = "archive";
            }
            this.render();
          });
        });
      if (this.draft.repeat === "everyNDays") {
        new Setting(contentEl).setName(t("dc.editor.every")).addText((text) => {
          text.inputEl.type = "number";
          text.inputEl.min = "1";
          text.inputEl.max = "3660";
          text.setValue(String(this.draft.kind === "countdown" ? this.draft.repeatEvery : 1));
          text.onChange((v) => {
            if (this.draft.kind === "countdown") {
              this.draft.repeatEvery = clampRepeatEvery(v);
            }
          });
        });
      }
      contentEl.createDiv({
        cls: "setting-item-description cwt-dc-policy",
        text: t("dc.editor.repeatPolicy"),
      });
      if (this.draft.repeat === "none") {
        new Setting(contentEl)
          .setName(t("dc.editor.after"))
          .addDropdown((d) => {
            for (const a of COUNTDOWN_AFTER_REACH) {
              d.addOption(a, t(`dc.editor.after.${a}` as I18nKey));
            }
            d.setValue(this.draft.kind === "countdown" ? this.draft.afterReach : "archive");
            d.onChange((v) => {
              if (this.draft.kind === "countdown" && COUNTDOWN_AFTER_REACH.includes(v as CountdownAfterReach)) {
                this.draft.afterReach = v as CountdownAfterReach;
              }
            });
          });
      }
    }

    new Setting(contentEl)
      .setName(t("dc.editor.pinned"))
      .addToggle((tg) => {
        tg.setValue(this.draft.pinned);
        tg.onChange((v) => {
          this.draft.pinned = v;
        });
      });

    contentEl.createDiv("modal-button-container", (buttons) => {
      buttons.createEl("button", { text: t("important.cancel") }).addEventListener("click", () => this.close());
      buttons
        .createEl("button", { cls: "mod-cta", text: t("important.save") })
        .addEventListener("click", () => this.save());
    });
  }

  private renderPalette(parent: HTMLElement): void {
    const palette = parent.createDiv("cwt-palette cwt-dc-palette");
    const swatches: HTMLElement[] = [];
    let noneBtn: HTMLButtonElement;
    let picker: HTMLInputElement;
    const selectColor = (color: CounterColor | null) => {
      this.draft.color = color;
      swatches.forEach((s) => s.removeClass("is-selected"));
      picker.removeClass("is-selected");
      noneBtn.removeClass("is-selected");
      if (color === null) {
        noneBtn.addClass("is-selected");
      } else if (isCustomColor(color)) {
        picker.addClass("is-selected");
        picker.value = color;
      } else {
        const sw = swatches.find((s) => s.getAttr("data-cwt-color") === color);
        sw?.addClass("is-selected");
      }
    };
    noneBtn = palette.createEl("button", {
      cls: "cwt-small-button cwt-dc-color-none",
      text: t("dc.editor.none"),
      attr: { type: "button" },
    });
    if (this.draft.color === null) noneBtn.addClass("is-selected");
    noneBtn.addEventListener("click", () => selectColor(null));
    for (const color of IMPORTANT_COLORS) {
      const sw = palette.createEl("button", {
        cls: "cwt-swatch",
        attr: {
          "data-cwt-color": color,
          "aria-label": t(`color.${color}` as I18nKey),
          type: "button",
        },
      });
      if (this.draft.color === color) sw.addClass("is-selected");
      sw.addEventListener("click", () => selectColor(color));
      swatches.push(sw);
    }
    picker = palette.createEl("input", {
      cls: "cwt-color-picker",
      attr: { type: "color", "aria-label": t("important.customColor") },
    });
    const custom = isCustomColor(this.draft.color);
    picker.value = custom ? this.draft.color : "#e93147";
    if (custom) picker.addClass("is-selected");
    picker.addEventListener("input", () => {
      if (isCustomColor(picker.value)) selectColor(sanitizeCounterColor(picker.value));
    });
  }

  private updateNoteHint(): void {
    if (!this.noteDescEl) return;
    const path = this.noteValue.trim();
    if (!path) {
      this.noteDescEl.setText(t("dc.editor.noteDesc"));
      this.noteDescEl.removeClass("cwt-dc-note-missing");
      return;
    }
    const safe = sanitizeVaultPath(path, this.options.configDir);
    const file = safe ? this.app.vault.getAbstractFileByPath(safe) : null;
    if (!safe || !/\.md$/i.test(safe)) {
      this.noteDescEl.setText(t("dc.editor.noteDesc"));
      return;
    }
    if (!file) {
      this.noteDescEl.setText(t("dc.editor.noteMissing"));
      this.noteDescEl.addClass("cwt-dc-note-missing");
    } else {
      this.noteDescEl.setText(t("dc.editor.noteDesc"));
      this.noteDescEl.removeClass("cwt-dc-note-missing");
    }
  }

  private hideError(el: HTMLElement): void {
    el.setText("");
    el.removeClass("is-visible");
  }

  private showError(el: HTMLElement, key: I18nKey): void {
    el.setText(t(key));
    el.addClass("is-visible");
  }

  private save(): void {
    const title = this.draft.title.trim();
    let ok = true;
    if (!title) {
      this.showError(this.titleError, "dc.editor.titleRequired");
      this.titleInput?.focus();
      ok = false;
    }
    const dateVal = this.dateField?.getValue();
    if (dateVal === null || dateVal === "") {
      this.showError(this.dateError, "dc.editor.dateRequired");
      ok = false;
    }
    const rawNote = this.noteValue.trim();
    let notePath: string | null = null;
    if (rawNote) {
      const safe = sanitizeVaultPath(rawNote, this.options.configDir);
      if (!safe || !/\.md$/i.test(safe)) {
        this.showError(this.noteError, "dc.editor.noteMissing");
        ok = false;
      } else {
        notePath = safe;
      }
    }
    if (!ok) return;

    const base = {
      ...this.draft,
      title,
      date: dateVal,
      emoji: sanitizeCounterEmoji(
        readEmojiInputValue(this.emojiInput, this.draft.emoji),
      ),
      notePath,
      color: this.draft.color,
    };
    let saved: CounterEvent;
    if (base.kind === "countdown") {
      const repeat = COUNTDOWN_REPEATS.includes(base.repeat) ? base.repeat : "none";
      saved = {
        ...base,
        kind: "countdown",
        repeat,
        repeatEvery: clampRepeatEvery(base.repeatEvery),
        afterReach: repeat === "none" ? base.afterReach : "archive",
      };
    } else {
      saved = { ...base, kind: "countup" };
    }
    if (!validateCounterEventShape(saved as unknown as Record<string, unknown>)) {
      return;
    }
    const onSave = this.options.onSave;
    this.close();
    launch(() => onSave(saved));
  }

  onClose(): void {
    this.emojiPicker.close(false);
    this.emojiInput = null;
    this.contentEl.empty();
  }
}
