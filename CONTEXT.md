# CONTEXT — состояние проекта ad-editor

> Файл-шпаргалка для быстрого входа в проект в новом диалоге.
> Полный план работ — в [PLAN.md](PLAN.md). Дата актуализации: 2026-12-11.

## Что это

WYSIWYG-редактор текста для игры **Z Route Redemption** (заказчик: stayacid).
Пользователь форматирует текст (жирный/курсив/зачёркнутый/подчёркнутый + цвет),
копирует его в буфер в виде **tagged-строки** с тегами, затем текст вставляется
в чат игры. Без бэкенда — статический сайт на GitHub Pages.

Репозиторий: `git@github.com:stayacid/ad-editor.git`, ветка `main`.

## Стек и команды

- Vue 3 (`<script setup>`) + TypeScript + Vite 8 + Element Plus (тёмная тема), yarn classic (1.22.22).
- Node: `^22.18.0 || >=24.12.0`. Тесты: Vitest 4 + jsdom + @vue/test-utils.
- Стиль: Prettier (`semi: false`, `singleQuote`, `printWidth: 100`), oxlint + eslint.

```sh
yarn dev          # dev-сервер
yarn build        # type-check (vue-tsc) + vite build
yarn test:unit    # vitest (добавлять --run для разового прогона)
yarn lint         # oxlint --fix + eslint --fix --cache
yarn format       # prettier --write src/
```

Проверено: `yarn test:unit --run` → **84 теста, 5 файлов, все зелёные** (2026-12-11).

## Карта файлов

```
src/
  main.ts                  # createApp + ElementPlus (полная установка + dark css-vars)
  App.vue                  # layout mobile-first: header, editor-panel, history-panel (заглушка)
  components/
    TextEditor.vue         # UI редактора: тулбар, contenteditable, кнопки «Копировать»/«Очистить»
    editorFormat.ts        # ЧИСТАЯ логика toggle-форматирования (Range API, без Vue/execCommand)
    editorCopy.ts          # serializeEditor (DOM → tagged-строка) + copyToClipboard
    editorPaste.ts         # parseTaggedString (tagged → DOM) + normalizePastedHtml (санитизация HTML)
  stores/counter.ts        # ОСТАТОК шаблона, не используется (pinia в deps, но в main.ts не подключён)
  __tests__/               # editorFormat (22), editorPaste (27), editorCopy (18), TextEditor (14), App (3)
PLAN.md                    # план работ по этапам (источник требований)
```

Логика намеренно отделена от Vue-компонента и покрыта тестами — новые правила
форматирования/сериализации добавлять в `editorFormat.ts`/`editorCopy.ts`/`editorPaste.ts`
и сразу тестировать, в `TextEditor.vue` — только проводка (refs, обработчики, UI).

## Ключевая предметная модель

### Tagged-формат (формат «Копировать»)
- Теги: `<b>…</b>`, `<i>…</i>`, `<s>…</s>`, `<u>…</u>`.
- Цвет: `<#fff>Текст</color>` — **трёхзначный** hex в открытии, закрывающий тег всегда `</color>`.
- Переносы строк: `\n` (сериализация: `<br>` и границы блочных элементов → `\n`, хвостовые `\n` отбрасываются).
- `serializeEditor` — прямая сериализация; `parseTaggedString` — её инверсия (устойчив к битым тегам: неизвестный `<` — текст, незакрытый тег закрывается в конце).

### Цвет — два формата, аккуратность
- План требует 3-символьный hex (`#fff`). Element Plus ColorPicker отдаёт 6-значный.
- `shortenHex`: оставляет 1-й, 3-й и 5-й символы (`#ff0000` → `#f00`).
- `normalizeHex`: валидирует `^#?[0-9a-fA-F]{3}|{6}$` и разворачивает в `#rrggbb` (для сравнения со `style.color`).
- При toggle цвета: ColorPicker → `shortenHex` → `normalizeHex` → сравнение с `styleColorToHex(span.style.color)` (браузер может отдать `rgb(...)`).
- Снятие цвета: если у span есть другие стили — снимается только `color`, иначе span раскрывается (unwrap).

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
- Вставка в позицию каретки: `insertFragmentAtCaret` (замещает выделение, если оно внутри редактора, иначе — в конец; каретка после вставленного).

## Состояние по этапам PLAN.md

