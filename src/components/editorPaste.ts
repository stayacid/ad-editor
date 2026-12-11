/**
 * Вставка в окно WYSIWYG-редактора.
 *
 * «Текст с форматированием» может прийти из буфера обмена двумя способами:
 *
 *  1. Rich-HTML (clipboardData text/html) — из Word, веб-страницы, другого
 *     редактора. normalizePastedHtml санитизирует такой HTML до модели
 *     редактора: остаются только <b>/<i>/<s>/<u> и цвет текста, всё остальное
 *     (классы, id, скрипты, таблицы, картинки) отбрасывается.
 *
 *  2. Tagged-строка (clipboardData text/plain) — формат, который сам редактор
 *     выдаёт кнопкой «Копировать» (<b>…</b>, <#fff>…</color>,
 *     <link=500&500&97>…</link>). parseTaggedString собирает из неё DOM —
 *     это инверсия serializeEditor.
 *
 * Обе функции чистые (не зависят от Vue и window.getSelection) и покрыты
 * тестами (src/__tests__/editorPaste.spec.ts). Возвращают DocumentFragment,
 * который вставляется в позицию каретки через Range API.
 */

import { styleColorToHex } from './editorFormat'
import {
  SERVER_ATTR,
  SERVER_LINK_TAG,
  isServerLink,
  parseLinkServer,
} from './editorLink'

/* ---------- парсинг tagged-строки (инверсия serializeEditor) ---------- */

/** Теги форматирования модели редактора (нижний регистр). */
type FormatTag = 'b' | 'i' | 's' | 'u'

type TagToken =
  | { kind: 'open'; tag: FormatTag }
  | { kind: 'close'; tag: FormatTag }
  | { kind: 'open-color'; hex: string }
  | { kind: 'close-color' }
  | { kind: 'open-link'; server: string }
  | { kind: 'close-link' }

interface TagMatch {
  token: TagToken
  length: number
}

const FORMAT_TAGS: readonly FormatTag[] = ['b', 'i', 's', 'u']

/**
 * Пытается распознать тег в начале строки source. Возвращает токен и длину
 * распознанной подстроки либо null, если это не известный тег (тогда символ
 * '<' трактуется как обычный текст).
 */
function matchTagToken(source: string): TagMatch | null {
  // Открытие цвета: <#fff> или <#ffffff> (3 или 6 hex-символов).
  const color = source.match(/^<#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})>/)
  if (color) {
    const hex = (color[1] ?? '').toLowerCase()
    // '<#' (2) + hex + '>' (1)
    return { token: { kind: 'open-color', hex: `#${hex}` }, length: hex.length + 3 }
  }

  if (source.startsWith('</color>')) {
    return { token: { kind: 'close-color' }, length: '</color>'.length }
  }

  // Ссылка на сервер: <link=500&500&97>…</link>. Номер сервера — последняя
  // часть значения атрибута после '&'; если она не число, тег не распознаётся
  // и '<' остаётся обычным текстом.
  const link = source.match(/^<link=([^>]*)>/)
  if (link) {
    const server = parseLinkServer(link[1] ?? '')
    if (server !== null) {
      return { token: { kind: 'open-link', server }, length: link[0].length }
    }
  }

  if (source.startsWith('</link>')) {
    return { token: { kind: 'close-link' }, length: '</link>'.length }
  }

  for (const tag of FORMAT_TAGS) {
    if (source.startsWith(`<${tag}>`)) {
      return { token: { kind: 'open', tag }, length: tag.length + 2 }
    }
    if (source.startsWith(`</${tag}>`)) {
      return { token: { kind: 'close', tag }, length: tag.length + 3 }
    }
  }

  return null
}

/**
 * Признак tagged-формата редактора: в тексте есть теги <b>/<i>/<s>/<u>,
 * открытие цвета <#xxx>…</color> или закрытие </color>, либо тег ссылки на
 * сервер <link=…>. Используется при вставке, чтобы отличить tagged-строку
 * кнопки «Копировать» от произвольного текста — например, от HTML-экранированной
 * копии, которую браузер кладёт в text/html вместе с обычным текстом.
 */
export function looksLikeTaggedFormat(text: string): boolean {
  return /<\/?[bisu]>|<#[0-9a-fA-F]{3,6}>|<\/color>|<link=/.test(text)
}

/**
 * Разбирает tagged-строку (формат кнопки «Копировать») в DOM-фрагмент.
 * Инверсия serializeEditor: <b>/<i>/<s>/<u>, цвет <#xxx>…</color>, ссылка на
 * сервер <link=500&500&{N}>…</link>, переносы строк '\n' → <br>.
 * Некорректные/незакрытые теги обрабатываются устойчиво: '<', не образующий
 * известный тег, остаётся текстом, а незакрытый тег закрывается автоматически
 * в конце строки.
 */
export function parseTaggedString(text: string): DocumentFragment {
  const frag = document.createDocumentFragment()
  // Стек открытых контейнеров; снизу — фрагмент (корень вставляемого дерева).
  const stack: ParentNode[] = [frag]
  const top = (): ParentNode => stack[stack.length - 1] ?? frag

  const open = (el: HTMLElement): void => {
    top().appendChild(el)
    stack.push(el)
  }

  // Закрывает ближайший подходящий элемент и всё, что вложено в него.
  const closeWhere = (matches: (el: HTMLElement) => boolean): void => {
    for (let j = stack.length - 1; j >= 1; j -= 1) {
      const el = stack[j]
      if (el instanceof HTMLElement && matches(el)) {
        stack.length = j
        return
      }
    }
  }

  let buffer = ''
  const flush = (): void => {
    if (buffer) {
      top().appendChild(document.createTextNode(buffer))
      buffer = ''
    }
  }

  let i = 0
  while (i < text.length) {
    const ch = text.charAt(i)

    if (ch === '\n') {
      flush()
      top().appendChild(document.createElement('br'))
      i += 1
      continue
    }

    if (ch === '<') {
      const match = matchTagToken(text.slice(i))
      if (match) {
        flush()
        const { token } = match
        if (token.kind === 'open') {
          open(document.createElement(token.tag))
        } else if (token.kind === 'close') {
          const tag = token.tag
          closeWhere((el) => el.tagName.toLowerCase() === tag)
        } else if (token.kind === 'open-color') {
          const span = document.createElement('span')
          span.style.color = token.hex
          open(span)
        } else if (token.kind === 'close-color') {
          closeWhere((el) => el.tagName === 'SPAN' && el.style.color !== '')
        } else if (token.kind === 'open-link') {
          const link = document.createElement(SERVER_LINK_TAG)
          link.setAttribute(SERVER_ATTR, token.server)
          open(link)
        } else {
          closeWhere((el) => isServerLink(el))
        }
        i += match.length
        continue
      }
      // Не известный тег — '<' остаётся обычным символом.
      buffer += '<'
      i += 1
      continue
    }

    buffer += ch
    i += 1
  }
  flush()

  return frag
}

/* ---------- санитизация rich-HTML ---------- */

/** Отображение «исходный тег → тег модели редактора». */
const HTML_FORMAT_TAGS: Record<string, FormatTag> = {
  B: 'b',
  STRONG: 'b',
  I: 'i',
  EM: 'i',
  S: 's',
  STRIKE: 's',
  DEL: 's',
  U: 'u',
}

/** Теги, содержимое которых полностью отбрасывается (скрипты, формы, медиа…). */
const DROP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'HEAD',
  'META',
  'LINK',
  'TITLE',
  'BASE',
  'NOSCRIPT',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'APPLET',
  'SVG',
  'MATH',
  'CANVAS',
  'MAP',
  'AREA',
  'FORM',
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
  'OPTION',
  'VIDEO',
  'AUDIO',
  'SOURCE',
  'TRACK',
  'TEMPLATE',
  'SLOT',
  'PORTAL',
])

