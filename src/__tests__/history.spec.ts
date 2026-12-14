import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  addHistoryRecord,
  clearHistory,
  createRecordId,
  formatRecordDate,
  HISTORY_STORAGE_KEY,
  loadHistory,
  MAX_HISTORY_RECORDS,
  removeHistoryRecord,
  saveHistory,
  type HistoryRecord,
} from '../components/history'

function makeRecord(id: string, text: string, createdAt: number): HistoryRecord {
  return { id, text, createdAt }
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('history — loadHistory', () => {
  it('возвращает пустой список, если ключа нет', () => {
    expect(loadHistory()).toEqual([])
  })

  it('читает записи из localStorage, свежие первыми', () => {
    // В хранилище записи лежат в старом порядке — loadHistory сортирует.
    const old = makeRecord('1', 'старая', new Date(2026, 11, 13, 10, 0).getTime())
    const fresh = makeRecord('2', 'свежая', new Date(2026, 11, 14, 20, 36).getTime())
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([old, fresh]))

    expect(loadHistory()).toEqual([fresh, old])
  })

  it('возвращает пустой список при повреждённом JSON', () => {
    localStorage.setItem(HISTORY_STORAGE_KEY, '{не json')
    expect(loadHistory()).toEqual([])
  })

  it('возвращает пустой список, если в хранилище не массив', () => {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({ id: '1' }))
    expect(loadHistory()).toEqual([])
  })

  it('отбрасывает некорректные записи', () => {
    const good = makeRecord('1', 'нормальная запись', Date.now())
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        good,
        null,
        { id: '2', text: 'без даты' },
        { id: 3, text: 'числовой id', createdAt: Date.now() },
        { id: '4', text: 'NaN-дата', createdAt: null },
      ]),
    )

    expect(loadHistory()).toEqual([good])
  })
})

describe('history — addHistoryRecord', () => {
  it('добавляет запись первой и сохраняет в localStorage', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 14, 20, 36))

    const records = addHistoryRecord('<b>важно</b>')

    expect(records).toHaveLength(1)
    expect(records[0]?.text).toBe('<b>важно</b>')
    expect(records[0]?.createdAt).toBe(new Date(2026, 11, 14, 20, 36).getTime())
    expect(records[0]?.id).not.toBe('')
    // Запись реально ушла в localStorage.
    expect(loadHistory()).toEqual(records)
  })

  it('не теряет существующие записи и ставит новую первой', () => {
    const existing = makeRecord('1', 'существующая', new Date(2026, 11, 13, 10, 0).getTime())
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([existing]))

    const records = addHistoryRecord('новая')

    expect(records).toHaveLength(2)
    expect(records[0]?.text).toBe('новая')
    expect(records[1]?.id).toBe('1')
  })

  it('хранит не больше MAX_HISTORY_RECORDS записей, свежие первыми', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 14, 20, 36))

    let records = loadHistory()
    for (let i = 0; i < MAX_HISTORY_RECORDS + 5; i += 1) {
      records = addHistoryRecord(`запись ${i}`)
      vi.advanceTimersByTime(1000)
    }

    expect(records).toHaveLength(MAX_HISTORY_RECORDS)
    // Самая свежая — последней добавленная.
    expect(records[0]?.text).toBe(`запись ${MAX_HISTORY_RECORDS + 4}`)
    // Старые записи вытеснены: самая ранняя из оставшихся.
    expect(records[MAX_HISTORY_RECORDS - 1]?.text).toBe('запись 5')
    // В хранилище тот же обрезанный список.
    expect(loadHistory()).toEqual(records)
  })
})

describe('history — removeHistoryRecord', () => {
  it('удаляет запись по id и сохраняет результат', () => {
    const first = makeRecord('1', 'первая', 2)
    const second = makeRecord('2', 'вторая', 1)
    saveHistory([first, second])

    const records = removeHistoryRecord('1')

    expect(records).toEqual([second])
    expect(loadHistory()).toEqual([second])
  })

  it('неизвестный id: список не меняется', () => {
    const only = makeRecord('1', 'единственная', 1)
    saveHistory([only])

    expect(removeHistoryRecord('нет-такого')).toEqual([only])
    expect(loadHistory()).toEqual([only])
  })
})

describe('history — clearHistory', () => {
  it('удаляет ключ хранилища', () => {
    saveHistory([makeRecord('1', 'запись', 1)])
    expect(localStorage.getItem(HISTORY_STORAGE_KEY)).not.toBeNull()

    clearHistory()

    expect(localStorage.getItem(HISTORY_STORAGE_KEY)).toBeNull()
    expect(loadHistory()).toEqual([])
  })
})

describe('history — createRecordId', () => {
  it('генерирует уникальные непустые идентификаторы', () => {
    const ids = new Set(Array.from({ length: 100 }, () => createRecordId()))
    expect(ids.size).toBe(100)
  })
})

describe('history — formatRecordDate', () => {
  it('формирует строку «дд.мм.гггг, чч:мм» в локальной таймзоне', () => {
    // Дата сконструирована в локальной таймзоне — форматирование детерминировано.
    const createdAt = new Date(2026, 11, 14, 20, 36).getTime()
    expect(formatRecordDate(createdAt)).toBe('14.12.2026, 20:36')
  })
})
