import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'

import App from '../App.vue'
import {
  HISTORY_EXPORT_FORMAT,
  HISTORY_EXPORT_VERSION,
  HISTORY_STORAGE_KEY,
  loadHistory,
} from '../components/history'

// TextEditor использует <el-color-picker> из Element Plus; поповеры
// (подтверждение удаления) телепортируются в body — поэтому attachTo.
const mountApp = () =>
  mount(App, {
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
  })

type WriteText = (text: string) => Promise<void>

let clipboardDescriptor: PropertyDescriptor | undefined

function mockClipboard(writeText: WriteText): Mock<WriteText> {
  clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const fn = vi.fn<WriteText>(writeText)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: fn },
  })
  return fn
}

// Мок скачивания файла (экспорт истории): jsdom не реализует
// URL.createObjectURL и не даёт кликать <a download> — подменяем оба.
const cleanups: Array<() => void> = []

function mockDownload(): {
  createObjectURL: Mock<(obj: Blob) => string>
  revokeObjectURL: Mock<(url: string) => void>
  getBlob: () => Blob | undefined
  getAnchor: () => HTMLAnchorElement | null
} {
  let blob: Blob | undefined
  let anchor: HTMLAnchorElement | null = null

  const createObjectURL = vi.fn<(obj: Blob) => string>((obj: Blob) => {
    blob = obj
    return 'blob:mock-history'
  })
  const revokeObjectURL = vi.fn<(url: string) => void>()

  const hadCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  const hadRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
  cleanups.push(() => {
    if (hadCreate) Object.defineProperty(URL, 'createObjectURL', hadCreate)
    else Reflect.deleteProperty(URL, 'createObjectURL')
    if (hadRevoke) Object.defineProperty(URL, 'revokeObjectURL', hadRevoke)
    else Reflect.deleteProperty(URL, 'revokeObjectURL')
  })

  // Клик по ссылке перехватываем; сам <a download> handler добавляет в body
  // до клика — берём его из DOM (без алиасинга this).
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
    anchor = document.querySelector<HTMLAnchorElement>('a[download]')
  })
  cleanups.push(() => clickSpy.mockRestore())

  return {
    createObjectURL,
    revokeObjectURL,
    getBlob: () => blob,
    getAnchor: () => anchor,
  }
}

// Подставляет файл в скрытый input и симулирует выбор (change).
async function pickFile(wrapper: ReturnType<typeof mountApp>, file: File): Promise<void> {
  const input = wrapper.get('.app-import-input')
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
  await flushPromises()
}

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})

afterEach(() => {
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    clipboardDescriptor = undefined
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
  while (cleanups.length > 0) {
    cleanups.pop()?.()
  }
  document.body.innerHTML = ''
})

