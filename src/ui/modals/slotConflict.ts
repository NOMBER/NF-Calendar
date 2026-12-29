import { Modal } from "obsidian";
import type { App } from "obsidian";

import { t } from "src/core/i18n";
import { launch } from "src/ui/launch";

export interface ISlotConflictOptions {
  /** 1-based slot number for user-facing text. */
  slotNumber: number;
  incomingLabel: string;
  occupantLabel: string;
  /** True when the incoming event already occupies another slot. */
  canSwap: boolean;
  onReplace: () => Promise<void> | void;
  onSwap?: () => Promise<void> | void;
}

/**
 * Explicit confirmation for assigning an event to an occupied calendar slot:
 * offers swapping positions when possible and clearly states that replacing
 * only clears the other event's slot assignment (the catalog is untouched).
 */
export class SlotConflictModal extends Modal {
  constructor(
    app: App,
    private options: ISlotConflictOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("cwt-dc-slot-conflict");
    this.titleEl.setText(
      t("dc.slotMenu.conflictTitle", { n: this.options.slotNumber }),
    );
    contentEl.createEl("p", {
      cls: "cwt-confirm-line",
      text: t(
        this.options.canSwap
          ? "dc.slotMenu.conflictTextSwap"
          : "dc.slotMenu.conflictTextReplace",
        {
          n: this.options.slotNumber,
          incoming: this.options.incomingLabel,
          occupant: this.options.occupantLabel,
        },
      ),
    });
    contentEl.createDiv("modal-button-container", (buttons) => {
      buttons
        .createEl("button", { text: t("important.cancel"), attr: { type: "button" } })
        .addEventListener("click", () => this.close());
      if (this.options.canSwap && this.options.onSwap) {
        const onSwap = this.options.onSwap;
        buttons
          .createEl("button", {
            cls: "mod-cta",
            text: t("dc.slotMenu.swap"),
            attr: { type: "button" },
          })
          .addEventListener("click", () => {
            this.close();
            launch(() => onSwap());
          });
      }
      const onReplace = this.options.onReplace;
      buttons
        .createEl("button", {
          cls: "mod-warning",
          text: t("dc.slotMenu.replace"),
          attr: { type: "button" },
        })
        .addEventListener("click", () => {
          this.close();
          launch(() => onReplace());
        });
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
