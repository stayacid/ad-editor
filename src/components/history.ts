/**
 * История записей (Этап 5, вариант A).
 *
 * Записи хранятся в localStorage (per-браузер, per-пользователь) массивом,
 * не более MAX_HISTORY_RECORDS (50), свежие первыми. Запись создаётся после
 * УСПЕШНОГО копирования текста: TextEditor эмитит `copied` с tagged-строкой
 * (см. TextEditor.vue), App.vue добавляет запись через addHistoryRecord.
 *
 * Модуль — чистая логика без Vue, покрыта тестами (history.spec.ts).
 * localStorage может бросать (квота, приватный режим) — все чтения/записи
 * обёрнуты в try/catch: при сбое чтения возвращается пустой список, при сбое
 * записи ошибка игнорируется (актуальный список живёт в состоянии компонента).
 */

export interface HistoryRecord {
  /** Уникальный идентификатор записи (для удаления). */
  id: string
  /** Tagged-строка — результат копирования (см. editorCopy.serializeEditor). */
  text: string
  /** Момент создания, мс от эпохи (для сортировки и отображения даты). */
  createdAt: number
}

/** Ключ истории в localStorage. */
export const HISTORY_STORAGE_KEY = 'ad-editor:history'

/** Максимум хранимых записей (свежие первыми), по плану — 50. */
export const MAX_HISTORY_RECORDS = 50

/** Генерирует идентификатор записи: crypto.randomUUID или fallback. */
export function createRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Проверка записи из хранилища: данные могли быть повреждены вручную. */
function isValidRecord(value: unknown): value is HistoryRecord {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record['id'] === 'string' &&
    typeof record['text'] === 'string' &&
    typeof record['createdAt'] === 'number' &&
    Number.isFinite(record['createdAt'])
  )
}

/**
 * Читает историю из localStorage. Пустой список, если ключа нет, JSON
 * повреждён или это не массив; некорректные записи отбрасываются.
 * Результат отсортирован: свежие первыми.
 */
export function loadHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidRecord).sort((a, b) => b.createdAt - a.createdAt)
  } catch {
    return []
  }
}

/** Сохраняет список в localStorage. Сбой записи (квота) молча игнорируется. */
export function saveHistory(records: HistoryRecord[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records))
  } catch {
    // История — вспомогательная функция, не критичная к отказу.
  }
}

/**
 * Добавляет запись (свежую первой), обрезает список до MAX_HISTORY_RECORDS,
 * сохраняет и возвращает новый список.
 */
export function addHistoryRecord(text: string): HistoryRecord[] {
  const record: HistoryRecord = {
    id: createRecordId(),
    text,
    createdAt: Date.now(),
  }
  const records = [record, ...loadHistory()].slice(0, MAX_HISTORY_RECORDS)
  saveHistory(records)
  return records
}

/** Удаляет запись по id, сохраняет и возвращает новый список. Неизвестный id — список не меняется. */
export function removeHistoryRecord(id: string): HistoryRecord[] {
  const records = loadHistory().filter((record) => record.id !== id)
  saveHistory(records)
  return records
}

/** Полностью очищает историю. */
export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY)
  } catch {
    // См. saveHistory: отказ хранилища не критичен.
  }
}

/**
 * Форматирует дату записи для отображения: «14.12.2026, 20:36»
 * (локальная таймзона, ru-RU).
 */
export function formatRecordDate(createdAt: number): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(createdAt))
}
