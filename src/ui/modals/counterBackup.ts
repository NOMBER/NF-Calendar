import { Modal, Notice, TFile } from "obsidian";
import type { App } from "obsidian";

import { t } from "src/core/i18n";
import type { I18nKey } from "src/core/i18n";
import type {
  ICounterBackupPreview,
  ICounterBackupSnapshot,
  RestoreStrategy,
} from "src/core/counterBackup";
import { validateMirrorPath } from "src/io/counterBackup";
import { FolderSuggest } from "src/ui/folderSuggest";
import { ConfirmationModal } from "src/ui/modals/confirm";
import { MODAL_HANDOFF_MS } from "src/ui/modals/modalHandoff";
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

function splitPath(path: string): { folder: string; name: string } {
  const clean = (path || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const i = clean.lastIndexOf("/");
  if (i < 0) return { folder: "", name: clean };
  return { folder: clean.slice(0, i), name: clean.slice(i + 1) };
}

/**
 * Choose a meta note location. Primary flow: type a vault folder with compact
 * suggestions (only matching full paths, no vault tree rendered), or keep a
 * manual/new folder path; enter the Markdown file name, preview the full path
 * and apply. Choosing an existing Markdown note is a separate optional
 * section; no file is created here and existing notes are never overwritten.
 */
export class CounterBackupPathModal extends Modal {
  private folder: string;
  private name: string;
  private manualFolderInput: HTMLInputElement | null = null;
  private nameInput: HTMLInputElement | null = null;
  private folderSuggest: FolderSuggest | null = null;
  private existingListEl: HTMLElement | null = null;
  private existingQuery = "";
  private previewEl!: HTMLElement;
  private previewPathEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private warnEl!: HTMLElement;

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

    contentEl.createDiv({
      cls: "cwt-dc-mirror-section-title",
      text: t("dc.mirror.createSection"),
    });

    const folderField = contentEl.createDiv({ cls: "cwt-dc-mirror-field" });
    folderField.createDiv({
      cls: "cwt-dc-field-label",
      text: t("dc.mirror.folderManual"),
    });
    folderField.createDiv({
      cls: "cwt-dc-field-desc",
      text: t("dc.mirror.folderManualDesc"),
    });
    const folderInput = folderField.createEl("input", {
      cls: "cwt-dc-folder-input",
      attr: {
        type: "text",
        placeholder: t("dc.mirror.folderSuggestPlaceholder"),
        "aria-label": t("dc.mirror.folderManual"),
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    folderInput.value = this.folder;
    this.manualFolderInput = folderInput;
    folderInput.addEventListener("input", () => {
      this.folder = folderInput.value.trim();
      this.updatePreview();
    });
    this.folderSuggest = new FolderSuggest(this.app, folderInput);
    const folderActions = folderField.createDiv({ cls: "cwt-dc-folder-actions" });
    const rootBtn = folderActions.createEl("button", {
      cls: "cwt-dc-root-btn",
      text: t("dc.mirror.vaultRoot"),
      attr: {
        type: "button",
        title: t("dc.mirror.folderRootPick"),
        "aria-label": t("dc.mirror.folderRootPick"),
      },
    });
    rootBtn.addEventListener("click", () => {
      this.folder = "";
      folderInput.value = "";
      this.folderSuggest?.close();
      this.updatePreview();
      folderInput.focus();
    });

    const nameField = contentEl.createDiv({ cls: "cwt-dc-mirror-field" });
    nameField.createDiv({
      cls: "cwt-dc-field-label",
      text: t("dc.mirror.name"),
    });
    const nameInput = nameField.createEl("input", {
      cls: "cwt-dc-name-input",
      attr: {
        type: "text",
        placeholder: "NF-Calendar Counters.md",
        "aria-label": t("dc.mirror.name"),
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    nameInput.value = this.name;
    this.nameInput = nameInput;
    nameInput.addEventListener("input", () => {
      this.name = nameInput.value.trim();
      this.updatePreview();
    });

    const existing = contentEl.createEl("details", { cls: "cwt-dc-existing-notes" });
    existing.createEl("summary", { text: t("dc.mirror.existingToggle") });
    const existingSearch = existing.createEl("input", {
      cls: "cwt-dc-existing-search",
      attr: {
        type: "search",
        placeholder: t("dc.mirror.existingSearch"),
        "aria-label": t("dc.mirror.existingSearch"),
      },
    });
    existingSearch.addEventListener("input", () => {
      this.existingQuery = existingSearch.value;
      this.renderExistingNotes();
    });
    this.existingListEl = existing.createDiv({ cls: "cwt-dc-existing-list" });
    this.renderExistingNotes();

    this.previewEl = contentEl.createDiv({ cls: "cwt-dc-mirror-preview" });
    this.previewEl.createDiv({
      cls: "cwt-dc-mirror-preview-label",
      text: t("dc.mirror.previewLabel"),
    });
    this.previewPathEl = this.previewEl.createDiv({ cls: "cwt-dc-mirror-preview-path" });
    this.previewEl.createDiv({
      cls: "cwt-dc-mirror-preview-hint",
      text: t("dc.mirror.previewHint"),
    });
    this.errorEl = contentEl.createDiv({ cls: "cwt-dc-field-error" });
    this.warnEl = contentEl.createDiv({ cls: "setting-item-description cwt-dc-mirror-warn" });
    this.updatePreview();

    contentEl.createDiv("modal-button-container", (buttons) => {
      buttons
        .createEl("button", { text: t("important.cancel"), attr: { type: "button" } })
        .addEventListener("click", () => this.close());
      buttons
        .createEl("button", {
          cls: "mod-cta",
          text: t("dc.mirror.apply"),
          attr: { type: "button" },
        })
        .addEventListener("click", () => this.apply());
    });
  }

  private renderExistingNotes(): void {
    const list = this.existingListEl;
    if (!list) return;
    list.empty();
    const q = this.existingQuery.trim().toLowerCase();
    let files: TFile[] = [];
    try {
      files = this.app.vault.getMarkdownFiles();
    } catch {
      files = [];
    }
    const matches = files
      .filter((f) => {
        if (!q) return true;
        return (
          f.path.toLowerCase().includes(q) ||
          (f.basename || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.path.localeCompare(b.path))
      .slice(0, 200);
    if (!matches.length) {
      list.createDiv({ cls: "cwt-dc-existing-empty", text: t("dc.mirror.existingEmpty") });
      return;
    }
    for (const file of matches) {
      const row = list.createEl("button", {
        cls: "cwt-dc-existing-item",
        attr: { type: "button", title: file.path, "data-path": file.path },
      });
      row.createSpan({ cls: "cwt-dc-existing-name", text: file.basename || file.path });
      row.createSpan({ cls: "cwt-dc-existing-path", text: file.path });
      row.addEventListener("click", () => {
        const parts = splitPath(file.path);
        this.folder = parts.folder;
        this.name = parts.name;
        if (this.manualFolderInput) this.manualFolderInput.value = this.folder;
        if (this.nameInput) this.nameInput.value = this.name;
        this.folderSuggest?.close();
        this.updatePreview();
      });
    }
  }

  private normalizedName(): string {
    const raw = this.name.trim();
    if (!raw) return "";
    if (/\.md$/i.test(raw)) return raw;
    // Convenience: bare "Counters" becomes "Counters.md"; other extensions
    // are left untouched so validateMirrorPath can report them.
    if (!/\.[^./]+$/.test(raw)) return `${raw}.md`;
    return raw;
  }

  private rawPath(): string {
    const folder = this.folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const name = this.normalizedName();
    return folder ? `${folder}/${name}` : name;
  }

  private updatePreview(): void {
    if (!this.previewEl) return;
    const raw = this.rawPath();
    this.previewPathEl?.setText(raw || "—");
    if (!this.name.trim()) {
      this.warnEl?.setText("");
      this.errorEl?.setText(t("dc.mirror.err.name"));
      this.errorEl?.addClass("is-visible");
      return;
    }
    const check = validateMirrorPath(this.app, this.plugin.options, raw);
    this.warnEl?.setText("");
    if (check.ok === false) {
      const key = `dc.mirror.err.${check.reason}` as I18nKey;
      this.errorEl?.setText(t(key));
      this.errorEl?.addClass("is-visible");
      return;
    }
    this.errorEl?.setText("");
    this.errorEl?.removeClass("is-visible");
    const existing = this.app.vault.getAbstractFileByPath(check.path);
    if (existing) {
      this.warnEl?.setText(t("dc.mirror.warnExisting"));
    }
  }

  private apply(): void {
    if (!this.name.trim()) {
      this.updatePreview();
      return;
    }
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
    this.folderSuggest?.close();
    this.folderSuggest = null;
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
