# Архитектура NF-Calendar

**1.3.6 (horizontal cards + compact folder suggest):** CSS `.cwt-dc-compact.is-style-cards .cwt-dc-compact-item` — горизонтальный `inline-flex` по центру с шириной по содержимому (без `min-width: 84px` и без grid-раскладки), одинаковыми отступами/высотой, переносом целой карточки; `.cwt-dc-compact-label` обрезается `ellipsis` с `title` (только в Cards), `.cwt-dc-compact-value` не переносится под эмодзи. `ui/folderSuggest.ts` — ленивый `FolderSuggest` на `AbstractInputSuggest` + чистые `collectVaultFolderPaths`/`filterFolderPaths`/`normalizeFolderQuery` (полные пути, регистронезависимый поиск с кириллицей/эмодзи, ранжирование, лимит 15, без DOM-рендера дерева); `CounterBackupPathModal` больше не строит дерево папок и использует полноширинное поле пути с кнопкой корня, ручным вводом/новой папкой, отдельным разделом существующих заметок и прежней валидацией/ownership/restore/Undo. Minimal, Chips, Auto placement, менеджер, Emoji Picker, короткие wikilinks и формат хранения не менялись; settings v15 / snapshot v1.

**1.3.5 (final UX & data integrity polish):** `formatCounterCardValue` добавляет `−`/`+` к основным значениям карточек менеджера только для активных компактных countdown/countup, сохраняя «сегодня»/ноль, повторы, архив, будущие countup и развёрнутые форматы; CSS карточек — `inline-grid` (эмодзи + подпись, значение) с тонкими рамками темы, без `box-shadow`, компактные элементы выровнены по базовой линии, строка `.cwt-dc-row` имеет отступы 8 px по внутренним краям календаря (0 на мобильном контейнере). `ui/dayCounterSlotMenu.ts` строит `slotMenuState`/`applySlotAssignment`: Auto показывает до 3 видимых слотов и помечает сохранённые 4–5 как скрытые, Above/Below — до 5, занятые слоты требуют явного выбора в `SlotConflictModal` (обмен или замена) и всегда идут через `assignSlot`; действие «Разместить в календаре» отделено от закрепления в списке и удаления из календаря, каталог событий не меняется. Кнопка удаления использует `trash-2` и `cwt-dc-action-danger` (красный только на иконке, без `mod-warning`-фона). Локальный `emojiCatalog.ts` расширен (Unicode 16, EN/RU имена и ключевые слова, включая 🥷), без сети. `EmojiPicker` принимает `parentScope` модального редактора, временно ставит свой Escape-обработчик первым в `scope.keys`, после первого Escape закрывает только пикер, возвращает фокус кнопке, а до `keyup` глушит повторы Escape; защита focus trap и IME сохранены. `CounterBackupPathModal` переработано: дерево папок с поиском, корень, ручной путь, имя `.md`, полноширинный переносимый предпросмотр и отдельный раздел существующих заметок; создание файлов по-прежнему только через существующую логику применения/подтверждения. `core/counterBackup.ts`/`io/counterBackup.ts` формируют короткие `[[Имя]]` для уникального basename и `[[Путь/Имя|Имя]]` при совпадении имён через резолвер Obsidian, сохраняя полный `notePath` в JSON; `isBenignLinkRewrite` распознаёт автоматическое обновление ссылок Obsidian после переименования заметки/папки (с проверкой нессылочного текста и совпадения снимка, кроме переименованных путей), не ослабляя защиту от внешних правок. Схема настроек v15 и формат снимка v1 не менялись.

**1.3.4 (minimal header counters + UX fixes):** `DayCountersWidget` keeps only `compactEl` (no `contentEl`, disclosure or permanent panel); clicking/tapping/contextmenu on `.cwt-dc-compact-item` opens the exclusive Obsidian popup menu (replace slot event, open note, go to date, move left/right, manager), drag-and-drop stays available. A scoped high-specificity button reset overrides Obsidian's `button:not(.clickable-icon)` background/box-shadow. `compactHeaderFits` compares actual rendered free header width against rendered strip width (8 px title gap + 4 px slack); only genuine lack of space moves the strip to one compact row. `CounterStyle` adds `minimal` alongside `chips`/`cards`; `effectiveCounterStyle`/`effectiveCounterAlign` force minimal/left for Auto and apply stored style/alignment Above/Below; `counterLabelParts` and `formatWidgetCounterValue` make Label format (emoji / emoji+title / title) and Time format (signed days / expanded calendar) work in every widget DOM, updating immediately. `MAX_SLOTS=5`, `AUTO_VISIBLE_SLOTS=3`, `slotEvents`/`sidebarVisibleSlotLimit` cap Auto at 3 and Above/Below at 5 without deleting hidden assignments; snapshots/restore pad legacy 3-slot data to 5. `ui/dayCountersSettings.ts` holds the settings order/visibility rules; Collapsed switches are removed from UI but kept in data. `EmojiPicker` mounts inside `.modal-container` (fallback modal/body), preserving search focus against Obsidian's modal focus trap, keeps one input across result renders and defers IME composition to `compositionend`. Editor emoji input is a right-aligned 46 px group; row/full-host items shrink/wrap with no horizontal overflow. No settings schema/snapshot version changes.

