import { Modal, Notice, Setting, TFile, TFolder } from "obsidian";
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
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

function splitPath(path: string): { folder: string; name: string } {
  const clean = (path || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const i = clean.lastIndexOf("/");
  if (i < 0) return { folder: "", name: clean };
  return { folder: clean.slice(0, i), name: clean.slice(i + 1) };
}

interface IFolderOption {
  path: string;
  label: string;
  depth: number;
}

function collectVaultFolders(app: App): IFolderOption[] {
  const paths = new Set<string>();
  const addPath = (p: string) => {
    const clean = (p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!clean || clean === ".") return;
    const parts = clean.split("/");
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join("/"));
  };
  try {
    const all = typeof app.vault.getAllLoadedFiles === "function" ? app.vault.getAllLoadedFiles() : [];
    for (const f of all) {
      if (f instanceof TFolder && f.path && f.path !== "/") addPath(f.path);
    }
    const root = typeof app.vault.getRoot === "function" ? app.vault.getRoot() : null;
    if (root && Array.isArray((root as unknown as { children?: unknown[] }).children)) {
      const walk = (folder: unknown) => {
        const children = (folder as { children?: unknown[] }).children || [];
        for (const child of children) {
          if (child instanceof TFolder && child.path && child.path !== "/") {
            addPath(child.path);
            walk(child);
          }
        }
      };
      walk(root);
    }
  } catch {
    /* folders are optional; manual path still works */
  }
  const sorted = Array.from(paths).sort((a, b) => a.localeCompare(b));
  return [
    { path: "", label: "", depth: 0 },
    ...sorted.map((path) => {
      const parts = path.split("/");
      return { path, label: parts[parts.length - 1] || path, depth: parts.length - 1 };
    }),
  ];
}

/**
 * Choose a meta note location. Primary flow: pick a vault folder (tree,
 * search, or manual path), enter the Markdown file name, preview the full
 * path and apply. Choosing an existing Markdown note is a separate optional
 * section; no file is created here and existing notes are never overwritten.
 */
export class CounterBackupPathModal extends Modal {
  private folder: string;
  private name: string;
  private folders: IFolderOption[] = [];
  private folderTreeEl: HTMLElement | null = null;
  private folderQuery = "";
  private manualFolderInput: HTMLInputElement | null = null;
  private nameInput: HTMLInputElement | null = null;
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
    this.folders = collectVaultFolders(this.app);

    contentEl.createDiv({
      cls: "cwt-dc-mirror-section-title",
      text: t("dc.mirror.createSection"),
    });

    const folderBlock = contentEl.createDiv({ cls: "cwt-dc-folder-picker" });
    const search = folderBlock.createEl("input", {
      cls: "cwt-dc-folder-search",
      attr: {
        type: "search",
        placeholder: t("dc.mirror.folderSearch"),
        "aria-label": t("dc.mirror.folderSearch"),
      },
    });
    search.addEventListener("input", () => {
      this.folderQuery = search.value;
      this.renderFolderTree();
    });
    this.folderTreeEl = folderBlock.createDiv({
      cls: "cwt-dc-folder-tree",
      attr: { role: "listbox", "aria-label": t("dc.mirror.folderTree") },
    });
    this.renderFolderTree();

    const folderSetting = new Setting(contentEl)
      .setName(t("dc.mirror.folderManual"))
      .setDesc(t("dc.mirror.folderManualDesc"));
    folderSetting.addText((text) => {
      this.manualFolderInput = text.inputEl;
      text.setPlaceholder("Meta");
      text.setValue(this.folder);
      text.onChange((v) => {
        this.folder = v.trim();
        this.syncFolderSelection();
        this.updatePreview();
      });
    });

    const nameSetting = new Setting(contentEl).setName(t("dc.mirror.name"));
    nameSetting.addText((text) => {
      this.nameInput = text.inputEl;
      text.setPlaceholder("NF-Calendar Counters.md");
      text.setValue(this.name);
      text.onChange((v) => {
        this.name = v.trim();
        this.updatePreview();
      });
    });

    const existing = contentEl.createEl("details", { cls: "cwt-dc-existing-notes" });
    existing.createEl("summary", { text: t("dc.mirror.existingToggle") });
    const existingSearch = existing.createEl("input", {
      cls: "cwt-dc-folder-search",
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

  private renderFolderTree(): void {
    const tree = this.folderTreeEl;
    if (!tree) return;
    tree.empty();
    const q = this.folderQuery.trim().toLowerCase();
    const options = this.folders.filter((f) => {
      if (!q) return true;
      if (!f.path) return t("dc.mirror.vaultRoot").toLowerCase().includes(q);
      return f.path.toLowerCase().includes(q);
    });
    if (!options.length) {
      tree.createDiv({ cls: "cwt-dc-folder-empty", text: t("dc.mirror.folderEmpty") });
      return;
    }
    for (const option of options) {
      const label = option.path ? option.label : t("dc.mirror.vaultRoot");
      const row = tree.createEl("button", {
        cls: "cwt-dc-folder-item",
        text: label,
        attr: {
          type: "button",
          role: "option",
          "data-path": option.path,
          title: option.path || "/",
          "aria-selected": String(this.folder === option.path),
        },
      });
      row.style.setProperty("--cwt-dc-folder-depth", String(option.depth));
      row.toggleClass("is-selected", this.folder === option.path);
      row.addEventListener("click", () => {
        this.folder = option.path;
        if (this.manualFolderInput) this.manualFolderInput.value = option.path;
        this.syncFolderSelection();
        this.updatePreview();
      });
    }
  }

  private syncFolderSelection(): void {
    const tree = this.folderTreeEl;
    if (!tree) return;
    tree.querySelectorAll<HTMLElement>(".cwt-dc-folder-item").forEach((row) => {
      const selected = (row.getAttribute("data-path") || "") === this.folder;
      row.toggleClass("is-selected", selected);
      row.setAttribute("aria-selected", String(selected));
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
      list.createDiv({ cls: "cwt-dc-folder-empty", text: t("dc.mirror.existingEmpty") });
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
        this.syncFolderSelection();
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
