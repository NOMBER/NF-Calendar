import { AbstractInputSuggest, TFolder } from "obsidian";
import type { App } from "obsidian";

import { t } from "src/core/i18n";

export const FOLDER_SUGGEST_LIMIT = 15;

/** Normalize a vault folder path (forward slashes, no surrounding slashes). */
export function normalizeFolderPath(path: string): string {
  return (path || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

export function normalizeFolderQuery(query: string): string {
  return normalizeFolderPath((query || "").trim()).normalize("NFC").toLocaleLowerCase();
}

/**
 * Collect existing vault folder paths as plain strings (no DOM rendering).
 * Only folders that actually exist are returned; the vault root is represented
 * separately by an empty path (selectable by the modal/root suggestion).
 */
export function collectVaultFolderPaths(app: App): string[] {
  const paths = new Set<string>();
  const addPath = (raw: string): void => {
    const clean = normalizeFolderPath(raw);
    if (!clean || clean === ".") return;
    const parts = clean.split("/");
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join("/"));
  };
  try {
    const all = typeof app.vault.getAllLoadedFiles === "function" ? app.vault.getAllLoadedFiles() : [];
    for (const file of all) {
      if (file instanceof TFolder && file.path && file.path !== "/") addPath(file.path);
    }
    const root = typeof app.vault.getRoot === "function" ? app.vault.getRoot() : null;
    if (root && Array.isArray((root as unknown as { children?: unknown[] }).children)) {
      const walk = (folder: unknown): void => {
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
    /* suggestions are optional; manual folder path still works */
  }
  return Array.from(paths).sort((a, b) => a.localeCompare(b));
}

/**
 * Filter paths for the compact folder suggest. Empty query returns no
 * results (so opening the dialog never dumps the whole vault tree).
 * Case-insensitive for Cyrillic/emoji/Latin; duplicate basenames stay
 * distinguishable by their full path. Capped at `limit` results.
 */
export function filterFolderPaths(
  paths: readonly string[],
  query: string,
  limit = FOLDER_SUGGEST_LIMIT,
): string[] {
  const q = normalizeFolderQuery(query);
  if (!q) return [];
  const max = Math.max(0, Math.floor(limit));
  if (max === 0) return [];
  const scored: Array<{ path: string; score: number }> = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    const path = normalizeFolderPath(raw);
    if (!path || seen.has(path)) continue;
    const lower = path.normalize("NFC").toLocaleLowerCase();
    const base = lower.split("/").pop() || lower;
    let score = -1;
    if (lower === q) score = 0;
    else if (base === q) score = 1;
    else if (base.startsWith(q)) score = 2;
    else if (lower.startsWith(q)) score = 3;
    else if (base.includes(q)) score = 4;
    else if (lower.includes(q)) score = 5;
    if (score < 0) continue;
    seen.add(path);
    scored.push({ path, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.path.length - b.path.length ||
      a.path.localeCompare(b.path),
  );
  return scored.slice(0, max).map((entry) => entry.path);
}

/**
 * Lazy vault folder autocomplete over Obsidian's AbstractInputSuggest
 * (same mechanism as FileSuggest). Suggestions appear only after typing.
 */
export class FolderSuggest extends AbstractInputSuggest<string> {
  private inputEl: HTMLInputElement;
  private folders: string[] | null = null;
  /** Empty suggestions until the user actually types (opening the modal must not show a list). */
  private userTyping = false;

  constructor(app: App, inputEl: HTMLInputElement) {
    super(app, inputEl);
    this.inputEl = inputEl;
    this.limit = FOLDER_SUGGEST_LIMIT;
    // Capture phase runs before Obsidian's own input listener starts suggestions.
    inputEl.addEventListener(
      "input",
      () => {
        this.userTyping = true;
      },
      true,
    );
  }

  getSuggestions(query: string): string[] {
    if (!this.userTyping) return [];
    if (!this.folders) this.folders = collectVaultFolderPaths(this.app);
    const q = normalizeFolderQuery(query);
    if (!q) return [];
    const results = filterFolderPaths(this.folders, query, FOLDER_SUGGEST_LIMIT);
    const rootLabel = normalizeFolderQuery(t("dc.mirror.vaultRoot"));
    if (rootLabel && (rootLabel === q || rootLabel.startsWith(q) || rootLabel.includes(q))) {
      const trimmed = results.slice(0, Math.max(0, FOLDER_SUGGEST_LIMIT - 1));
      return ["", ...trimmed];
    }
    return results;
  }

  renderSuggestion(path: string, el: HTMLElement): void {
    const display = normalizeFolderPath(path) || t("dc.mirror.vaultRoot");
    el.setText(display);
    el.addClass("cwt-dc-folder-suggestion");
    el.setAttr("title", display);
  }

  selectSuggestion(path: string): void {
    this.inputEl.value = normalizeFolderPath(path);
    // Let the modal's input listener update folder state and preview.
    this.inputEl.dispatchEvent(new Event("input"));
    this.close();
  }
}
