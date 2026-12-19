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

Проверено: `yarn test:unit --run` → **175 тестов, 8 файлов, все зелёные** (2026-12-19).

## Карта файлов

```
src/
  main.ts                  # createApp + ElementPlus (полная установка + dark css-vars)
  App.vue                  # layout mobile-first: header, editor-panel, history-panel; состояние истории (records) + wiring; editorRef → insertFromHistory при restore
  components/
    TextEditor.vue         # UI редактора: contenteditable, тулбар (форматы, цвет, селект серверов) под окном ввода, кнопки «Копировать»/«Очистить»; эмитит `copied`; defineExpose({ insertFromHistory }) — замена содержимого окна текстом записи истории
    HistoryPanel.vue       # список истории: пустое состояние + v-for по записям (Этап 5); ре-эмитит `restore` с записью
    HistoryEntry.vue       # карточка записи: форматированный рендер (parseTaggedString), дата, удаление и вставка в окно ввода (кнопка «стрелочка вверх», inline SVG) через popover-подтверждения
    editorFormat.ts        # ЧИСТАЯ логика toggle-форматирования (Range API, без Vue/execCommand)
    editorCopy.ts          # serializeEditor/serializeRange (DOM → tagged-строка) + copyToClipboard
    editorPaste.ts         # parseTaggedString (tagged → DOM) + normalizePastedHtml (санитизация HTML)
    editorLink.ts          # ЧИСТАЯ логика ссылок на серверы: константы 97…111, сборка/парсинг тега <link=500&500&{N}>
    history.ts             # ЧИСТАЯ логика истории: localStorage (ключ 'ad-editor:history'), до 50 записей, формат даты
  stores/counter.ts        # ОСТАТОК шаблона, не используется (pinia в deps, но в main.ts не подключён)
  __tests__/               # editorFormat (26), editorPaste (36), editorCopy (32), editorLink (14), history (13), TextEditor (35), HistoryPanel (11), App (8)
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
| 1 — Каркас и layout (mobile-first, ≥768px две колонки) | ✅ готов (App.vue, тёмная тема, safe-area) |
| 2 — Окно ввода + тулбар (Range API, не execCommand) | ✅ готов (TextEditor.vue + editorFormat.ts) |
| 3 — Кнопка «Копировать» (tagged-строка, clipboard + fallback, ElMessage) | ✅ готов (editorCopy.ts) |
| 4б — Ссылки на серверы (селект 97…111, `<link=500&500&{N}>…</link>`, round-trip copy/paste) | ✅ готов (editorLink.ts + селект в TextEditor.vue) |
| 4 — Native copy (обработчик `copy` на contenteditable → tagged-строка) | ✅ готов (TextEditor.vue `@copy` + serializeRange в editorCopy.ts) |
| 5 — История записей (localStorage, до 50, запись после копирования, удаление с подтверждением) | ✅ готов (history.ts + HistoryPanel.vue + HistoryEntry.vue) |
| 5+ — Вставка записи истории в окно ввода (кнопка «стрелочка вверх», подтверждение «Вставить текст в окно ввода?») | ✅ готов (HistoryEntry → HistoryPanel → App → TextEditor.insertFromHistory) |
| 6 — Mobile-first полировка + проверки на устройствах | ✅ код готов, закоммичен (d1feb53); **ожидает проверки на реальных устройствах** |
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
  битый JSON при чтении → `[]`. Десктоп: колонка истории с прокруткой
  (`.history-panel`, фикс. 640px, `max-height` + `overflow-y: auto`).

### Mobile-first полировка (Этап 6) — закоммичено (d1feb53), устройства не проверены

Проверки на реальных iOS/Android и macOS/Windows-браузерах в этой среде выполнить
нельзя — сделана CSS/раскладочная часть + чек-лист ручной проверки (ниже).

- **Раскладка «страница не прокручивается при вводе»** (App.vue): `.app` —
  `height: 100dvh` (+ `min-height: 100vh/dvh` как fallback), `overflow: auto`
  (предохранитель для коротких экранов); `.app-main` — `overflow: auto`;
  `.editor-panel` — `flex: 1 1 auto; min-height: 0` (сжимается с клавиатурой,
  прокручивает `.editor-content`); `.history-panel` — `flex: 0 0 auto;
  max-height: 45dvh; overflow-y: auto; overscroll-behavior: contain`.
  Десктопный блок `@media (min-width: 768px)` перекрывает эти значения как раньше.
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
  (на iOS `dvh` НЕ сжимается с клавиатурой — проверить, что панель истории не
  перекрывает вводимый текст; при необходимости прокрутить `.app-main` вручную);
  выделение текста (долгое нажатие → «Выделить всё») — системная подсветка
  выделения на iOS не перекрывается `::selection` (known issue), проверить
  читаемость; автозамена/автозаглавные не мешают вводу; кнопки тулбара и
  «Копировать» нажимаются без зума.
- Android Chrome: с клавиатурой (`interactive-widget=resizes-content`)
  layout-viewport сжимается — страница не растёт, прокрутка внутри панелей;
  подсветка выделения — наш `::selection` (полупрозрачный синий).
- DevTools viewport (любой браузер): iPhone SE / iPad / Android пресеты —
  раскладка не ломается, нет горизонтального скролла, тулбар переносится.
- Десктоп: Chrome/Safari/Firefox/Edge на macOS/Windows — две колонки ≥768px,
  прокрутка панелей, Ctrl/Cmd+C, focus-visible-обводки с клавиатуры.

### GitHub Pages deploy (Этап 7) — закоммичен и запушен; первый прогон упал на lockfile, фикс запушен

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
- Репозиторий **публичный**, ветка по умолчанию `main` — Pages на бесплатном
  плане доступен.
- **Однократно вручную** (без gh CLI из этой среды не сделать): Settings →
  Pages → Build and deployment → **Source: «GitHub Actions»**. Без этого
  первый прогон workflow упадёт с ошибкой конфигурации Pages.
- URL после деплоя: `https://stayacid.github.io/ad-editor/`. Проверка (пункт 3
  плана): после прогона Actions открыть URL, протестировать форматирование,
  вставку ссылки, копирование, историю.

