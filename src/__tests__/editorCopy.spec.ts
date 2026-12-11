import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { copyToClipboard, serializeEditor } from '../components/editorCopy'

/* ---------- тестовые утилиты ---------- */

type WriteText = (text: string) => Promise<void>

function makeEditor(html: string): HTMLElement {
  const editor = document.createElement('div')
  editor.innerHTML = html
  document.body.append(editor)
  return editor
}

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

function mockExecCommand(result: boolean): Mock<() => boolean> {
  const fn = vi.fn<() => boolean>(() => result)
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    writable: true,
    value: fn,
  })
  return fn
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  // Восстанавливаем нативные свойства navigator/document.
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    clipboardDescriptor = undefined
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
  Reflect.deleteProperty(document, 'execCommand')
})

/* ---------- serializeEditor: теги форматирования ---------- */

describe('serializeEditor — теги', () => {
  it('обычный текст возвращается как есть', () => {
    const editor = makeEditor('привет мир')
    expect(serializeEditor(editor)).toBe('привет мир')
  })

  it('B/I/S/U сериализуются в <b>, <i>, <s>, <u>', () => {
    const editor = makeEditor('<b>жирный</b> <i>курсив</i> <s>зачёркнутый</s> <u>подчёркнутый</u>')
    expect(serializeEditor(editor)).toBe(
      '<b>жирный</b> <i>курсив</i> <s>зачёркнутый</s> <u>подчёркнутый</u>',
    )
  })

  it('вложенные обёртки сохраняются', () => {
    const editor = makeEditor('<b><i>оба формата</i></b>')
    expect(serializeEditor(editor)).toBe('<b><i>оба формата</i></b>')
  })

  it('пустые обёртки не сериализуются', () => {
    const editor = makeEditor('<b></b>текст<i>   </i>')
    expect(serializeEditor(editor)).toBe('текст<i>   </i>')
  })
})

/* ---------- serializeEditor: цвет ---------- */

describe('serializeEditor — цвет', () => {
  it('цветной span сериализуется в <#fff>…</color> (3 символа, формат плана)', () => {
    const editor = makeEditor('<span style="color: #ff0000">красный</span>')
    expect(serializeEditor(editor)).toBe('<#f00>красный</color>')
  })

  it('rgb(...) от браузера нормализуется в трёхзначный hex', () => {
    const editor = makeEditor('<span style="color: rgb(0, 128, 255)">синий</span>')
    expect(serializeEditor(editor)).toBe('<#08f>синий</color>')
  })

  it('трёхзначный hex остаётся трёхзначным', () => {
    const editor = makeEditor('<span style="color: #abc">текст</span>')
    expect(serializeEditor(editor)).toBe('<#abc>текст</color>')
  })

  it('span без цвета не добавляет тегов', () => {
    const editor = makeEditor('<span>обычный</span>')
    expect(serializeEditor(editor)).toBe('обычный')
  })

  it('цвет внутри других форматов', () => {
    const editor = makeEditor('<b><span style="color: #fff">жирный белый</span></b>')
    expect(serializeEditor(editor)).toBe('<b><#fff>жирный белый</color></b>')
  })
})

/* ---------- serializeEditor: ссылки на серверы (Этап 4б) ---------- */

describe('serializeEditor — ссылки на серверы', () => {
  it('server-link сериализуется в <link=500&500&{N}>…</link>', () => {
    const editor = makeEditor(
      '<server-link data-server="97">[ССЫЛКА НА 97 СЕРВЕР]</server-link>',
    )
    expect(serializeEditor(editor)).toBe('<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>')
  })

  it('ссылка с другим номером сервера', () => {
    const editor = makeEditor(
      '<server-link data-server="111">[ССЫЛКА НА 111 СЕРВЕР]</server-link>',
    )
    expect(serializeEditor(editor)).toBe('<link=500&500&111>[ССЫЛКА НА 111 СЕРВЕР]</link>')
  })

  it('ссылка в потоке текста', () => {
    const editor = makeEditor(
      'до <server-link data-server="100">[ССЫЛКА НА 100 СЕРВЕР]</server-link> после',
    )
    expect(serializeEditor(editor)).toBe(
      'до <link=500&500&100>[ССЫЛКА НА 100 СЕРВЕР]</link> после',
    )
  })

  it('содержимое ссылки сериализуется рекурсивно (вложенное форматирование)', () => {
    const editor = makeEditor('<server-link data-server="98"><b>текст</b></server-link>')
    expect(serializeEditor(editor)).toBe('<link=500&500&98><b>текст</b></link>')
  })

  it('пустая ссылка не сериализуется (как и пустые обёртки)', () => {
    const editor = makeEditor('<server-link data-server="97"></server-link>текст')
    expect(serializeEditor(editor)).toBe('текст')
  })

  it('ссылка без data-server деградирует до простого текста', () => {
    const editor = makeEditor('<server-link>просто текст</server-link>')
    expect(serializeEditor(editor)).toBe('просто текст')
  })
})

/* ---------- serializeEditor: переносы строк ---------- */

describe('serializeEditor — переносы строк', () => {
  it('<br> превращается в перевод строки', () => {
    const editor = makeEditor('строка1<br>строка2')
    expect(serializeEditor(editor)).toBe('строка1\nстрока2')
  })

  it('div-строки contenteditable превращаются в переводы строк', () => {
    const editor = makeEditor('<div>строка1</div><div>строка2</div>')
    expect(serializeEditor(editor)).toBe('строка1\nстрока2')
  })

  it('хвостовые переводы строк отбрасываются', () => {
    const editor = makeEditor('<div>текст</div><div><br></div>')
    expect(serializeEditor(editor)).toBe('текст')
  })

  it('пустое окно даёт пустую строку', () => {
    const editor = makeEditor('')
    expect(serializeEditor(editor)).toBe('')
  })
})

/* ---------- copyToClipboard ---------- */

describe('copyToClipboard', () => {
  it('копирует через navigator.clipboard.writeText', async () => {
    const writeText = mockClipboard(() => Promise.resolve())

    await expect(copyToClipboard('<b>текст</b>')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('<b>текст</b>')
  })

  it('при отклонении Clipboard API использует fallback (execCommand)', async () => {
    mockClipboard(() => Promise.reject(new Error('denied')))
    const execCommand = mockExecCommand(true)

    await expect(copyToClipboard('текст')).resolves.toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
  })

  it('fallback срабатывает и без Clipboard API', async () => {
    Reflect.deleteProperty(navigator, 'clipboard')
    const execCommand = mockExecCommand(true)

    await expect(copyToClipboard('текст')).resolves.toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
  })

  it('возвращает false, если не сработали ни API, ни fallback', async () => {
    mockClipboard(() => Promise.reject(new Error('denied')))
    mockExecCommand(false)

    await expect(copyToClipboard('текст')).resolves.toBe(false)
  })

  it('fallback удаляет временную textarea из DOM', async () => {
    Reflect.deleteProperty(navigator, 'clipboard')
    mockExecCommand(true)

    await copyToClipboard('текст')
    expect(document.querySelector('textarea')).toBeNull()
  })
})
