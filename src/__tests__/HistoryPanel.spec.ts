import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'

import HistoryPanel from '../components/HistoryPanel.vue'
import { styleColorToHex } from '../components/editorFormat'
import { formatRecordDate, type HistoryRecord } from '../components/history'

// Popover подтверждения рендерится через teleport в body — монтируем
// с attachTo, как в TextEditor.spec.ts.
const mountPanel = (records: HistoryRecord[]) =>
  mount(HistoryPanel, {
    props: { records },
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
  })

function makeRecord(overrides: Partial<HistoryRecord> = {}): HistoryRecord {
  return {
    id: 'record-1',
    text: '<b>Важно</b>',
    createdAt: new Date(2026, 11, 14, 20, 36).getTime(),
    ...overrides,
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('HistoryPanel', () => {
  it('показывает пустое состояние, когда записей нет', () => {
    const wrapper = mountPanel([])
    expect(wrapper.text()).toContain('Пока пусто — записи появятся после копирования текста.')
  })

  it('рендерит записи форматированным DOM: теги → стили', () => {
    const wrapper = mountPanel([makeRecord({ text: '<b>Важно</b> и <#f00>красное</color>' })])

    const content = wrapper.get('.history-entry-content').element
    expect(content.querySelector('b')?.textContent).toBe('Важно')

    const span = content.querySelector('span')
    expect(span?.textContent).toBe('красное')
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
  })

  it('переносы строк в записи отображаются как <br>', () => {
    const wrapper = mountPanel([makeRecord({ text: 'первая\nвторая' })])

    const content = wrapper.get('.history-entry-content').element
    expect(content.querySelector('br')).not.toBeNull()
  })

  it('ссылка на сервер рендерится элементом <server-link>', () => {
    const wrapper = mountPanel([
      makeRecord({ text: '<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>' }),
    ])

    const link = wrapper.get('.history-entry-content').element.querySelector('server-link')
    expect(link?.getAttribute('data-server')).toBe('97')
    expect(link?.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
  })

  it('показывает дату создания записи', () => {
    const record = makeRecord()
    const wrapper = mountPanel([record])

    expect(wrapper.get('.history-entry-date').text()).toBe(formatRecordDate(record.createdAt))
  })

  it('рендерит несколько записей в порядке списка', () => {
    const wrapper = mountPanel([
      makeRecord({ id: 'a', text: 'первая' }),
      makeRecord({ id: 'b', text: 'вторая' }),
    ])

    const entries = wrapper.findAll('.history-entry')
    expect(entries).toHaveLength(2)
    expect(entries[0]?.text()).toContain('первая')
    expect(entries[1]?.text()).toContain('вторая')
  })

  it('удаление: подтверждение «Да» эмитит remove с id записи', async () => {
    const wrapper = mountPanel([makeRecord({ id: 'record-1' })])

    await wrapper.get('.history-entry-delete').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Удалить запись?')

    const okBtn = document.querySelector<HTMLButtonElement>('.history-entry-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('remove')).toEqual([['record-1']])
  })

  it('удаление: «Нет» закрывает поповер и ничего не эмитит', async () => {
    const wrapper = mountPanel([makeRecord()])

    await wrapper.get('.history-entry-delete').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Удалить запись?')

    const cancelBtn = document.querySelector<HTMLButtonElement>('.history-entry-confirm-cancel')
    expect(cancelBtn).not.toBeNull()
    cancelBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('кнопка вставки содержит иконку «стрелочка вверх» (inline SVG)', () => {
    const wrapper = mountPanel([makeRecord()])

    const restoreBtn = wrapper.get('.history-entry-restore')
    expect(restoreBtn.element.querySelector('svg')).not.toBeNull()
    expect(restoreBtn.attributes('aria-label')).toBe('Вставить текст в окно ввода')
  })

  it('вставка: подтверждение «Да» эмитит restore с записью', async () => {
    const record = makeRecord()
    const wrapper = mountPanel([record])

    await wrapper.get('.history-entry-restore').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Вставить текст в окно ввода?')

    const okBtn = document.querySelector<HTMLButtonElement>('.history-entry-restore-confirm-ok')
    expect(okBtn).not.toBeNull()
    okBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('restore')).toEqual([[record]])
  })

  it('вставка: «Нет» закрывает поповер и ничего не эмитит', async () => {
    const wrapper = mountPanel([makeRecord()])

    await wrapper.get('.history-entry-restore').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Вставить текст в окно ввода?')

    const cancelBtn = document.querySelector<HTMLButtonElement>(
      '.history-entry-restore-confirm-cancel',
    )
    expect(cancelBtn).not.toBeNull()
    cancelBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('restore')).toBeUndefined()
  })
})