## Незакоммиченные изменения (вставка истории + фикс переноса строк, тесты зелёные)

Этапы 4б, 5, 4 (native copy), 6 и 7 **закоммичены и запушены**: `add server
select` (23845bd), `add history` (9e96589), `add native copy` (f31d2ae),
`add mobile optimization` (d1feb53), `add deploy` (dedcf3a), `run pipeline`
(e092ede), `fix yarn.lock` (471f64e — дописан пропущенный паттерн
`@vue/devtools-api@^8.2.1` в yarn.lock + engines `^22.22.2 || >=24.15.0`).
Первый прогон Pages workflow (e092ede) упал на `yarn install --frozen-lockfile`
— после пуша 471f64e CI должен пройти; статус проверить в Actions и на URL.

Фикс тулбара (mobile) закоммичен: `e7362ba move toolbar down` (тулбар перенесён
под окно ввода: `border-bottom`→`border-top`, скругление верхних углов переехало
на `.editor-content`) + тест порядка в `src/__tests__/TextEditor.spec.ts`.

Незакоммичены две фичи (обе с зелёными тестами):

1. **Вставка записи истории в окно ввода**: `TextEditor.vue` (exposed
   `insertFromHistory`), `HistoryEntry.vue` (кнопка «стрелочка вверх» +
   popover-подтверждение, эмит `restore`), `HistoryPanel.vue` (ре-эмит
   `restore`), `App.vue` (editorRef + `onRestoreRecord`), тесты (+7: TextEditor 3,
   HistoryPanel 3, App 1).
2. **Фикс переноса строк (Enter → `<br>`)**: `TextEditor.vue` (`insertLineBreak` +
   `onEditorBeforeInput` — перехват `beforeinput` с `inputType 'insertParagraph'`,
   Range API), тесты (+6: TextEditor). Раньше браузер оборачивал 2-ю и
   последующие строки в `<div>`, а 1-я оставалась голым текстом — сериализация
   ломалась (1-я строка склеивалась со следующей). Теперь переносы едины: `<br>`
   в DOM, `\n` в tagged-формате.

Всего 181 тест зелёный; type-check/lint — чисто; `yarn build` — ок.

История коммитов (сверху вниз): `move toolbar down` → `fix yarn.lock` →
`run pipeline` → `add deploy` →
`add mobile optimization` → `add native copy` → `add history` → `add server
select` → `fix paste bug` → `add paste formatting` → `add copy and clear
buttons` → `add color picker` → `fix apply on empty selection` → `rename
component` → `fix editor style appliance` → `add editor` → `add layout` →
`init` → `Initial commit`.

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

## Что, вероятно, дальше

**Все 7 этапов плана реализованы, закоммичены и запушены** (включая фикс
yarn.lock 471f64e и фикс тулбара e7362ba). Незакоммичены две фичи: «вставка
записи истории в окно ввода» (кнопка «стрелочка вверх» + подтверждение) и фикс
переноса строк (Enter → `<br>`) — закоммитить по согласованию с пользователем.
Осталось (вне кода):

1. Проверить прогон Pages workflow после 471f64e (Actions) и URL
   `https://stayacid.github.io/ad-editor/` (пункт 3 этапа 7).
2. Однократно, если ещё не сделано: Settings → Pages → Source: «GitHub Actions».
3. Ручная проверка на реальных устройствах (чек-лист этапа 6) — особенно
   тулбар под окном ввода: нативное меню выделения больше не перекрывает кнопки.