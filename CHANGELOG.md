# Changelog

## 1.3.6 - Final layout & folder search fix

- **Cards layout fixed**: Cards now lay emoji, title and value horizontally on one centered line for all label formats (`🎄 −3d`, `🎄 Новый год −3d`, `Новый год −3d`) instead of stacking the value under the emoji/title. Width is content-sized without the old 84 px minimum, padding/height are uniform, the value stays on the line (never moves below the emoji), and whole cards wrap to the next row when the width is insufficient. Long titles are ellipsized cleanly with a full-title tooltip while the counter value remains intact. Thin theme borders, no heavy shadows, user colours, Alignment and all time/label formats are preserved; Minimal, Chips and Auto placement mechanics were not changed.
- **Folder picker replaced by compact Folder Suggest**: removed the pre-rendered vault folder tree completely (no folder list on open, no DOM render of all folders). Typing a folder name or path fragment searches the loaded vault folders lazily (case-insensitive, Cyrillic/emoji/path fragments supported), shows only matching full paths (duplicate basenames stay distinguishable by path), ranks exact/basename matches and caps results at 15. Uses Obsidian's `AbstractInputSuggest` (same mechanism as `FileSuggest`), supporting keyboard (arrows/Enter/Esc) and mouse selection, with automatic fill of the folder path and full-path preview. Manual path/new folder input, explicit vault-root button, separate existing-note section, full-width folder field and wrapping full-path preview are kept; path validation, ownership, conflict, restore and Undo logic are unchanged, and nothing is created before applying.
- **Final reliability verification (isolated real Obsidian 1.15.1)**: full Obsidian close and relaunch preserved events, settings and all five slots; repeated yearly/monthly/weekly/every-N-days events were checked across their dates using a controlled test date (no system date change), including month-end clamping; auto-archive cleared the slot and unarchiving an expired one-time countdown converted it to a count-up; countdown `afterReach: countup` stayed active; restore from the meta note via the real restore/confirm modal restored the saved catalog and five slots, and Undo restored the exact previous valid state. Test vault included 3,000+ nested folders (Cyrillic/emoji/duplicate names) for the folder search.
- **Tests & packaging**: all 421 existing tests preserved; added 7 regression tests (36 suites / 428 tests) for horizontal card label/tooltip behavior, card CSS/no stacking, folder search filtering/ranking/limits/duplicate paths/Cyrillic-emoji, lazy 3,000-folder collection, root selection and selection filling. `npx tsc --noEmit`, `npm run build` (svelte-check, ESLint, Rollup), and `npm run dist` pass; preview artifacts are in `dist/nf-calendar.zip`, `dist/preview/nf-calendar/` and `dist/preview/visual-1.3.6/` (screenshots + real-runtime report). Settings schema v15 and backup snapshot v1 remain unchanged. Native mobile/touch, live IME and real OS key-repeat timing were not re-run in this preview.

## 1.3.5 - Final UX & data integrity polish

- **Visual polish**: card widgets keep thin theme borders and backgrounds without heavy shadows in normal and hover states; card padding/sizing and numeric values are aligned consistently. Compact emoji, labels and values share a baseline, and Minimal rows align exactly to the calendar inner content edges (with a zero-padding mobile exception) while preserving the Alignment setting and approved Auto placement behavior in light and dark themes.
- **Manager slot assignment**: a separate **Place in calendar** action with icon opens a numbered slot menu showing occupants (emoji + title), free slots, the current slot and **Remove from calendar**. Above/Below expose up to 5 slots; Auto shows up to 3 visible slots and marks preserved slots 4–5 as hidden. Assigning to an occupied slot requires an explicit confirmation offering swap (when the event is already placed) or replace; all changes go through `assignSlot` and shared save logic, never delete catalog events, keep the pin action labeled **Pin in list** separately, and refresh the manager, sidebar widget, Full Calendar and meta note immediately.
- **Manager value signs**: card main values now show explicit direction signs (`−3 d`, `+992 d`) while preserving today/zero states, repeats, archived events, future countups, expanded time formats and per-event overrides.
- **Delete icon**: the manager delete action uses `trash-2` with red applied to the icon only; the persistent red warning button/background was removed without touching global `.mod-warning` styling. Confirmation, tooltip and localized accessible label remain.
- **Offline emoji catalog**: expanded the local standard Unicode catalog with missing common characters, professions, animals, objects and symbols, including 🥷 (`Ninja` / `Ниндзя`), with English/Russian names and keywords, categories, whole-sequence grapheme handling, no network requests.
- **Escape handling in the editor**: the first Escape closes only the Emoji Picker and returns focus to its button while keeping unsaved editor data; holding Escape (key repeat) does not close the editor; the next distinct Escape closes the editor normally. The existing focus-trap and IME behavior remain intact.
- **Meta note location picker**: redesigned around a searchable vault folder tree, vault root, manual folder path, Markdown file name, full-width wrapping path preview and a separate optional existing-note section. Validation/ownership/conflict/restore safeguards are unchanged and no file is created before the existing apply/confirmation logic.
- **Short wikilinks & link durability**: linked notes in the readable meta-note block use `[[Note]]` when the basename is unique and `[[Path/Name|Name]]` on collisions via Obsidian's resolver; the manager displays the compact basename with the full path tooltip; the JSON snapshot keeps the exact full `notePath`. `applyCounterPathRename()`/`onCounterFileRenamed()` handle note and folder renames/moves, and Obsidian's own automatic wikilink rewrite is recognized as a benign update (no false conflict) while real external text/link/snapshot edits remain conflicts.
- **Tests & verification**: all existing tests preserved; added regressions for five-slot assignment/persistence, hidden Auto slots and Above/Below restoration, swap/replace without catalog deletion, signed manager values and edge states, real Obsidian 1.15.1 Escape/focus/key-repeat behavior, 🥷 RU/EN search, light/dark card/minimal alignment and shadows, short/ambiguous links, note/folder rename, benign Obsidian link rewrite vs external edit conflicts, repeats/archive/restore, and five-slot snapshot restore + Undo. TypeScript, svelte-check, ESLint, Jest (35 suites / 421 tests) and Rollup build pass; real Obsidian visual materials captured for light/dark manager/calendar, slot menu, conflict modal, emoji picker and folder picker. Settings schema v15 and backup snapshot v1 remain unchanged; not tested on mobile/native touch or a live IME in real Obsidian.

