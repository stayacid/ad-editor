<script setup lang="ts">
import HistoryEntry from './HistoryEntry.vue'
import type { HistoryRecord } from './history'

/**
 * Список истории записей (Этап 5, вариант A).
 *
 * Компонент презентационный: список записей приходит пропсом (App.vue
 * загружает его из localStorage через history.ts), удаление подтверждается
 * в поповере каждой записи (HistoryEntry.vue) и эмитится наверх как `remove`
 * с id записи; вставка записи в окно ввода (кнопка «стрелочка вверх»)
 * эмитится наверх как `restore` с записью. Пустое состояние — «Пока пусто —
 * записи появятся после копирования текста».
 */

defineProps<{ records: HistoryRecord[] }>()
defineEmits<{
  remove: [id: string]
  restore: [record: HistoryRecord]
}>()
</script>

<template>
  <div class="history-list">
    <p v-if="records.length === 0" class="history-empty">
      Пока пусто — записи появятся после копирования текста.
    </p>
    <HistoryEntry
      v-for="record in records"
      :key="record.id"
      :record="record"
      @remove="$emit('remove', $event)"
      @restore="$emit('restore', $event)"
    />
  </div>
</template>

<style scoped>
.history-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.history-empty {
  margin: 0;
  padding: 1.25rem 0.75rem;
  color: var(--text-muted);
  font-size: 0.875rem;
  text-align: center;
  background: var(--panel-hover);
  border: 1px dashed var(--border-dashed);
  border-radius: 0.75rem;
}
</style>
