import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ElementPlus, { ElOption, ElSelect } from 'element-plus'

import TextEditor from '../components/TextEditor.vue'
import { styleColorToHex } from '../components/editorFormat'

// TextEditor использует <el-color-picker> и ElMessage из Element Plus.
const mountEditor = () =>
  mount(TextEditor, {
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

/**
 * Симулирует событие paste с заданным содержимым буфера обмена.
 * jsdom не поддерживает clipboardData в конструкторе ClipboardEvent,
 * поэтому подменяем свойство объекта события.
 */
function dispatchPaste(editor: HTMLElement, data: { html?: string; text?: string }): void {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string): string => {
        if (type === 'text/html') return data.html ?? ''
        if (type === 'text/plain') return data.text ?? ''
        return ''
      },
    },
  })
  editor.dispatchEvent(event)
}

/**
 * Симулирует native-копирование (Ctrl/Cmd+C) с подменённым буфером обмена.
 * jsdom не поддерживает ClipboardEvent, поэтому создаём обычный Event и
 * подменяем его clipboardData на спай setData (по образцу dispatchPaste).
 * Возвращает само событие (для проверки defaultPrevented) и спай setData.
 */
function dispatchCopy(editor: HTMLElement) {
  const setData = vi.fn<(format: string, data: string) => void>()
  const event = new Event('copy', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      setData,
      getData: (): string => '',
    },
  })
  editor.dispatchEvent(event)
  return { event, setData }
}

/**
 * Симулирует событие beforeinput с указанным inputType (например,
 * 'insertParagraph' для Enter). jsdom не поддерживает InputEvent с inputType,
 * поэтому создаём обычный Event и подменяем свойство inputType (по образцу
 * dispatchPaste/dispatchCopy). Возвращает само событие (для проверки
 * defaultPrevented).
 */
function dispatchBeforeInput(editor: HTMLElement, inputType: string): Event {
  const event = new Event('beforeinput', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'inputType', { value: inputType })
  editor.dispatchEvent(event)
  return event
}

/**
 * Ставит каретку в самый конец содержимого окна ввода (выделение свёрнуто).
 * jsdom поддерживает программный Selection, поэтому используем Range API.
 */
function placeCaretAtEnd(editor: HTMLElement): void {
  const range = document.createRange()
  range.selectNodeContents(editor)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    clipboardDescriptor = undefined
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
  document.body.innerHTML = ''
})