## 1.3.4 - Minimal header Day Counters

- **Plain inline header counters**: compact values are now only plain theme-aware text (~11–12 px) between the month title and navigation, with an 8 px gap after the title and 6 px between counters; countdown stays soft blue with a minus, countup soft green with a plus, user event colours and the no-emoji title fallback remain. No frames, backgrounds, disclosure, hourglass or permanent extra controls remain.
- **Fixed visible backing from 1.3.3**: Obsidian's core `button:not(.clickable-icon)` rule (0,1,1 specificity) was overriding `.cwt-dc-compact-item` (0,1,0), so the themed button background (`--interactive-normal`) and `--input-shadow` box-shadow still rendered behind each compact value. A scoped high-specificity reset (`appearance: none`, transparent background, no border/box-shadow, zero padding) and hover/focus reset now win in real Obsidian 1.15.1 (verified computed styles: transparent background, `box-shadow: none`, 12 px text).
- **Compact popup menu instead of expanded block**: removed the persistent expanded rich controls, duplicate `contentEl` and disclosure button. Clicking/tapping or right-clicking a counter opens one Obsidian menu with replace slot event, open linked note, go to date, move left/right (when 2+ counters) and open manager; drag-and-drop reordering still works. The menu is anchored to the counter and leaves the calendar grid geometry unchanged; keyboard activation uses the native button and mobile tap/long-press the same menu.
- **Actual free-space placement**: Auto mode measures the real rendered nav/header free width and the real rendered compact strip width (with the 8 px title gap and 4 px slack) instead of heuristic thresholds; a single short counter stays inline whenever the actual sidebar permits it and only then moves to one compact row above the grid. Explicit Above/Below placement is unchanged. Full calendar uses the same compact strip.
- **Display settings now really apply**: Label format works in every mode (`Emoji only` → `🎄 −3d`, `Emoji + title` → `🎄 Новый год −3d`, `Title only` → `Новый год −3d`, with title fallback without emoji); Widget style supports `Minimal` (plain text), `Chips` and `Cards`; Time format switches the actual value between signed days (`−3d`/`+9d`) and the expanded calendar/date format, with per-event display overrides. All changes update the widget DOM immediately without restart. Auto always uses the minimal header look and hides the style setting; Above/Below expose all three styles and alignment.
- **Settings cleaned up for the new model**: removed the obsolete Collapsed in sidebar / Collapsed in full calendar switches from the UI (data fields kept for compatibility/backups). Order is Show in sidebar calendar → Show in full calendar → Widget placement → Alignment → Visible slots → slot event selectors → Widget style → Label format → Time format. Alignment is shown right after placement, disabled in Auto with a clear explanation, and works in Above/Below.
- **Up to five slots with placement-aware visibility**: saved slots/backups/restore/migration now support five slots. Auto shows 1–3 visible slots, Above/Below 1–5; switching 5→Auto hides the 4th/5th slots without deleting their assignments, and switching back restores them in order. Full calendar follows the same visible-slot cap; legacy 3-slot data/snapshots load compatibly (padded to 5). Narrow widths wrap/shrink items and long expanded values without horizontal overflow.
- **Compact emoji field**: the editor emoji input is now a compact 46 px field (approx. 36–48 px range) with the picker button on its left and the group right-aligned, including mobile layout; compound grapheme sequences (e.g. family ZWJ emoji) fit without clipping and manual input/paste/composition still work.
- **Fixed Emoji Picker search focus loss**: the popup was appended to `document.body` outside Obsidian's modal container, so Obsidian's modal focus trap immediately returned focus from the search input to the editor's select on open and on every click. The popup now mounts inside the modal container (falling back to the modal or body), keeps the same search input across result re-renders, guards IME composition input until `compositionend`, and clears its focus timer on close. Verified in real Obsidian 1.15.1: focus stays in the search field while typing character-by-character in Russian/English, clearing, pasting, seeing "no results" and selecting a result.
- **Tests**: preserved existing coverage and added regression tests for focus retention inside a simulated modal focus trap (RU/EN typing, clear, paste, no results, composition, selection), label/style/time rendering and immediate updates, placement-aware alignment/style, five slots and hidden-slot preservation, legacy snapshot compatibility, settings order/visibility, CSS wrapping/no-overflow and compact emoji field size. 34 suites / 410 tests pass; TypeScript, svelte-check, ESLint and Rollup build pass. Settings schema v15, backup snapshot v1, calendar math and all unrelated plugin features are unchanged.

## 1.3.3 — Persistent compact Day Counters

