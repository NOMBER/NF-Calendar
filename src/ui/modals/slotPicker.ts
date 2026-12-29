import { Modal, setIcon } from "obsidian";
import type { App } from "obsidian";
import { get } from "svelte/store";

import { t, getLanguage } from "src/core/i18n";
import {
  assignSlot,
  formatCounterCompact,
  isAutoArchived,
  resolveCounter,
  sortCounters,
} from "src/core/dayCounters";
import type { CounterEvent } from "src/core/dayCounters";
import { counterToday } from "src/ui/counterState";
import { launch } from "src/ui/launch";
import type CalendarPlugin from "src/main";

/** Per-slot event picker with search, direction badges, clear and manager link. */
export class SlotPickerModal extends Modal {
  private query = "";
  private listEl!: HTMLElement;

  constructor(
    app: App,
    private plugin: CalendarPlugin,
    private slotIndex: number,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("cwt-dc-picker-modal");
    this.titleEl.setText(t("dc.widget.pickTitle"));

    const search = contentEl.createEl("input", {
      cls: "cwt-dc-search",
      attr: {
        type: "search",
        placeholder: t("dc.widget.search"),
        "aria-label": t("dc.widget.search"),
      },
    });
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderList();
    });
    window.setTimeout(() => search.focus(), 0);

    this.listEl = contentEl.createDiv("cwt-dc-pick-list");
    this.renderList();

    contentEl.createDiv("modal-button-container cwt-dc-picker-footer", (buttons) => {
      const clear = buttons.createEl("button", {
        text: t("dc.widget.clearSlot"),
        attr: { type: "button" },
      });
      const dc = this.plugin.options.dayCounters;
      if (!dc.slots[this.slotIndex]) clear.disabled = true;
      clear.addEventListener("click", () => {
        launch(async () => {
          await this.plugin.writeOptions((old) => ({
            dayCounters: assignSlot(old.dayCounters, this.slotIndex, null),
          }));
          this.close();
        });
      });
      buttons
        .createEl("button", { text: t("dc.widget.manager"), attr: { type: "button" } })
        .addEventListener("click", () => {
          this.close();
          launch(() => this.plugin.openDayCounters());
        });
      buttons
        .createEl("button", { text: t("important.cancel"), attr: { type: "button" } })
        .addEventListener("click", () => this.close());
    });
  }

  private renderList(): void {
    this.listEl.empty();
    const today = get(counterToday);
    const dc = this.plugin.options.dayCounters;
    const lang = getLanguage();
    const q = this.query.trim().toLowerCase();
    const events = sortCounters(dc.events, "manual", today, true).filter(
      (ev) =>
        !ev.archived &&
        !isAutoArchived(ev, today) &&
        (!q || ev.title.toLowerCase().includes(q)),
    );
    if (!events.length) {
      this.listEl.createDiv({ cls: "cwt-dc-empty", text: t("dc.widget.empty") });
      return;
    }
    for (const ev of events) {
      this.addItem(ev, today, lang);
    }
  }

  private addItem(ev: CounterEvent, today: string, lang: "en" | "ru"): void {
    const resolved = resolveCounter(ev, today);
    const btn = this.listEl.createEl("button", {
      cls: "cwt-dc-pick-item",
      attr: {
        type: "button",
        "data-kind": resolved.direction,
      },
    });
    const dir = btn.createSpan({
      cls: "cwt-dc-pick-dir",
      attr: { "aria-hidden": "true" },
    });
    setIcon(dir, resolved.direction === "countdown" ? "hourglass" : "history");
    const main = btn.createSpan("cwt-dc-pick-main");
    main.createSpan({
      cls: "cwt-dc-pick-title",
      text: `${ev.emoji ? `${ev.emoji} ` : ""}${ev.title}`,
    });
    main.createSpan({
      cls: "cwt-dc-pick-meta",
      text: `${ev.date} · ${t(
        resolved.direction === "countdown"
          ? "dc.widget.directionCountdown"
          : "dc.widget.directionCountup",
      )}`,
    });
    btn.createSpan({ cls: "cwt-dc-pick-value", text: formatCounterCompact(resolved, lang) });
    if (ev.pinned) {
      const pin = btn.createSpan({ cls: "cwt-dc-pick-pin", attr: { "aria-hidden": "true" } });
      setIcon(pin, "pin");
    }
    btn.addEventListener("click", () => {
      launch(async () => {
        await this.plugin.writeOptions((old) => ({
          dayCounters: assignSlot(old.dayCounters, this.slotIndex, ev.id),
        }));
        this.close();
      });
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
