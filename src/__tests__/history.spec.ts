import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  addHistoryRecord,
  clearHistory,
  createRecordId,
  formatRecordDate,
  HISTORY_EXPORT_FORMAT,
  HISTORY_EXPORT_VERSION,
  HISTORY_STORAGE_KEY,
  importHistoryRecords,
  loadHistory,
  MAX_HISTORY_RECORDS,
  parseHistoryExport,
  removeHistoryRecord,
  saveHistory,
  serializeHistory,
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

describe('history — serializeHistory', () => {
  it('формирует JSON-конверт с format, version и записями', () => {
    const records = [makeRecord('1', 'запись', new Date(2026, 11, 14, 20, 36).getTime())]

    const parsed = JSON.parse(serializeHistory(records))

    expect(parsed).toEqual({
      format: HISTORY_EXPORT_FORMAT,
      version: HISTORY_EXPORT_VERSION,
      records,
    })
  })

  it('сериализует пустой список', () => {
    expect(JSON.parse(serializeHistory([]))).toEqual({
      format: HISTORY_EXPORT_FORMAT,
      version: HISTORY_EXPORT_VERSION,
      records: [],
    })
  })
})

describe('history — parseHistoryExport', () => {
  it('roundtrip: парсит конверт serializeHistory обратно в записи', () => {
    const old = makeRecord('1', 'старая', new Date(2026, 11, 13, 10, 0).getTime())
    const fresh = makeRecord('2', 'свежая', new Date(2026, 11, 14, 20, 36).getTime())

    const parsed = parseHistoryExport(serializeHistory([old, fresh]))

    expect(parsed).toEqual([fresh, old]) // свежие первыми
  })

  it('принимает голый массив записей без конверта', () => {
    const record = makeRecord('1', 'запись', Date.now())

    expect(parseHistoryExport(JSON.stringify([record]))).toEqual([record])
  })

  it('отбрасывает некорректные записи, валидные оставляет', () => {
    const good = makeRecord('1', 'нормальная запись', Date.now())
    const raw = JSON.stringify({
      format: HISTORY_EXPORT_FORMAT,
      version: HISTORY_EXPORT_VERSION,
      records: [good, null, { id: '2', text: 'без даты' }, { id: 3, text: 'числовой id' }],
    })

    expect(parseHistoryExport(raw)).toEqual([good])
  })

  it('бросает ошибку при некорректном JSON', () => {
    expect(() => parseHistoryExport('{не json')).toThrow('Файл не является корректным JSON')
  })

  it('бросает ошибку, если в конверте нет массива records', () => {
    expect(() => parseHistoryExport('{"foo": 1}')).toThrow('В файле нет списка записей')
  })

  it('бросает ошибку, если валидных записей нет вовсе', () => {
    expect(() => parseHistoryExport('{"records": []}')).toThrow(
      'В файле нет корректных записей истории',
    )
    expect(() => parseHistoryExport('[1, 2, null]')).toThrow(
      'В файле нет корректных записей истории',
    )
  })
})

describe('history — importHistoryRecords', () => {
  it('объединяет с существующими, дедуплицирует по id (существующая выигрывает)', () => {
    const existing = makeRecord('1', 'существующая', new Date(2026, 11, 13, 10, 0).getTime())
    saveHistory([existing])

    const duplicate = makeRecord('1', 'та же id, другой текст', Date.now())
    const fresh = makeRecord('2', 'новая из файла', new Date(2026, 11, 14, 20, 36).getTime())
    const records = importHistoryRecords([duplicate, fresh])

    expect(records).toHaveLength(2)
    expect(records[0]).toEqual(fresh) // свежая первой
    expect(records[1]).toEqual(existing) // дубликат по id не затёр существующий
    expect(loadHistory()).toEqual(records)
  })

  it('сортирует объединённый список свежими первыми', () => {
    const old = makeRecord('1', 'старая', new Date(2026, 11, 10, 10, 0).getTime())
    saveHistory([old])
    const middle = makeRecord('2', 'средняя', new Date(2026, 11, 12, 10, 0).getTime())
    const fresh = makeRecord('3', 'свежая', new Date(2026, 11, 14, 10, 0).getTime())

    const records = importHistoryRecords([fresh, middle])

    expect(records.map((record) => record.id)).toEqual(['3', '2', '1'])
  })

  it('обрезает до MAX_HISTORY_RECORDS, вытесняя старые', () => {
    const base = new Date(2026, 11, 1, 10, 0).getTime()
    const existing = Array.from({ length: MAX_HISTORY_RECORDS - 2 }, (_, i) =>
      makeRecord(`e${i}`, `существующая ${i}`, base + i * 1000),
    )
    saveHistory(existing)

    const incoming = Array.from({ length: 5 }, (_, i) =>
      makeRecord(`i${i}`, `из файла ${i}`, base + (MAX_HISTORY_RECORDS + i) * 1000),
    )
    const records = importHistoryRecords(incoming)

    expect(records).toHaveLength(MAX_HISTORY_RECORDS)
    // Все 5 импортированных свежее существующих — наверху.
    expect(records.slice(0, 5).map((record) => record.id)).toEqual(['i4', 'i3', 'i2', 'i1', 'i0'])
    // Самая старая существующая вытеснена.
    expect(records.some((record) => record.id === 'e0')).toBe(false)
    expect(loadHistory()).toEqual(records)
  })
})
