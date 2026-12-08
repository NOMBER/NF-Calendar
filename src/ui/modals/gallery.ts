import { Modal, Platform, setIcon } from "obsidian";
import type { App, TFile } from "obsidian";

import { t } from "src/core/i18n";
import { galleryStep } from "src/core/photos";
import { launch } from "src/ui/launch";

export interface IGalleryOptions {
  files: TFile[];
  start: number;
  title: string;
  /** Path of the image set in `calendar-cover`, or null (automatic choice). */
  coverSet: string | null;
  /** Off when the calendar-cover setting is off: the cover buttons are hidden. */
  canSetCover: boolean;
  thumb: (file: TFile) => Promise<string>;
  setCover: (file: TFile) => Promise<void>;
  restoreAuto: () => Promise<void>;
  openNote: () => void;
}

/**
 * All photos of a day: big image, ‹ ›, "2 / 5", thumbnails, and the
 * "set as day cover" / "restore automatic choice" buttons. Only those two
 * buttons write (the note's calendar-cover); images are never changed.
 */
export class GalleryModal extends Modal {
  private index: number;
  private coverSet: string | null;
  private imgEl: HTMLImageElement;
  private counterEl: HTMLElement;
  private thumbsEl: HTMLElement;
  private setBtn: HTMLButtonElement;
  private restoreBtn: HTMLButtonElement;
  private busy = false;

  constructor(
    app: App,
    private readonly opts: IGalleryOptions,
  ) {
    super(app);
    this.index = galleryStep(opts.start, 0, opts.files.length);
    this.coverSet = opts.coverSet;
  }

  onOpen(): void {
    this.modalEl.addClass("cwt-image-modal", "cwt-gallery-modal");
    this.titleEl.setText(this.opts.title);
    const { contentEl } = this;
    contentEl.empty();

    const stage = contentEl.createDiv("cwt-gallery-stage");
    const nav = (icon: string, label: string, delta: number) => {
      const b = stage.createEl("button", {
        cls: `clickable-icon cwt-gallery-nav ${delta < 0 ? "is-prev" : "is-next"}`,
        attr: { type: "button", "aria-label": label },
      });
      setIcon(b, icon);
      b.addEventListener("click", () => this.go(delta));
      return b;
    };
    const prev = nav("chevron-left", t("gallery.prev"), -1);
    this.imgEl = stage.createEl("img", { cls: "cwt-image-modal-img", attr: { decoding: "async" } });
    const next = nav("chevron-right", t("gallery.next"), 1);
    if (this.opts.files.length < 2) {
      prev.hide();
      next.hide();
    }
    // Swipe on touch screens.
    let startX: number | null = null;
    stage.addEventListener("touchstart", (e) => {
      startX = e.touches[0]?.clientX ?? null;
    }, { passive: true });
    stage.addEventListener("touchend", (e) => {
      const endX = e.changedTouches[0]?.clientX;
      if (startX !== null && endX !== undefined && Math.abs(endX - startX) > 40) {
        this.go(endX < startX ? 1 : -1);
      }
      startX = null;
    });

    const bar = contentEl.createDiv("cwt-gallery-bar");
    this.counterEl = bar.createSpan({ cls: "cwt-gallery-counter", attr: { "aria-live": "polite" } });
    const actions = bar.createDiv("cwt-gallery-actions");
    this.restoreBtn = actions.createEl("button", { text: t("gallery.restoreAuto"), attr: { type: "button" } });
    this.restoreBtn.addEventListener("click", () => this.run(async () => {
      await this.opts.restoreAuto();
      this.coverSet = null;
    }));
    this.setBtn = actions.createEl("button", { cls: "mod-cta", text: t("gallery.setCover"), attr: { type: "button" } });
    this.setBtn.addEventListener("click", () => {
      const file = this.opts.files[this.index];
      this.run(async () => {
        await this.opts.setCover(file);
        this.coverSet = file.path;
      });
    });
    if (!this.opts.canSetCover) {
      this.setBtn.hide();
      this.restoreBtn.hide();
    }
    const open = actions.createEl("button", { text: t("full.openNote"), attr: { type: "button" } });
    open.addEventListener("click", () => {
      this.close();
      this.opts.openNote();
    });

    this.thumbsEl = contentEl.createDiv({ cls: "cwt-gallery-thumbs", attr: { role: "listbox", "aria-label": t("gallery.thumbs") } });
    this.opts.files.forEach((file, i) => {
      const b = this.thumbsEl.createEl("button", {
        cls: "cwt-gallery-thumb",
        attr: { type: "button", role: "option", "aria-label": `${i + 1} / ${this.opts.files.length}: ${file.name}` },
      });
      const img = b.createEl("img", { attr: { alt: "", decoding: "async", draggable: "false" } });
      launch(async () => {
        const url = await this.opts.thumb(file);
        if (img.isConnected) img.src = url;
      });
      b.addEventListener("click", () => this.show(i));
    });

    this.scope.register([], "ArrowLeft", () => {
      this.go(-1);
      return false;
    });
    this.scope.register([], "ArrowRight", () => {
      this.go(1);
      return false;
    });
    this.show(this.index);
    if (!Platform.isMobile) (this.opts.files.length > 1 ? next : open).focus();
  }

  private go(delta: number): void {
    this.show(galleryStep(this.index, delta, this.opts.files.length));
  }

  private show(i: number): void {
    const files = this.opts.files;
    if (!files.length) return;
    this.index = galleryStep(i, 0, files.length);
    const file = files[this.index];
    this.imgEl.src = this.app.vault.getResourcePath(file);
    this.imgEl.alt = file.name;
    this.counterEl.setText(`${this.index + 1} / ${files.length}`);
    Array.from(this.thumbsEl.children).forEach((el, k) => {
      el.toggleClass("is-active", k === this.index);
      el.setAttr("aria-selected", String(k === this.index));
      el.toggleClass("is-cover", files[k].path === this.coverSet);
    });
    this.thumbsEl.children[this.index]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.updateButtons();
  }

  private updateButtons(): void {
    const isCover = this.opts.files[this.index]?.path === this.coverSet;
    this.setBtn.disabled = this.busy || isCover;
    this.setBtn.setText(isCover ? t("gallery.isCover") : t("gallery.setCover"));
    if (!this.opts.canSetCover) return;
    this.restoreBtn.toggle(this.coverSet !== null);
    this.restoreBtn.disabled = this.busy;
  }

  private run(op: () => Promise<void>): void {
    if (this.busy) return;
    this.busy = true;
    this.updateButtons();
    launch(async () => {
      try {
        await op();
      } finally {
        this.busy = false;
        if (this.counterEl?.isConnected) this.show(this.index);
      }
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
