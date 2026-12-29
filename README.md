# NF-Calendar

**English** · [Русский](README.ru.md) · [More plugins by Nomber](https://nomberobsidian.github.io/)

A calendar view for [Obsidian](https://obsidian.md) with built-in daily, weekly and monthly notes and
rule-based templates: per weekday, per date, per date range, "last Friday of the month", even/odd weeks and more.

This is a fork of [Calendar](https://github.com/liamcain/obsidian-calendar-plugin) by **Liam Cain**, released under
the MIT license (see [LICENSE](LICENSE)). All credit for the original calendar view goes to him; the original README is
kept in [README.original.md](README.original.md).

- Plugin id: `nf-calendar`, version 1.3.6
- Requires Obsidian **1.8.7+**, works on desktop and mobile
- Interface in **English and Russian**
- Source and releases: [github.com/NOMBER/NF-Calendar](https://github.com/NOMBER/NF-Calendar)

## One plugin instead of three

This plugin replaces **Calendar + the core Daily Notes plugin + Periodic Notes** (weekly / monthly part).
It keeps its own settings for daily, weekly and monthly notes and finds and creates the notes itself.

It does not read or enable other plugins, except for the **Import from Daily Notes / Periodic Notes** button and a one-time import of older settings from those plugins.

## Calendar

Click a day to open or create its daily note (Ctrl/Cmd+click opens it in a new pane). Click a week number to open the weekly note.

- Dots under days can mean: the note exists (the default), done tasks, word count, or nothing
- Hover an empty day to preview which template would be used, and the first lines of that file
- Language: Auto / English / Русский (Auto follows Obsidian)

## Full calendar & Photo Memories

<p align="center">
  <img src="images/nf-calendar-1.2.0-promo.webp" width="800" alt="Promotional artwork for NF-Calendar 1.2.0: the full calendar with photo backgrounds, the day gallery and day cover choice, and adjustable dimming">
</p>

Added in [1.2.0](https://github.com/NOMBER/NF-Calendar/releases/tag/1.2.0).

**Open full calendar** opens a big month view in its own Obsidian tab. There are three ways to open it:

- the **Open full calendar** command in the command palette
- the **Open full calendar** item in the ⋯ menu
- an optional button next to the small sidebar calendar. Turn it on in **Settings → NF-Calendar → Full calendar → Button in the sidebar calendar**; it is off by default.

Maximize the full calendar or move it to a new window with Obsidian's usual tab controls.

**Full calendar**

- ‹ Today ›, month and year pickers, and a "go to date" field; click the title for the Go to date window
- Click a day to open or create its note (Ctrl/Cmd+click: new pane), right-click for the day menu
- Follows the week start and language settings; today, the selected day and important days / holidays are marked
- Days of adjacent months are faded. **Dim days of adjacent months** in the settings sets how much, 0–90 % (default 65 %); the current month is never dimmed, and numbers and buttons stay readable

<p align="center">
  <img src="images/nf-calendar-1.2.0-full-calendar.webp" width="800" alt="Actual NF-Calendar month view with photo backgrounds and multiple-photo badges">
</p>

**Photo Memories**

- **Show images**: each day shows a picture from its daily note as the card background, with the day number on top
- Automatically the first or last image of the note (setting)
- Supports `![[photo.webp]]`, `![[photo.webp|300]]`, `![[photo.webp|300x200]]`, `![[Attachments/photo.png|500]]`, `![[photo.jpg|caption]]`, `![](photo.jpg)` and relative paths; formats webp, png, jpg, jpeg, gif
- Photos load lazily (only visible days, a few at a time) as small thumbnails kept in memory only; nothing is saved to the vault

**Day gallery**

- A day whose note has 2 or more different photos gets a small badge with the count
- The badge (or ⤢ on a photo) opens the day's gallery without opening the note: a large image, ‹ › buttons, a counter like "2 / 5" and thumbnails
- Switch photos with the buttons, the Left/Right arrow keys or the thumbnails; swipe on mobile; Esc closes
- **Set as day cover** saves the shown photo in the note's `calendar-cover` property, for example `calendar-cover: "[[Attachments/photo.webp]]"`. Only this property changes
- **Restore automatic choice** removes `calendar-cover`, and the first or last image is used again. The day card updates right away
- You can also write `calendar-cover` by hand

**Privacy**

Photos stay in your local Obsidian vault. The plugin does not make network requests for them and does not upload them to any service. Only images stored in the vault are used; images from web links are skipped. Notes and image files are never changed by viewing; the note's `calendar-cover` changes only when you press one of the two cover buttons.

Works in light and dark themes and on mobile.

## Go to date

Click the month title (for example "Nov 2026") to switch year, pick a month, or type a specific day. Works on mobile too. Right-click the title still opens the main menu.

- A switch chooses whether a month click opens the calendar or that month's statistics
- The day field shows whether the note already exists, then opens or creates it
- Date fields can use DD.MM.YYYY, YYYY.MM.DD, or MM.DD.YYYY (with `.`, `-`, or `/`)

## Random daily note

Opens a random existing daily note. In the Go to date dialog, **Open random note** expands the period options; the dice button opens one immediately with your saved settings.

- Periods: all notes, a year, a month, the last N days, or a date range — you can add several, and the pick uses all of them
- Optional **Skip empty** (a note with only headings and empty list items counts as empty)
- The command palette item and an optional ⋯ menu item use the same saved settings

<p align="center">
  <img src="images/go-to-date.png" width="560" alt="Go to date dialog with Open in calendar, Open statistics, Open random note, and the dice quick-open button">
</p>

## Templates

For a daily note the plugin uses, in order: the first matching special rule, then the weekday template, then the default template. Weekly and monthly notes use rules (if enabled for that type) against the first day of the period, then that type's default template.

- Templates are chosen by the **note's date**, not by today
- One weekday template per day of the week; leave a day empty to use the default
- If a template file is missing, you get a notice and the next candidate is used

<p align="center">
  <img src="images/weekday-templates.jpg" width="650" alt="Weekday templates in settings: a separate template file for each day of the week">
</p>

### Placeholders

All placeholders use the **note's date** (the first day of the period for weekly and monthly notes):

| Placeholder | Result |
| --- | --- |
| `{{title}}`, `{{date}}` | the note's file name (with that note type's format) |
| `{{time}}` | current time, `HH:mm` |
| `{{date:FMT}}`, `{{time:FMT}}` | the note date with a moment.js format, e.g. `{{date:dddd, D MMMM}}` |
| `{{date+1d:FMT}}`, `{{date-2w}}` | date arithmetic; units `y q m w d h s` |
| `{{yesterday}}`, `{{tomorrow}}` | previous / next day in the note format |
| `{{monday:FMT}}` … `{{sunday:FMT}}` | that weekday of the note's week |
| `{{carryover}}` | open tasks from the previous daily note |

`{{carryover}}` (daily notes only) looks back up to 31 days and takes at most 200 tasks. The previous note is not changed. During batch creation it stays empty, so the same tasks are not copied into every future note. Templater's `<% … %>` is left unchanged.

## Special rules

Rules are checked top to bottom. Each has a condition, the note types it applies to (daily / weekly / monthly), and a template file. You can rename, enable, reorder, or delete them. Put more specific rules above broader ones.

- **Dates:** every year on a day and month (birthdays, holidays), a date range, or a one-off `YYYY-MM-DD`
- **Month:** a range of days (`1–7`, or `25–5` wrapping over the month end), the last N days, first or last day of the month or quarter
- **Weekdays and cycles:** several weekdays, the N-th weekday of the month (or the last), week N, even or odd ISO week, every N days from a chosen date
- **Marks:** a holiday from the holidays folder, or a day marked important

<p align="center">
  <img src="images/special-template-rules.jpg" width="700" alt="Special template rules in settings, with the condition list open">
</p>

<details>
<summary>Rule examples</summary>

| Rule | Condition | Applies to | Template |
| --- | --- | --- | --- |
| Mom's birthday | Every year on `05-14` | Daily | `Templates/Birthday.md` |
| Vacation | Date range `2026-07-01` → `2026-07-14` | Daily | `Templates/Vacation.md` |
| Monthly review | N-th weekday: last Friday | Daily | `Templates/Review.md` |
| Sprint planning | Even ISO week | Weekly | `Templates/Sprint.md` |
| Workout | Weekdays Mon, Wed, Fri | Daily | `Templates/Gym.md` |
| Holiday | Holiday from folder | Daily | `Templates/Holiday.md` |

</details>

## Holidays folder

Point the plugin to a folder (for example `Meta/Dates`) whose note names start with a date. Holidays match every year by day and month.

Supported prefixes include `13.03 Birthday`, `03-13 …`, `13/03 …`, `1999-03-13 - Natalia's birthday`, and `1000-09-01 Knowledge Day` (the separator after the date is optional). Two-part dates follow the **Day first / Month first** setting; `YYYY-MM-DD` is always unambiguous. You can also set a custom pattern (`DD_MM`, `YYYY.MM.DD`, …).

- The calendar shows 🎉 on those days; hover to see the names
- Age is shown when the note has a real year (1900 or later); placeholder years like `1000` show no age
- Click the 🎉 mark or use the day's context menu to open the holiday notes
- Holidays also appear in Upcoming and statistics, and can be used as a special-rule condition
- Names that do not start with a recognizable date are counted in settings

<p align="center">
  <img src="images/holiday-mark.jpg" width="320" alt="Calendar day with a holiday mark and a tooltip showing the holiday note">
</p>

## Important days

Right-click a day and choose **Mark as important…** to give it a title, a color, and an optional "prepare N days before" highlight (0–30). A note file is not required.

- Several events can share one day (one color, separate rows in the list)
- A collapsible **Upcoming important days** list under the calendar opens the note on click
- Filter All / Holidays / Important; right-click (or long-press) a row to complete or dismiss it

<p align="center">
  <img src="images/important-days.jpg" width="320" alt="Calendar with colored outlines on important days and the Upcoming important days list">
</p>

## Day counters

Added in 1.3.0. A standalone catalog of user-created events, separate from **Holidays** and **Important days** (nothing is imported from them and they are not changed).

- **Countdown** (“to the event”): days until a date, 0 = today. Optional repeat: monthly, yearly, weekly or every N calendar days. Monthly/yearly repeats keep the original day: 31 Jan → 28/29 Feb → 31 Mar; 29 Feb stays 29 Feb in leap years. A repeat whose anchor is in the future counts to that first date. One-time countdowns can, from the next day, move to a reversible archive automatically or continue as a count up from the original date. On the day itself the counter shows 0 / Today; on the next calendar day it moves on.
- **Count up** (“since the event”): unlimited days since a date (0 = today). A future date is kept and shown as “starts in N days” instead of being rejected. In the manager you also see total days, full weeks + remainder and calendar years/months/days (not 30-day months or “365 days = always a year”).
- Dates are stored as ISO `YYYY-MM-DD`; calculations use local civil dates, so DST and time zones do not add or drop a day. Idle time is handled without iterating day by day.
- **Widget**: enable it in **Settings → Day counters → Show in sidebar calendar / Show in full calendar** (both off by default; the calendar stays unchanged until enabled). Up to 5 slots can mix both kinds; Auto shows up to 3 slots, Above/Below 1–5, and switching to Auto only hides the 4th/5th assignments until Above/Below is selected again. The header/full calendar shows the selected events with signed compact days or an expanded calendar format (`Time format`), labels in `Emoji only` / `Emoji + title` / `Title only` mode, soft blue countdown with minus, soft green countup with plus, localized `d`/`д` units, plain `0d`/`0 д` on the day itself, user event colours and a short title fallback without emoji. Auto uses the minimal plain inline text look (11–12 px, 8 px after the month title, 6 px between counters, no frames/backgrounds/persistent controls); Above/Below support Minimal, Chips and Cards styles, right/center/left alignment, and wrap without horizontal overflow when space is short. Cards keep thin theme borders and backgrounds without heavy shadows and lay emoji, title and value horizontally on one centered line (Emoji only / Emoji + title / Title only), with content-sized width, equal padding/height and wrapped whole cards; long titles are ellipsized with a tooltip while the counter value stays intact. Minimal rows align exactly to the calendar inner content edges in light and dark themes. Style is hidden in Auto; alignment follows the header in Auto and is editable only Above/Below. Clicking/tapping a counter opens a compact Obsidian popup menu: choose event for slot, open linked note, go to date, move left/right (drag-and-drop also works) and open manager; the menu never shifts the grid. Auto uses actual measured free header space and moves to one compact row above the grid only when genuinely insufficient. It never nests inside the month title; an empty/disabled widget takes no space. The obsolete Collapsed switches are removed from settings while their data fields stay for backward compatibility.
- **Editor**: the event dialog has a right-aligned field grid, a calendar button on the left of the date, a compact 46 px emoji field with the offline Emoji Picker button on its left and the group right-aligned (categories, RU/EN search, choose/replace/remove; compound emoji sequences are preserved without clipping; manual input/paste and the system emoji panel work), a wrapping colour palette and a linked-note picker that adapt on narrow screens and mobile. The local offline Unicode emoji catalog was expanded with common characters, professions, animals, objects and symbols (including 🥷 Ninja / Ниндзя) with English/Russian names and keywords. Emoji Picker search keeps focus while typing, clearing, pasting and showing results inside the modal. In the editor, the first Escape closes only the Emoji Picker and returns focus to its button while keeping unsaved input; holding Escape never closes the editor, and the next distinct Escape closes the editor normally.
- **Settings navigation**: the table of contents is compact and non-sticky, grouped into three localized columns (Calendar, Notes, Management) that adapt to two/one column on narrow screens; every section heading has a small “back to contents” arrow button.
- **Manager tab**: command **Open day counters**, ⋯ menu item **Day counters** (visible by default, reorderable/hideable in Settings → ⋯ menu), or the button in Settings → Day counters. Tabs All / Countdown / Count up, active/archive filter, search, manual/date/days sorting (does not overwrite manual order), pin (separate from calendar placement), archive/restore, delete confirmation, open note, go to date (shows the day in the calendar without creating a note), and a shared create/edit dialog. Manager cards show direction-signed main values (`−3 d`, `+992 d`) while preserving today/zero, repeats, archived and expanded time formats. **Place in calendar** opens a numbered slot menu with free/current/occupied slots (up to 5 above/below; hidden Auto slots 4–5 remain marked and preserved), explicit swap/replace confirmation for occupied slots, and remove-from-calendar without deleting the event from the catalog. Linked notes show the compact basename with the full path as tooltip. The delete action uses the `trash-2` icon with red applied to the icon only and no persistent warning background.
- **Localization**: all labels, tooltips, commands and errors in English and Russian.

**Meta note backup/restore**

Settings → Day counters → Meta note backup can mirror the whole module (both groups, archive, manual order, slots, display settings) into one dedicated Markdown note (for example `Meta/NF-Calendar Counters.md`). No path is set and no file or folder is created by default.

- The meta note contains readable sections and a versioned fenced JSON snapshot with explicit start/end markers. Linked notes use compact wikilinks when the basename is unique (`[[Note]]`) and unambiguous path links with an alias when basenames collide (`[[Folder/Name|Name]]`), while the JSON snapshot always keeps the full exact `notePath`. The folder picker is a compact Folder Suggest: no vault tree is shown on open; typing a folder name or path fragment (case-insensitive, Cyrillic/emoji supported) shows only up to 15 matching full paths (duplicate basenames stay distinguishable), selectable by keyboard or mouse. A vault-root button, manual/new folder path, Markdown file name, full-width folder field and wrapping full-path preview are provided, plus a separate optional section for existing notes; nothing is created before the existing confirmation/apply logic. Daily/weekly/monthly notes, templates, the holidays folder and the config folder are rejected; unsafe paths are never written.
- `data.json` stays the source of truth. The note is updated after confirmed saves, only on significant changes, serialized/coalesced, and only inside the marked block — user text before/after the block is kept. Existing files without markers need confirmation before a block is added; external edits, unknown formats or a different snapshot are reported as conflicts and never overwritten automatically. Obsidian's own automatic wikilink rewrite after a note/folder rename is recognized as a benign update so it does not create a false conflict, while other text, link or snapshot edits remain conflicts.
- Date links use your daily folder/format/layout (including year and year-month folders) and do not create daily notes. Renaming/moving a linked note or folder updates the stored path and meta note; deleting a note keeps the event and shows a missing-link warning. A deleted meta note is not recreated automatically.
- **Restore from meta note…** validates format/version/limits/IDs/paths and shows a preview (counts, added events, ID conflicts). Choose safe merge, merge preferring backup versions on conflicts, or full replace with a separate confirmation and an optional copy of the current catalog (Undo in settings). Other plugin settings are not touched.

**Privacy and limitations**: fully offline, no network, no new dependencies, no background writes. Day Counters do not add OS notifications, tasks, sync, import from holidays/Important days, or arbitrary two-way Markdown import.

## The ⋯ menu

The ⋯ button in the calendar header and a right-click on the month title open the same menu. Every action is also a command — assign hotkeys in Obsidian Settings → Hotkeys.

- Place the button left or right of "‹ Today ›", before the month title, on its own row, or hide it (right-click the title still works)
- In Settings → ⋯ menu you can show, hide, and reorder items
- Toggles on the menu turn holiday marks and important-day highlights on or off (display only)

<p align="center">
  <img src="images/overflow-menu.jpg" width="480" alt="Calendar overflow menu with holiday and important-day toggles and common actions">
</p>

## Create missing notes

Commands create missing daily notes until the end of the week or month, for the week back or the whole week, or for a future month shown in the calendar. Existing notes are always skipped and never changed.

- A confirmation lists the dates and the template chosen for each
- You can start from today or from the open daily note
- Right-click a day to create or open that day's note

## Apply a template

From the command, the ⋯ menu, or the day's context menu, apply the template that the rules would use for that date.

- An empty note is filled at once
- For a non-empty note you choose: append, insert at the beginning, replace (asks for confirmation), or skip (the default; Esc does the same)

## Open today's note on startup

Off by default. When it is on, NF-Calendar opens today's daily note when Obsidian starts, and creates it if needed (without the confirmation dialog). If the note is already open, that tab is focused.

- You can turn the core Daily notes plugin off completely
- If you keep it, turn off its own "Open daily note on startup" option to avoid duplicates

## Organize daily notes

From the command palette or Settings → Daily notes, move daily notes into year folders, year+month folders, or back to one flat folder: `Daily/2026-10-30.md` → `Daily/2026/2026-10-30.md`.

- **Back up your vault before the first run.** A preview is shown first; nothing moves until you press **Move**
- Nothing is overwritten; Obsidian updates links if "Automatically update internal links" is on
- **Undo last organize** moves the notes back
- You can store new notes in the same layout, and optionally remove empty year/month folders left behind

<p align="center">
  <img src="images/organize-preview.jpg" width="580" alt="Preview dialog before organizing daily notes into year folders">
</p>

<details>
<summary>If a flat duplicate appears</summary>

A second file such as `Daily/2026-11-05.md` next to `Daily/2026/2026-11-05.md` is usually created by the core **Daily notes** plugin or **Periodic Notes**, which do not know about year folders. Turn off that plugin (or at least its startup option). Delete the flat file if it is empty. If the real note looks missing, check the year folder, the trash, and File recovery.

</details>

## Statistics

A month view with a table and charts: words, done and open tasks, holidays, and a current all-tasks-done streak. Click a day to open its note.

- **✓** means the note has tasks and all of them are done
- Charts: words per day, done vs open tasks, cumulative words, and a donut of days with ✓ / without ✓ / without a note
- The chosen view, metric, and chart type are remembered

<img width="1408" height="653" alt="image" src="https://github.com/user-attachments/assets/07abda14-8a55-4239-ac9b-6117539d8a59" />

## Previous / next daily note

Jumps to the nearest *existing* daily note before or after the open one. Gaps are skipped and nothing is created.

## Installation

NF-Calendar is available in the **Obsidian community plugins**.

**From Obsidian (recommended)**

1. Open **Settings → Community plugins** and turn off Restricted mode if needed.
2. Click **Browse**, search for **NF-Calendar**, then **Install** and **Enable**.

**Manually from GitHub**

1. From [GitHub Releases](https://github.com/NOMBER/NF-Calendar/releases), download the ZIP archive, or the separate files `main.js`, `manifest.json` and `styles.css`.
2. Unpack the ZIP into `<your vault>/.obsidian/plugins/`, so that a `nf-calendar` folder with the three files appears inside. If you downloaded the separate files instead, put them directly into `<your vault>/.obsidian/plugins/nf-calendar/`.
3. Restart Obsidian, or click "Reload plugins" under Community plugins, then enable **NF-Calendar**.

Requires Obsidian **1.8.7** or newer.

**Notes**

- It is best to disable the original Calendar. Once this plugin is set up, Daily Notes and Periodic Notes can be disabled too.
- **Upgrading from an earlier test build** (plugin id `calendar-weekday-templates`, named "Calendar (Weekday Templates)"): disable it and delete the folder `<your vault>/.obsidian/plugins/calendar-weekday-templates/` first. Settings from the old id are not migrated, so set them again.

On the first start after an upgrade, the plugin **once** imports the folder, format, and template from the core Daily Notes and Periodic Notes plugins (if they were configured), plus older weekday templates. After that it no longer reads other plugins' settings. On a fresh install, the import only runs when you click **Import from Daily Notes / Periodic Notes**.

## Templater compatibility

- The plugin does not run Templater code. `<% … %>` is copied into the new note unchanged. If Templater's **"Trigger Templater on new file creation"** is on, Templater processes the new note itself.
- After **Apply template**, run Templater's "Replace templates in the active file" if you need those tags processed.
- In text brought in by `{{carryover}}`, `<%` is escaped so Templater does not run it.

## Limitations

- Command names in the command palette use the language chosen when the plugin loaded. Reload the plugin after changing the language.
- "Insert at beginning" with a template that has its own frontmatter can produce a second `---` block inside the note.
- The Periodic Notes 1.0 beta format (calendar sets) is not supported by the import; Periodic Notes 0.x and the core Daily Notes plugin are.
- Quarterly and yearly notes are not supported.
- Photo Memories makes small thumbnails in memory only (nothing is saved to the vault). Where the device cannot make them, full images load lazily instead.

## Security

- Folders, file name formats, and template paths are checked so they cannot point outside the vault or into `.obsidian`
- The plugin writes only through Obsidian's vault API and does not contact the network
- Existing notes are never overwritten. They change only by your action: **Apply template** (after you pick an action), or **Set as day cover** / **Restore automatic choice** in the day gallery, which change only the `calendar-cover` property

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (in Russian).

<details>
<summary>Known issues / dependency advisories</summary>

`npm audit` on 2026-11-03 reported 48 vulnerabilities, almost all in dev tooling. The release bundle includes the Svelte 3 runtime and `obsidian-calendar-ui`; `obsidian` and `moment` are provided by Obsidian.

Svelte 3 advisories are mostly about server-side rendering, which this plugin does not use. One remaining DOM-clobbering advisory stays open until the UI moves to a newer Svelte. A moment path-traversal advisory is mitigated by accepting only normal locale ids. Most other findings are in eslint, jest, and the build toolchain, which do not ship in the plugin.

</details>

## Development

```bash
npm install --legacy-peer-deps
npm run build   # lint (svelte-check, eslint) + rollup -> main.js
npm test        # jest unit tests (src/core/__tests__)
npm run dist    # build + test + dist/ (zip and the three plugin files)
```

- `src/core`: logic without Obsidian (templates, dates, rules, settings, stats, i18n), with tests in `src/core/__tests__`
- `src/io`: finding, creating, and reading notes
- `src/ui`: calendar view, menus, settings, and dialogs
- `src/main.ts`: plugin lifecycle and commands

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [CHANGELOG.md](CHANGELOG.md). Issues and pull requests are welcome: keep `src/core` free of Obsidian imports, add tests for logic changes, run `npm run build` and `npm test`, and update both languages in `src/core/i18n.ts`.

## License

MIT. See [LICENSE](LICENSE). Original Calendar plugin © 2021 Liam Cain; this fork keeps the same license. Author: Nomber.

## Support

If this plugin is useful to you, you can support its development:

[![Donate to Nomber](https://img.shields.io/badge/Donate%20to-Nomber-6C5CE7?style=for-the-badge)](https://donatre.github.io/)

More plugins by Nomber: [nomberobsidian.github.io](https://nomberobsidian.github.io/)