| Этап | Статус |
|---|---|
| 1 — Каркас и layout (mobile-first, ≥768px две колонки) | ✅ готов (App.vue, тёмная тема, safe-area) |
| 2 — Окно ввода + тулбар (Range API, не execCommand) | ✅ готов (TextEditor.vue + editorFormat.ts) |
| 3 — Кнопка «Копировать» (tagged-строка, clipboard + fallback, ElMessage) | ✅ готов (editorCopy.ts) |
| 4 — Native copy (обработчик `copy` на contenteditable → tagged-строка) | ❌ **не сделан** — в TextEditor.vue нет `@copy` |
| 5 — История записей (localStorage, до 50, запись после копирования, удаление с подтверждением) | ❌ не сделан — в App.vue только заглушка «Пока пусто» |
| 6 — Mobile-first полировка + проверки на устройствах | ⚠️ частично (тач-таргеты ≥44px в CSS есть; реальных проверок не было) |
| 7 — GitHub Pages deploy (Actions workflow, `base: '/ad-editor/'`) | ❌ не сделан — нет `.github/`, нет `base` в vite.config.ts |

Детали из плана, важные для этапов 4–5:
- Запись в историю создаётся **после успешного копирования** текста.
- Хранилище: `localStorage`, массив, до 50 записей, свежие первыми. Отображение — форматированное (парсинг тегов → styled DOM, т.е. `parseTaggedString`).
- Удаление записи: кнопка с подтверждением через `ElPopover`/`ElMessageBox` (образец — popover «Очистить?» в TextEditor.vue).
- Десктоп: колонка истории с прокруткой (`max-height` + `overflow-y: auto`) — в App.vue уже заготовлено (`.history-panel`, фикс. 640px на десктопе).

## Незакоммиченные изменения (staged, тесты зелёные)

`git status`: staged — `TextEditor.vue`, `editorPaste.ts`, `TextEditor.spec.ts`.
Суть: **приоритет tagged-формата при вставке** — добавлена `looksLikeTaggedFormat`,
paste выбирает `parseTaggedString` вместо `normalizePastedHtml`, если text/plain
похож на tagged-формат (фикс: браузерная HTML-экранированная копия в text/html).
Коммита ещё нет — либо закоммитить, либо продолжить работу поверх.

История коммитов (сверху вниз): `add paste formatting` → `add copy and clear buttons` →
`add color picker` → `fix apply on empty selection` → `rename component` →
`fix editor style appliance` → `add editor` → `add layout` → `init`.

## Подводные камни (не переизобретать)

1. **jsdom `compareBoundaryPoints`**: в `rangeIntersectsNode` условие пересечения —
   `probe.compareBoundaryPoints(Range.END_TO_START, range) < 0 && …START_TO_END… > 0`
   (касание границей — не пересечение). Не «переписывать по интуиции» — там комментарий в коде.
2. **Пустые обёртки не сериализуются** (`<b></b>` → `''`), пустое выделение не даёт тегов — это осознанное поведение из фиксов «fix apply on empty selection».
3. **Placeholder** через `:empty` + `data-placeholder`; в `onEditorInput` при пустом `textContent` но непустом `innerHTML` делается `innerHTML = ''`, чтобы вернуть `:empty`.
4. **DOMParser realm**: в `editorPaste.appendNode` проверяется `nodeType`, а не `instanceof HTMLElement` (узлы из другого realm).
5. **Element Plus**: подключён целиком в `main.ts` (+ dark css-vars), в `index.html` уже `class="dark"` и `lang="ru"`. Компоненты доступны без импорта (`el-color-picker`, `el-popover`), но `ElMessage` импортируется явно.
6. **Pinia установлен, но не используется** (`stores/counter.ts` — мусор шаблона). Для истории (этап 5) можно либо чистый localStorage-модуль, либо pinia-store — решить с пользователем; шаблонный counter-стор можно удалить.
7. `package.json` name всё ещё `vue-project`, README — шаблонный. Косметика, не блокер.
8. Цвет в тулбаре: ColorPicker (6-значный) + кнопка «Применить»; дефолт `selectedColor = '#fff'`.
9. Кнопки тулбара: `@mousedown.prevent` — чтобы не терять выделение при клике.

## Что, вероятно, дальше

По порядку плана: **этап 4** (native copy event) → **этап 5** (история в localStorage) →
этап 7 (Pages deploy: `base: '/ad-editor/'` + GitHub Actions) → этапы 6 (полировка).
Перед началом — уточнить у пользователя, закоммитить ли staged-изменения.