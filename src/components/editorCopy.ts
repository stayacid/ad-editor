/**
 * Копирование текста из WYSIWYG-редактора (Этапы 3 и 4 плана).
 *
 * serializeEditor — сериализация DOM-содержимого окна ввода в tagged-строку:
 *   <b>…</b>, <i>…</i>, <s>…</s>, <u>…</u>, цвет текста вида <#fff>…</color>
 *   (трёхзначный hex — формат из плана) и ссылки на серверы вида
 *   <link=500&500&{N}>…</link> (Этап 4б). Функция не зависит от Vue и от
 *   window.getSelection, поэтому покрыта тестами (editorCopy.spec.ts).
 *
 * serializeRange — то же, но только для выделенного диапазона (Этап 4 —
 * native copy Ctrl/Cmd+C): границы режутся браузером в cloneContents,
 * поэтому фрагмент проходит через тот же сериализатор.
 *
 * copyToClipboard — navigator.clipboard.writeText с fallback на
 * textarea + document.execCommand('copy') для браузеров без Clipboard API
 * (старые Safari/iOS, отсутствие разрешения/secure context).
 */

import { shortenHex, styleColorToHex } from './editorFormat'
import { SERVER_ATTR, serverLinkOpenTag } from './editorLink'

/** Блочные элементы: граница блока сериализуется как перевод строки. */
const BLOCK_TAGS = new Set([
  'DIV',
  'P',
  'LI',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'PRE',
])

function serializeChildren(el: ParentNode): string {
  let out = ''
  for (const child of el.childNodes) out += serializeNode(child)
  return out
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''

  const inner = serializeChildren(node)

  switch (node.tagName) {
    case 'B':
    case 'STRONG':
      // Пустые обёртки не сериализуем: <b></b> → ''
      return inner === '' ? '' : `<b>${inner}</b>`
    case 'I':
    case 'EM':
      return inner === '' ? '' : `<i>${inner}</i>`
    case 'S':
    case 'STRIKE':
    case 'DEL':
      return inner === '' ? '' : `<s>${inner}</s>`
    case 'U':
      return inner === '' ? '' : `<u>${inner}</u>`
    case 'SERVER-LINK': {
      // Ссылка на сервер (Этап 4б): <link=500&500&{N}>…</link>. Содержимое
      // сериализуется рекурсивно — обычно это простой текст «[ССЫЛКА НА {N}
      // СЕРВЕР]». Пустую ссылку не сериализуем (как и пустые обёртки), а без
      // атрибута data-server деградируем до простого текста.
      const server = node.getAttribute(SERVER_ATTR)
      if (server === null) return inner
      return inner === '' ? '' : `${serverLinkOpenTag(server)}${inner}</link>`
    }
    case 'SPAN': {
      // Цвет сериализуется только если у span реально есть color.
      const hex = node.style.color ? styleColorToHex(node.style.color) : null
      if (!hex || inner === '') return inner
      // Формат из плана: трёхзначный hex — <#fff>Текст</color>.
      return `<${shortenHex(hex) ?? hex}>${inner}</color>`
    }
    case 'BR':
      return '\n'
    default:
      return BLOCK_TAGS.has(node.tagName) ? `${inner}\n` : inner
  }
}

/**
 * Собирает tagged-строку из содержимого окна ввода.
 * Хвостовые переводы строк (от блочных элементов contenteditable) отбрасываются.
 */
export function serializeEditor(root: HTMLElement): string {
  return serializeChildren(root).replace(/\n+$/, '')
}

/**
 * Собирает tagged-строку из выделенного диапазона (Этап 4 — native copy).
 * cloneContents сам обрезает содержимое по границам диапазона (частично
 * выделенные текстовые узлы режутся), поэтому фрагмент проходит через тот же
 * сериализатор, что и всё окно: обёртки, цвет, ссылки и <br> обрабатываются
 * одинаково. Хвостовые переводы строк отбрасываются, как в serializeEditor.
 */
export function serializeRange(range: Range): string {
  return serializeChildren(range.cloneContents()).replace(/\n+$/, '')
}

/**
 * Копирует текст в буфер обмена.
 * Возвращает true при успехе, false — если не удалось ни через Clipboard API,
 * ни через fallback.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Clipboard API может отклонить (нет фокуса/разрешения) — идём в fallback.
    }
  }
  return legacyCopy(text)
}

/** Fallback для старых браузеров: скрытая textarea + execCommand('copy'). */
function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  // За экраном, чтобы на мобильных не открывалась клавиатура.
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.left = '-9999px'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.focus()
  ta.select()
  // iOS: выделение диапазона нужно задать явно.
  try {
    ta.setSelectionRange(0, text.length)
  } catch {
    /* не все textarea поддерживают setSelectionRange */
  }
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}