**1.3.3 (persistent compact values):** `formatCompactSignedDays` (minus/plus, localized d/д, plain zero); `DayCountersWidget.compactEl` always shows the selected 1–3 event emoji/title + signed values with a subtle fixed-size disclosure button; `contentEl` remains the rich expanded controls and is detached only when collapsed; `chooseCompactPlacement`/`estimateCompactStripWidth` + `placeCounterHeaderItem` move the compact block to a row above when it does not fit (and keep explicit above/below modes); expanded content is placed separately so compact values never jump. No schema/snapshot changes.

**1.3.2 (critical fix):** `createDateField` splits multi-token `className` before `addClass()` (Obsidian `DOMTokenList.add` threw `InvalidCharacterError` with a space, blocking editor opening); `DayCountersWidget` split into fixed compact `toggleEl` + separately placed `contentEl` (stable header toggle, content per widgetPlacement); reorder arrows overlay without width changes and only render for 2+ counters; picker arrow always visible; duplicate `title` tooltips removed where `aria-label` is used.

**1.3.1 (UI polish):** нелипкое оглавление настроек в 3 колонках (адаптив 2/1) + кнопки «к оглавлению» у заголовков; `settingsNav.ts` (группы и прокрутка правильного контейнера); `.cwt-button-row` для действий мета-заметки; локальный `emojiCatalog.ts` + `emojiPicker.ts` (без сети/CDN, составные эмодзи); `counterLabel`/`sanitizeCounterEmoji` (grapheme-safe); `widgetPlacement` (`auto`/`above`/`below`) в настройках и snapshot с обратной совместимостью; `dayCountersLayout.ts` ищет `.calendar` внутри вложенных контейнеров, никогда не добавляет верхнюю строку в конец, учитывает labelFormat/collapsed/занятые слоты/реальную ширину навигации; `view.ts` не тикает сетку при изменении только Day Counters.

**1.3.0 (settings v15):** модуль счётчиков дней `core/dayCounters.ts` (модели, строгие ISO-даты, повторения, состояния, форматирование, слоты), `core/counterBackup.ts` (версионированный снимок, маркированный блок, восстановление), `io/counterBackup.ts` (доступ к vault, безопасное зеркало, статусы), `ui/dayCounters.ts` + `ui/dayCountersLayout.ts` (виджет и раскладка), `ui/dayCountersView.ts` (менеджер `nf-calendar-day-counters`), `ui/modals/dayCounter.ts`, `slotPicker.ts`, `counterBackup.ts`. Один общий lifecycle в `main.ts` (таймер/focus/visibility для локальной даты, reconcile автоархива, очередь зеркала). `ISettings.dayCounters` добавляется миграцией 14 → 15; старые поля не меняются.

**2.12.0:** `IRandomPrefs.ranges[]` (union pick / dedupe), dice quick-open + `openRandomSaved` menu item (default hidden), Organize buttons use `.cwt-button-row`.

Плагин разделён на три слоя. Зависимости направлены только вниз: `ui` → `io` → `core`.

