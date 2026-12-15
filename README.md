# ad-editor

WYSIWYG-редактор текста для игры **Z Route Redemption**.

Пользователь форматирует текст (жирный/курсив/зачёркнутый/подчёркнутый + цвет),
вставляет ссылки на серверы (97–111) и копирует результат в буфер обмена в виде
**tagged-строки** с тегами — её можно вставить в чат игры. Без бэкенда: статический
сайт для GitHub Pages.

## Возможности

- Форматирование: `B` / `I` / `S` / `U` + выбор цвета (3-символьный hex, `#fff`).
- Ссылки на серверы: селект в тулбаре (числа 97–111), при выборе вставляется
  `<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>`; в окне ввода — просто текст.
- Кнопка «Копировать» — tagged-строка в буфер обмена (+ toast-подтверждение);
  native-копирование (Ctrl/Cmd+C) тоже кладёт в буфер tagged-строку.
- Вставка из буфера: tagged-формат парсится обратно в форматирование и ссылки.
- История записей: после копирования запись сохраняется в `localStorage`
  (до 50, свежие сверху), отображается форматированно, удаляется с подтверждением.
- Mobile-first layout, тёмная тема: страница не прокручивается при вводе текста
  (панели прокручиваются внутри), тач-таргеты ≥44px, `16px`-шрифт в окне ввода
  (iOS не приближает страницу при фокусе).

## Формат копирования (tagged-строка)

| Что | Тег |
|---|---|
| Жирный / курсив / зачёркнутый / подчёркнутый | `<b>…</b>`, `<i>…</i>`, `<s>…</s>`, `<u>…</u>` |
| Цвет | `<#fff>Текст</color>` |
| Ссылка на сервер N (97–111) | `<link=500&500&N>[ССЫЛКА НА N СЕРВЕР]</link>` |
| Перенос строки | `\n` |

## Команды

```sh
yarn install     # установка зависимостей
yarn dev         # dev-сервер (URL: http://localhost:5173/ad-editor/ — см. «Деплой»)
yarn build       # type-check (vue-tsc) + vite build
yarn test:unit   # юнит-тесты (Vitest; добавить --run для разового прогона)
yarn lint        # oxlint + eslint
yarn format      # prettier
```

## Деплой

GitHub Pages через GitHub Actions (`.github/workflows/deploy.yml`): push в `main`
(или ручной запуск workflow) → `yarn install --frozen-lockfile` → `yarn build` →
публикация `dist` на Pages.

- URL: <https://stayacid.github.io/ad-editor/>
- Однократная настройка: **Settings → Pages → Build and deployment →
  Source: «GitHub Actions»** (без неё первый прогон workflow упадёт).
- В `vite.config.ts` задан `base: '/ad-editor/'` (имя репозитория) — поэтому
  dev-сервер и `yarn preview` тоже отдают сайт по пути `/ad-editor/`.

## Документация

- [PLAN.md](PLAN.md) — план работ по этапам (источник требований).
- [CONTEXT.md](CONTEXT.md) — состояние проекта, предметная модель, подводные камни.

## Стек

Vue 3 (`<script setup>`) + TypeScript + Vite + Element Plus (тёмная тема),
тесты — Vitest + jsdom + @vue/test-utils. Логика форматирования/сериализации
вынесена в чистые модули (`src/components/editorFormat.ts`, `editorCopy.ts`,
`editorPaste.ts`, `editorLink.ts`, `history.ts`) и покрыта тестами.