# CONTEXT — состояние проекта ad-editor

> Файл-шпаргалка для быстрого входа в проект в новом диалоге.
> Полный план работ — в [PLAN.md](PLAN.md). Дата актуализации: 2026-12-19.

## Что это

WYSIWYG-редактор текста для игры **Z Route Redemption** (заказчик: stayacid).
Пользователь форматирует текст (жирный/курсив/зачёркнутый/подчёркнутый + цвет),
вставляет ссылки на серверы 97–111, копирует его в буфер в виде **tagged-строки**
с тегами, затем текст вставляется в чат игры. Без бэкенда — статический сайт на
GitHub Pages.

Репозиторий: `git@github.com:stayacid/ad-editor.git`, ветка `main`.

## Стек и команды

- Vue 3 (`<script setup>`) + TypeScript + Vite 8 + Element Plus (тёмная тема), yarn classic (1.22.22).
- Node: `^22.22.2 || >=24.15.0` (нижняя граница продиктована транзитивным `nopt@10.0.1`). Тесты: Vitest 4 + jsdom + @vue/test-utils.
- Стиль: Prettier (`semi: false`, `singleQuote`, `printWidth: 100`), oxlint + eslint.

```sh
yarn dev          # dev-сервер (URL: http://localhost:5173/ad-editor/ — см. base)
yarn build        # type-check (vue-tsc) + vite build
yarn test:unit    # vitest (добавлять --run для разового прогона)
yarn lint         # oxlint --fix + eslint --fix --cache
yarn format       # prettier --write src/
```

Проверено: `yarn test:unit --run` → **202 теста, 8 файлов, все зелёные** (2026-12-19).

## Карта файлов

```
src/
  main.ts                  # createApp + ElementPlus (полная установка + dark css-vars)
  App.vue                  # layout mobile-first: header с вкладками «Окно ввода»/«История» (+ кнопки «Импорт»/«Экспорт» видны только на вкладке истории), editor-panel и history-panel переключаются v-show; состояние истории (records) + wiring; editorRef → insertFromHistory при restore (+ авто-переключение на вкладку ввода); экспорт/импорт .json истории
  components/
    TextEditor.vue         # UI редактора: contenteditable, тулбар (форматы, цвет, селект серверов) под окном ввода, кнопки «Копировать»/«Очистить»; эмитит `copied`; defineExpose({ insertFromHistory }) — замена содержимого окна текстом записи истории
    HistoryPanel.vue       # список истории: пустое состояние + v-for по записям (Этап 5); ре-эмитит `restore` с записью
    HistoryEntry.vue       # карточка записи: форматированный рендер (parseTaggedString), дата, удаление и вставка в окно ввода (кнопка «стрелочка вверх», inline SVG) через popover-подтверждения
    editorFormat.ts        # ЧИСТАЯ логика toggle-форматирования (Range API, без Vue/execCommand)
    editorCopy.ts          # serializeEditor/serializeRange (DOM → tagged-строка) + copyToClipboard
    editorPaste.ts         # parseTaggedString (tagged → DOM) + normalizePastedHtml (санитизация HTML)
    editorLink.ts          # ЧИСТАЯ логика ссылок на серверы: константы 97…111, сборка/парсинг тега <link=500&500&{N}>
    history.ts             # ЧИСТАЯ логика истории: localStorage (ключ 'ad-editor:history'), до 50 записей, формат даты; serializeHistory/parseHistoryExport/importHistoryRecords — экспорт/импорт .json
  stores/counter.ts        # ОСТАТОК шаблона, не используется (pinia в deps, но в main.ts не подключён)
  __tests__/               # editorFormat (26), editorPaste (36), editorCopy (32), editorLink (14), history (24), TextEditor (41), HistoryPanel (11), App (18)
PLAN.md                    # план работ по этапам (источник требований)
```

Логика намеренно отделена от Vue-компонента и покрыта тестами — новые правила
форматирования/сериализации/истории добавлять в `editorFormat.ts`/`editorCopy.ts`/`editorPaste.ts`/
`editorLink.ts`/`history.ts` и сразу тестировать, в `TextEditor.vue`/`App.vue` — только проводка (refs, обработчики, UI).

## Ключевая предметная модель