```
src/
├── main.ts            (2.10: все действия ⋯/модалок — addCommand без hotkey по умолчанию; show() откладывает modal.open)            Точка входа: жизненный цикл плагина, команды, действия (открыть / создать / применить шаблон)
├── constants.ts       Общие константы (id панели, события)
├── core/              Чистая логика БЕЗ Obsidian API, полностью покрыта тестами
│   ├── dates.ts         Даты: UID, разбор имени заметки, диапазоны, недостающие и соседние даты
│   ├── paths.ts         Пути хранилища: sanitizeVaultPath / buildNotePath (защита от выхода за пределы)
│   ├── rules.ts         Правила шаблонов и выбор шаблона (правило → день недели → по умолчанию)
│   ├── placeholders.ts  Подстановки {{date}}, {{date+1d:FMT}}, {{monday:FMT}}, {{carryover}} …
│   ├── merge.ts         Слияние шаблона с существующей заметкой (в конец / в начало / замена)
│   ├── stats.ts         Подсчёт слов и задач, итоги месяца, ✓-дни, серия, открытые задачи для переноса
│   ├── important.ts     Важные дни: несколько событий на день, дни подготовки, ближайшие, dismiss-ключи, фильтр, свои цвета #rrggbb → CSS
│   ├── dots.ts          Что означают точки под днями (есть заметка — по умолчанию / задачи / слова / нет)
│   ├── organize.ts      План раскладки по годам / годам+месяцам (пропуски, конфликты), кандидаты путей (flat / year / year-month), план отмены
│   ├── holidays.ts      Праздники из папки: разбор даты в имени (DD.MM, MM-DD, YYYY-MM-DD, свой шаблон), индекс, возраст
│   ├── charts.ts        Подготовка данных для графиков: ряды, шкала, нарастающий итог, доли ✓, дуги кольца
│   ├── settings.ts      Формат data.json, миграция 1.x → … → 15, журнал lastOrganize, валидация и лимиты
│   ├── dayCounters.ts   Счётчики дней: типы countdown/countup, строгие даты и гражданские дни, повторения с клампингом, reconcile автоархива, форматы RU/EN, слоты/порядок, sanitize (лимит 1000 событий)
│   ├── counterBackup.ts Версионированный снимок счётчиков, маркированная секция, экранирование, preview/merge/replace restore
│   ├── i18n.ts          Строки интерфейса en / ru
│   └── __tests__/       Jest-тесты (включая security.test.ts: пути, data.json, ReDoS)
├── io/                Доступ к хранилищу через Obsidian API
│   ├── organize.ts      Сбор плана по хранилищу и перенос пачками через fileManager.renameFile (с повторной проверкой)
│   ├── notes.ts         Единый резолвер путей notePaths/findNote (ожидаемый → другая раскладка → индекс по дате), поиск, создание (без перезаписи), рендер шаблона, перенос задач
│   ├── noteStats.ts     Слова и задачи заметки для окна статистики
│   ├── holidays.ts      Кэш-индекс папки праздников (svelte store), пересборка только по событиям папки
│   ├── counterBackup.ts Зеркало счётчиков в выбранной мета-заметке: проверка пути (не ежедневник/шаблон/праздники/конфиг), ownership по hash, запись только блока через vault.process, восстановление/связи
│   └── external.ts      Единственное место, где читаются настройки Daily Notes / Periodic Notes (импорт, миграция)
└── ui/                Интерфейс
    ├── view.ts          Панель календаря (ItemView) + Svelte-компонент Calendar.svelte
    ├── dayCounters.ts   Минимальный компактный виджет счётчиков (текстовые значения + popup-меню действий, drag/reorder), без перерисовки сетки
    ├── dayCountersLayout.ts Чистый выбор раскладки (шапка/над/под) и идемпотентный монтаж в DOM, поиск вложенной сетки
    ├── dayCountersSettings.ts Порядок настроек виджета, доступность выравнивания/стиля и лимит слотов Auto/Above/Below
    ├── emojiCatalog.ts  Локальный офлайн-каталог эмодзи (категории, поиск RU/EN, составные последовательности)
    ├── emojiPicker.ts   Всплывающий локальный выбор эмодзи (без сети/CDN), ручной ввод и composition
    ├── settingsNav.ts   Три группы оглавления настроек и прокрутка правильного контейнера
    ├── dayCountersView.ts ItemView менеджера счётчиков (вкладки, поиск, сортировка, карточки, действия)
    ├── counterState.ts  Svelte-хранилища локальной даты, ревизии и статуса зеркала счётчиков
    ├── menus.ts         Меню ⋯, контекстные меню дня, недели и заголовка месяца
    ├── settingsTab.ts   Вкладка настроек (включая секцию Day counters и статус мета-заметки)
    ├── templatePreview.ts  Подсказка с шаблоном при наведении на пустой день
    ├── upcoming.ts      Блок «Ближайшие важные дни» (важные дни + праздники, фильтр, завершить/убрать)
    ├── charts.ts        SVG-графики (createElementNS, CSS-переменные темы, подсказки)
    ├── labels.ts        Общие подписи (тип заметки, причина выбора шаблона)
    ├── stores.ts        Svelte-хранилища: индексы заметок, активный файл, настройки
    ├── sources/         Индикаторы календаря (точки по режиму `dots`, теги, важные дни, праздники, серия)
    └── modals/          Модальные окна: confirm, applyTemplate, batchCreate, organize, importantDay, importantList, stats, dateNavigator
```

## 2.11.0 notes

- `DailyFolderLayout` (`flat` | `year` | `year-month`): `folderLayout` + deprecated `yearFolders`; `planOrganize` / `newDailyNotePath` / `notePathCandidates` cover all three directions; empty-folder preview via occupancy counts (folder paths, not `relativeNotePath`).
- Organize modal: target layout + “Also store new notes this way” (default on) + optional empty-folder delete.
- Go-to-date: in-place `StatsPanel` (shared with `StatsModal`); closed `.cwt-nav-random-collapse` uses `pointer-events: none` so mode buttons stay clickable.

