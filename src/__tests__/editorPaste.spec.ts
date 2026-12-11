import { describe, expect, it } from 'vitest'

import { serializeEditor } from '../components/editorCopy'
import { styleColorToHex } from '../components/editorFormat'
import { normalizePastedHtml, looksLikeTaggedFormat, parseTaggedString } from '../components/editorPaste'

/* ---------- тестовые утилиты ---------- */

/** Разворачивает фрагмент в контейнер для удобных querySelector/innerHTML. */
function toContainer(frag: DocumentFragment): HTMLElement {
  const container = document.createElement('div')
  container.appendChild(frag)
  return container
}

/* ---------- parseTaggedString ---------- */

describe('parseTaggedString — теги', () => {
  it('обычный текст возвращает текстовый узел без обёрток', () => {
    const c = toContainer(parseTaggedString('привет мир'))
    expect(c.textContent).toBe('привет мир')
    expect(c.querySelector('b, i, s, u, span')).toBeNull()
  })

  it('<b>…</b> → <b>', () => {
    const c = toContainer(parseTaggedString('<b>важно</b>'))
    expect(c.querySelector('b')?.textContent).toBe('важно')
  })

  it('распознаёт <i>, <s>, <u>', () => {
    expect(toContainer(parseTaggedString('<i>x</i>')).querySelector('i')?.textContent).toBe('x')
    expect(toContainer(parseTaggedString('<s>x</s>')).querySelector('s')?.textContent).toBe('x')
    expect(toContainer(parseTaggedString('<u>x</u>')).querySelector('u')?.textContent).toBe('x')
  })

  it('вложенные теги форматирования', () => {
    const c = toContainer(parseTaggedString('<b><i>x</i></b>'))
    expect(c.querySelector('b')?.querySelector('i')?.textContent).toBe('x')
  })

  it('несколько форматов в строке', () => {
    const c = toContainer(parseTaggedString('<b>ж</b> <i>к</i> <s>з</s> <u>п</u>'))
    expect(c.querySelector('b')?.textContent).toBe('ж')
    expect(c.querySelector('i')?.textContent).toBe('к')
    expect(c.querySelector('s')?.textContent).toBe('з')
    expect(c.querySelector('u')?.textContent).toBe('п')
  })
})

describe('parseTaggedString — цвет', () => {
  it('<#f00>…</color> → span с цветом', () => {
    const c = toContainer(parseTaggedString('<#f00>красное</color>'))
    const span = c.querySelector('span')
    expect(span).not.toBeNull()
    expect(span?.textContent).toBe('красное')
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
  })

  it('принимает и 6-значный hex', () => {
    const c = toContainer(parseTaggedString('<#ff0000>x</color>'))
    expect(styleColorToHex(c.querySelector('span')?.style.color ?? '')).toBe('#ff0000')
  })

  it('цвет внутри формата', () => {
    const c = toContainer(parseTaggedString('<#f00><b>красный жирный</b></color>'))
    const span = c.querySelector('span')
    const b = c.querySelector('b')
    expect(span).not.toBeNull()
    expect(b).not.toBeNull()
    expect(b?.textContent).toBe('красный жирный')
    expect(span?.contains(b)).toBe(true)
  })
})

