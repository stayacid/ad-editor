import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'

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
function dispatchPaste(
  editor: HTMLElement,
  data: { html?: string; text?: string },
): void {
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