- **Persistent values instead of an icon/count button**: the compact area always shows actual signed values of the selected 1–3 events (mixed countdown/countup), for example `🎄 −3d`, `🐇 +128d`, `💻 +365d`. Collapsing hides only the expanded rich controls; the compact values remain visible.
- **Natural header look**: removed the frame/background and permanent hourglass from the compact button; each compact item shows the user's emoji (or a compact title fallback) plus the signed days. Subtle hover feedback, uniform small gaps between counters, 8 px gap from the month title, no layout jumps.
- **Direction clarity**: countdown uses a minus sign and a soft theme-adaptive blue accent; countup uses a plus sign and soft green accent; user event colours still apply. Units are localized (`d` / `д`); day zero is shown as plain `0d` / `0 д` (never signed zero).
- **Expanded controls preserved**: the existing rich expanded content (picker arrow, reorder arrows, drag-and-drop, alignment/style/label/time settings, note opening) is unchanged and toggled by a subtle chevron disclosure button that keeps its size and does not move the compact values. From one counter no reorder arrows appear; touch controls remain available.
- **Adaptive placement**: compact values stay between the month title and navigation when they fit and move as a block to a compact row above the calendar grid when space is short (or below/above when explicitly selected in Placement). Full calendar keeps persistent compact values and hides only expanded content when collapsed. Settings schema v15 and backup snapshot format remain unchanged and backward compatible.
- **Tests**: all 388 existing tests preserved; added regression tests for mixed directions, 1–3 compact values, zero-day, RU/EN units, long titles/large values, disclosure collapse/expand, header re-creation (month change), compact width estimation, full calendar compact/collapsed state and custom colours.

## 1.3.2 — Critical fix & UI polish

- **Fixed P0: Day Counters editor failed to open** with “Could not open the window. Try again from the command palette.” The date field wrapper received `className: "cwt-dc-field-group cwt-dc-date-field"` as one argument to Obsidian's `addClass()`, which forwards tokens to `DOMTokenList.add()` and throws `InvalidCharacterError` on a class token containing a space; the error bubbled from `DayCounterModal.onOpen()` through the existing `plugin.show()` timeout handler. `createDateField` now splits class names into separate tokens before calling `addClass()`, and all other new `addClass()` calls were audited (single tokens or separate variadic arguments). Regression tests use strict DOMTokenList semantics.
- **Stable widget toggle**: the compact icon+count button stays in its fixed place next to the month title with 3 px margin and identical size in collapsed/expanded states. Expanded slot content is a separate element placed by the existing placement setting (auto header preferred, above or below the grid; row above the grid when space is short) while collapsed content is detached; the month title, Today and navigation buttons no longer shift. Full calendar keeps the compact toggle + content zone stable.
- **Arrows/actions**: the main picker arrow is always visible and bordered; reorder arrows only render when more than one counter is visible, appear on hover/focus (always on touch) as an absolute overlay and never change slot width or trigger placement recalculation.
- **Tooltips**: removed duplicate native `title` attributes from new UI buttons that already use `aria-label` (Obsidian tooltip + accessibility), keeping one localized visual tooltip per control.
- No changes to the approved 1.3.1 settings navigation or to calendar, Photo Memories, important days, backup formats/settings compatibility. Local-only, no new dependencies, id `nf-calendar`, min Obsidian 1.8.7, settings schema v15 and backup snapshot v1 remain compatible.

## 1.3.1 — UI polish & Day Counters fixes

- **Settings navigation**: the table of contents is no longer sticky and takes less vertical space; links are grouped into three compact localized columns (📅 Calendar, 📝 Notes, ⚙️ Management) with an automatic 2/1-column layout on narrow screens. Section headings share one left edge and each has a small arrow-up button that scrolls the plugin settings container back to the contents (not the main app).
- **Meta note backup actions**: Choose location / Open meta note / Update now / Restore / Undo restore moved to a wrapping `.cwt-button-row` so long button labels no longer overflow their Setting.
- **Emoji picker**: the shared countdown/countup editor has a local offline emoji picker button next to the field with thematic categories, RU/EN name/keyword search, choose/replace/remove and manual input/paste/system-panel support. Compound ZWJ/skin-tone/variation-selector/keycap/flag sequences are kept whole (no code-unit truncation). A distinct placeholder no longer looks like a selected Christmas tree.
- **Emoji saving fix**: the editor reads the live emoji input value at save time (including composition input) and keeps it across direction switches/edits; emoji now reliably appear on manager cards, in the slot picker, in matching widget label modes and in the meta note snapshot.
- **Editor grid**: date and emoji fields share the same right-aligned width; the calendar icon is on the left of the date field and the emoji picker button on the left of the emoji input; the colour palette and linked-note field wrap/adapt in narrow modals and on mobile.
- **Widget placement fix**: the fallback row is found before the calendar grid even inside nested obsidian-calendar-ui containers and is never appended below the calendar as a fallback. New setting **Placement in sidebar calendar**: Auto (header preferred), Above calendar or Below calendar (saved in settings and in meta-note snapshots; old 1.3.0 snapshots load as Auto). Width estimation now uses the actual label mode (emoji-only does not reserve the full title), collapsed state, occupied slots and measured navigation controls; order buttons stay compact until hover/focus while remaining visible on touch; row alignment no longer forces centering.
- **Performance**: changing only Day Counters settings updates the widget without ticking calendar cells or re-rendering the upcoming list; ResizeObserver layout is width-gated/debounced and repeated mounts stay idempotent.
- Local-only, no new dependencies, plugin id `nf-calendar` and minimum Obsidian 1.8.7 unchanged; settings schema v15 and backup snapshots stay backward compatible with 1.3.0.

## 1.3.0 — Day Counters / Счётчики дней