describe('App', () => {
  it('рендерит шапку с вкладками «Окно ввода» и «История»', () => {
    const wrapper = mountApp()
    expect(wrapper.findAll('.tab-btn').map((btn) => btn.text())).toEqual(['Окно ввода', 'История'])
    // Блок заголовка (app-header-text) удалён — вместо него вкладки.
    expect(wrapper.find('.app-header-text').exists()).toBe(false)
  })

  it('по умолчанию открыта вкладка «Окно ввода», история скрыта', () => {
    const wrapper = mountApp()
    // v-show: активная панель без inline-стиля, скрытая — display: none.
    expect(wrapper.get('.editor-panel').attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.get('.history-panel').attributes('style')).toContain('display: none')
    // Тулбар редактора — часть активной вкладки.
    expect(wrapper.get('.editor-panel').find('.editor-toolbar').exists()).toBe(true)
  })

  it('renders the history column with the empty state', () => {
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('История')
    expect(wrapper.text()).toContain('Пока пусто — записи появятся после копирования текста.')
  })

  it('после копирования запись появляется в истории и сохраняется в localStorage', async () => {
    mockClipboard(() => Promise.resolve())
    const wrapper = mountApp()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>важно</b>'
    // input активирует кнопку «Копировать» (пустое окно → задизейблена)
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    // Запись появилась в списке и отрендерилась форматированным DOM.
    const entries = wrapper.findAll('.history-entry')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.get('.history-entry-content').element.querySelector('b')?.textContent).toBe(
      'важно',
    )

    // И сохранена в localStorage (tagged-строка).
    const stored = loadHistory()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.text).toBe('<b>важно</b>')
  })

  it('native-копирование (Ctrl+C) создаёт запись истории', async () => {
    // Native-копирование не использует navigator.clipboard — буфер пишется
    // синхронно через clipboardData.setData, поэтому mockClipboard не нужен.
    const wrapper = mountApp()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>важно</b>'

    // Выделяем всё содержимое окна ввода и симулируем Ctrl/Cmd+C.
    const range = document.createRange()
    range.selectNodeContents(editor)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    const setData = vi.fn<(format: string, data: string) => void>()
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { setData, getData: (): string => '' },
    })
    editor.dispatchEvent(event)
    await flushPromises()

    // В буфер обмена кладётся tagged-строка.
    expect(setData).toHaveBeenCalledWith('text/plain', '<b>важно</b>')
    // Запись появилась в истории и сохранена в localStorage.
    expect(wrapper.findAll('.history-entry')).toHaveLength(1)
    const stored = loadHistory()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.text).toBe('<b>важно</b>')
  })

  it('история загружается из localStorage при монтировании', () => {
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'r1',
          text: '<i>курсив</i>',
          createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
        },
      ]),
    )
    const wrapper = mountApp()

    const entries = wrapper.findAll('.history-entry')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.get('.history-entry-content').element.querySelector('i')?.textContent).toBe(
      'курсив',
    )
  })

  it('после подтверждения удаления запись пропадает из списка и из хранилища', async () => {
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'r1',
          text: 'старая запись',
          createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
        },
      ]),
    )
    const wrapper = mountApp()

    await wrapper.get('.history-entry-delete').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Удалить запись?')

    const okBtn = document.querySelector<HTMLButtonElement>('.history-entry-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.findAll('.history-entry')).toHaveLength(0)
    expect(wrapper.text()).toContain('Пока пусто')
    expect(loadHistory()).toEqual([])
  })

  it('вставка записи из истории заменяет содержимое окна ввода и не создаёт новую запись', async () => {
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'r1',
          text: '<b>важно</b> и <#f00>красное</color>',
          createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
        },
      ]),
    )
    const wrapper = mountApp()

    // В окне ввода уже есть другой текст — вставка должна его заменить.
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<i>черновик</i>'

    await wrapper.get('.history-entry-restore').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Вставить текст в окно ввода?')

    const okBtn = document.querySelector<HTMLButtonElement>('.history-entry-restore-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    // Содержимое окна заменено на текст записи (форматирование разобрано).
    expect(editor.querySelector('i')).toBeNull()
    expect(editor.querySelector('b')?.textContent).toBe('важно')
    expect(editor.querySelector('span')?.textContent).toBe('красное')

    // Вставка НЕ создаёт новую запись истории: хранилище не изменилось.
    const stored = loadHistory()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.text).toBe('<b>важно</b> и <#f00>красное</color>')
  })
})

describe('App — экспорт/импорт истории', () => {
  it('рендерит кнопки в шапке; экспорт задизейблен при пустой истории', () => {
    const wrapper = mountApp()

    expect(wrapper.find('.header-btn-import').exists()).toBe(true)
    expect(wrapper.find('.header-btn-export').exists()).toBe(true)
    expect(wrapper.get('.header-btn-export').attributes('disabled')).toBeDefined()
  })

  it('экспорт активен при непустой истории', () => {
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'r1',
          text: 'старая запись',
          createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
        },
      ]),
    )
    const wrapper = mountApp()

    expect(wrapper.get('.header-btn-export').attributes('disabled')).toBeUndefined()
  })

  it('клик по «Импорт» открывает выбор файла', async () => {
    const wrapper = mountApp()
    const input = wrapper.get<HTMLInputElement>('.app-import-input')
    const clickSpy = vi.spyOn(input.element, 'click')

    await wrapper.get('.header-btn-import').trigger('click')

    expect(clickSpy).toHaveBeenCalledOnce()
    clickSpy.mockRestore()
  })

  it('экспорт скачивает .json с записями истории', async () => {
    const record = {
      id: 'r1',
      text: 'старая запись',
      createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
    }
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([record]))
    const download = mockDownload()

    const wrapper = mountApp()
    await wrapper.get('.header-btn-export').trigger('click')
    await flushPromises()

    // Blob собран из serializeHistory: конверт format/version/records.
    expect(download.createObjectURL).toHaveBeenCalledOnce()
    const blob = download.getBlob()
    expect(blob).toBeDefined()
    const parsed = JSON.parse(await (blob as Blob).text())
    expect(parsed).toEqual({
      format: HISTORY_EXPORT_FORMAT,
      version: HISTORY_EXPORT_VERSION,
      records: [record],
    })

    // Временная ссылка <a download> с именем файла и датой.
    const anchor = download.getAnchor()
    expect(anchor).not.toBeNull()
    expect(anchor?.getAttribute('href')).toBe('blob:mock-history')
    expect(anchor?.download).toMatch(/^ad-editor-history-\d{4}-\d{2}-\d{2}\.json$/)
    expect(download.revokeObjectURL).toHaveBeenCalledWith('blob:mock-history')

    // ElMessage телепортируется в body.
    expect(document.body.textContent).toContain('История выгружена в файл')
  })

  it('импорт объединяет записи из файла с историей (дедуп по id)', async () => {
    const existing = {
      id: 'r1',
      text: 'старая запись',
      createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
    }
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([existing]))

    const fresh = {
      id: 'r2',
      text: 'из файла',
      createdAt: new Date(2026, 11, 14, 20, 36).getTime(),
    }
    const file = new File(
      [
        JSON.stringify({
          format: HISTORY_EXPORT_FORMAT,
          version: HISTORY_EXPORT_VERSION,
          records: [existing, fresh], // r1 — дубликат существующего
        }),
      ],
      'history.json',
      { type: 'application/json' },
    )

    const wrapper = mountApp()
    await pickFile(wrapper, file)

    // r1 не задвоился, r2 добавился свежей первой.
    const entries = wrapper.findAll('.history-entry')
    expect(entries).toHaveLength(2)
    const stored = loadHistory()
    expect(stored).toHaveLength(2)
    expect(stored[0]?.id).toBe('r2')
    expect(document.body.textContent).toContain('Импортировано записей: 1')
  })

  it('повторный импорт тех же записей ничего не добавляет', async () => {
    const existing = {
      id: 'r1',
      text: 'старая запись',
      createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
    }
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([existing]))

    const file = new File(
      [
        JSON.stringify({
          format: HISTORY_EXPORT_FORMAT,
          version: HISTORY_EXPORT_VERSION,
          records: [existing],
        }),
      ],
      'history.json',
      { type: 'application/json' },
    )

    const wrapper = mountApp()
    await pickFile(wrapper, file)

    expect(wrapper.findAll('.history-entry')).toHaveLength(1)
    expect(loadHistory()).toHaveLength(1)
    expect(document.body.textContent).toContain('Все записи уже есть в истории')
  })

  it('импорт битого файла показывает ошибку и не трогает историю', async () => {
    const existing = {
      id: 'r1',
      text: 'старая запись',
      createdAt: new Date(2026, 11, 13, 10, 0).getTime(),
    }
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([existing]))

    const file = new File(['{не json'], 'broken.json', { type: 'application/json' })

    const wrapper = mountApp()
    await pickFile(wrapper, file)

    expect(document.body.textContent).toContain('Файл не является корректным JSON')
    expect(wrapper.findAll('.history-entry')).toHaveLength(1)
    expect(loadHistory()).toHaveLength(1)
  })
})

