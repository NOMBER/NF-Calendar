import { Modal } from "obsidian";
import type { App, TFile } from "obsidian";

import { t } from "src/core/i18n";

/** A day's cover, big, without opening the note. The full-size file is loaded only here. */
export class ImagePreviewModal extends Modal {
  constructor(
    app: App,
    private readonly opts: { file: TFile; title: string; openNote: (() => void) | null },
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("cwt-image-modal");
    this.titleEl.setText(this.opts.title);
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("img", {
      cls: "cwt-image-modal-img",
      attr: {
        src: this.app.vault.getResourcePath(this.opts.file),
        alt: this.opts.file.name,
        decoding: "async",
      },
    });
    const footer = contentEl.createDiv("cwt-image-modal-footer");
    footer.createSpan({ cls: "cwt-image-modal-name", text: this.opts.file.path });
    const open = this.opts.openNote;
    if (open) {
      const btn = footer.createEl("button", { cls: "mod-cta", text: t("full.openNote") });
      btn.addEventListener("click", () => {
        this.close();
        open();
      });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