- **Day Counters catalog**: a standalone module with two kinds of events — **Countdown** (“to the event”) and **Count up** (“since the event”). Events are created and edited by the user and do not depend on the holidays folder, Important days or other plugins. Settings version 15; existing settings migrate unchanged.
- **Compact widget** for the sidebar calendar and the full calendar: 1–3 mixed slots, right of the month title when there is room, otherwise its own compact row above the days grid (never inside `.nav .title`). Chips or small cards, alignment left/center/right, emoji / emoji + title / title labels, optional colours, collapse per view, drag-and-drop reorder plus accessible up/down buttons, and a separate slot picker with search. The widget is off by default and takes no space when empty.
- **Full manager tab** (`nf-calendar-day-counters`, command “Open day counters”, ⋯ menu item “Day counters”, settings button): All / Countdown / Count up tabs, active/archive filters, search, manual/date/days sorting, cards on wide screens and compact list on narrow screens, pinned events, archive/restore, delete confirmation, open linked note / go to date, count up details (total days, full weeks + remainder, calendar years/months/days).
- **Shared editor**: direction switch preserves common fields; strict ISO dates, optional emoji/colour, linked Markdown note picker, per-event display format, monthly/yearly/weekly/every-N-days repeats and after-date behaviour for countdowns. Month-end clamping keeps the original day (31 Jan → 28/29 Feb → 31 Mar; 29 Feb stays 29 Feb in leap years). Calendar-day math uses civil dates, so DST never adds or drops a day.
- **Local date lifecycle**: one shared plugin timer/focus/visibility check updates the counters at local midnight without re-rendering the calendar grid; one-time countdowns can move to a reversible archive automatically from the next day (or continue as a count up). Manual unarchive of an expired one-time countdown turns it into a count up from its original date.
- **Meta note backup/restore**: optional dedicated Markdown note with readable sections (Countdown / Count up / Archive, daily-note wikilinks using the vault's daily folder/format, linked notes) plus a versioned fenced JSON snapshot with explicit markers. `data.json` remains the source of truth; writes only happen on significant changes, after ownership/hash checks, serialized/coalesced, and never overwrite external edits or user text outside the markers without explicit confirmation. Restore preview shows counts and ID conflicts; safe merge, prefer-backup merge or full replace (with a pre-restore copy and Undo). Rename/delete of linked notes or the meta note is handled safely; a deleted meta note is not recreated automatically.
- **Localization and privacy**: all new strings in English and Russian; local-only, no network, no new dependencies, no changes to daily/weekly/monthly note creation, templates, holidays, Important days, statistics, organize/undo, full calendar, photo memories or the Obsidian id/minimum version (1.8.7).

## 1.2.0 — Full calendar & Photo Memories

- **Open full calendar**: a big month view in its own tab (command, ⋯ menu, optional button in the sidebar calendar). Opening it again focuses the existing tab.
- **Show images**: a day's first or last image (or the `calendar-cover` property) as the card background. Works with `|` size/caption embeds and relative paths; vault images only.
- Navigation, month/year pickers, go-to-date field, today/selected highlight, important days and holidays, day menu, image preview.
- Fast with large photos: only visible days load, at most 3 at a time, as small in-memory thumbnails; updates only the days that change.
- **Day gallery**: days with 2+ photos get a badge with the count; it opens all photos of the day (‹ ›, arrow keys, swipe, counter, thumbnails) without opening the note. **Set as day cover** writes `calendar-cover` (only that property); **Restore automatic choice** removes it.
- **Dim days of adjacent months**: 0–90 % (default 65 %); numbers and buttons stay readable.
- New settings section "Full calendar" (settings version 14; old settings migrate unchanged).

## 1.1.0

- Look-ahead for upcoming days can be set as low as 2 days (was 7).
- Settings → Organize shows an always-visible **Organize daily notes by year** button next to the year+month and flat buttons.
- ⋯ menu button position **After the year** (RU: «После года»), after the month/year title.
- Settings dropdown option callbacks no longer return a thenable (community review warning).

## 1.0.1

Code quality fixes for the Obsidian community review.

Minimum Obsidian version is now 1.8.7 (this release uses `getLanguage()`). Version 1.0.0 remains available for 1.4.10 and later.

## 1.0.0 — first public release

First public release of **NF-Calendar**, a fork of [Calendar](https://github.com/liamcain/obsidian-calendar-plugin) by Liam Cain (MIT).

- Calendar view with built-in daily, weekly and monthly notes (own settings; can replace Calendar + Daily Notes + Periodic Notes)
- Per-weekday and rule-based templates, holidays from a folder, important days and an upcoming list
- Go to date, random daily note (several period ranges and a dice quick-open with saved settings), month statistics (table and charts)
- Organize daily notes into flat, year, or year+month folders (preview, undo, optional empty-folder cleanup)
- English and Russian interface, a customizable ⋯ menu, and a command for every action

### Pre-release development history

The entries below are from private development builds (internal 2.x numbering) and are kept for context.

## 2.12.0

- **Multi-range random daily note.** Settings → Random note and Go to date → Open random note support several period rows (all / year / month / last N days / custom range) with “+ Add range” and remove. The pick is uniform over the **union** of the ranges (duplicates removed). Skip empty unchanged. Legacy single-range prefs migrate (`settingsVersion` 12).
- **Dice quick-open.** Small 🎲 button next to “Open random note” in Go to date opens immediately with the **saved** ranges / skip-empty (no expand); closes the modal or shows a Notice. Equivalent ⋯ menu item “Open random note (saved settings)” (default **hidden**; enable in Settings → Menu). The existing command already used saved prefs — verified. Edits in the random block are persisted as you change them.
- **Organize settings layout.** The Organize button row no longer sits in a tall overflowing Setting control; buttons wrap in a plain `cwt-button-row` flex row. Same pattern for the random “Add range” row.

## 2.11.0

- **Daily note folders setting.** Dropdown “Daily note folders” (flat / by year / by year and month) is next to Organize. After Organize, “Also store new notes this way” is **on by default** so new notes (including at year boundaries, e.g. `2027-01-01` → `2027/01/`) match the layout you just applied. Old `yearFolders` still migrates to `folderLayout`.
- **Reverse organize.** Organize to flat, year, or year+month (settings buttons + commands, EN/RU). Preview, no overwrite, skip on conflict, undo. Optional removal of now-empty `YYYY` / `YYYY/MM` folders under the daily notes folder (shown in the preview).
- **Open statistics (Go to date).** No more Modal→Modal timing. “Open statistics” replaces the Go-to-date content **in the same modal** with the statistics panel; **← Back / Назад** restores Go to date (state kept). Standalone Stats modal/command for ⋯ and palette unchanged. Root cause of the unresponsive button: the closed random-note collapse (`grid-template-rows: 0fr`) still hit-tested over the mode row — fixed with `overflow: hidden` + `pointer-events: none` when closed. DOM tests cover click → stats and Back.

## 2.10.1

### Fixed
- **Upcoming filter menus stacked.** Each click on the filter button next to "Upcoming important days" opened a new Obsidian Menu without closing the previous one (`stopPropagation` blocked the usual outside-click dismiss). All plugin Menus now go through a shared exclusive helper: hide the previous Menu before opening, clear the ref on `onHide`, and toggle (second click while open closes) for the filter and ⋯ buttons. Same guard on day / holiday / week / upcoming-dismiss menus.
- **Go to date → Open statistics.** Choosing "Open statistics" then a month closed the navigator and opened Stats in the same click; Obsidian dismissed the new Modal immediately (`setTimeout(0)` was enough for Menu→Modal in 2.10.0, not for Modal→Modal). Month→stats now waits `MODAL_HANDOFF_MS` after close. Failures still show a Notice. Regression tests cover exclusive menus and the navigator mode/month wiring (mock DOM).

## 2.10.0

### Added
- **Create missing notes — week back / whole week.** New ⋯ menu items and commands: from start of week → anchor, and the full week. Confirmation modal unchanged. New items are hidden in the ⋯ menu by default (enable in Settings → Menu).
- **Organize by year and month.** Daily notes can live in `folder/YYYY/MM/note.md` (month = `01`…`12`). Setting **Daily note folders**: flat / by year / by year and month. Commands and settings buttons for both organize modes; undo still works. Path lookup finds notes in all three layouts (and mixed vaults).
- **Commands for every ⋯ / modal action.** All calendar actions are registered with `addCommand` (no default hotkeys) so you can assign hotkeys in Obsidian → Settings → Hotkeys. Includes: statistics, random note, go to date, create missing (week / week-back / week-full / month / displayed month), toggle holiday/important marks, settings, organize by year, organize by year-month, undo organize, important list, etc.

### Fixed
- **Open Statistics** from the ⋯ menu (and other Menu entry points) could fail silently because a Modal opened synchronously inside `Menu.onClick`. Opening is deferred one tick; failures show a Notice.
- **Upcoming header** no longer shifts vertically when expanding: the filter is absolutely positioned and compact (~20px), so the title and chevron stay put.

## 2.9.2

### Fixed
- **Upcoming filter clicks did nothing.** In 2.9.1 the native `<select>` lived inside a clickable `<summary>`; `preventDefault` on pointer events stopped the list from collapsing *and* blocked the browser dropdown. Replaced with a small button that opens an Obsidian menu (All / Holidays / Important days, check on the active one) and a visible chevron so it looks clickable. Filter clicks still do not toggle collapse.
- **Title “Upcoming important days” shifted** when expanding/collapsing: the disclosure triangle was a zero-size rotated border, so its footprint changed. Now a fixed 12px chevron box keeps the gap and title position stable; the filter stays right-aligned.

## 2.9.1 — 2026-11-05

**Исправлено**

- В заголовке «Ближайшие важные дни» снова слева стрелка сворачивания (после добавления фильтра она пропала из‑за `display: flex` у `summary`).
- Фильтр Все / Праздники / Важные дни виден только при раскрытом списке; клик по фильтру не сворачивает блок.

**Новое**

- Настройка «Скрыть кнопку фильтра» (по умолчанию выкл.): фильтр рядом с заголовком не показывается, список показывает все записи.

## 2.9.0 — 2026-11-05

**Новое**

- Несколько важных событий в один день: общий цвет/обводка дня, каждое событие — отдельная строка в списке «Ближайшие важные дни». В диалоге пометки — список событий, «Добавить ещё событие»; в меню дня — тот же пункт. Старые данные с одним названием на день мигрируют в `events[]`.
- В списке под календарём: ПКМ (или долгое нажатие) по строке → «Завершить / убрать». Для пользовательских пометок удаляется это событие (если оно было последним — снимается обводка дня); для праздников из папки строка скрывается на этот день через `dismissedUpcoming`.
- Рядом с заголовком списка — компактный фильтр: Все / Праздники / Важные дни (сохраняется в настройках, по умолчанию Все).

**Настройки**

- Версия 10: `importantDays[date].events[]` (`id`, `title`), поля `dismissedUpcoming`, `upcomingFilter` (`all`).

## 2.8.1 — 2026-11-05

**Исправлено**

- Иконки календаря у полей дат стояли с большим зазором и не на одной линии: скрытое системное поле выбора даты занимало место (стили Obsidian для `input[type="date"]` перебивали наши). Теперь поле и иконка — единая группа (зазор 4 px, по центру, одинаковый размер иконок), подпись «По» идёт после первой пары, на узкой ширине пара переносится целиком. Тот же стиль в настройках случайной заметки и в правилах шаблонов.

## 2.8.0 — 2026-11-05

**Новое**

- Заметка дня при запуске открывается новой вкладкой СЛЕВА от открытых, сразу после закреплённых (если их нет — первой). Настройка «Позиция вкладки при запуске»: слева (по умолчанию) / справа (как раньше). Уже открытая заметка просто активируется; на мобильных — текущая вкладка. Используется публичный `createLeafInParent`; при любой ошибке — прежнее поведение.
- «Перейти к дате»: блок случайной заметки выдвижной. «Open random note» раскрывает/сворачивает блок (анимация), внутри период, поля, «Пропускать пустые» и кнопка «Открыть». Отступ 8–12 px от поля года, поля не выходят за рамку.
- Настройка «Формат полей даты»: ДД.ММ.ГГГГ (по умолчанию), ГГГГ.ММ.ДД, ММ.ДД.ГГГГ с разделителем `.`, `-` или `/`. Применяется ко всем полям ввода даты: переход к дате, диапазон случайной заметки (окно и настройки), даты в правилах шаблонов. Порядок, подсказка, разбор и проверка; ISO-ввод принимается всегда; рядом кнопка календаря. Хранение по-прежнему ISO.
- «Создать недостающие заметки до конца недели / месяца» считаются от открытой ежедневной заметки (годовые папки учитываются) до конца ЕЁ недели/месяца, прошлые периоды тоже; иначе от сегодня. Окно подтверждения показывает диапазон «с … по …» и число заметок. Переключатель «Создавать относительно открытой заметки» (по умолчанию вкл.; выкл. — как раньше).

**Настройки**

- Версия 9: `startupTabPosition` (`left`), `dateFieldFormat` (`DD.MM.YYYY`), `missingFromOpenNote` (`true`).

## 2.7.0 — 2026-11-05

**Новое**

- Случайная заметка: кнопка перенесена в ряд «Открыть в календаре» / «Открыть статистику» (справа). Сразу под ней — заметный блок с подписями: период (все / год / месяц / последние N дней / диапазон дат с–по) и «Пропускать пустые». Раньше блок был в самом низу окна под строкой дат, без подписей и рамки — его просто не замечали.
- Раздел настроек «Случайная заметка»: период и «Пропускать пустые» по умолчанию. Их использует команда палитры и как начальные значения окно перехода.
- Положение кнопки ⋯: пятый вариант «Скрыть кнопку». Все функции остаются в палитре и настройках, правый клик по названию месяца открывает меню; в настройках показывается подсказка, где найти настройки плагина.
- Вверху настроек — компактная закреплённая панель ссылок на разделы (плавная прокрутка, перенос строк на узких экранах). Важные дни вынесены в отдельный раздел.

**Исправлено**

- Вкладка настроек больше не «прыгает» наверх при любом изменении: после перерисовки восстанавливаются прокрутка и фокус (переключатели, ↑/↓ меню ⋯, правила и т. д.).

**Настройки**

- Версия 8: поле `random` (`kind`, `days`, `from`, `to`, `skipEmpty`), `menuPosition` может быть `hidden`. Старые данные получают значения по умолчанию (все заметки, без пропуска).

## 2.6.0 — 2026-11-05

**Новое**

- Настройка меню ⋯: раздел «Меню ⋯» в самом низу настроек. Все пункты меню с переключателем «показывать», порядок кнопками ↑/↓, «Сбросить по умолчанию».
  - Если показывать нечего (всё скрыто или скрытые пункты сейчас неуместны), меню показывает «Открыть настройки плагина» — ⋯ никогда не бывает пустой.
  - Разделители между группами пунктов ставятся автоматически по соседству групп.
  - Скрытые пункты-команды остаются в палитре команд.
- Случайная ежедневная заметка: кнопка «Открыть случайную заметку» в окне быстрого перехода по дате. Период: все (по умолчанию), выбранный год, месяц этого года, последние N дней; флажок «Пропускать пустые».
  - Только существующие заметки из общего индекса (плоская папка, папки по годам, смешанная структура, дубли дня — один раз).
  - Только что открытая не повторяется, если есть другие. Нет заметок — уведомление.
  - Содержимое читается только при «Пропускать пустые» и лениво, только у вытянутых кандидатов.
  - Команда «Открыть случайную ежедневную заметку» (из всех заметок).

**Настройки**

- Версия настроек 7: поле `menuItems` (упорядоченный список `{ id, visible }`). Неизвестные id и дубли отбрасываются, пункты новых версий добавляются видимыми рядом со своим местом по умолчанию. Старые данные получают полное меню по умолчанию.

## 2.5.1 — 2026-11-05

**Изменено**

- Из меню ⋯ убраны «Разложить ежедневные заметки по годам» и «Отменить последнюю организацию». Они остались в настройках (раздел ежедневных заметок) и в палитре команд.

**Новое**

- В меню ⋯ два переключателя с галочкой: «Показывать праздники в календаре» (🎉) и «Выделять важные дни в календаре» (обводка и подсветка дней подготовки). Применяются сразу, сохраняются в настройках.
- Те же переключатели в настройках: в разделе праздников и в разделе важных дней.
- Влияют только на отображение в сетке. Правила, шаблоны, статистика и список «Ближайшие» работают как раньше; список по-прежнему включается своей настройкой.
- Новые поля `showHolidayMarks` и `showImportantMarks`, по умолчанию `true`. Версия настроек не менялась (6).

## 2.5.0 — 2026-11-05

**Новое**

- Настройка «Открывать ежедневную заметку при запуске» (раздел ежедневных заметок, по умолчанию выключена).
  - При запуске Obsidian, после загрузки хранилища, открывается сегодняшняя заметка. Если её нет, она создаётся по обычной логике: правила, день недели или шаблон по умолчанию, папки по годам, проверка всех путей на диске, без перезаписи.
  - Если заметка уже открыта во вкладке, плагин переключается на неё, вторая вкладка не открывается.
  - Срабатывает только при запуске приложения. Включение или перезагрузка плагина в работающем Obsidian ничего не открывает.
- С этой опцией встроенный Daily notes можно отключить полностью. Если он остаётся включённым, выключите его «Open daily note on startup», иначе будут дубли.
- Версия настроек 6: поле `openDailyOnStartup`, по умолчанию `false`.

## 2.4.1 — 2026-11-05

**Исправлено**

- Заметки по годам: после перезапуска рядом с `Daily/2026/2026-11-05.md` появлялась пустая `Daily/2026-11-05.md`, и календарь показывал её вместо настоящей.
  - Пустую заметку создавал не NF-Calendar: у плагина нет автосоздания при запуске. Её создаёт стандартный Daily notes («Open daily note on startup») или Periodic Notes: они не знают о папках по годам.
  - Подмена в календаре была нашей ошибкой: в индексе из двух файлов за один день побеждал тот, что хранилище вернуло последним. Теперь всегда выбирается ожидаемый путь (с годом, если папки по годам включены).
  - Создание заметки ждёт, пока Obsidian загрузит хранилище, и прямо перед созданием проверяет на диске все возможные пути: ожидаемый, плоский и любую папку года. Если файл есть на диске, но ещё не попал в индекс, заметка не создаётся. Существующие файлы никогда не перезаписываются.
  - При появлении такой копии показывается уведомление: оба пути и вероятный плагин-виновник. Копия не удаляется.
- Окно «Новая заметка»: заголовок в стандартном месте без лишнего отступа сверху. «Создать его?» (EN: «Would you like to create it?») идёт отдельной строкой, длинный путь переносится.

## 2.4.0 — 2026-11-05

**Новое имя: NF-Calendar**

- Плагин переименован в «NF-Calendar», id теперь `nf-calendar`, автор NomberProjects. Архив: `dist/nf-calendar.zip`, внутри папка `nf-calendar/`.
- **Важно:** Obsidian считает это новым плагином. Отключите и удалите старую папку `.obsidian/plugins/calendar-weekday-templates/`. Настройки старой версии не переносятся.

**Раскладка ежедневных заметок по годам**

- Команда «Разложить ежедневные заметки по годам» (меню ⋯, настройки). Сначала окно предпросмотра, затем перенос пачками через `fileManager.renameFile`. При конфликте заметка пропускается, ничего не перезаписывается. Берутся только `.md` прямо в папке, `.obsidian` не трогается.
- «Отменить последнюю раскладку»: журнал переносов хранится в `data.json`.
- Настройка «Хранить новые ежедневные заметки в подпапках по годам» (только ежедневные).
- Единый поиск пути заметки: ожидаемый путь, затем другая раскладка, затем индекс по дате. Плоская, годовая и смешанная структуры работают одинаково.

**Точки под днями**

- По умолчанию теперь «Есть заметка». При миграции настроек 4 → 5 сохранённое значение «выполненные задачи» один раз меняется на «есть заметка». Его можно вернуть в настройках.

**Настройки**

- Горизонт «Ближайших»: рядом с ползунком есть поле для числа (7–365), значения синхронизированы.
- Версия настроек 5.

**Исправлено**

- Ширина календаря больше не меняется, когда появляется полоса прокрутки: `scrollbar-gutter: stable` (с запасным вариантом) и тонкая полоса. У блока «Ближайшие» больше нет своей прокрутки, прокручивается вся панель.

## 2.3.1 — 2026-11-05

**Исправлено**

- Календарь сжимался при большом окне «Ближайшие важные дни» (например 20 дней вместо 7). Причина: вид — flex-колонка внутри панели Obsidian фиксированной высоты, у дочерних блоков был `flex-shrink: 1` по умолчанию, и растущий список ужимал сетку месяца. Теперь блоки не сжимаются (`flex-shrink: 0`), вид прокручивается целиком, а у списка «Ближайшие» есть свой предел высоты (`min(40vh, 22em)`) с прокруткой и закреплённым заголовком.

## 2.3.0 — 2026-11-05

**Важные дни**

- Свой цвет: рядом с готовыми цветами в окне «Отметить как важный…» есть палитра (`input type=color`). Значение проверяется строго как `#rrggbb`; цвет виден в кольце дня, подсветке подготовки и в «Ближайших». Правила CSS для своих цветов собираются только из проверенных значений и вставляются через `textContent`.

**Точки под днями**

- Убрана настройка «Слов на точку».
- Новая настройка «Что означают точки под днями» (Общие): выполненные задачи (по умолчанию: точка на задачу, до 5, закрашенная = выполнена), количество слов (фиксированные пороги 1 / 250 / 500 / 1000 / 2000), есть заметка, без точек.

**Прочее**

- Настройки: версия 4 (поле `wordsPerDot` удаляется при миграции, добавлено `dotsMode`).

## 2.2.0 — 2026-11-04

**Особые правила**

- Основной тип «Ежегодно» — день + месяц (без года), выбор двумя списками. Разовая дата с годом осталась как дополнительный тип, старые правила работают.
- Новые условия: диапазон дней месяца (в т.ч. через конец месяца), последние N дней месяца, первый/последний день месяца, начало/конец квартала, несколько дней недели в одном правиле (кнопки Пн–Пт / Сб–Вс), N-я неделя месяца, каждые N дней от даты, праздник из папки, важный день.
- Компактный выбор типа: список с группами (Даты / Месяц / Дни недели и циклы / Отметки).

**Календарь**

- Кнопка ⋯ теперь рядом с «‹ Today ›»; настройка положения (справа, слева, перед названием месяца, отдельной строкой).
- Быстрый переход: клик по названию месяца открывает окно с годом, сеткой месяцев и полем даты; режим «календарь / статистика».
- Папка праздников: даты в начале имени (DD.MM, DD-MM, DD/MM, MM-DD, YYYY-MM-DD, свой шаблон; разделитель после даты необязателен), настройка «сначала день / месяц», 🎉 в календаре, подсказка, меню с заметками; праздники в «Ближайших», правилах и статистике. Возраст показывается только для года ≥ 1900. Индекс кэшируется.

**Статистика**

- Переключатель «Таблица / Графики»: слова по дням, задачи выполнено/открыто, нарастающий итог (столбцы или линия), кольцо ✓ / без ✓ / без заметки. Выбор сохраняется.

**Исправлено**

- Цвета в палитре важного дня были серыми (стиль Obsidian `button:not(.clickable-icon)` перебивал фон). Выбранный цвет выделен кольцом; у цветов темы есть запасные значения.

**Прочее**

- Настройки: версия 3 (автоматическая миграция).
- Донат: https://donatre.github.io/; ссылка «Другие плагины» на https://nomberobsidian.github.io/.

## 2.1.1 — 2026-11-03

Код плагина не менялся.

- README на английском для GitHub (`README.md`); русский README перенесён в `README.ru.md`, ссылки между ними вверху.
- В README добавлены разделы Security и Known issues / dependency advisories (по свежему `npm audit`), Contributing, License.
- Кнопка доната в конце обоих README (markdown-бейдж); HTML-вариант со стилями — `docs/donate-button.html`.
- `manifest.json`: поле `fundingUrl` (https://donatr.ee/nomber).

## 2.1.0 — 2026-10-30

**Новое**

- «Применить шаблон»: кнопка **«Пропустить»** (вместо «Отмена», выбрана по умолчанию) — заметка не меняется.
- Массовое создание: существующие заметки всегда пропускаются, окно показывает их число; заметки создаются по одной, повторный запуск во время работы игнорируется.
- Статистика: **✓** у дня, где все задачи выполнены; в итогах — число таких дней и текущая серия ✓.
- Команды «Открыть предыдущую / следующую ежедневную заметку» (только существующие заметки), также в меню ⋯.
- Подстановка `{{carryover}}` — невыполненные задачи из предыдущей ежедневной заметки.

**Безопасность**

- Проверка путей: `..`, `C:`, `~`, управляющие символы, `.obsidian` блокируются при создании заметок и чтении шаблонов; предупреждение в настройках.
- Создание заметки больше не может перезаписать файл, появившийся во время чтения шаблона; параллельные создания одного пути объединяются.
- Валидация `data.json`: начало недели, локаль, слов на точку, условия правил, важные дни, лимиты длины и количества.
- Подстановки: значения вставляются буквально (`$&` и т. п. не интерпретируются); убрана регулярка с квадратичным временем в слиянии шаблона.
- Подсказка предпросмотра снимает свои слушатели; модальные окна закрываются при выгрузке плагина.
- rollup обновлён до 2.80.0 (GHSA-gcx4-mw62-g8wm).

**Код**

- Структура `core` (без Obsidian) / `io` / `ui`, модальные окна в `ui/modals`, меню в `ui/menus.ts`, `docs/ARCHITECTURE.md`.
- Удалён мёртвый код (`mockApp`, `__mocks__`, `fileMenu`, неиспользуемые константы, реэкспорты и строки), единый формат (prettier, ширина 100).
- Тесты: 100 (пути, валидация настроек, ReDoS, `{{carryover}}`, ✓/серия, соседние даты).

## 2.0.0 — 2026-10-30

**Ломающее изменение:** новый формат настроек (`settingsVersion: 2`) с автоматической миграцией из 1.x.

- Свои настройки ежедневных, недельных и месячных заметок (папка, формат, шаблон по умолчанию). Зависимость от Daily Notes / Periodic Notes и `obsidian-daily-notes-interface` удалена.
- Разовая миграция из 1.x (с переносом настроек Daily Notes / Periodic Notes) и кнопка «Импортировать из Daily Notes / Periodic Notes».
- Особые правила шаблонов: дата, ежегодная дата, диапазон, n-й/последний день недели месяца, чётная/нечётная ISO-неделя. Правила можно сортировать и отключать. Приоритет: правило → день недели → шаблон по умолчанию, с откатом при отсутствии файла.
- Правила применяются и к недельным/месячным заметкам (по первому дню периода).
- Команды: открыть вчерашнюю / сегодняшнюю / завтрашнюю заметку, недельную / месячную, создать недостающие заметки до конца недели / месяца (с окном подтверждения и итогом), применить шаблон к текущей заметке, важные дни, статистика, показать текущую заметку в календаре.
- Меню ⋯ в шапке календаря и контекстное меню заголовка месяца со всеми командами.
- Важные дни: название, цвет, дни подготовки; метки в календаре и блок «Ближайшие важные дни».
- Предпросмотр шаблона при наведении на пустой день.
- Окно статистики месяца (слова, задачи, важные дни, итоги).
- «Применить шаблон к существующей заметке»: дописать в конец / вставить в начало / заменить.
- Интерфейс на английском и русском (Auto / English / Русский).
- Стили переписаны на переменных темы; учтены мобильные устройства.

## 1.0.0 — 2026-10-30

- Форк Calendar 1.5.10: отдельный шаблон ежедневной заметки для каждого дня недели, команды «сегодня/завтра», обновлён тулчейн.
