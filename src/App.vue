<script setup lang="ts">
// Этап 1 — каркас и layout (mobile-first).
// Этап 2 — WYSIWYG-редактор (TextEditor.vue).
// Этап 5 — история записей: записи хранятся в localStorage (history.ts) и
// создаются после успешного копирования текста (TextEditor эмитит `copied`).
// Вставка записи из истории в окно ввода: кнопка «стрелочка вверх» в
// HistoryEntry (с подтверждением) → App.vue вызывает TextEditor.insertFromHistory.
// Экспорт/импорт истории в .json: serializeHistory/parseHistoryExport/
// importHistoryRecords из history.ts.
// Разделы переключаются вкладками в шапке (без роутера, v-show): «Окно ввода»
// (главная — редактор на всю высоту) и «История» (список; кнопки импорта/
// экспорта .json видны только на этой вкладке). При вставке записи из истории
// — авто-переключение на окно ввода.

import { ElMessage } from 'element-plus'
import { ref } from 'vue'

import TextEditor from './components/TextEditor.vue'
import HistoryPanel from './components/HistoryPanel.vue'
import {
  addHistoryRecord,
  importHistoryRecords,
  loadHistory,
  parseHistoryExport,
  removeHistoryRecord,
  serializeHistory,
  type HistoryRecord,
} from './components/history'

// Источник истины — localStorage; ref — зеркало для рендеринга.
const records = ref<HistoryRecord[]>(loadHistory())

// Активная вкладка (переключение по v-show, без роутера): 'editor' — главная.
const activeTab = ref<'editor' | 'history'>('editor')

// Template ref на редактор: вставка записи истории (exposed insertFromHistory).
const editorRef = ref<InstanceType<typeof TextEditor> | null>(null)

/** TextEditor успешно скопировал текст — добавляем запись в историю. */
function onCopied(tagged: string): void {
  records.value = addHistoryRecord(tagged)
}

/** Пользователь подтвердил удаление записи в поповере. */
function onRemoveRecord(id: string): void {
  records.value = removeHistoryRecord(id)
}

/**
 * Пользователь подтвердил вставку записи в окно ввода (кнопка «стрелочка
 * вверх» в HistoryEntry). Содержимое окна заменяется на текст записи;
 * новая запись истории НЕ создаётся — записи появляются только после
 * копирования. После вставки — авто-переключение на вкладку «Окно ввода».
 */
function onRestoreRecord(record: HistoryRecord): void {
  editorRef.value?.insertFromHistory(record.text)
  activeTab.value = 'editor'
}

// ---- Экспорт/импорт истории в .json (кнопки в шапке) ----

// Template ref на скрытый file input импорта (открывается кнопкой «Импорт»).
const importInputRef = ref<HTMLInputElement | null>(null)

