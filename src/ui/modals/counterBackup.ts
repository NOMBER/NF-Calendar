import { Modal, Notice, Setting } from "obsidian";
import type { App } from "obsidian";

import { t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import type {
  ICounterBackupPreview,
  ICounterBackupSnapshot,
  RestoreStrategy,
} from "src/core/counterBackup";
import { validateMirrorPath } from "src/io/counterBackup";
import { ConfirmationModal } from "src/ui/modals/confirm";
import { MODAL_HANDOFF_MS } from "src/ui/modals/modalHandoff";
import { FileSuggest } from "src/ui/fileSuggest";
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

function splitPath(path: string): { folder: string; name: string } {
  const clean = (path || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const i = clean.lastIndexOf("/");
  if (i < 0) return { folder: "", name: clean };
  return { folder: clean.slice(0, i), name: clean.slice(i + 1) };
}

/** Choose a safe meta note path: folder + .md name or an existing note. */
export class CounterBackupPathModal extends Modal {
  private folder: string;
  private name: string;

  constructor(
    app: App,
    private plugin: CalendarPlugin,
    private onApply: (path: string) => Promise<void> | void,
  ) {
    super(app);
    const initial = splitPath(this.plugin.options.dayCounters.mirrorPath);
    this.folder = initial.folder || "Meta";
    this.name = initial.name || "NF-Calendar Counters.md";
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("cwt-dc-mirror-path-modal");
    this.titleEl.setText(t("dc.mirror.chooseTitle"));

    const existingSetting = new Setting(contentEl)
      .setName(t("settings.dcMirrorPath"))
      .setDesc(t("settings.dcMirrorPathDesc"));
    existingSetting.addSearch((search) => {
      new FileSuggest(this.app, search.inputEl);
      search.setPlaceholder("Meta/NF-Calendar Counters.md");
      search.onChange((v) => {
        const p = v.trim();
        if (!p) return;
        const parts = splitPath(p);
        this.folder = parts.folder;
        this.name = parts.name;
        folderInput.value = this.folder;
        nameInput.value = this.name;
        this.updatePreview();
      });
    });

    const folderSetting = new Setting(contentEl).setName(t("dc.mirror.folder"));
    let folderInput!: HTMLInputElement;
    folderSetting.addText((text) => {
      folderInput = text.inputEl;
      text.setPlaceholder("Meta");
      text.setValue(this.folder);
      text.onChange((v) => {
        this.folder = v.trim();
        this.updatePreview();
      });
    });

    const nameSetting = new Setting(contentEl).setName(t("dc.mirror.name"));
    let nameInput!: HTMLInputElement;
    nameSetting.addText((text) => {
      nameInput = text.inputEl;
      text.setPlaceholder("NF-Calendar Counters.md");
      text.setValue(this.name);
      text.onChange((v) => {
        this.name = v.trim();
        this.updatePreview();
      });
    });

    this.previewEl = contentEl.createDiv({ cls: "cwt-dc-mirror-preview" });
    this.errorEl = contentEl.createDiv({ cls: "cwt-dc-field-error" });
    this.warnEl = contentEl.createDiv({ cls: "setting-item-description cwt-dc-mirror-warn" });
    this.updatePreview();

    contentEl.createDiv("modal-button-container", (buttons) => {
      buttons.createEl("button", { text: t("important.cancel") }).addEventListener("click", () => this.close());
      buttons
        .createEl("button", { cls: "mod-cta", text: t("dc.mirror.apply") })
        .addEventListener("click", () => this.apply());
    });
  }

  private previewEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private warnEl!: HTMLElement;

  private rawPath(): string {
    const folder = this.folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const name = this.name.trim();
    return folder ? `${folder}/${name}` : name;
  }

  private updatePreview(): void {
    if (!this.previewEl) return;
    const raw = this.rawPath();
    this.previewEl.setText(t("dc.mirror.preview", { path: raw || "—" }));
    const check = validateMirrorPath(this.app, this.plugin.options, raw);
    this.warnEl.setText("");
    if (check.ok === false) {
      const key = `dc.mirror.err.${check.reason}` as I18nKey;
      this.errorEl.setText(t(key));
      this.errorEl.addClass("is-visible");
      return;
    }
    this.errorEl.setText("");
    this.errorEl.removeClass("is-visible");
    const existing = this.app.vault.getAbstractFileByPath(check.path);
    if (existing) {
      this.warnEl.setText(t("dc.mirror.warnExisting"));
    }
  }

  private apply(): void {
    const raw = this.rawPath();
    const check = validateMirrorPath(this.app, this.plugin.options, raw);
    if (check.ok === false) {
      this.updatePreview();
      return;
    }
    const path = check.path;
    this.close();
    launch(() => this.onApply(path));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Preview + explicit strategy choice before restoring from the meta note. */
export class RestoreCountersModal extends Modal {
  private strategy: RestoreStrategy = "merge";
  private saveCurrent = true;

  constructor(
    app: App,
    private plugin: CalendarPlugin,
    private snapshot: ICounterBackupSnapshot,
    private preview: ICounterBackupPreview,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("cwt-dc-restore-modal");
    this.titleEl.setText(t("dc.restore.title"));

    contentEl.createDiv({
      cls: "cwt-dc-restore-summary",
      text: t("dc.restore.preview", {
        countdown: this.preview.countdownCount,
        countup: this.preview.countupCount,
        archived: this.preview.archivedCount,
        added: this.preview.added.length,
        conflicts: this.preview.conflicts.length,
      }),
    });
    if (this.preview.added.length) {
      contentEl.createDiv({
        cls: "cwt-dc-restore-added",
        text: t("dc.restore.addedList", {
          names: this.preview.added
            .map((id) => this.eventName(id))
            .join(", "),
        }),
      });
    }
    if (this.preview.replaced.length) {
      contentEl.createDiv({
        cls: "cwt-dc-restore-replaced",
        text: t("dc.restore.replacedList", {
          names: this.preview.replaced
            .map((id) => this.eventName(id))
            .join(", "),
        }),
      });
    }
    if (this.preview.conflicts.length) {
      contentEl.createDiv({
        cls: "cwt-dc-restore-conflicts",
        text: t("dc.restore.conflictsList", { ids: this.preview.conflicts.join(", ") }),
      });
    }

    contentEl.createDiv({ cls: "setting-item-name", text: t("dc.restore.strategy") });
    const strategies: RestoreStrategy[] = ["merge", "preferIncoming", "replace"];
    const box = contentEl.createDiv("cwt-dc-restore-strategies");
    const radios: HTMLInputElement[] = [];
    let saveWrap: HTMLElement;
    let saveCb: HTMLInputElement;
    const sync = () => {
      radios.forEach((r) => {
        r.checked = r.value === this.strategy;
      });
      if (saveWrap) saveWrap.toggleClass("is-hidden", this.strategy !== "replace");
    };
    for (const s of strategies) {
      const label = box.createEl("label", { cls: "cwt-check cwt-dc-restore-option" });
      const input = label.createEl("input", { type: "radio", attr: { name: "cwt-dc-restore-strategy" } });
      input.value = s;
      input.addEventListener("change", () => {
        if (input.checked) {
          this.strategy = s;
          sync();
        }
      });
      radios.push(input);
      label.appendText(
        t(
          s === "merge"
            ? "dc.restore.merge"
            : s === "preferIncoming"
              ? "dc.restore.preferIncoming"
              : "dc.restore.replace",
        ),
      );
    }
    saveWrap = box.createEl("label", { cls: "cwt-check cwt-dc-restore-save is-hidden" });
    saveCb = saveWrap.createEl("input", { type: "checkbox" });
    saveCb.checked = true;
    saveCb.addEventListener("change", () => {
      this.saveCurrent = saveCb.checked;
    });
    saveWrap.appendText(t("dc.restore.saveCurrent"));
    sync();

    contentEl.createDiv("modal-button-container", (buttons) => {
      buttons.createEl("button", { text: t("important.cancel") }).addEventListener("click", () => this.close());
      buttons
        .createEl("button", { cls: "mod-cta", text: t("dc.restore.confirm") })
        .addEventListener("click", () => this.confirm());
    });
  }

  private eventName(id: string): string {
    const ev = this.snapshot.events.find((e) => e.id === id);
    return ev ? `${ev.title} (${id})` : id;
  }

  private confirm(): void {
    const strategy = this.strategy;
    const saveCurrent = this.saveCurrent;
    const snapshot = this.snapshot;
    const run = async () => {
      try {
        await this.plugin.restoreCounters(snapshot, strategy, saveCurrent);
        new Notice(t("dc.restore.done", { events: snapshot.events.length }));
      } catch (err) {
        new Notice(t("dc.restore.failed", { error: String(err) }));
      }
    };
    if (strategy === "replace") {
      this.close();
      this.plugin.show(
        new ConfirmationModal(this.plugin.app, {
          title: t("dc.restore.confirmReplaceTitle"),
          text: t("dc.restore.confirmReplaceText"),
          cta: t("dc.restore.confirm"),
          warning: true,
          onAccept: async () => {
            await this.plugin.restoreCounters(snapshot, "replace", saveCurrent);
            new Notice(t("dc.restore.done", { events: snapshot.events.length }));
          },
        }),
        MODAL_HANDOFF_MS,
      );
      return;
    }
    this.close();
    launch(run);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