### Tagged-формат (формат «Копировать»)
- Теги: `<b>…</b>`, `<i>…</i>`, `<s>…</s>`, `<u>…</u>`.
- Цвет: `<#fff>Текст</color>` — **трёхзначный** hex в открытии, закрывающий тег всегда `</color>`.
- Ссылка на сервер: `<link=500&500&{N}>[ССЫЛКА НА {N} СЕРВЕР]</link>`, где `{N}` = 97…111, `500&500` — константный префикс.
- Переносы строк: `\n` (сериализация: `<br>` и границы блочных элементов → `\n`, хвостовые `\n` отбрасываются).
- `serializeEditor` — прямая сериализация; `parseTaggedString` — её инверсия (устойчив к битым тегам: неизвестный `<` — текст, незакрытый тег закрывается в конце).

### Цвет — два формата, аккуратность
- План требует 3-символьный hex (`#fff`). Element Plus ColorPicker отдаёт 6-значный.
- `shortenHex`: оставляет 1-й, 3-й и 5-й символы (`#ff0000` → `#f00`).
- `normalizeHex`: валидирует `^#?[0-9a-fA-F]{3}|{6}$` и разворачивает в `#rrggbb` (для сравнения со `style.color`).
- При toggle цвета: ColorPicker → `shortenHex` → `normalizeHex` → сравнение с `styleColorToHex(span.style.color)` (браузер может отдать `rgb(...)`).
- Снятие цвета: если у span есть другие стили — снимается только `color`, иначе span раскрывается (unwrap).

