import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { copyToClipboard, serializeEditor, serializeRange } from '../components/editorCopy'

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
    const editor = makeEditor('<server-link data-server="97">[ССЫЛКА НА 97 СЕРВЕР]</server-link>')
    expect(serializeEditor(editor)).toBe('<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>')
  })

  it('ссылка с другим номером сервера', () => {
    const editor = makeEditor('<server-link data-server="111">[ССЫЛКА НА 111 СЕРВЕР]</server-link>')
    expect(serializeEditor(editor)).toBe('<link=500&500&111>[ССЫЛКА НА 111 СЕРВЕР]</link>')
  })

  it('ссылка в потоке текста', () => {
    const editor = makeEditor(
      'до <server-link data-server="100">[ССЫЛКА НА 100 СЕРВЕР]</server-link> после',
    )
    expect(serializeEditor(editor)).toBe('до <link=500&500&100>[ССЫЛКА НА 100 СЕРВЕР]</link> после')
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

/* ---------- serializeRange: выделение (Этап 4 — native copy) ---------- */

describe('serializeRange — выделение', () => {
  /** Диапазон, покрывающий всё содержимое элемента. */
  function selectAll(el: HTMLElement): Range {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range
  }

  it('сериализует всё выделение с тегами форматирования', () => {
    const editor = makeEditor('<b>важно</b> и обычный')
    expect(serializeRange(selectAll(editor))).toBe('<b>важно</b> и обычный')
  })

  it('обрезает частично выделенный текст, сохраняя обёртку элемента', () => {
    // Диапазон накрывает элемент <b> целиком и обрезает хвостовой текст по границе.
    // Частичное выделение внутри одного текстового узла здесь не тестируется:
    // jsdom в cloneContents клонирует такой текст без обёрток-предков (быстрый путь
    // в Range-impl.js), тогда как реальные браузеры сохраняют <b>/<i>/цвет.
    const editor = makeEditor('<b>абв</b>где')
    const tail = editor.lastChild
    expect(tail).toBeInstanceOf(Text)
    const range = document.createRange()
    range.setStart(editor, 0)
    range.setEnd(tail!, 1)
    expect(serializeRange(range)).toBe('<b>абв</b>г')
  })

  it('сохраняет цвет выделенного текста', () => {
    const editor = makeEditor('<span style="color: #ff0000">красное</span>')
    expect(serializeRange(selectAll(editor))).toBe('<#f00>красное</color>')
  })

  it('сериализует ссылку на сервер внутри выделения', () => {
    const editor = makeEditor(
      'до <server-link data-server="97">[ССЫЛКА НА 97 СЕРВЕР]</server-link> после',
    )
    expect(serializeRange(selectAll(editor))).toBe(
      'до <link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link> после',
    )
  })

  it('сериализует диапазон через несколько блочных детей', () => {
    const editor = makeEditor('<div>строка1</div><div>строка2</div>')
    expect(serializeRange(selectAll(editor))).toBe('строка1\nстрока2')
  })

  it('<br> внутри выделения превращается в перевод строки', () => {
    const editor = makeEditor('строка1<br>строка2')
    expect(serializeRange(selectAll(editor))).toBe('строка1\nстрока2')
  })

  it('хвостовые переводы строк выделения отбрасываются', () => {
    const editor = makeEditor('текст<br>')
    expect(serializeRange(selectAll(editor))).toBe('текст')
  })

  it('свёрнутый диапазон (каретка) даёт пустую строку', () => {
    const editor = makeEditor('текст')
    const range = document.createRange()
    range.setStart(editor.firstChild!, 1)
    range.setEnd(editor.firstChild!, 1)
    expect(serializeRange(range)).toBe('')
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
