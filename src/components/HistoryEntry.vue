<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import { parseTaggedString } from './editorPaste'
import { formatRecordDate, type HistoryRecord } from './history'

/**
 * Одна запись истории (Этап 5).
 *
 * Содержимое рендерится форматированным DOM: tagged-строка парсится
 * parseTaggedString (обратная операция serializeEditor — см. editorPaste.ts),
 * поэтому <b>/<i>/<s>/<u>, цвет, переносы строк и ссылки на серверы
 * отображаются так же, как в окне ввода.
 *
 * Удаление — через popover-подтверждение по образцу popover «Очистить?»
 * в TextEditor.vue: кнопка 🗑️ → «Удалить запись?» → Да/Нет. По «Да»
 * компонент эмитит `remove` с id записи; фактическое удаление из
 * localStorage выполняет родитель (App.vue через history.ts).
 *
 * Кнопка «стрелочка вверх» (в футере, рядом с удалением): popover-
 * подтверждение «Вставить текст в окно ввода?» → Да/Нет. По «Да»
 * компонент эмитит `restore` с записью; App.vue заменяет содержимое
 * окна ввода на текст записи (TextEditor.insertFromHistory). Новая
 * запись истории при этом НЕ создаётся: записи появляются только после
 * копирования.
 */

const props = defineProps<{ record: HistoryRecord }>()
const emit = defineEmits<{
  remove: [id: string]
  restore: [record: HistoryRecord]
}>()

const contentRef = ref<HTMLElement | null>(null)
const confirmVisible = ref(false)
const restoreConfirmVisible = ref(false)

function renderContent(): void {
  const el = contentRef.value
  if (el === null) return
  el.replaceChildren(parseTaggedString(props.record.text))
}

onMounted(renderContent)
watch(() => props.record.text, renderContent)

function onCancelRemove(): void {
  confirmVisible.value = false
}

function onConfirmRemove(): void {
  confirmVisible.value = false
  emit('remove', props.record.id)
}

function onCancelRestore(): void {
  restoreConfirmVisible.value = false
}

function onConfirmRestore(): void {
  restoreConfirmVisible.value = false
  emit('restore', props.record)
}
</script>

<template>
  <div class="history-entry">
    <div ref="contentRef" class="history-entry-content" />
    <div class="history-entry-footer">
      <span class="history-entry-date">{{ formatRecordDate(record.createdAt) }}</span>
      <div class="history-entry-actions">
        <!--
          Вставка записи в окно ввода: подтверждение обязательно — вставка
          заменяет текущее содержимое окна. Иконка — inline SVG «стрелочка
          вверх» (без новой зависимости).
        -->
        <el-popover
          v-model:visible="restoreConfirmVisible"
          placement="top"
          :width="220"
          trigger="click"
        >
          <template #reference>
            <button
              type="button"
              class="history-entry-restore"
              title="Вставить текст в окно ввода"
              aria-label="Вставить текст в окно ввода"
            >
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
                <path
                  d="M8 13V3M3.5 7.5 8 3l4.5 4.5"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </template>
          <div class="history-entry-restore-confirm">
            <p class="history-entry-restore-confirm-text">Вставить текст в окно ввода?</p>
            <div class="history-entry-restore-confirm-actions">
              <button
                type="button"
                class="history-entry-restore-confirm-cancel"
                @click="onCancelRestore"
              >
                Нет
              </button>
              <button
                type="button"
                class="history-entry-restore-confirm-ok"
                @click="onConfirmRestore"
              >
                Да
              </button>
            </div>
          </div>
        </el-popover>

        <el-popover v-model:visible="confirmVisible" placement="top" :width="220" trigger="click">
          <template #reference>
            <button
              type="button"
              class="history-entry-delete"
              title="Удалить запись"
              aria-label="Удалить запись"
            >
              🗑️
            </button>
          </template>
          <div class="history-entry-confirm">
            <p class="history-entry-confirm-text">Удалить запись?</p>
            <div class="history-entry-confirm-actions">
              <button type="button" class="history-entry-confirm-cancel" @click="onCancelRemove">
                Нет
              </button>
              <button type="button" class="history-entry-confirm-ok" @click="onConfirmRemove">
                Да
              </button>
            </div>
          </div>
        </el-popover>
      </div>
    </div>
  </div>
</template>

<style scoped>
.history-entry {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.625rem 0.75rem;
  background: var(--panel-hover);
  border: 1px solid var(--border);
  border-radius: 0.75rem;
}

.history-entry-content {
  color: var(--text);
  font-size: 0.875rem;
  line-height: 1.45;
  /* Длинные tagged-строки без пробелов не должны ломать карточку. */
  overflow-wrap: anywhere;
}

.history-entry-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.history-entry-date {
  color: var(--text-muted);
  font-size: 0.75rem;
}

/* Группа кнопок в футере (вставка + удаление) */
.history-entry-actions {
  display: flex;
  align-items: center;
  gap: 0.125rem;
}

/* Кнопка «стрелочка вверх» — вставка записи в окно ввода */
.history-entry-restore {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* Этап 6: тач-таргет ≥44px. */
  min-width: 44px;
  min-height: 44px;
  padding: 0.25rem;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  color: var(--text-muted);
  cursor: pointer;
  transition:
    background 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.history-entry-restore:hover {
  color: var(--accent);
  background: var(--panel-bg);
  border-color: var(--border);
}

.history-entry-restore:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.history-entry-delete {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* Этап 6: тач-таргет ≥44px. */
  min-width: 44px;
  min-height: 44px;
  padding: 0.25rem;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.15s ease,
    border-color 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.history-entry-delete:hover {
  background: var(--panel-bg);
  border-color: var(--border);
}

.history-entry-delete:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* ---- Popover-подтверждения (удаление и вставка; образец — «Очистить?» в TextEditor) ---- */

.history-entry-confirm-text,
.history-entry-restore-confirm-text {
  margin: 0 0 0.75rem;
  font-size: 0.875rem;
  color: var(--text);
}

.history-entry-confirm-actions,
.history-entry-restore-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.history-entry-confirm-cancel,
.history-entry-confirm-ok,
.history-entry-restore-confirm-cancel,
.history-entry-restore-confirm-ok {
  /* Этап 6: тач-таргет ≥44px и внутри поповера. */
  min-height: 44px;
  padding: 0.25rem 1rem;
  border-radius: 0.375rem;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--border);
  transition:
    opacity 0.15s ease,
    background 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.history-entry-confirm-cancel:focus-visible,
.history-entry-confirm-ok:focus-visible,
.history-entry-restore-confirm-cancel:focus-visible,
.history-entry-restore-confirm-ok:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.history-entry-confirm-cancel,
.history-entry-restore-confirm-cancel {
  background: transparent;
  color: var(--text-muted);
}

.history-entry-confirm-cancel:hover,
.history-entry-restore-confirm-cancel:hover {
  color: var(--text);
}

.history-entry-confirm-ok,
.history-entry-restore-confirm-ok {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.history-entry-confirm-ok:hover,
.history-entry-restore-confirm-ok:hover {
  background: #2f6fd6;
}
</style>