/** Выгрузка истории в .json: Blob → временная ссылка <a download> → клик. */
function onExportHistory(): void {
  if (records.value.length === 0) return

  const blob = new Blob([serializeHistory(records.value)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `ad-editor-history-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)

  ElMessage({ message: 'История выгружена в файл', type: 'success' })
}

/** Кнопка «Импорт» — открывает выбор файла. */
function onImportClick(): void {
  importInputRef.value?.click()
}

/**
 * Файл выбран: парсим (parseHistoryExport бросает Error с сообщением для
 * ElMessage), объединяем с текущей историей (дедуп по id) и обновляем
 * records. value сбрасывается, чтобы повторный выбор того же файла снова
 * вызывал change.
 */
async function onImportFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  try {
    const incoming = parseHistoryExport(await file.text())
    const before = records.value.length
    records.value = importHistoryRecords(incoming)
    const added = records.value.length - before
    ElMessage({
      message: added > 0 ? `Импортировано записей: ${added}` : 'Все записи уже есть в истории',
      type: 'success',
    })
  } catch (error) {
    ElMessage({
      message: error instanceof Error ? error.message : 'Не удалось импортировать файл',
      type: 'error',
    })
  }
}
</script>

<template>
  <div class="app">
    <header class="app-header">
      <!-- Вкладки разделов: переключение по v-show (без роутера). -->
      <div class="app-header-tabs" role="tablist" aria-label="Разделы">
        <button
          id="tab-editor"
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'editor' }"
          role="tab"
          :aria-selected="activeTab === 'editor'"
          aria-controls="panel-editor"
          @click="activeTab = 'editor'"
        >
          Окно ввода
        </button>
        <button
          id="tab-history"
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'history' }"
          role="tab"
          :aria-selected="activeTab === 'history'"
          aria-controls="panel-history"
          @click="activeTab = 'history'"
        >
          История
        </button>
      </div>

      <!-- Экспорт/импорт истории в .json: видны только на вкладке «История».
           На мобильных — только иконки. -->
      <div v-show="activeTab === 'history'" class="app-header-actions">
        <input
          ref="importInputRef"
          type="file"
          class="app-import-input"
          accept=".json,application/json"
          tabindex="-1"
          @change="onImportFileChange"
        />
        <button
          type="button"
          class="header-btn header-btn-import"
          title="Загрузить историю из файла .json"
          aria-label="Загрузить историю из файла"
          @click="onImportClick"
        >
          <!-- Иконка «загрузка» (стрелка вверх в лоток) — inline SVG, без зависимостей. -->
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M8 9.5v-7M4.75 5.75 8 2.5l3.25 3.25M2.5 11v2.5h11V11"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="header-btn-label">Импорт</span>
        </button>
        <button
          type="button"
          class="header-btn header-btn-export"
          title="Выгрузить историю в файл .json"
          aria-label="Выгрузить историю в файл"
          :disabled="records.length === 0"
          @click="onExportHistory"
        >
          <!-- Иконка «выгрузка» (стрелка вниз в лоток) — inline SVG, без зависимостей. -->
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M8 2.5v7M4.75 6.25 8 9.5l3.25-3.25M2.5 11v2.5h11V11"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="header-btn-label">Экспорт</span>
        </button>
      </div>
    </header>

    <main class="app-main">
      <!-- Этап 2: contenteditable-окно ввода и тулбар — главная вкладка,
           на всю высоту под шапкой. -->
      <section
        id="panel-editor"
        v-show="activeTab === 'editor'"
        class="editor-panel"
        role="tabpanel"
        aria-labelledby="tab-editor"
      >
        <TextEditor ref="editorRef" @copied="onCopied" />
      </section>

      <!-- Этап 5: список истории записей (localStorage) — отдельная вкладка;
           заголовок не дублирует кнопку вкладки. -->
      <aside
        id="panel-history"
        v-show="activeTab === 'history'"
        class="history-panel"
        role="tabpanel"
        aria-labelledby="tab-history"
      >
        <HistoryPanel :records="records" @remove="onRemoveRecord" @restore="onRestoreRecord" />
      </aside>
    </main>
  </div>
</template>

<style>
/* Глобальные стили: тёмная тема по умолчанию */
:root {
  color-scheme: dark;
  --page-bg: #0e0f13;
  --panel-bg: #16181f;
  --panel-hover: #1c1f28;
  --border: #262a35;
  --border-dashed: #2f3442;
  --text: #e6e8ee;
  --text-muted: #9298a6;
  --accent: #3b82f6;
  --shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#app {
  height: 100%;
}

body {
  margin: 0;
  background: var(--page-bg);
  color: var(--text);
  font-family:
    system-ui,
    -apple-system,
    'Segoe UI',
    Roboto,
    sans-serif;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  /* Этап 6: iOS не должна «раздувать» текст в альбомной ориентации. */
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}

/*
 * Этап 6: выделение текста в тёмной теме — системный цвет плохо читается,
 * задаём полупрозрачный акцентный. На iOS Safari ::selection не поддерживается
 * (системная подсветка выделения) — это known issue, проверяется на устройстве.
 */
::selection {
  background: rgba(59, 130, 246, 0.45);
}

.app {
  min-height: 100vh; /* fallback для браузеров без dvh */
  min-height: 100dvh;
  /*
   * Этап 6: страница не прокручивается при вводе текста — приложение занимает
   * ровно вьюпорт, а прокручиваются внутренние панели (.editor-content и
   * .history-panel). overflow: auto — предохранитель для очень коротких экранов.
   */
  height: 100dvh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: env(safe-area-inset-top) calc(1rem + env(safe-area-inset-right))
    env(safe-area-inset-bottom) calc(1rem + env(safe-area-inset-left));
}

.app-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding-top: 0.5rem;
}

/* ---- Вкладки разделов (сегментированный контрол) ---- */

.app-header-tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.25rem;
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  flex-shrink: 0;
}

.tab-btn {
  /* 44px тач-таргет (iOS HIG / WCAG 2.5.5). */
  min-height: 2.75rem;
  padding: 0.5rem 0.875rem;
  border: none;
  border-radius: 0.5rem;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.tab-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.tab-btn.active {
  background: var(--accent);
  color: #fff;
}

/* ---- Экспорт/импорт истории в .json (кнопки в шапке) ---- */

.app-header-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

/* Скрытый file input: открывается программно кнопкой «Импорт». */
.app-import-input {
  display: none;
}

.header-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  /* Этап 6: 44px тач-таргет (iOS HIG / WCAG 2.5.5). */
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0.5rem;
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  color: var(--text);
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.header-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.header-btn:hover:not(:disabled) {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.header-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

/* Mobile-first: на мобильных — только иконка, подпись — на десктопе
 * (в media 768px ниже). */
.header-btn-label {
  display: none;
  font-size: 0.875rem;
  font-weight: 500;
}

.app-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 0;
  /*
   * Этап 6: прокрутку дают внутренние панели, а не страница. auto —
   * предохранитель: при открытой клавиатуре на низких экранах .app-main
   * прокрутится внутри, не трогая страницу.
   */
  overflow: auto;
}

.editor-panel {
  /*
   * Этап 6 (mobile-first): панель ввода занимает всё доступное место и
   * сжимается при открытой клавиатуре; прокручивается .editor-content.
   */
  flex: 1 1 auto;
  min-height: 0;
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 1rem;
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
}

.editor-placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--text-muted);
  font-size: 0.9375rem;
  text-align: center;
  padding: 2.5rem 1rem;
}

.editor-placeholder-icon {
  font-size: 2rem;
  opacity: 0.55;
}

.history-panel {
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 1rem;
  box-shadow: var(--shadow);
  padding: 0.75rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  /*
   * Вкладка «История» занимает всё доступное место под шапкой и прокручивается
   * внутри; overscroll-behavior не даёт прокрутке «перетекать» на страницу.
   */
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* ---- Desktop ---- */

@media (min-width: 768px) {
  .app {
    gap: 1rem;
  }

  .app-header {
    padding-top: 1rem;
  }

  /* На десктопе у кнопок шапки показываем подписи. */
  .header-btn {
    padding: 0.5rem 0.875rem;
  }

  .header-btn-label {
    display: inline;
  }
}

/* Тонкие тёмные скроллбары */
.editor-panel::-webkit-scrollbar,
.history-panel::-webkit-scrollbar {
  width: 8px;
}

.editor-panel::-webkit-scrollbar-thumb,
.history-panel::-webkit-scrollbar-thumb {
  background: var(--border-dashed);
  border-radius: 8px;
}

.editor-panel::-webkit-scrollbar-track,
.history-panel::-webkit-scrollbar-track {
  background: transparent;
}

/* Этап 6: для пользователей с prefers-reduced-motion отключаем анимации. */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
  }
}
</style>