describe('parseTaggedString — ссылки на серверы (Этап 4б)', () => {
  it('<link=500&500&97>…</link> → server-link с data-server', () => {
    const c = toContainer(parseTaggedString('<link=500&500&97>[ССЫЛКА НА 97 СЕРВЕР]</link>'))
    const link = c.querySelector('server-link')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('data-server')).toBe('97')
    expect(link?.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
  })

  it('round-trip: serializeEditor(parseTaggedString(s)) === s', () => {
    const s = 'текст <link=500&500&105>[ССЫЛКА НА 105 СЕРВЕР]</link> хвост'
    const c = toContainer(parseTaggedString(s))
    expect(serializeEditor(c)).toBe(s)
  })

  it('несколько ссылок в строке сохраняют номера', () => {
    const c = toContainer(
      parseTaggedString('<link=500&500&97>a</link> и <link=500&500&98>b</link>'),
    )
    const links = c.querySelectorAll('server-link')
    expect(links).toHaveLength(2)
    expect(links[0]?.getAttribute('data-server')).toBe('97')
    expect(links[1]?.getAttribute('data-server')).toBe('98')
  })

  it('формат внутри ссылки переживает round-trip', () => {
    const s = '<link=500&500&97><b>текст</b></link>'
    const c = toContainer(parseTaggedString(s))
    expect(c.querySelector('server-link > b')?.textContent).toBe('текст')
    expect(serializeEditor(c)).toBe(s)
  })

  it('ссылка внутри формата переживает round-trip', () => {
    const s = '<b><link=500&500&98>[ССЫЛКА НА 98 СЕРВЕР]</link></b>'
    const c = toContainer(parseTaggedString(s))
    expect(c.querySelector('b > server-link')).not.toBeNull()
    expect(serializeEditor(c)).toBe(s)
  })

  it('ссылка и цвет в одной строке', () => {
    const c = toContainer(
      parseTaggedString('<#f00>красный</color> <link=500&500&99>[ССЫЛКА НА 99 СЕРВЕР]</link>'),
    )
    expect(c.querySelector('span')?.textContent).toBe('красный')
    expect(c.querySelector('server-link')?.getAttribute('data-server')).toBe('99')
  })

  it('<link=…&abc> не считается ссылкой — тег остаётся текстом', () => {
    // Невалидный открывающий тег остаётся текстом; «осиротевший» </link>
    // отбрасывается — как и </b> без открывающего тега.
    const c = toContainer(parseTaggedString('<link=500&500&abc>x</link>'))
    expect(c.querySelector('server-link')).toBeNull()
    expect(c.textContent).toBe('<link=500&500&abc>x')
  })

  it('неизвестный тег внутри ссылки не ломает её закрытие', () => {
    const c = toContainer(parseTaggedString('<link=500&500&97><foo>текст</foo></link>'))
    const link = c.querySelector('server-link')
    expect(link?.getAttribute('data-server')).toBe('97')
    expect(link?.textContent).toBe('<foo>текст</foo>')
  })

  it('looksLikeTaggedFormat распознаёт тег ссылки', () => {
    expect(looksLikeTaggedFormat('<link=500&500&97>x</link>')).toBe(true)
    expect(looksLikeTaggedFormat('обычный текст')).toBe(false)
  })
})

describe('parseTaggedString — переносы и устойчивость', () => {
  it('перевод строки → <br>', () => {
    const c = toContainer(parseTaggedString('a\nb'))
    expect(c.innerHTML).toBe('a<br>b')
  })

  it("не известный '<' остаётся текстом", () => {
    const c = toContainer(parseTaggedString('a < b'))
    expect(c.textContent).toBe('a < b')
  })

  it("'<b' без закрывающей '>' остаётся текстом", () => {
    const c = toContainer(parseTaggedString('x<b'))
    expect(c.textContent).toBe('x<b')
  })

  it('непарный закрывающий тег игнорируется', () => {
    const c = toContainer(parseTaggedString('</b>текст'))
    expect(c.textContent).toBe('текст')
  })

  it('незакрытый открывающий тег закрывается в конце', () => {
    const c = toContainer(parseTaggedString('<b>текст'))
    expect(c.querySelector('b')?.textContent).toBe('текст')
  })

  it('пустая строка → пустой фрагмент', () => {
    const c = toContainer(parseTaggedString(''))
    expect(c.textContent).toBe('')
    expect(c.childNodes.length).toBe(0)
  })

  it('round-trip: parse(serialize(editor)) совпадает с serialize(editor)', () => {
    const editor = document.createElement('div')
    editor.innerHTML =
      '<b>важно</b> <span style="color: rgb(255, 0, 0)">красное</span> <i>курсив</i>'
    const tagged = serializeEditor(editor)
    const c = toContainer(parseTaggedString(tagged))
    expect(serializeEditor(c)).toBe(tagged)
  })
})

/* ---------- normalizePastedHtml ---------- */

