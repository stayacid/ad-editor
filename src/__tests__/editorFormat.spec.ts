import { beforeEach, describe, expect, it } from 'vitest'

import {
  mergeWithSiblings,
  normalizeHex,
  sameFormat,
  shortenHex,
  styleColorToHex,
  toggleTag,
  toggleColor,
} from '../components/editorFormat'

/* ---------- тестовые утилиты ---------- */

function makeEditor(html: string): HTMLElement {
  const editor = document.createElement('div')
  editor.innerHTML = html
  document.body.append(editor)
  return editor
}

function selectAll(editor: HTMLElement): Range {
  const range = document.createRange()
  range.selectNodeContents(editor)
  return range
}

function selectOver(el: Element): Range {
  const range = document.createRange()
  range.selectNodeContents(el)
  return range
}

function caretAt(node: Node, offset: number): Range {
  const range = document.createRange()
  range.setStart(node, offset)
  range.setEnd(node, offset)
  return range
}

function selectOffsets(editor: HTMLElement, start: number, end: number): Range {
  // Выделение по символам видимого текста (пробелы и теги игнорируются).
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let seen = 0
  let started = false
  let node = walker.nextNode()
  while (node) {
    const len = (node.textContent ?? '').length
    if (!started && seen + len >= start) {
      range.setStart(node, start - seen)
      started = true
    }
    if (started && seen + len >= end) {
      range.setEnd(node, end - seen)
      return range
    }
    seen += len
    node = walker.nextNode()
  }
  throw new Error('offsets out of range')
}

beforeEach(() => {
  document.body.innerHTML = ''
})

/* ---------- цвет: валидация и нормализация ---------- */

describe('normalizeHex', () => {
  it('раскрывает 3-символьный hex (требование плана)', () => {
    expect(normalizeHex('fff')).toBe('#ffffff')
    expect(normalizeHex('#abc')).toBe('#aabbcc')
  })

  it('принимает 6 символов', () => {
    expect(normalizeHex('#1a2b3c')).toBe('#1a2b3c')
    expect(normalizeHex('A1B2C3')).toBe('#a1b2c3')
  })

  it('отклоняет некорректный ввод', () => {
    expect(normalizeHex('')).toBeNull()
    expect(normalizeHex('ff')).toBeNull()
    expect(normalizeHex('ggg')).toBeNull()
    expect(normalizeHex('#12345')).toBeNull()
  })
})

describe('styleColorToHex', () => {
  it('распознаёт hex и rgb()', () => {
    expect(styleColorToHex('#fff')).toBe('#ffffff')
    expect(styleColorToHex('rgb(255, 0, 0)')).toBe('#ff0000')
    expect(styleColorToHex('')).toBeNull()
    expect(styleColorToHex('red')).toBeNull()
  })
})

describe('shortenHex', () => {
  it('оставляет первый, третий и пятый символы hex (требование плана)', () => {
    expect(shortenHex('#ff0000')).toBe('#f00')
    expect(shortenHex('#aabbcc')).toBe('#abc')
    // a1b2c3 → a(1-й), b(3-й), c(5-й)
    expect(shortenHex('#a1b2c3')).toBe('#abc')
    expect(shortenHex('123456')).toBe('#135')
    expect(shortenHex('#abcdef')).toBe('#ace')
  })

  it('идемпотентна для трёхзначных значений', () => {
    expect(shortenHex('#fff')).toBe('#fff')
    expect(shortenHex('f00')).toBe('#f00')
  })

  it('отклоняет некорректный ввод', () => {
    expect(shortenHex('')).toBeNull()
    expect(shortenHex('#gg0000')).toBeNull()
    expect(shortenHex('#12')).toBeNull()
  })
})

/* ---------- toggle тегов (B/I/U/S) ---------- */

