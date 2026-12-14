import { describe, expect, it } from 'vitest'

import {
  LINK_TAG_PREFIX,
  SERVER_ATTR,
  SERVER_LINK_TAG,
  SERVER_MAX,
  SERVER_MIN,
  buildServerLink,
  escapeServerLink,
  isServerLink,
  parseLinkServer,
  serverLinkOpenTag,
  serverLinkText,
  serverOptions,
} from '../components/editorLink'

/* ---------- перечень серверов ---------- */

describe('serverOptions', () => {
  it('возвращает серверы 97…111 включительно', () => {
    const options = serverOptions()
    expect(options).toHaveLength(SERVER_MAX - SERVER_MIN + 1)
    expect(options[0]).toBe(97)
    expect(options[options.length - 1]).toBe(111)
    expect(options).toContain(104)
  })

  it('номера идут строго по возрастанию без пропусков', () => {
    const options = serverOptions()
    options.forEach((server, i) => {
      expect(server).toBe(SERVER_MIN + i)
    })
  })
})

/* ---------- отображаемый текст и тег ---------- */

describe('serverLinkText', () => {
  it('формирует «[ССЫЛКА НА {N} СЕРВЕР]»', () => {
    expect(serverLinkText(97)).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
    expect(serverLinkText('111')).toBe('[ССЫЛКА НА 111 СЕРВЕР]')
  })
})

describe('serverLinkOpenTag', () => {
  it('строит тег вида <link=500&500&{N}>', () => {
    expect(serverLinkOpenTag(97)).toBe('<link=500&500&97>')
    expect(serverLinkOpenTag('100')).toBe(`<link=${LINK_TAG_PREFIX}&100>`)
  })
})

describe('parseLinkServer', () => {
  it('достаёт номер из «500&500&{N}»', () => {
    expect(parseLinkServer('500&500&97')).toBe('97')
    expect(parseLinkServer('500&500&111')).toBe('111')
  })

  it('принимает значение без префикса (номер — последняя часть)', () => {
    expect(parseLinkServer('97')).toBe('97')
  })

  it('отклоняет нечисловой номер', () => {
    expect(parseLinkServer('500&500&abc')).toBeNull()
    expect(parseLinkServer('500&500&')).toBeNull()
    expect(parseLinkServer('')).toBeNull()
    expect(parseLinkServer('500&500&9 7')).toBeNull()
  })
})

/* ---------- элемент ссылки в DOM ---------- */

describe('buildServerLink', () => {
  it('создаёт <server-link data-server="{N}"> с текстом ссылки', () => {
    const link = buildServerLink(97)
    expect(link.tagName).toBe(SERVER_LINK_TAG.toUpperCase())
    expect(link.getAttribute(SERVER_ATTR)).toBe('97')
    expect(link.textContent).toBe('[ССЫЛКА НА 97 СЕРВЕР]')
  })

  it('элемент не является ссылкой по умолчанию для других тегов', () => {
    const div = document.createElement('div')
    const span = document.createElement('span')
    const a = document.createElement('a')
    expect(isServerLink(div)).toBe(false)
    expect(isServerLink(span)).toBe(false)
    expect(isServerLink(a)).toBe(false)
    expect(isServerLink(null)).toBe(false)
    expect(isServerLink(buildServerLink(100))).toBe(true)
  })
})

/* ---------- вынос точки вставки из ссылки ---------- */

describe('escapeServerLink', () => {
  it('возвращает range без изменений, если начало не внутри ссылки', () => {
    const editor = document.createElement('div')
    const text = document.createTextNode('текст')
    editor.appendChild(text)
    editor.appendChild(buildServerLink(97))

    // Каретка в текстовом узле напрямую под редактором.
    const range = document.createRange()
    range.setStart(text, 2)
    range.collapse(true)
    expect(escapeServerLink(editor, range)).toBe(range)

    // Каретка непосредственно под редактором (до/после потомков).
    const direct = document.createRange()
    direct.setStart(editor, 1)
    direct.collapse(true)
    expect(escapeServerLink(editor, direct)).toBe(direct)
  })

  it('выносит свёрнутый range из текста ссылки сразу после ссылки', () => {
    const editor = document.createElement('div')
    const link = buildServerLink(97)
    editor.appendChild(link)
    const text = link.firstChild as Text

    const range = document.createRange()
    range.setStart(text, 0)
    range.collapse(true)

    const escaped = escapeServerLink(editor, range)
    expect(escaped).not.toBe(range)
    expect(escaped.collapsed).toBe(true)
    expect(escaped.startContainer).toBe(editor)
    // Offset 1 — сразу после единственного потомка (ссылки).
    expect(escaped.startOffset).toBe(1)
  })

  it('выносит range, если startContainer — сам элемент ссылки', () => {
    const editor = document.createElement('div')
    const link = buildServerLink(97)
    editor.appendChild(link)

    const range = document.createRange()
    range.setStart(link, 0)
    range.collapse(true)

    const escaped = escapeServerLink(editor, range)
    expect(escaped.collapsed).toBe(true)
    expect(escaped.startContainer).toBe(editor)
    expect(escaped.startOffset).toBe(1)
  })

  it('несвёрнутое выделение внутри ссылки сворачивается в range после ссылки', () => {
    const editor = document.createElement('div')
    const link = buildServerLink(97)
    editor.appendChild(link)
    const text = link.firstChild as Text

    // Пользователь выдели часть текста ссылки — ссылка атомарна, поэтому
    // выделение заменяется точкой вставки после ссылки.
    const range = document.createRange()
    range.setStart(text, 3)
    range.setEnd(text, 10)

    const escaped = escapeServerLink(editor, range)
    expect(escaped.collapsed).toBe(true)
    expect(escaped.startContainer).toBe(editor)
    expect(escaped.startOffset).toBe(1)
  })

  it('при уже вложенных ссылках выносит за внешнюю', () => {
    const editor = document.createElement('div')
    const outer = buildServerLink(97)
    const inner = buildServerLink(98)
    outer.appendChild(inner)
    editor.appendChild(outer)
    const innerText = inner.firstChild as Text

    const range = document.createRange()
    range.setStart(innerText, 0)
    range.collapse(true)

    const escaped = escapeServerLink(editor, range)
    expect(escaped.startContainer).toBe(editor)
    // За внешней ссылкой (offset 1), а не между вложенными.
    expect(escaped.startOffset).toBe(1)
  })
})