describe('TextEditor — кнопка «Копировать» (Этап 3)', () => {
  it('рендерит кнопку под окном ввода', () => {
    const wrapper = mountEditor()
    const button = wrapper.get('.copy-btn')
    expect(button.text()).toContain('Копировать')
    // Кнопка находится после окна ввода в DOM.
    expect(wrapper.vm.$el.querySelector('.editor-footer')).toBeTruthy()
    wrapper.unmount()
  })

  it('копирует tagged-строку с тегами форматирования', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>важно</b> <span style="color: rgb(255, 0, 0)">красное</span>'
    // input активирует кнопку (пустое окно → задизейблена)
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('<b>важно</b> <#f00>красное</color>')
    wrapper.unmount()
  })

  it('пустое окно: кнопка задизейблена и не копирует', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    await expect(wrapper.get('.copy-btn').attributes('disabled')).toBeDefined()
    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(writeText).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('после ввода текста кнопка активируется', async () => {
    mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст'
    await wrapper.get('.editor-content').trigger('input')

    expect(wrapper.get('.copy-btn').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('TextEditor — событие copied (Этап 5)', () => {
  it('после успешного копирования эмитит copied с tagged-строкой', async () => {
    mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>важно</b>'
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('copied')).toEqual([['<b>важно</b>']])
    wrapper.unmount()
  })

  it('при сбое копирования copied не эмитит', async () => {
    // writeText отклоняется → copyToClipboard пробует legacyCopy, но в jsdom
    // document.execCommand недоступен → ok === false, ошибки нет.
    mockClipboard(() => Promise.reject(new Error('clipboard denied')))
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст'
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('copied')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('TextEditor — native copy (Этап 4)', () => {
  it('копирует tagged-строку выделения и эмитит copied', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>важно</b> и обычный'

    // Выделяем всё содержимое окна ввода.
    const range = document.createRange()
    range.selectNodeContents(editor)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    const { event, setData } = dispatchCopy(editor)

    expect(event.defaultPrevented).toBe(true)
    expect(setData).toHaveBeenCalledWith('text/plain', '<b>важно</b> и обычный')
    expect(wrapper.emitted('copied')).toEqual([['<b>важно</b> и обычный']])
    wrapper.unmount()
  })

  it('копирует всё окно при отсутствии выделения', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<i>курсив</i> текст'

    // Нет выделения: removeAllRanges обнуляет rangeCount.
    window.getSelection()?.removeAllRanges()

    const { setData } = dispatchCopy(editor)

    expect(setData).toHaveBeenCalledWith('text/plain', '<i>курсив</i> текст')
    expect(wrapper.emitted('copied')).toEqual([['<i>курсив</i> текст']])
    wrapper.unmount()
  })

  it('копирует только выделение, когда выделена часть окна', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<b>абв</b>где'

    // Диапазон накрывает <b> целиком и обрезает хвостовой текст по границе.
    const tail = editor.lastChild
    const range = document.createRange()
    range.setStart(editor, 0)
    range.setEnd(tail!, 1)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    const { setData } = dispatchCopy(editor)

    expect(setData).toHaveBeenCalledWith('text/plain', '<b>абв</b>г')
    wrapper.unmount()
  })

  it('не перехватывает копирование при пустом окне', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    // Окно ввода пусто (innerHTML === '').

    const { event, setData } = dispatchCopy(editor)

    expect(event.defaultPrevented).toBe(false)
    expect(setData).not.toHaveBeenCalled()
    expect(wrapper.emitted('copied')).toBeUndefined()
    wrapper.unmount()
  })

  it('копирует всё окно при выделении вне редактора', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст окна'

    // Выделение вне окна ввода (в отдельном абзаце в body).
    const outside = document.createElement('p')
    outside.textContent = 'внешний текст'
    document.body.appendChild(outside)
    const range = document.createRange()
    range.selectNodeContents(outside)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    const { setData } = dispatchCopy(editor)

    expect(setData).toHaveBeenCalledWith('text/plain', 'текст окна')
    wrapper.unmount()
  })
})

describe('TextEditor — кнопка «Очистить»', () => {
  it('задизейблена при пустом окне', () => {
    const wrapper = mountEditor()
    expect(wrapper.get('.clear-btn').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('показывает popover-подтверждение и очищает окно', async () => {
    mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст'
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.clear-btn').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Очистить?')
    const popper = document.querySelector('.el-popover')
    expect(popper?.textContent).toContain('Да')
    expect(popper?.textContent).toContain('Нет')

    const okBtn = document.querySelector<HTMLButtonElement>('.clear-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(editor.innerHTML).toBe('')
    expect(wrapper.get('.copy-btn').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('«Нет» закрывает popover и сохраняет текст', async () => {
    mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()

    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст'
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.clear-btn').trigger('click')
    await flushPromises()

    const cancelBtn = document.querySelector<HTMLButtonElement>('.clear-confirm-cancel')
    expect(cancelBtn).not.toBeNull()
    cancelBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(editor.innerHTML).toBe('текст')
    wrapper.unmount()
  })
})

describe('TextEditor — вставка с форматированием', () => {
  it('вставляет rich-HTML: <strong> → <b>, сохраняет цвет', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    dispatchPaste(editor, {
      html: '<strong>важно</strong> и <span style="color: rgb(255, 0, 0)">красное</span>',
    })
    await wrapper.vm.$nextTick()

    expect(editor.querySelector('b')?.textContent).toBe('важно')
    expect(editor.querySelector('strong')).toBeNull()
    const span = editor.querySelector('span')
    expect(span).not.toBeNull()
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
    wrapper.unmount()
  })

  it('вставляет tagged-строку из text/plain', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    dispatchPaste(editor, { text: '<b>важно</b> <#f00>красное</color>' })
    await wrapper.vm.$nextTick()

    expect(editor.querySelector('b')?.textContent).toBe('важно')
    const span = editor.querySelector('span')
    expect(span).not.toBeNull()
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
    wrapper.unmount()
  })

  it('приоритет text/html над text/plain', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    dispatchPaste(editor, { html: '<em>html</em>', text: 'plain' })
    await wrapper.vm.$nextTick()

    expect(editor.querySelector('i')?.textContent).toBe('html')
    expect(editor.textContent).not.toContain('plain')
    wrapper.unmount()
  })

  it('вставляет в конец окна при отсутствии выделения', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'начало '

    dispatchPaste(editor, { text: 'конец' })
    await wrapper.vm.$nextTick()

    expect(editor.textContent).toBe('начало конец')
    wrapper.unmount()
  })

  it('отбрасывает <script> при вставке', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    dispatchPaste(editor, { html: '<script>alert(1)</script>текст' })
    await wrapper.vm.$nextTick()

    expect(editor.textContent).toBe('текст')
    expect(editor.querySelector('script')).toBeNull()
    wrapper.unmount()
  })

  it('сохраняет переносы строк из HTML', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    dispatchPaste(editor, { html: '<p>a</p><p>b</p>' })
    await wrapper.vm.$nextTick()

    expect(editor.innerHTML).toBe('a<br>b')
    wrapper.unmount()
  })

  it('применяет tagged-формат, даже если text/html — HTML-экранированная копия', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Браузер часто кладёт в text/html HTML-экранированную копию текста:
    // формат редактора (<#cf4>…</color>) должен примениться, а не остаться текстом.
    dispatchPaste(editor, {
      html: '&lt;#cf4&gt;вроде, если скопировать текст этот, то он скопируется с кодом&lt;/color&gt;',
      text: '<#cf4>вроде, если скопировать текст этот, то он скопируется с кодом</color>',
    })
    await wrapper.vm.$nextTick()

    const span = editor.querySelector('span')
    expect(span).not.toBeNull()
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ccff44')
    expect(editor.textContent).toBe('вроде, если скопировать текст этот, то он скопируется с кодом')
    wrapper.unmount()
  })

  it('полная замена выделения: старая цветовая обёртка не оборачивает вставленный текст', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Старое содержимое — цветной текст (результат вставки <#cf4>…</color>).
    editor.innerHTML = '<span style="color: rgb(204, 255, 68)">старый текст</span>'

    // Выделен весь текст: как при растянутом выделении мышью, обе границы
    // выделения — внутри текстового узла, который лежит внутри span.
    const textNode = editor.querySelector('span')?.firstChild
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(textNode as Node, 0)
    range.setEnd(textNode as Node, textNode?.textContent?.length ?? 0)
    sel?.removeAllRanges()
    sel?.addRange(range)

    dispatchPaste(editor, { text: 'новый текст\n<#fff>белый</color>' })
    await wrapper.vm.$nextTick()

    // Вставка полностью заменяет выделение: обёртка старого цвета не должна
    // остаться и оборачивать новый контент (иначе «остался цвет с предыдущего
    // сообщения»).
    const colors = [...editor.querySelectorAll('span')].map((s) =>
      styleColorToHex((s as HTMLElement).style.color),
    )
    expect(colors).toEqual(['#ffffff'])
    // Белая обёртка — прямой потомок редактора, а не вложенная в старую span.
    expect(editor.querySelector('span')?.parentElement).toBe(editor)
    expect(editor.textContent).toBe('новый текстбелый')
    wrapper.unmount()
  })
})

describe('TextEditor — селект серверов (Этап 4б)', () => {
  /** Эмулирует открытие дропдауна и выбор сервера в <el-select>. */
  function pickServer(wrapper: ReturnType<typeof mountEditor>, server: number): void {
    const select = wrapper.findComponent(ElSelect)
    select.vm.$emit('visible-change', true)
    select.vm.$emit('change', server)
  }

  it('рендерит селект с серверами 97…111', () => {
    const wrapper = mountEditor()
    const select = wrapper.findComponent(ElSelect)
    expect(select.exists()).toBe(true)
    expect(select.props('placeholder')).toBe('Сервер')

    const options = wrapper.findAllComponents(ElOption)
    expect(options).toHaveLength(15)
    expect(options[0]?.props('label')).toBe('97')
    expect(options[14]?.props('label')).toBe('111')
    wrapper.unmount()
  })

  it('выбор сервера вставляет ссылку в позицию каретки', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Каретка в начале окна.
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(editor, 0)
    range.setEnd(editor, 0)
    sel?.removeAllRanges()
    sel?.addRange(range)

    pickServer(wrapper, 97)
    await wrapper.vm.$nextTick()

    const link = editor.querySelector('server-link')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('data-server')).toBe('97')
    expect(link?.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
    wrapper.unmount()
  })

  it('выбор сервера заменяет текущее выделение', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'старый'

    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(editor.firstChild as Node, 0)
    range.setEnd(editor.firstChild as Node, (editor.textContent ?? '').length)
    sel?.removeAllRanges()
    sel?.addRange(range)

    pickServer(wrapper, 98)
    await wrapper.vm.$nextTick()

    expect(editor.querySelector('server-link')?.getAttribute('data-server')).toBe('98')
    expect(editor.textContent).toBe('[ССЫЛКА НА 98 СЕРВЕР]')
    wrapper.unmount()
  })

  it('селект сбрасывается: тот же сервер можно вставить повторно', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    const select = wrapper.findComponent(ElSelect)

    select.vm.$emit('visible-change', true)
    select.vm.$emit('change', 97)
    await wrapper.vm.$nextTick()

    // Значение сброшено — плейсхолдер снова виден.
    expect(select.props('modelValue')).toBeNull()

    // Повторная вставка того же сервера (savedRange уже очищен — вставка
    // идёт в позицию каретки после первой ссылки).
    select.vm.$emit('change', 97)
    await wrapper.vm.$nextTick()

    expect(editor.querySelectorAll('server-link')).toHaveLength(2)
    wrapper.unmount()
  })

  it('две ссылки подряд не вкладываются: вторая встаёт после первой, а не внутрь неё', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    const select = wrapper.findComponent(ElSelect)

    // Первая ссылка — обычная вставка с сохранённым выделением.
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(editor, 0)
    range.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(range)

    select.vm.$emit('visible-change', true)
    select.vm.$emit('change', 97)
    await wrapper.vm.$nextTick()

    // Симуляция Chrome: savedRange не сохранился (change пришёл без
    // visible-change), onServerSelect вызывает editor.focus(), и браузер
    // ставит каретку в первую редактируемую позицию — ВНУТРЬ текста
    // существующей ссылки. jsdom в focus() выделение не меняет, поэтому
    // каретку внутрь ссылки ставим вручную.
    const link97 = editor.querySelector('server-link') as HTMLElement
    const text97 = link97.firstChild as Text
    const caret = document.createRange()
    caret.setStart(text97, 0)
    caret.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(caret)

    select.vm.$emit('change', 98)
    await wrapper.vm.$nextTick()

    // Обе ссылки — прямые потомки редактора, без вложенности.
    const links = [...editor.querySelectorAll('server-link')]
    expect(links).toHaveLength(2)
    expect(links[0]?.getAttribute('data-server')).toBe('97')
    expect(links[1]?.getAttribute('data-server')).toBe('98')
    expect(links[1]?.parentElement).toBe(editor)
    expect(editor.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР][ССЫЛКА НА 98 СЕРВЕР]')
    wrapper.unmount()
  })

  it('выделение внутри ссылки: новая ссылка встаёт после ссылки, не повреждая её текст', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    editor.innerHTML = '<server-link data-server="97">[ССЫЛКА НА 97 СЕРВЕР]</server-link>'
    await wrapper.get('.editor-content').trigger('input')

    // Каретка внутри текста ссылки (пользователь кликнул по ссылке перед
    // открытием селекта — savedRange захватит именно эту позицию).
    const sel = window.getSelection()
    const link97 = editor.querySelector('server-link') as HTMLElement
    const text97 = link97.firstChild as Text
    const range = document.createRange()
    range.setStart(text97, 5)
    range.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(range)

    pickServer(wrapper, 98)
    await wrapper.vm.$nextTick()

    const links = [...editor.querySelectorAll('server-link')]
    expect(links).toHaveLength(2)
    expect(links[0]?.getAttribute('data-server')).toBe('97')
    expect(links[1]?.getAttribute('data-server')).toBe('98')
    expect(links[1]?.parentElement).toBe(editor)
    // Текст исходной ссылки не повреждён вставкой внутрь.
    expect(link97.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
    wrapper.unmount()
  })

  it('копирование двух последовательных ссылок даёт два соседних тега <link=…>, а не вложенные', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    const select = wrapper.findComponent(ElSelect)

    // Каретка в начале окна.
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(editor, 0)
    range.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(range)

    select.vm.$emit('visible-change', true)
    select.vm.$emit('change', 97)
    await wrapper.vm.$nextTick()

    // Вторая ссылка: после первой вставки каретка стоит после ссылки —
    // mousedown по селекту сохранил бы именно это выделение.
    select.vm.$emit('visible-change', true)
    select.vm.$emit('change', 98)
    await wrapper.vm.$nextTick()

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(
      '<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link><link=500&500&98>[ССЫЛКА НА 98 СЕРВЕР]</link>',
    )
    wrapper.unmount()
  })

  it('копирование окна со ссылкой даёт tagged-строку вида <link=500&500&97>…</link>', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Вставка через селект + копирование: round-trip формата.
    editor.innerHTML = '<server-link data-server="97">[ССЫЛКА НА 97 СЕРВЕР]</server-link>'
    await wrapper.get('.editor-content').trigger('input')

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>')
    wrapper.unmount()
  })
})

