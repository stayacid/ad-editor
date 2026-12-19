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

// ---- Экспорт/импорт истории в .json (кнопки в шапке App.vue) ----

/** Имя формата и версия файла экспорта (конверт, см. serializeHistory). */
export const HISTORY_EXPORT_FORMAT = 'ad-editor-history'
export const HISTORY_EXPORT_VERSION = 1

/**
 * Сериализует историю в JSON-строку для выгрузки в файл.
 *
 * Файл — конверт `{ format, version, records }`: имя формата защищает от
 * импорта посторонних JSON-файлов, версия — от смены схемы записей.
 */
export function serializeHistory(records: HistoryRecord[]): string {
  return JSON.stringify(
    {
      format: HISTORY_EXPORT_FORMAT,
      version: HISTORY_EXPORT_VERSION,
      records,
    },
    null,
    2,
  )
}

/**
 * Парсит файл экспорта: принимает конверт `{ records }` и голый массив
 * записей. Некорректные записи отбрасываются (валидация — та же
 * isValidRecord, что и при чтении localStorage). Ошибка бросается только
 * если JSON некорректен или валидных записей нет вовсе — сообщение
 * предназначено для показа в ElMessage.
 */
export function parseHistoryExport(raw: string): HistoryRecord[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Файл не является корректным JSON')
  }

  const list: unknown =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)['records']
      : parsed

  if (!Array.isArray(list)) {
    throw new Error('В файле нет списка записей')
  }

  const records = list.filter(isValidRecord)
  if (records.length === 0) {
    throw new Error('В файле нет корректных записей истории')
  }

  return records.sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * Импортирует записи в историю: объединяет с существующими (не заменяет),
 * дедуплицирует по id — существующая запись с тем же id выигрывает,
 * сортирует свежие первыми, обрезает до MAX_HISTORY_RECORDS и сохраняет.
 * Возвращает новый список (для обновления records в App.vue).
 */
export function importHistoryRecords(incoming: HistoryRecord[]): HistoryRecord[] {
  const existing = loadHistory()
  const existingIds = new Set(existing.map((record) => record.id))
  const merged = [...existing, ...incoming.filter((record) => !existingIds.has(record.id))]
  merged.sort((a, b) => b.createdAt - a.createdAt)

  const records = merged.slice(0, MAX_HISTORY_RECORDS)
  saveHistory(records)
  return records
}
