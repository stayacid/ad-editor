<script setup lang="ts">
// Этап 1 — каркас и layout (mobile-first).
// Этап 2 — WYSIWYG-редактор (TextEditor.vue).
// Этап 5 — история записей: записи хранятся в localStorage (history.ts) и
// создаются после успешного копирования текста (TextEditor эмитит `copied`).

import { ref } from 'vue'

import TextEditor from './components/TextEditor.vue'
import HistoryPanel from './components/HistoryPanel.vue'
import {
  addHistoryRecord,
  loadHistory,
  removeHistoryRecord,
  type HistoryRecord,
} from './components/history'

// Источник истины — localStorage; ref — зеркало для рендеринга.
const records = ref<HistoryRecord[]>(loadHistory())

/** TextEditor успешно скопировал текст — добавляем запись в историю. */
function onCopied(tagged: string): void {
  records.value = addHistoryRecord(tagged)
}

/** Пользователь подтвердил удаление записи в поповере. */
function onRemoveRecord(id: string): void {
  records.value = removeHistoryRecord(id)
}
</script>

<template>
  <div class="app">
    <header class="app-header">
      <div class="app-logo" aria-hidden="true">Z</div>
      <div class="app-header-text">
        <h1 class="app-title">Z Route Redemption</h1>
        <p class="app-subtitle">Редактор текста</p>
      </div>
    </header>

    <main class="app-main">
      <!-- Этап 2: contenteditable-окно ввода и тулбар -->
      <section class="editor-panel" aria-label="Окно ввода текста">
        <TextEditor @copied="onCopied" />
      </section>

      <!-- Этап 5: список истории записей (localStorage) -->
      <aside class="history-panel" aria-label="История записей">
        <h2 class="history-title">История</h2>
        <HistoryPanel :records="records" @remove="onRemoveRecord" />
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
}

.app {
  min-height: 100dvh;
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

.app-logo {
  width: 2.5rem;
  height: 2.5rem;
  flex-shrink: 0;
  border-radius: 0.75rem;
  background: var(--accent);
  color: #fff;
  font-size: 1.35rem;
  font-weight: 700;
  display: grid;
  place-items: center;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.45);
}

.app-title {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.25;
}

.app-subtitle {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.app-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 0;
}

.editor-panel {
  flex: 0 0 auto;
  background: var(--panel-bg);
  border: 1px solid var(--border);
  border-radius: 1rem;
  box-shadow: var(--shadow);
  min-height: 16rem;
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
  min-height: 8rem;
}

.history-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text);
}

/* ---- Desktop: слева ввод, справа прокручиваемая история ---- */

@media (min-width: 768px) {
  .app {
    gap: 1rem;
  }

  .app-header {
    padding-top: 1rem;
  }

  .app-main {
    flex-direction: row;
    align-items: flex-start;
  }

  .editor-panel {
    flex: 1;
    min-height: calc(100dvh - 7.5rem);
    max-height: calc(100dvh - 7.5rem);
    overflow-y: auto;
  }

  .history-panel {
    flex: 0 0 640px;
    max-height: calc(100dvh - 7.5rem);
    overflow-y: auto;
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
</style>