## Поток данных

1. **Загрузка.** `main.onload` читает `data.json` → `core/settings.migrateSettings` (валидация, лимиты, миграция) →
   `settings` store → регистрируются панель, команды и вкладка настроек.
2. **Индекс.** `ui/stores` строит индексы заметок через `io/notes.getAllNotes` (только по папке и формату из настроек
   плагина). События хранилища (`create/delete/modify/rename`) в `ui/view` вызывают `reindex`.
3. **Клик по дню.** `view` → `main.openPeriodic` → `io/notes.findNote`. Если заметки нет:
   `getNotePath` (→ `core/paths.buildNotePath`, при небезопасном пути — `null` и уведомление) →
   при необходимости `ConfirmationModal` → `io/notes.createNote`.
4. **Создание заметки.** `createNote` → `renderTemplateFor`: `core/rules.chooseTemplate` выбирает шаблон,
   `resolveTemplateFile` проверяет путь шаблона, `core/placeholders.applyTemplate` делает подстановки
   (`{{carryover}}` — открытые задачи предыдущей ежедневной заметки, `core/stats.extractOpenTasks`) →
   `vault.create`. Существующий файл никогда не перезаписывается: проверка до и после чтения шаблона,
   параллельные вызовы на один путь объединяются.
5. **Применить шаблон.** `main.applyTemplateToNote` → `ApplyTemplateModal` (дописать / в начало / заменить с
   подтверждением / **пропустить**) → `core/merge.mergeTemplate` → `vault.process`.
6. **Массовое создание.** `main.createMissingDailyNotes` → `core/dates.missingDates` → `BatchCreateModal` →
   `runBatch`: последовательно, по одному файлу, существующие заметки пропускаются, повторный запуск во время
   работы игнорируется.
7. **Статистика.** `StatsModal` читает заметки месяца по одной (`io/noteStats`), считает итоги
   (`core/stats.summarizeMonth`), ✓-дни (`isAllTasksDone`) и серию (`currentStreak`; дни до начала месяца
   берутся только из `metadataCache`).

8. **Праздники.** После `onLayoutReady` и при изменении папки/порядка/шаблона `io/holidays.rebuildHolidays` читает
   имена `.md` в папке → `core/holidays.buildHolidayIndex` (ключ `MM-DD`). События `create/delete/rename` пересобирают
   индекс, только если путь внутри папки. Индекс используют: `sources/holidays` (класс `cwt-holiday`, 🎉 через CSS),
   превью, меню дня, `upcoming`, статистика и `io/notes.ruleContext` (условия `holiday` / `important`).
9. **Навигатор.** Клик по `.nav .title` перехватывается в `view` (capture) → `DateNavigatorModal` → `goToMonth`
   (`$set({displayedMonth})`) или `showStatistics`. Правый клик по заголовку по-прежнему открывает главное меню.
10. **Кнопка ⋯.** `view.placeMenuButton` ставит кнопку в `.right-nav` / перед заголовком / в отдельную строку по
    `menuPosition`; `MutationObserver` возвращает её, если Svelte перерисовал шапку.
11. **Счётчики дней.** `main.onload` поднимает один lifecycle: `counterToday` + reconcile автоархива по локальной дате (интервал/focus/visibility), без таймеров на каждый view. `ui/view` монтирует виджет рядом с `.nav .title` или в отдельную строку над сеткой через `dayCountersLayout`; `fullCalendar` обновляет только зону виджета, не пересоздавая ячейки/фото. `writeOptions` после `saveData` сравнивает снимок `dayCounters` и ставит коалесцированную задачу зеркала; `io/counterBackup` проверяет путь/ownership/hash, пишет только маркированный блок и возвращает статус. Восстановление — только явной командой с preview и отдельным подтверждением полной замены; `data.json` остаётся источником истины.

## Правила безопасности

- Любой путь из настроек проходит через `core/paths.sanitizeVaultPath`: запрещены `..`, имена из одних точек,
  `C:`, `~`, управляющие символы, папка конфигурации (`.obsidian`) и пути длиннее 512 символов.
- Запись только через `app.vault` (внутри хранилища), без `fs`, сети, `eval` и `innerHTML`.
- Существующие заметки меняются только командой «Применить шаблон» и только после выбора пользователя.
- Перенос по годам: только `.md` прямо в папке ежедневных, никогда `.obsidian`, без перезаписи; каждый перенос перепроверяется перед `renameFile`, журнал для отмены хранится в `data.json` (до 50 000 записей).
- `data.json` считается недоверенным: неизвестные значения заменяются значениями по умолчанию, длины и количества ограничены.
- Регулярные выражения линейные; длинные/враждебные строки проверены тестами.