/** Блочные теги: граница блока — перевод строки. */
const BLOCK_TAGS = new Set([
  'DIV',
  'P',
  'LI',
  'UL',
  'OL',
  'DL',
  'DT',
  'DD',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'PRE',
  'HR',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TD',
  'TH',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'MAIN',
  'ASIDE',
  'NAV',
  'FIGURE',
  'FIGCAPTION',
  'ADDRESS',
])

function appendChildren(source: ParentNode, target: ParentNode): void {
  for (const child of Array.from(source.childNodes)) {
    appendNode(child, target)
  }
}

function appendNode(source: Node, target: ParentNode): void {
  if (source.nodeType === Node.TEXT_NODE) {
    const text = source.textContent ?? ''
    if (text) target.appendChild(document.createTextNode(text))
    return
  }
  // Узлы из DOMParser могут принадлежать другому realm, поэтому проверяем
  // nodeType, а не instanceof.
  if (source.nodeType !== Node.ELEMENT_NODE) return

  const el = source as HTMLElement
  const tag = el.tagName.toUpperCase()
  if (DROP_TAGS.has(tag)) return
  if (tag === 'BR') {
    target.appendChild(document.createElement('br'))
    return
  }

  const formatTag = HTML_FORMAT_TAGS[tag]
  const color = el.style.color ? styleColorToHex(el.style.color) : null

  // Обёртки: цвет снаружи, формат внутри. Порядок не важен для модели.
  const wrappers: HTMLElement[] = []
  if (color) {
    const span = document.createElement('span')
    span.style.color = color
    wrappers.push(span)
  }
  if (formatTag) wrappers.push(document.createElement(formatTag))

  let fill: ParentNode = target
  for (const wrapper of wrappers) {
    fill.appendChild(wrapper)
    fill = wrapper
  }

  appendChildren(el, fill)

  // Граница блока — перевод строки (не дублируем, если уже стоит <br>).
  const last = target.lastChild
  if (
    BLOCK_TAGS.has(tag) &&
    !(last instanceof HTMLElement && last.tagName === 'BR')
  ) {
    target.appendChild(document.createElement('br'))
  }
}

/** Убирает <br> в самом конце фрагмента (хвостовой перенос не нужен). */
function stripTrailingBreaks(frag: DocumentFragment): void {
  let last = frag.lastChild
  while (last instanceof HTMLElement && last.tagName === 'BR') {
    frag.removeChild(last)
    last = frag.lastChild
  }
}

/**
 * Приводит произвольный rich-HTML (из Word, веб-страницы и т.п.) к модели
 * редактора: оставляет только <b>/<i>/<s>/<u>, цвет текста и переносы строк.
 * Все остальные теги, атрибуты и ресурсы отбрасываются. Парсинг выполняется
 * через DOMParser — скрипты не исполняются и ресурсы не загружаются.
 */
export function normalizePastedHtml(html: string): DocumentFragment {
  const frag = document.createDocumentFragment()
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (doc.body) appendChildren(doc.body, frag)
  stripTrailingBreaks(frag)
  return frag
}