describe('App — вкладки', () => {
  function seedRecord(): void {
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'r1',
          text: 'запись из истории',
          createdAt: new Date(2026, 11, 14, 10, 0).getTime(),
        },
      ]),
    )
  }

  // Скрытая v-show панель получает inline-стиль display: none.
  const hidden = (el: { attributes(name: string): string | undefined }): boolean =>
    (el.attributes('style') ?? '').includes('display: none')

  it('кнопки импорта/экспорта видны только на вкладке «История»', async () => {
    const wrapper = mountApp()

    // На главной вкладке действия шапки скрыты.
    expect(hidden(wrapper.get('.app-header-actions'))).toBe(true)

    await wrapper.get('#tab-history').trigger('click')
    expect(hidden(wrapper.get('.app-header-actions'))).toBe(false)
    expect(wrapper.find('.header-btn-import').exists()).toBe(true)
    expect(wrapper.find('.header-btn-export').exists()).toBe(true)
  })

  it('переключение вкладок меняет видимость панелей и aria-selected', async () => {
    const wrapper = mountApp()

    await wrapper.get('#tab-history').trigger('click')
    expect(hidden(wrapper.get('.history-panel'))).toBe(false)
    expect(hidden(wrapper.get('.editor-panel'))).toBe(true)
    expect(wrapper.get('#tab-history').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('#tab-editor').attributes('aria-selected')).toBe('false')

    await wrapper.get('#tab-editor').trigger('click')
    expect(hidden(wrapper.get('.editor-panel'))).toBe(false)
    expect(hidden(wrapper.get('.history-panel'))).toBe(true)
    expect(wrapper.get('#tab-editor').attributes('aria-selected')).toBe('true')
  })

  it('вставка записи из истории автоматически переключает на «Окно ввода»', async () => {
    seedRecord()

    const wrapper = mountApp()
    await wrapper.get('#tab-history').trigger('click')

    // Подтверждаем вставку записи в окне ввода (поповер телепортирован в body).
    await wrapper.get('.history-entry-restore').trigger('click')
    await flushPromises()
    const okBtn = document.querySelector<HTMLButtonElement>('.history-entry-restore-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    // Текст записи попал в окно ввода.
    const editor = wrapper.get('.editor-content').element as HTMLElement
    expect(editor.textContent).toBe('запись из истории')
    // Авто-переключение: окно ввода видно, история скрыта.
    expect(hidden(wrapper.get('.editor-panel'))).toBe(false)
    expect(hidden(wrapper.get('.history-panel'))).toBe(true)
    expect(wrapper.get('#tab-editor').attributes('aria-selected')).toBe('true')
  })
})
