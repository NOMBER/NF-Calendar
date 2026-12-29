/** @jest-environment jsdom */
jest.mock(
  "obsidian",
  () => {
    class TFolder {
      path: string;
      children: unknown[] = [];
      constructor(path: string) {
        this.path = path;
      }
    }
    class AbstractInputSuggest<T> {
      app: unknown;
      inputEl: HTMLInputElement | HTMLDivElement;
      limit = 100;
      close = jest.fn();
      constructor(app: unknown, inputEl: HTMLInputElement | HTMLDivElement) {
        this.app = app;
        this.inputEl = inputEl;
      }
      protected _unused(_value: T): void {}
    }
    return { TFolder, AbstractInputSuggest };
  },
  { virtual: true },
);

import { TFolder } from "obsidian";
import type { App } from "obsidian";
import {
  FOLDER_SUGGEST_LIMIT,
  FolderSuggest,
  collectVaultFolderPaths,
  filterFolderPaths,
  normalizeFolderPath,
} from "../folderSuggest";

const MockTFolder = TFolder as unknown as new (path: string) => TFolder;

describe("folder suggest search", () => {
  const paths = [
    "Projects/Trip",
    "Projects/Archive/2025",
    "Archive/2025",
    "Проекты/Отпуск 🏖",
    "Дубли/Отчёт",
    "Другое/Отчёт",
    "Mixed/Проекты/Поездка",
  ];

  it("returns nothing for an empty query and never lists all folders", () => {
    expect(filterFolderPaths(paths, "")).toEqual([]);
    expect(filterFolderPaths(paths, "   ")).toEqual([]);
    const many = Array.from({ length: 3000 }, (_, i) => `Root/Folder ${i}`);
    expect(filterFolderPaths(many, "")).toEqual([]);
  });

  it("searches case-insensitively with Cyrillic, emoji and path fragments", () => {
    expect(filterFolderPaths(paths, "projects")).toEqual([
      "Projects/Trip",
      "Projects/Archive/2025",
    ]);
    expect(filterFolderPaths(paths, "ПРОЕКТ")).toEqual([
      "Проекты/Отпуск 🏖",
      "Mixed/Проекты/Поездка",
    ]);
    expect(filterFolderPaths(paths, "🏖")).toEqual(["Проекты/Отпуск 🏖"]);
    expect(filterFolderPaths(paths, "проекты/поезд")).toEqual(["Mixed/Проекты/Поездка"]);
    expect(filterFolderPaths(paths, "mixed\\проекты")).toEqual(["Mixed/Проекты/Поездка"]);
  });

  it("keeps duplicate basenames distinguishable by full path", () => {
    const hits = filterFolderPaths(paths, "2025");
    expect(hits).toEqual(["Archive/2025", "Projects/Archive/2025"]);
    const reports = filterFolderPaths(paths, "отчёт");
    expect(reports).toEqual(["Дубли/Отчёт", "Другое/Отчёт"]);
    expect(new Set(reports).size).toBe(2);
  });

  it("ranks exact/basename prefixes and caps results (default 15)", () => {
    const many = Array.from({ length: 40 }, (_, i) => `Q/Area ${i}`);
    many.push("Q/Area");
    const hits = filterFolderPaths(many, "area");
    expect(hits).toHaveLength(FOLDER_SUGGEST_LIMIT);
    expect(hits[0]).toBe("Q/Area");
    expect(filterFolderPaths(many, "area", 3)).toHaveLength(3);
    expect(normalizeFolderPath("/A\\B/")).toBe("A/B");
  });

  it("collects vault folder paths lazily from thousands of folders without DOM", () => {
    const folders = Array.from({ length: 3000 }, (_, i) =>
      new MockTFolder(`Root/Section ${i % 30}/Folder ${i}`),
    );
    const app = {
      vault: {
        getAllLoadedFiles: () => folders,
        getRoot: () => null,
      },
    } as unknown as App;
    const collected = collectVaultFolderPaths(app);
    expect(collected).toHaveLength(3000 + 30 + 1);
    expect(collected).toContain("Root");
    expect(collected).toContain("Root/Section 7");
    expect(collected).toContain("Root/Section 7/Folder 7");
  });

  it("class FolderSuggest uses lazy AbstractInputSuggest and fills the input on select", () => {
    const folders = Array.from({ length: 30 }, (_, i) =>
      new MockTFolder(`Deep/Папка ${i}`),
    );
    const app = {
      vault: {
        getAllLoadedFiles: () => folders,
        getRoot: () => null,
      },
    } as unknown as App;
    const input = document.createElement("input");
    const onInput = jest.fn();
    input.addEventListener("input", onInput);
    const suggest = new FolderSuggest(app, input);
    expect(suggest.limit).toBe(15);
    // Opening/focusing the field with a prefilled value must not show a list.
    expect(suggest.getSuggestions("")).toEqual([]);
    expect(suggest.getSuggestions("Deep")).toEqual([]);
    input.value = "папка";
    input.dispatchEvent(new Event("input"));
    expect(suggest.getSuggestions("")).toEqual([]);
    expect(suggest.getSuggestions("папка")).toHaveLength(15);
    expect(suggest.getSuggestions("ПАПКА 29")).toEqual(["Deep/Папка 29"]);
    // Root is selectable by its label as well as the explicit root button.
    const rootHits = suggest.getSuggestions("vault root");
    expect(rootHits[0]).toBe("");
    expect(rootHits.length).toBeLessThanOrEqual(15);

    const el = {
      text: "",
      classes: [] as string[],
      attrs: {} as Record<string, string>,
      setText(v: string) {
        this.text = v;
        return this;
      },
      addClass(v: string) {
        this.classes.push(v);
        return this;
      },
      setAttr(k: string, v: string) {
        this.attrs[k] = v;
        return this;
      },
    };
    suggest.renderSuggestion("", el as unknown as HTMLElement);
    expect(el.text).toBe("Vault root");
    expect(el.attrs.title).toBe("Vault root");
    suggest.renderSuggestion("Deep/Папка 3", el as unknown as HTMLElement);
    expect(el.text).toBe("Deep/Папка 3");
    expect(el.attrs.title).toBe("Deep/Папка 3");
    expect(el.classes).toContain("cwt-dc-folder-suggestion");

    const callsBeforeSelect = onInput.mock.calls.length;
    suggest.selectSuggestion("Deep\\Папка 3");
    expect(input.value).toBe("Deep/Папка 3");
    expect(onInput).toHaveBeenCalledTimes(callsBeforeSelect + 1);
    const closeCalls = (
      suggest as unknown as { close: { mock: { calls: unknown[] } } }
    ).close.mock.calls;
    expect(closeCalls).toHaveLength(1);
  });
});