describe('normalizePastedHtml — теги форматирования', () => {
  it('<strong> → <b>', () => {
    const c = toContainer(normalizePastedHtml('<strong>важно</strong>'))
    expect(c.querySelector('b')?.textContent).toBe('важно')
    expect(c.querySelector('strong')).toBeNull()
  })

  it('<em> → <i>, <del>/<strike> → <s>, <u> сохраняется', () => {
    expect(toContainer(normalizePastedHtml('<em>x</em>')).querySelector('i')?.textContent).toBe('x')
    expect(toContainer(normalizePastedHtml('<del>x</del>')).querySelector('s')?.textContent).toBe('x')
    expect(toContainer(normalizePastedHtml('<strike>x</strike>')).querySelector('s')?.textContent).toBe('x')
    expect(toContainer(normalizePastedHtml('<u>x</u>')).querySelector('u')?.textContent).toBe('x')
  })

  it('вложенное форматирование сохраняется', () => {
    const c = toContainer(normalizePastedHtml('<b><i>x</i></b>'))
    expect(c.querySelector('b')?.querySelector('i')?.textContent).toBe('x')
  })

  it('цвет span сохраняется', () => {
    const c = toContainer(
      normalizePastedHtml('<span style="color: rgb(255, 0, 0)">красное</span>'),
    )
    const span = c.querySelector('span')
    expect(span).not.toBeNull()
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
  })

  it('цвет + формат одновременно', () => {
    const c = toContainer(
      normalizePastedHtml('<strong style="color: rgb(255, 0, 0)">x</strong>'),
    )
    const span = c.querySelector('span')
    const b = c.querySelector('b')
    expect(span).not.toBeNull()
    expect(b).not.toBeNull()
    expect(styleColorToHex(span?.style.color ?? '')).toBe('#ff0000')
    expect(span?.contains(b)).toBe(true)
    expect(b?.textContent).toBe('x')
  })
})

describe('normalizePastedHtml — санитизация', () => {
  it('<script> отбрасывается целиком', () => {
    const c = toContainer(normalizePastedHtml('<script>alert(1)</script>текст'))
    expect(c.textContent).toBe('текст')
    expect(c.querySelector('script')).toBeNull()
  })

  it('атрибуты (class, id, data-*) отбрасываются', () => {
    const c = toContainer(
      normalizePastedHtml('<div class="x" id="y" data-z="1">текст</div>'),
    )
    expect(c.textContent).toBe('текст')
    expect(c.querySelector('div')).toBeNull()
    expect(c.querySelector('[class]')).toBeNull()
  })

  it('<img> отбрасывается', () => {
    const c = toContainer(normalizePastedHtml('<img src="x.png">текст'))
    expect(c.textContent).toBe('текст')
    expect(c.querySelector('img')).toBeNull()
  })

  it('санитизирует сложный HTML с обёртками Word', () => {
    const html =
      '<html><body><div class="WordSection1">' +
      '<p style="margin:0"><strong>Жирный</strong> и ' +
      '<span style="color:#ff0000">красный</span></p></div></body></html>'
    const c = toContainer(normalizePastedHtml(html))
    expect(c.querySelector('b')?.textContent).toBe('Жирный')
    expect(styleColorToHex(c.querySelector('span')?.style.color ?? '')).toBe('#ff0000')
    expect(c.querySelector('div')).toBeNull()
  })
})

describe('normalizePastedHtml — переносы строк', () => {
  it('<p>…</p><p>…</p> → перевод строки', () => {
    const c = toContainer(normalizePastedHtml('<p>a</p><p>b</p>'))
    expect(c.innerHTML).toBe('a<br>b')
  })

  it('<br> сохраняется', () => {
    const c = toContainer(normalizePastedHtml('a<br>b'))
    expect(c.innerHTML).toBe('a<br>b')
  })

  it('хвостовые пустые блоки и <br> отбрасываются', () => {
    const c = toContainer(normalizePastedHtml('<p>a</p><p></p>'))
    expect(c.innerHTML).toBe('a')
  })
})