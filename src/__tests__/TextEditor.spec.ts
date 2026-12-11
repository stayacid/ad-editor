import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'

import TextEditor from '../components/TextEditor.vue'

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