describe('TextEditor — mobile-полировка (Этап 6)', () => {
  it('окно ввода отключает автозамену и автозаглавные iOS, spellcheck', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content')
    // autocorrect/autocapitalize — iOS-специфичные атрибуты против «исправления»
    // текста объявлений; spellcheck убирает красные подчёркивания на десктопе.
    expect(editor.attributes('autocorrect')).toBe('off')
    expect(editor.attributes('autocapitalize')).toBe('off')
    expect(editor.attributes('spellcheck')).toBe('false')
    wrapper.unmount()
  })

  it('тулбар форматирования расположен под окном ввода', () => {
    const wrapper = mountEditor()
    const root = wrapper.vm.$el as HTMLElement
    const content = root.querySelector('.editor-content')
    const toolbar = root.querySelector('.editor-toolbar')
    expect(content).toBeTruthy()
    expect(toolbar).toBeTruthy()
    // Тулбар идёт после окна ввода в DOM: нативное меню выделения телефона
    // всплывает над выделенным текстом и перекрывает кнопки, если тулбар сверху.
    expect(
      content!.compareDocumentPosition(toolbar!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    wrapper.unmount()
  })
})

describe('TextEditor — вставка записи истории (insertFromHistory)', () => {
  it('заменяет содержимое окна на текст записи с разбором форматирования', async () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content')
    editor.element.innerHTML = '<b>старый</b> текст'

    wrapper.vm.insertFromHistory('<i>новый</i> <#f00>красный</color>')
    await nextTick()

    // Старое содержимое заменено (не дописано).
    expect(editor.element.querySelector('b')).toBeNull()
    expect(editor.element.textContent).toBe('новый красный')

    // Форматирование разобрано parseTaggedString: <i> и цветной span.
    expect(editor.element.querySelector('i')?.textContent).toBe('новый')
    const span = editor.element.querySelector('span')
    expect(span?.textContent).toBe('красный')
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
    wrapper.unmount()
  })

  it('после вставки кнопка «Копировать» активна', async () => {
    const wrapper = mountEditor()
    expect(wrapper.get('.copy-btn').attributes('disabled')).toBeDefined()

    wrapper.vm.insertFromHistory('<b>текст</b>')
    await nextTick()

    expect(wrapper.get('.copy-btn').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('round-trip: вставленная запись копируется тем же tagged-текстом', async () => {
    const writeText = mockClipboard(async () => {})
    const wrapper = mountEditor()
    const tagged = '<b>важно</b> и <#f00>красное</color>'

    wrapper.vm.insertFromHistory(tagged)
    await nextTick()

    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(tagged)
    wrapper.unmount()
  })
})

describe('TextEditor — перенос строки (Enter)', () => {
  it('Enter вставляет <br> и предотвращает дефолт браузера (без обёртки в <div>)', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'первая строка'
    placeCaretAtEnd(editor)

    const event = dispatchBeforeInput(editor, 'insertParagraph')

    // Дефолт браузера (обёртка новой строки в <div>) отменён.
    expect(event.defaultPrevented).toBe(true)
    // Перенос — <br>, а не <div>/<p>.
    expect(editor.querySelector('div')).toBeNull()
    expect(editor.querySelector('p')).toBeNull()
    expect(editor.querySelector('br')).not.toBeNull()
    expect(editor.innerHTML).toBe('первая строка<br>')
    wrapper.unmount()
  })

  it('несколько Enter создают несколько <br> (строки не склеиваются)', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Эмулируем ввод трёх строк с переносами между ними.
    editor.innerHTML = 'строка1'
    placeCaretAtEnd(editor)
    dispatchBeforeInput(editor, 'insertParagraph')
    editor.appendChild(document.createTextNode('строка2'))
    placeCaretAtEnd(editor)
    dispatchBeforeInput(editor, 'insertParagraph')
    editor.appendChild(document.createTextNode('строка3'))

    expect(editor.querySelectorAll('br')).toHaveLength(2)
    expect(editor.querySelector('div')).toBeNull()
    expect(editor.innerHTML).toBe('строка1<br>строка2<br>строка3')
    wrapper.unmount()
  })

  it('Enter с выделением замещает выделение <br>', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'первая вторая'
    // Выделяем « вторая» (пробел + слово) в текстовом узле.
    const text = editor.firstChild as Text
    const range = document.createRange()
    range.setStart(text, 6)
    range.setEnd(text, 13)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    const event = dispatchBeforeInput(editor, 'insertParagraph')

    expect(event.defaultPrevented).toBe(true)
    expect(editor.querySelector('br')).not.toBeNull()
    // Выделенный текст удалён, остался только префикс до выделения.
    expect(editor.textContent).toBe('первая')
    wrapper.unmount()
  })

  it('Enter внутри цветного фрагмента вставляет <br> внутрь обёртки (непрерывность формата)', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = '<span style="color: rgb(255, 0, 0)">красный</span>'
    // Каретка в конец цветного текста (внутри span).
    const span = editor.querySelector('span')!
    const text = span.firstChild as Text
    const range = document.createRange()
    range.setStart(text, (text.data ?? '').length)
    range.collapse(true)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)

    dispatchBeforeInput(editor, 'insertParagraph')

    // <br> внутри span — последующий ввод унаследует цвет.
    expect(span.querySelector('br')).not.toBeNull()
    expect(editor.querySelector('div')).toBeNull()
    wrapper.unmount()
  })

  it('другие inputType не перехватываются (insertText)', () => {
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement
    editor.innerHTML = 'текст'
    placeCaretAtEnd(editor)

    const event = dispatchBeforeInput(editor, 'insertText')

    expect(event.defaultPrevented).toBe(false)
    expect(editor.querySelector('br')).toBeNull()
    expect(editor.innerHTML).toBe('текст')
    wrapper.unmount()
  })

  it('round-trip: Enter-переносы копируются как \\n, строки не склеиваются', async () => {
    const writeText = mockClipboard(() => Promise.resolve())
    const wrapper = mountEditor()
    const editor = wrapper.get('.editor-content').element as HTMLElement

    // Эмулируем ввод: «строка1», Enter (<br>), «строка2», Enter, «строка3».
    editor.innerHTML = 'строка1'
    placeCaretAtEnd(editor)
    dispatchBeforeInput(editor, 'insertParagraph')
    editor.appendChild(document.createTextNode('строка2'))
    placeCaretAtEnd(editor)
    dispatchBeforeInput(editor, 'insertParagraph')
    editor.appendChild(document.createTextNode('строка3'))

    await wrapper.get('.editor-content').trigger('input')
    await wrapper.get('.copy-btn').trigger('click')
    await flushPromises()

    // Раньше голый текст первой строки склеивался со следующей (баг) — теперь
    // каждая строка отделана \n.
    expect(writeText).toHaveBeenCalledWith('строка1\nстрока2\nстрока3')
    wrapper.unmount()
  })
})