describe('toggleTag', () => {
  it('применяет жирный к выделению и снимает его повторным нажатием', () => {
    const editor = makeEditor('текст')
    const after = toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('<b>текст</b>')
    expect(after).not.toBeNull()

    toggleTag(editor, after!, 'B')
    expect(editor.innerHTML).toBe('текст')
  })

  it('РЕГРЕССИЯ: частичное выделение жирного не плодит <b><b> при включении', () => {
    // Старый баг: выделение целиком «накрывает» обёртку, но rangeWithinElement
    // считал его не целиком внутри → вложенный <b><b>раз</b> два</b>.
    const editor = makeEditor('<b>раз</b> два')
    const after = toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('<b>раз два</b>')

    // Повторное нажатие снимает жирный со всего выделения.
    toggleTag(editor, after!, 'B')
    expect(editor.innerHTML).toBe('раз два')
  })

  it('РЕГРЕССИЯ: нажатие на полностью жирном тексте снимает формат', () => {
    const editor = makeEditor('<b>текст</b>')
    toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('текст')
    // Второе нажатие снова включает жирный (корректный toggle),
    // а не создаёт вложенную обёртку.
    const after = toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('<b>текст</b>')
    expect(after).not.toBeNull()
    expect(editor.querySelectorAll('b').length).toBe(1)
  })

  it('снимает жирный со всех обёрток в выделении', () => {
    const editor = makeEditor('<b>раз</b> <b>два</b>')
    toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('раз два')
  })

  it('сохраняет вложенные обёртки другого формата', () => {
    const editor = makeEditor('<b><i>текст</i></b>')
    toggleTag(editor, selectAll(editor), 'B')
    expect(editor.innerHTML).toBe('<i>текст</i>')

    const editor2 = makeEditor('<b><i>текст</i></b>')
    toggleTag(editor2, selectAll(editor2), 'I')
    expect(editor2.innerHTML).toBe('<b>текст</b>')
  })

  it('форматирует только выделенную часть слова', () => {
    const editor = makeEditor('привет')
    const range = selectOffsets(editor, 0, 3)
    toggleTag(editor, range, 'B')
    expect(editor.innerHTML).toBe('<b>при</b>вет')
  })

  it('РЕГРЕССИЯ: без выделения текста ничего не делает, пустые обёртки не создаются', () => {
    // Свёрнутая каретка вне обёртки (раньше здесь создавался пустой <b>).
    const editor = makeEditor('текст')
    expect(toggleTag(editor, caretAt(editor.firstChild!, 2), 'B')).toBeNull()
    expect(editor.innerHTML).toBe('текст')

    // Свёрнутая каретка внутри обёртки — тоже без изменений (раньше формат снимался).
    const editor2 = makeEditor('<b>текст</b>')
    const b = editor2.querySelector('b')!
    expect(toggleTag(editor2, caretAt(b.firstChild!, 2), 'B')).toBeNull()
    expect(editor2.innerHTML).toBe('<b>текст</b>')

    // Пустой редактор: Ctrl+A даёт свёрнутый range — тоже no-op.
    const editor3 = makeEditor('')
    expect(toggleTag(editor3, selectAll(editor3), 'B')).toBeNull()
    expect(editor3.innerHTML).toBe('')
  })

  it('выделение без текста (пустая строка, одни пробелы) не создаёт тегов', () => {
    // Выделение пустой строки (только <br>, текста нет).
    const editor = makeEditor('<div>текст</div><div><br></div>')
    const emptyLine = editor.querySelectorAll('div')[1]!
    const range = document.createRange()
    range.selectNodeContents(emptyLine)
    expect(toggleTag(editor, range, 'B')).toBeNull()
    expect(editor.innerHTML).toBe('<div>текст</div><div><br></div>')

    // Выделение из одних пробелов.
    const editor2 = makeEditor('   ')
    expect(toggleTag(editor2, selectAll(editor2), 'B')).toBeNull()
    expect(editor2.innerHTML).toBe('   ')
  })

  it('подчёркивание и зачёркивание работают как toggle', () => {
    const editor = makeEditor('текст')
    let after = toggleTag(editor, selectAll(editor), 'U')
    expect(editor.innerHTML).toBe('<u>текст</u>')
    after = toggleTag(editor, after!, 'U')
    expect(editor.innerHTML).toBe('текст')

    after = toggleTag(editor, selectAll(editor), 'S')
    expect(editor.innerHTML).toBe('<s>текст</s>')
    toggleTag(editor, after!, 'S')
    expect(editor.innerHTML).toBe('текст')
  })

  it('жирный + курсив одновременно: снятие одного не трогает другое', () => {
    const editor = makeEditor('текст')
    let after = toggleTag(editor, selectAll(editor), 'B')
    after = toggleTag(editor, after!, 'I')
    expect(editor.innerHTML).toBe('<b><i>текст</i></b>')

    // Снимаем курсив — жирный остаётся.
    after = toggleTag(editor, after!, 'I')
    expect(editor.innerHTML).toBe('<b>текст</b>')
  })
})

/* ---------- toggle цвета ---------- */