### Ссылки на серверы (Этап 4б)
- Сервера **97–111** (`editorLink.ts`: `SERVER_MIN`/`SERVER_MAX`, `serverOptions()`). В тулбаре `el-select` с опциями-числами (только номер, без текста) — экономия места.
- Тег в tagged-формате: `<link=500&500&{N}>[ССЫЛКА НА {N} СЕРВЕР]</link>` (`500&500` — константный префикс). В DOM — кастомный элемент `<server-link data-server="{N}">` с внутренним текстом `[ССЫЛКА НА {N} СЕРВЕР]` (не `<a>` и не `<span>` — span бы раскрывался `flattenSameTag`/цветом).
- Выбор опции: вставка в позицию каретки (с заменой выделения); селект сбрасывается (`selectedServer = null`) — тот же сервер можно вставить повторно.
- Сохранение выделения при клике по селексу: wrapper `@mousedown.capture` → `savedRange = editorRange()` (capture-фаза до смены фокуса); `@visible-change(true)` — только если `savedRange === null`; при `change` — `setSelection(savedRange)`, а если выделение потеряно — явный свёрнутый range в конец окна (`setSelection`), **не** `editor.focus()` (браузер ставит каретку внутрь первого элемента — см. граблю #11).
- Соседние ссылки **не склеиваются**: `sameFormat` возвращает `false`, если хоть одна сторона `isServerLink` (иначе merge исказил бы `data-server`).
- Round-trip: `serializeEditor` → `<link=…>` (пустая ссылка → `''`, без `data-server` → просто текст); `parseTaggedString` распознаёт `<link=…>` (номер обязан быть числом, иначе тег остаётся текстом). Rich-HTML (`<a href>`) при вставке не поддерживается намеренно.

### Toggle-семантика (editorFormat.ts)
- Кнопки — toggle: если **весь** текст выделения уже в обёртках формата → форматирование снимается со всех пересекающихся обёрток (даже при Ctrl+A с «краями»); иначе — оборачивание + `flattenSameTag` (вложенные обёртки того же тега схлопываются, `<b><b>` не накапливается).
- Свёрнутая каретка или выделение без непустого текста → **ничего не делается**, пустые теги не создаются.
- Функции принимают `(editor, range)` и возвращают новый `Range` (или `null`) для восстановления выделения; `setSelection` в компоненте делает `focus({preventScroll})`.
- Активные форматы для подсветки кнопок: `closestWithTag`/`closestColoredSpan` от `selection.anchorNode` (обновляется на selectionchange/mouseup/keyup/input).
- Горячие клавиши: Ctrl/Cmd+B/I/U (в `onEditorKeydown`).

### Вставка (paste) — приоритет форматов
1. `text/plain` похож на tagged-формат (`looksLikeTaggedFormat`) → `parseTaggedString` — **приоритетнее html**, потому что браузеры кладут в `text/html` HTML-экранированную копию текста (иначе `<#cf4>…</color>` отобразилось бы как текст).
2. Иначе `text/html` → `normalizePastedHtml`: остаются только `<b>/<i>/<s>/<u>`, цвет и `<br>`; всё остальное отбрасывается (DROP_TAGS, блоки → `<br>`). Парсинг через DOMParser (скрипты не исполняются).
3. Иначе `text/plain` → `parseTaggedString`.
- Вставка в позицию каретки: `insertFragmentAtCaret` (замещает выделение, если оно внутри редактора, иначе — в конец; каретка после вставленного). Перед вставкой точка вставки выносится из `<server-link>` через `escapeServerLink` (ссылка атомарна — см. граблю #11).

## Состояние по этапам PLAN.md

| Этап | Статус |
|---|---|
| 1 — Каркас и layout (mobile-first; две колонки ≥768px заменены вкладками) | ✅ готов (App.vue, тёмная тема, safe-area) |
| 2 — Окно ввода + тулбар (Range API, не execCommand) | ✅ готов (TextEditor.vue + editorFormat.ts) |
| 3 — Кнопка «Копировать» (tagged-строка, clipboard + fallback, ElMessage) | ✅ готов (editorCopy.ts) |
| 4б — Ссылки на серверы (селект 97…111, `<link=500&500&{N}>…</link>`, round-trip copy/paste) | ✅ готов (editorLink.ts + селект в TextEditor.vue) |
| 4 — Native copy (обработчик `copy` на contenteditable → tagged-строка) | ✅ готов (TextEditor.vue `@copy` + serializeRange в editorCopy.ts) |
| 5 — История записей (localStorage, до 50, запись после копирования, удаление с подтверждением) | ✅ готов (history.ts + HistoryPanel.vue + HistoryEntry.vue) |
| 5+ — Вставка записи истории в окно ввода (кнопка «стрелочка вверх», подтверждение «Вставить текст в окно ввода?») | ✅ готов (HistoryEntry → HistoryPanel → App → TextEditor.insertFromHistory) |
| 6 — Mobile-first полировка + проверки на устройствах | ✅ код готов; **ожидает проверки на реальных устройствах** |
| 7 — GitHub Pages deploy (Actions workflow, `base: '/ad-editor/'`) | ✅ код готов (`base` + `deploy.yml`), **ожидает первого деплоя и проверки URL** |

Детали из плана, важные для этапов 4–5 (реализованы):
- Запись в историю создаётся **после успешного копирования** текста: TextEditor
  эмитит `copied` с tagged-строкой → App.vue вызывает `addHistoryRecord`.
- Хранилище: `localStorage`, ключ `'ad-editor:history'`, массив, до 50 записей,
  свежие первыми (сортировка по `createdAt` desc). Запись: `{ id, text, createdAt }`.
- Отображение — форматированное: `parseTaggedString(text)` → styled DOM
  (инверсия serializeEditor), т.е. история рендерится так же, как окно ввода.
- Удаление записи: кнопка 🗑️ + подтверждение через `ElPopover` «Удалить запись?»
  (образец — popover «Очистить?» в TextEditor.vue).
- Вставка записи в окно ввода: кнопка «стрелочка вверх» (inline SVG, без
  зависимости от иконок) в футере карточки → `ElPopover` «Вставить текст в
  окно ввода?» (Да/Нет) → эмит `restore` с записью наверх → App.vue вызывает
  exposed-метод `TextEditor.insertFromHistory(tagged)`: содержимое окна
  **заменяется** на `parseTaggedString(tagged)`, фокус + каретка в конец,
  `updateActiveFormats()` (он же обновляет empty-state и disabled кнопки).
  Новая запись истории при вставке НЕ создаётся (записи — только после копирования).
- Источник истины — localStorage; `records` в App.vue — зеркало, загружается
  один раз при монтировании (`loadHistory()`). Сбой записи молча игнорируется,
  битый JSON при чтении → `[]`.

### Экспорт/импорт истории в .json (дополнение после этапов)
- Кнопки в шапке (`App.vue`): «Импорт» (скрытый `<input type="file" accept=".json">`) и
  «Экспорт» (disabled при пустой истории). Иконки — inline SVG, на мобиле только иконки,
  от 768px подписи.
- **Экспорт**: `serializeHistory` → JSON-конверт `{ format: 'ad-editor-history', version: 1, records }`;
  скачивание через Blob + временный `<a download="ad-editor-history-ГГГГ-ММ-ДД.json">` (DOM-проводка в App.vue).
- **Импорт**: `parseHistoryExport` (принимает конверт и голый массив; бросает понятные ошибки:
  битый JSON / нет списка / нет валидных записей) → `importHistoryRecords` — **merge, не replace**:
  дедуп по `id` (существующая запись выигрывает), сортировка свежими первыми, обрезка до 50.
- Обратная связь через ElMessage: «История выгружена в файл» / «Импортировано записей: N» /
  «Все записи уже есть в истории» / текст ошибки импорта.

### Вкладки «Окно ввода»/«История» (дополнение после этапов)

Мотив: на небольшом телефоне две панели в одной странице теснили окно ввода.
Роутинг НЕ используется — переключение `v-show` (`activeTab = ref<'editor' | 'history'>('editor')`).

- Шапка: вместо блока `app-header-text` (логотип + заголовок + подзаголовок —
  удалены) — сегментированные кнопки-вкладки `.tab-btn` («Окно ввода»/«История»)
  с `role="tablist"`/`role="tab"`/`aria-selected`/`aria-controls`; панели —
  `role="tabpanel"` + `aria-labelledby` (id: `tab-editor`/`tab-history`/`panel-editor`/`panel-history`).
  Заголовки панелей (h2) тоже удалены — вкладки их заменяют.
- Кнопки «Импорт»/«Экспорт» (`.app-header-actions`) видны только на вкладке
  «История» (`v-show="activeTab === 'history'"`) — на главной шапка не шумит.
- **v-show, не v-if**: обе панели всегда смонтированы — содержимое окна ввода
  не теряется при переключении, тесты находят `.history-entry` в DOM.
  Скрытая панель получает inline `display: none` (в тестах видимость
  проверяется через `attributes('style')`, не `isVisible()`).
- `.editor-panel` — `flex: 1 1 auto; min-height: 0`, редактор на всю высоту
  вкладки; `.history-panel` — `flex: 1 1 auto; min-height: 0; overflow-y: auto;
  overscroll-behavior: contain` (полная высота вкладки, свой скролл).
- **Restore авто-переключает** на «Окно ввода»: `onRestoreRecord` вызывает
  `insertFromHistory` и ставит `activeTab = 'editor'`.
- Десктопный двухколоночный `@media (min-width: 768px)` блок удалён — вкладки
  вместо двух колонок на любой ширине; из медиа-блока остались только отступы
  и подписи у кнопок шапки.
- Тесты: `App.spec.ts` — describe «App — вкладки» (видимость действий,
  переключение + aria-selected, restore с авто-переключением). Итого App — 18 тестов.

### Mobile-first полировка (Этап 6) — устройства не проверены

Проверки на реальных iOS/Android и macOS/Windows-браузерах в этой среде выполнить
нельзя — сделана CSS/раскладочная часть + чек-лист ручной проверки (ниже).

- **Раскладка «страница не прокручивается при вводе»** (App.vue): `.app` —
  `height: 100dvh` (+ `min-height: 100vh/dvh` как fallback), `overflow: auto`
  (предохранитель для коротких экранов); `.app-main` — `overflow: auto`;
  `.editor-panel` — `flex: 1 1 auto; min-height: 0` (сжимается с клавиатурой,
  прокручивает `.editor-content`); `.history-panel` — `flex: 1 1 auto;
  min-height: 0; overflow-y: auto; overscroll-behavior: contain`.
  С вкладки-раскладкой (см. «Вкладки») обе панели на всю высоту, двухколоночный
  десктопный оверрайд в `@media (min-width: 768px)` удалён.
- **viewport** (index.html): добавлен `interactive-widget=resizes-content` —
  Android (Chrome 108+) сжимает layout-viewport при открытии клавиатуры, т.е.
  `100dvh`-раскладка адаптируется. iOS и десктоп параметр игнорируют.
- **Тач-таргеты ≥44px**: `.toolbar-btn` 2.5rem→2.75rem (было ~40px),
  `.server-select :deep(.el-select__wrapper)` min-height 44px (Element Plus
  `large` — только 40px), `.history-entry-delete` 36px→44px, confirm-кнопки
  поповеров 32px→44px. Кнопки: `touch-action: manipulation` (без двойного
  тапа-зума), `user-select: none`, `:focus-visible` outline.
- **Шрифт**: `.editor-content` — явный `font-size: 1rem` (16px — iOS не
  приближает страницу при фокусе поля мельче 16px); `body` —
  `text-size-adjust: 100%` (нет «раздувания» в альбомной ориентации).
- **Прочее**: `::selection` — полупрозрачный акцент (в тёмной теме системный
  цвет плохо читается); `@media (prefers-reduced-motion: reduce)` отключает
  анимации; у окна ввода `autocorrect="off" autocapitalize="off"
  spellcheck="false"` (тест «mobile-полировка» в TextEditor.spec.ts).
- **Тулбар под окном ввода** (fix после Этапа 6): нативное меню выделения
  телефона всплывает над выделенным текстом и перекрывало кнопки
  форматирования, пока тулбар был сверху панели. Порядок в `.editor-container`
  теперь: окно ввода → тулбар → кнопки «Очистить»/«Копировать»
  (тест «тулбар форматирования расположен под окном ввода»).

**Чек-лист ручной проверки на устройствах** (пункты 2–3 плана этапа 6):

- iOS Safari (iPhone): тап по окну ввода → клавиатура не прокручивает страницу
  (на iOS `dvh` НЕ сжимается с клавиатурой — с вкладками панель истории скрыта,
  когда открыта вкладка ввода, и не может перекрывать текст; проверить, что
  переключение вкладок при открытой клавиатуре работает без сюрпризов);
  выделение текста (долгое нажатие → «Выделить всё») — системная подсветка
  выделения на iOS не перекрывается `::selection` (known issue), проверить
  читаемость; автозамена/автозаглавные не мешают вводу; кнопки тулбара и
  «Копировать» нажимаются без зума.
- Android Chrome: с клавиатурой (`interactive-widget=resizes-content`)
  layout-viewport сжимается — страница не растёт, прокрутка внутри панелей;
  подсветка выделения — наш `::selection` (полупрозрачный синий).
- DevTools viewport (любой браузер): iPhone SE / iPad / Android пресеты —
  раскладка не ломается, нет горизонтального скролла, тулбар переносится.
- Десктоп: Chrome/Safari/Firefox/Edge на macOS/Windows — вкладки «Окно ввода»/
  «История» переключаются, прокрутка панелей, Ctrl/Cmd+C, focus-visible-обводки
  с клавиатуры.

### GitHub Pages deploy (Этап 7)

- `vite.config.ts`: `base: '/ad-editor/'` (имя репозитория). Проверено: в
  `dist/index.html` все пути — `/ad-editor/assets/…`, `/ad-editor/favicon.ico`.
  **Побочный эффект**: dev-сервер и `yarn preview` тоже отдают сайт по пути
  `/ad-editor/` (Vite печатает полный URL). Статический `base` выбран осознанно:
  `vitest.config.ts` делает `mergeConfig(viteConfig, …)`, а vite-овский
  `mergeConfig` принимает только объект — config-функция молча потеряла бы
  плагины и алиас `@` в тестах.
- `.github/workflows/deploy.yml`: push в `main` (+ `workflow_dispatch`) →
  `actions/checkout@v4` → `setup-node@v4` (node 22, `cache: yarn`) →
  `yarn install --frozen-lockfile` → `yarn build` (type-check + vite build) →
  `configure-pages@v5` → `upload-pages-artifact@v3` (path `dist`) →
  `deploy-pages@v4`. Permissions: `contents: read`, `pages: write`,
  `id-token: write`; `concurrency: pages` с `cancel-in-progress: false`;
  `environment: github-pages` с URL деплоя в выводе job'а.
- CI ставит зависимости через `yarn install --frozen-lockfile`, поэтому `yarn.lock`
  должен быть в репозитории и согласован с `package.json` — иначе прогон падает
  (первый прогон упал на пропущенном паттерне в lockfile).
- Репозиторий **публичный**, ветка по умолчанию `main` — Pages на бесплатном
  плане доступен.
- **Однократно вручную** (без gh CLI из этой среды не сделать): Settings →
  Pages → Build and deployment → **Source: «GitHub Actions»**. Без этого
  первый прогон workflow упадёт с ошибкой конфигурации Pages.
- URL после деплоя: `https://stayacid.github.io/ad-editor/`. Проверка (пункт 3
  плана): после прогона Actions открыть URL, протестировать форматирование,
  вставку ссылки, копирование, историю.

## Подводные камни (не переизобретать)

1. **jsdom `compareBoundaryPoints`**: в `rangeIntersectsNode` условие пересечения —
   `probe.compareBoundaryPoints(Range.END_TO_START, range) < 0 && …START_TO_END… > 0`
   (касание границей — не пересечение). Не «переписывать по интуиции» — там комментарий в коде.
2. **Пустые обёртки не сериализуются** (`<b></b>` → `''`), пустое выделение не даёт тегов — это осознанное поведение из фиксов «fix apply on empty selection».
3. **Placeholder** через `:empty` + `data-placeholder`; в `onEditorInput` при пустом `textContent` но непустом `innerHTML` делается `innerHTML = ''`, чтобы вернуть `:empty`.
4. **DOMParser realm**: в `editorPaste.appendNode` проверяется `nodeType`, а не `instanceof HTMLElement` (узлы из другого realm).
5. **Element Plus**: подключён целиком в `main.ts` (+ dark css-vars), в `index.html` уже `class="dark"` и `lang="ru"`. Компоненты доступны без импорта (`el-color-picker`, `el-popover`, `el-select`), но `ElMessage` импортируется явно.
6. **Pinia установлен, но не используется** (`stores/counter.ts` — мусор шаблона). Для истории (этап 5) выбран чистый localStorage-модуль (`history.ts`) без pinia; шаблонный counter-стор можно удалить.
7. `package.json` name всё ещё `vue-project`. Косметика, не блокер. README переписан под проект (краткое описание + команды).
8. Цвет в тулбаре: ColorPicker (6-значный) + кнопка «Применить»; дефолт `selectedColor = '#fff'`.
9. Кнопки тулбара: `@mousedown.prevent` — чтобы не терять выделение при клике. Для `el-select` это не работает (нужен фокус/клик по триггеру) — поэтому `@mousedown.capture` на wrapper + `savedRange` (см. «Ссылки на серверы»).
10. **Тесты `el-select`**: реальный клик по дропдауну в jsdom ненадёжен — в тестах эмулируют через `wrapper.findComponent(ElSelect).vm.$emit('visible-change', true)` и `.vm.$emit('change', N)`; выделение задают через `window.getSelection()` + Range до эмита.
11. **Ссылка на сервер атомарна — вставка внутрь запрещена.** Две ссылки подряд не должны вкладываться: `<server-link>` внутри `<server-link>` даёт при копировании битую строку `<link=…><link=…>…</link>…</link>`. Два уровня защиты: (а) `onServerSelect` без сохранённого выделения ставит range в конец окна явным `setSelection`, а не `editor.focus()` — Chrome при focus() contenteditable ставит каретку в первую редактируемую позицию, т.е. внутрь первого элемента (существующей ссылки); (б) `insertFragmentAtCaret` перед вставкой вызывает `escapeServerLink` (editorLink.ts) — если точка вставки внутри ссылки (клик по ссылке, focus(), устаревший savedRange), она выносится сразу за ссылку. jsdom в `focus()` выделение не меняет — баг воспроизводится только ручной установкой Range внутрь текста ссылки (см. тесты «две ссылки подряд не вкладываются» и «выделение внутри ссылки»).
12. **Тесты popover/teleport (история, «Очистить?»)**: контент popover рендерится через teleport в `document.body` — монтировать с `attachTo: document.body`, кликать триггер через `wrapper.get(...).trigger('click')` + `flushPromises()`, затем искать контент в `document.querySelector('.…-confirm-ok')` и кликать через `dispatchEvent(new MouseEvent('click', { bubbles: true }))`. Тесты истории дополнительно требуют `localStorage.clear()` в beforeEach/afterEach (хранилище — источник истины).
13. **Native copy (Этап 4)**: обработчик `@copy` на `.editor-content` кладёт в буфер tagged-строку (из выделения, если оно внутри окна и не свёрнуто, иначе из всего окна), эмитит `copied` → запись истории (как у кнопки), но **без ElMessage** (обратную связь даёт ОС). Пустое окно не перехватывается — отдаём дефолту браузера. jsdom не поддерживает `ClipboardEvent` — в тестах синтетический `Event('copy', { bubbles, cancelable })` с подменённым `clipboardData` (спай `setData`), по образцу `dispatchPaste`. jsdom в `cloneContents` для частичного выделения внутри одного текстового узла клонирует текст **без обёрток-предков** (быстрый путь Range-impl) — поэтому тесты `serializeRange`/native copy используют диапазоны, накрывающие элемент целиком (реальные браузеры сохраняют `<b>`/цвет).
14. **Mobile-раскладка (Этап 6)**: «страница не прокручивается» достигается только связкой `.app { height: 100dvh; overflow: auto }` + внутренние скролл-панели с `overscroll-behavior: contain` — если добавить новую панель/секцию, дать ей явный `min-height: 0`/`max-height`, иначе она «раздует» страницу. `interactive-widget=resizes-content` работает **только на Android Chrome 108+**; на iOS `dvh` не сжимается при открытии клавиатуры — это не баг кода, а ограничение платформы (учтено в чек-лисе). `::selection` не поддерживается iOS Safari — системная подсветка выделения.
15. **`nextTick` не экспортируется из `@vue/test-utils` 2.6.0** — импортировать из `vue`. Иконки: `@element-plus/icons-vue` НЕ в зависимостях — для кнопок-иконок использовать inline SVG (без новых зависимостей и пересборки lockfile).
16. **Перенос строки — только `<br>` (Enter перехватывается).** Модель редактора: перенос строки = `<br>` в DOM = `\n` в tagged-формате (см. «Tagged-формат»). Браузерный contenteditable по умолчанию на Enter оборачивает 2-ю и последующие строки в `<div>`/`<p>`, а 1-я остаётся голым текстом — `serializeNode` для текста не добавляет `\n`, поэтому 1-я строка склеивалась со 2-й. Фикс: `onEditorBeforeInput` перехватывает `beforeinput` с `inputType 'insertParagraph'` (гейт `isComposing` — не мешать IME) и сам вставляет `<br>` (`insertLineBreak`, Range API, как `insertFragmentAtCaret`: `escapeServerLink` + `unwrapFullyCoveredWrappers` + замена выделения). `<br>` вставляется ВНУТРЬ текущей обёртки (цвет/жирный), поэтому последующий ввод наследует форматирование строки. jsdom не эмулирует дефолтный Enter — в тестах синтетический `Event('beforeinput')` с подменённым `inputType` (по образцу `dispatchPaste`).
17. **Тесты экспорта/импорта истории (App.spec.ts)**: в jsdom `URL.createObjectURL`/`revokeObjectURL` НЕ реализованы — подменять через `Object.defineProperty(URL, ...)` с восстановлением после теста; клик по временному `<a download>` мокается через `vi.spyOn(HTMLAnchorElement.prototype, 'click')` (иначе jsdom пытается навигировать); сам anchor берётся из `document.querySelector('a[download]')` (handler добавляет его в body до клика). Импорт: `new File([...], 'history.json')` + подмена `input.files` через `Object.defineProperty` + `trigger('change')` + `flushPromises` (handler async). Oxlint требует явные типы в `vi.fn<(obj: Blob) => string>(...)` и запрещает алиасинг `this` (`no-this-alias`).
18. **VTU 2.5: `wrapper.get(sel)` возвращает `Omit<DOMWrapper, 'exists'>`** — у него НЕТ метода `.exists()` (type-check падает с TS2339). Для проверки существования использовать `wrapper.find(sel).exists()` (у `find` — есть). Видимость v-show-панелей проверять через `attributes('style')` на `display: none`, а не `isVisible()` (каскад jsdom ненадёжен); типизировать хелпер-проверку структурно (`{ attributes(name: string): string | undefined }`), а не через `VueWrapper` — `get()` не присваивается `VueWrapper`.

## Что, вероятно, дальше

Все 7 этапов плана реализованы. Осталось (вне кода):

1. Проверить прогон Pages workflow (Actions) и URL
   `https://stayacid.github.io/ad-editor/` (пункт 3 этапа 7).
2. Однократно, если ещё не сделано: Settings → Pages → Source: «GitHub Actions».
3. Ручная проверка на реальных устройствах (чек-лист этапа 6) — особенно
   тулбар под окном ввода: нативное меню выделения больше не перекрывает кнопки.