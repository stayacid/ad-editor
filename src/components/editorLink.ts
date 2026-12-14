/**
 * Ссылки на серверы (Этап 4б плана).
 *
 * Ссылка на сервер — это вставка в редактор по селексу тулбара: сервера
 * нумеруются 97…111. В DOM ссылка — кастомный элемент
 * <server-link data-server="{N}"> с отображаемым текстом «[ССЫЛКА НА {N}
 * СЕРВЕР]»: визуально это простой текст без оформления ссылки (без подчёркивания
 * и цвета). Кастомный тег (а не <a> или <span>) выбран потому, что <a> тянет
 * стили ссылки и особенности contenteditable, а <span> схлопывался бы
 * flattenSameTag/логикой цвета при форматировании внутри ссылки.
 *
 * В tagged-формате (копирование/вставка) ссылка сериализуется как
 * <link=500&500&{N}>[ССЫЛКА НА {N} СЕРВЕР]</link>; parseTaggedString
 * (editorPaste.ts) распознаёт такой тег и пересоздаёт элемент — round-trip
 * работает.
 *
 * Модуль чистый (не зависит от Vue и window.getSelection), покрыт тестами
 * (src/__tests__/editorLink.spec.ts).
 */

/** Нижняя граница номера сервера (включительно). */
export const SERVER_MIN = 97
/** Верхняя граница номера сервера (включительно). */
export const SERVER_MAX = 111

/** Имя тега элемента ссылки в DOM редактора (кастомный элемент). */
export const SERVER_LINK_TAG = 'server-link'
/** Атрибут элемента ссылки с номером сервера. */
export const SERVER_ATTR = 'data-server'
/** Фиксированный префикс тега ссылки в tagged-формате: <link=500&500&{N}>. */
export const LINK_TAG_PREFIX = '500&500'

/** Перечень серверов для селекта: 97…111. */
export function serverOptions(): number[] {
  const out: number[] = []
  for (let n = SERVER_MIN; n <= SERVER_MAX; n += 1) out.push(n)
  return out
}

/** Отображаемый текст ссылки в редакторе: [ССЫЛКА НА {N} СЕРВЕР]. */
export function serverLinkText(server: number | string): string {
  return `[ССЫЛКА НА ${server} СЕРВЕР]`
}

/** Является ли элемент ссылкой на сервер? */
export function isServerLink(el: Element | null): boolean {
  return el !== null && el.tagName.toLowerCase() === SERVER_LINK_TAG
}

/** Создаёт элемент ссылки <server-link data-server="{N}"> с отображаемым текстом. */
export function buildServerLink(server: number): HTMLElement {
  const el = document.createElement(SERVER_LINK_TAG)
  el.setAttribute(SERVER_ATTR, String(server))
  el.textContent = serverLinkText(server)
  return el
}

/**
 * Выносит точку вставки (range) за пределы ссылки на сервер: если начало
 * range находится внутри <server-link>, возвращает свёрнутый range сразу после
 * этой ссылки (если DOM уже повреждён вложенными ссылками — после внешней).
 * Иначе возвращает range как есть.
 *
 * Ссылка — атомарный контент: вставка внутрь неё привела бы к тому, что новая
 * ссылка вложилась в существующую (при копировании получился бы вложенный
 * <link=…> тег), а произвольный текст испортил бы текст ссылки. Браузер может
 * поставить каретку внутрь текста ссылки при focus() или по клику — этот
 * хелпер служит последней линией защиты перед вставкой.
 */
export function escapeServerLink(editor: HTMLElement, range: Range): Range {
  let node: Node | null = range.startContainer
  let link: Element | null = null
  while (node !== null && node !== editor) {
    if (node instanceof Element && isServerLink(node)) link = node
    node = node.parentNode
  }
  if (link === null) return range
  const escaped = document.createRange()
  escaped.setStartAfter(link)
  escaped.setEndAfter(link)
  escaped.collapse(true)
  return escaped
}

/** Открывающий тег ссылки в tagged-формате: <link=500&500&{N}>. */
export function serverLinkOpenTag(server: number | string): string {
  return `<link=${LINK_TAG_PREFIX}&${server}>`
}

/**
 * Достаёт номер сервера из значения атрибута тега <link=…>.
 * Значение имеет вид «500&500&97»: номер сервера — последняя часть после '&'.
 * Возвращает null, если последняя часть не число (тэг не является ссылкой —
 * '<' останется в тексте как обычный символ).
 */
export function parseLinkServer(attr: string): string | null {
  const parts = attr.split('&')
  const server = parts[parts.length - 1] ?? ''
  return /^\d+$/.test(server) ? server : null
}