describe('toggleColor', () => {
  it('применяет цвет и снимает его повторным нажатием', () => {
    const editor = makeEditor('текст')
    const after = toggleColor(editor, selectAll(editor), '#ff0000')
    const span = editor.querySelector('span')
    expect(span).not.toBeNull()
    expect(styleColorToHex(span!.style.color)).toBe('#ff0000')

    toggleColor(editor, after!, '#ff0000')
    expect(editor.querySelector('span')).toBeNull()
    expect(editor.textContent).toBe('текст')
  })

  it('rgb и hex одного цвета считаются одинаковым форматированием', () => {
    const editor = makeEditor('<span style="color: rgb(255, 0, 0)">текст</span>')
    toggleColor(editor, selectAll(editor), '#ff0000')
    expect(editor.querySelector('span')).toBeNull()
    expect(editor.textContent).toBe('текст')
  })

  it('РЕГРЕССИЯ: повторно окрашенное выделение не накапливает span', () => {
    const editor = makeEditor('<span style="color: rgb(255, 0, 0)">раз</span> два')
    const after = toggleColor(editor, selectAll(editor), '#ff0000')
    // Теперь весь текст в красном — повторное нажатие должно снять цвет,
    // а не вложить span внутрь span.
    toggleColor(editor, after!, '#ff0000')
    expect(editor.textContent).toBe('раз два')
    expect(editor.querySelector('span')).toBeNull()
  })

  it('РЕГРЕССИЯ: без выделения текста цвет не меняется, пустые span не создаются', () => {
    // Свёрнутая каретка вне span (раньше здесь создавался пустой цветной span).
    const editor = makeEditor('текст')
    expect(toggleColor(editor, caretAt(editor.firstChild!, 2), '#ff0000')).toBeNull()
    expect(editor.innerHTML).toBe('текст')

    // Свёрнутая каретка внутри span того же цвета — тоже без изменений.
    const editor2 = makeEditor('<span style="color: #ff0000">текст</span>')
    const span = editor2.querySelector('span')!
    expect(toggleColor(editor2, caretAt(span.firstChild!, 2), '#ff0000')).toBeNull()
    const remaining = editor2.querySelector('span')
    expect(remaining).not.toBeNull()
    expect(styleColorToHex(remaining!.style.color)).toBe('#ff0000')
    expect(editor2.textContent).toBe('текст')

    // Выделение без текста — тоже no-op.
    const editor3 = makeEditor('<div><br></div>')
    const emptyLine = editor3.querySelector('div')!
    const range = document.createRange()
    range.selectNodeContents(emptyLine)
    expect(toggleColor(editor3, range, '#ff0000')).toBeNull()
    expect(editor3.querySelector('span')).toBeNull()
  })

  it('снятие цвета не задевает обёртки другого цвета', () => {
    const editor = makeEditor('<span style="color: rgb(255, 0, 0)">текст</span>')
    // Запрашиваем синий: красный не считается целевым — оборачиваем.
    toggleColor(editor, selectAll(editor), '#0000ff')
    expect(editor.querySelectorAll('span').length).toBe(2)

    // Повторное нажатие синим снимает только синий слой, красный остаётся.
    toggleColor(editor, selectAll(editor), '#0000ff')
    const remaining = editor.querySelector('span')
    expect(remaining).not.toBeNull()
    expect(styleColorToHex(remaining!.style.color)).toBe('#ff0000')
    expect(editor.textContent).toBe('текст')
  })
})

/* ---------- ссылки на серверы: защита от слияния (Этап 4б) ---------- */

describe('sameFormat / mergeWithSiblings — ссылки на серверы', () => {
  it('sameFormat никогда не склеивает ссылки (даже с собой)', () => {
    const editor = makeEditor(
      '<server-link data-server="97">a</server-link><server-link data-server="98">b</server-link><b></b>',
    )
    const link = editor.querySelector('server-link')!
    const b = editor.querySelector('b')!
    expect(sameFormat(link, link)).toBe(false)
    expect(sameFormat(link, b)).toBe(false)
    expect(sameFormat(b, b)).toBe(true)
  })

  it('две соседние ссылки не склеиваются mergeWithSiblings', () => {
    const editor = makeEditor(
      '<server-link data-server="97">a</server-link><server-link data-server="98">b</server-link>',
    )
    const links = editor.querySelectorAll('server-link')
    mergeWithSiblings(links[1]!)
    expect(editor.querySelectorAll('server-link')).toHaveLength(2)
    expect(links[0]!.getAttribute('data-server')).toBe('97')
    expect(links[1]!.getAttribute('data-server')).toBe('98')
  })

  it('снятие format-обёртки не склеивает стоящие рядом ссылки', () => {
    // Контрпример из плана: при unwrap <b> ссылки становятся соседями —
    // слияние исказило бы номер сервера.
    const editor = makeEditor(
      '<b><server-link data-server="97">a</server-link><server-link data-server="98">b</server-link></b>',
    )
    toggleTag(editor, selectAll(editor), 'B')
    expect(editor.querySelector('b')).toBeNull()
    expect(editor.querySelectorAll('server-link')).toHaveLength(2)
    expect(editor.textContent).toBe('ab')
  })

  it('форматирование внутри ссылки не разрушает её', () => {
    const editor = makeEditor('<server-link data-server="97">текст</server-link>')
    const link = editor.querySelector('server-link')!
    toggleTag(editor, selectOver(link), 'B')
    expect(editor.querySelector('server-link')?.getAttribute('data-server')).toBe('97')
    expect(editor.querySelector('server-link > b')?.textContent).toBe('текст')
    // Round-trip: сериализация сохраняет ссылку с вложенным форматом.
    expect(editor.textContent).toBe('текст')
  })
})
