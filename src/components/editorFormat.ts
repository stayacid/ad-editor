/**
 * Логика форматирования WYSIWYG-редактора (Этап 2).
 *
 * Реализована через Range API и ручную сериализацию DOM — без document.execCommand.
 * Функции не зависят от Vue и от window.getSelection: принимают элемент-редактор
 * и Range, возвращают новый Range для восстановления выделения.
 * Это позволяет тестировать их отдельно (src/__tests__/editorFormat.spec.ts).
 *
 * Семантика toggle:
 *  - если ВЕСЬ текст выделения уже внутри обёрток нужного формата —
 *    форматирование снимается со всех таких обёрток (даже если выделение
 *    выходит за их пределы, например Ctrl+A или растянутое выделение);
 *  - иначе выделение оборачивается в новую обёртку, а вложенные обёртки
 *    того же формата внутри неё схлопываются — <b><b>…</b></b> не накапливается.
 */

export const TAG_BY_FORMAT = {
  bold: 'B',
  italic: 'I',
  strike: 'S',
  underline: 'U',
} as const

export type FormatName = keyof typeof TAG_BY_FORMAT

/* ---------- цвет ---------- */

/** Валидация hex цвета из плана: ^#?[0-9a-fA-F]{3}$ (допускаем и 6 символов). */
export function normalizeHex(input: string): string | null {
  const m = input.trim().match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  if (!m) return null
  let h = (m[1] ?? '').toLowerCase()
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return `#${h}`
}

/**
 * Обрезает цвет до трёхзначного значения (формат из плана): оставляет только
 * первый, третий и пятый символы hex — #ff0000 → #f00, #a1b2c3 → #abc.
 * Принимает трёх- и шестизначные значения (с # и без).
 */
export function shortenHex(input: string): string | null {
  const full = normalizeHex(input)
  if (!full) return null
  const digits = full.slice(1)
  return `#${digits.charAt(0)}${digits.charAt(2)}${digits.charAt(4)}`
}

/** Приводит значение style.color (в т.ч. rgb(...) от браузера) к #rrggbb. */
export function styleColorToHex(styleColor: string): string | null {
  const c = styleColor.trim().toLowerCase()
  if (!c) return null
  if (c.startsWith('#')) return normalizeHex(c)
  const m = c.match(/^rgb\((\d+)[,\s]+(\d+)[,\s]+(\d+)\)$/)
  if (!m) return null
  const hex = (n: string | undefined) =>
    Number.parseInt(n ?? '0', 10).toString(16).padStart(2, '0')
  return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`
}

/** Есть ли у span стили кроме color (их нельзя снимать вместе с цветом). */
export function hasOtherStyles(el: HTMLElement): boolean {
  const style = el.getAttribute('style') ?? ''
  return style
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^color\s*:/i.test(s)).length > 0
}

/* ---------- DOM-хелперы ---------- */

export function elementOf(node: Node | null): HTMLElement | null {
  if (!node) return null
  return node instanceof HTMLElement ? node : node.parentElement
}

/** Ближайший предок внутри редактора с данным тегом (или null). */
export function closestWithTag(
  node: Node | null,
  tagName: string,
  root: HTMLElement,
): HTMLElement | null {
  let el = elementOf(node)
  while (el && el !== root) {
    if (el.tagName === tagName) return el
    el = el.parentElement
  }
  return null
}

/** Все предки внутри редактора с данным тегом (от ближайшего к дальнему). */
export function allAncestorsWithTag(
  node: Node | null,
  tagName: string,
  root: HTMLElement,
): HTMLElement[] {
  const result: HTMLElement[] = []
  let el = elementOf(node)
  while (el && el !== root) {
    if (el.tagName === tagName) result.push(el)
    el = el.parentElement
  }
  return result
}

/** Ближайший предок-span с установленным цветом (или null). */
export function closestColoredSpan(
  node: Node | null,
  root: HTMLElement,
): HTMLElement | null {
  let el = elementOf(node)
  while (el && el !== root) {
    if (el.tagName === 'SPAN' && el.style.color) return el
    el = el.parentElement
  }
  return null
}

/** Пересекается ли range с узлом (простое касание границей — не пересечение). */
function rangeIntersectsNode(range: Range, node: Node): boolean {
  const probe = document.createRange()
  try {
    probe.selectNode(node)
  } catch {
    return false
  }
  // ВАЖНО: в jsdom (и согласно WPT) константы compareBoundaryPoints трактуются
  // так, что START_TO_END сравнивает this.end со source.start, а END_TO_START —
  // this.start с source.end. Отсюда условие пересечения
  //   probe.start < range.end && probe.end > range.start
  // (простое касание границей не считается пересечением).
  return (
    probe.compareBoundaryPoints(Range.END_TO_START, range) < 0 &&
    probe.compareBoundaryPoints(Range.START_TO_END, range) > 0
  )
}

export function sameFormat(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName) return false
  const styleOf = (el: Element) =>
    el instanceof HTMLElement ? el.style.cssText : ''
  return styleOf(a) === styleOf(b)
}

/** Склеивает el с соседними слева/справа элементами того же формата. */
export function mergeWithSiblings(el: Element): void {
  const parent = el.parentNode
  if (!parent) return

  let prev = el.previousElementSibling
  while (prev && sameFormat(prev, el)) {
    while (prev.firstChild) el.insertBefore(prev.firstChild, el)
    const after = prev.previousElementSibling
    prev.remove()
    prev = after
  }

  let next = el.nextElementSibling
  while (next && sameFormat(el, next)) {
    while (next.firstChild) el.appendChild(next.firstChild)
    const after = next.nextElementSibling
    next.remove()
    next = after
  }
}

/** Range, покрывающее содержимое элемента (или его позицию, если он пуст). */
export function rangeOver(el: HTMLElement): Range {
  const range = document.createRange()
  const parent = el.parentNode
  if (!parent) return range
  const first = el.firstChild
  const last = el.lastChild
  if (first && last) {
    range.setStartBefore(first)
    range.setEndAfter(last)
  } else {
    const index = Array.from(parent.childNodes).indexOf(el)
    range.setStart(parent, Math.max(index, 0))
    range.setEnd(parent, Math.max(index, 0))
  }
  return range
}

/**
 * Снимает форматирование: заменяет элемент его содержимым.
 * Вложенные обёртки другого формата (<i> внутри <b>) остаются нетронутыми.
 */
export function unwrap(el: HTMLElement): Range {
  const range = rangeOver(el)
  const parent = el.parentNode
  if (!parent) return range

  const first = el.firstChild
  const last = el.lastChild
  while (el.firstChild) parent.insertBefore(el.firstChild, el)
  parent.removeChild(el)

  if (first instanceof Element) mergeWithSiblings(first)
  if (last instanceof Element && last !== first) mergeWithSiblings(last)
  return range
}

/** Оборачивает содержимое range в новый элемент el. */
export function applyWrap(range: Range, el: HTMLElement): Range {
  const contents = range.extractContents()
  el.appendChild(contents)
  range.insertNode(el)
  mergeWithSiblings(el)
  const result = document.createRange()
  result.selectNodeContents(el)
  return result
}

/**
 * Схлопывает вложенные обёртки того же тега внутри el:
 * <b><b>текст</b></b> → <b>текст</b>. Форматирование не накапливается.
 */
export function flattenSameTag(el: HTMLElement): void {
  for (const desc of Array.from(el.querySelectorAll(el.tagName))) {
    const parent = desc.parentNode
    if (!parent) continue
    let child = desc.firstChild
    while (child) {
      const next = child.nextSibling
      parent.insertBefore(child, desc)
      child = next
    }
    desc.remove()
  }
}

/* ---------- анализ выделения ---------- */

export interface TagSelectionInfo {
  /** В выделении есть непустой текст. */
  hasText: boolean
  /** Весь текст выделения находится внутри обёрток с тегом. */
  allInTag: boolean
  /** Все обёртки с тегом, пересекающиеся с выделением. */
  wrappers: HTMLElement[]
}

/**
 * Анализирует, какой текст попадает в range. Пустые/пробельные текстовые узлы
 * игнорируются: они не должны мешать toggle при выделении «с краями».
 */
export function analyzeTagSelection(
  editor: HTMLElement,
  range: Range,
  tag: string,
): TagSelectionInfo {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  const wrappers = new Set<HTMLElement>()
  let hasText = false
  let allInTag = true
  let node = walker.nextNode()
  while (node) {
    if (rangeIntersectsNode(range, node) && (node.textContent ?? '').trim() !== '') {
      hasText = true
      const ancestors = allAncestorsWithTag(node, tag, editor)
      if (ancestors.length > 0) {
        for (const a of ancestors) wrappers.add(a)
      } else {
        allInTag = false
      }
    }
    node = walker.nextNode()
  }
  return { hasText, allInTag, wrappers: [...wrappers] }
}

export interface ColorSelectionInfo {
  hasText: boolean
  /** Весь текст выделения окрашен целевым цветом. */
  allMatch: boolean
  /** Все span ЦЕЛЕВОГО цвета, пересекающиеся с выделением. */
  wrappers: HTMLElement[]
}

export function analyzeColorSelection(
  editor: HTMLElement,
  range: Range,
  targetHex: string,
): ColorSelectionInfo {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  const wrappers = new Set<HTMLElement>()
  let hasText = false
  let allMatch = true
  let node = walker.nextNode()
  while (node) {
    if (rangeIntersectsNode(range, node) && (node.textContent ?? '').trim() !== '') {
      hasText = true
      let matched = false
      let el = elementOf(node)
      while (el && el !== editor) {
        if (el.tagName === 'SPAN' && el.style.color) {
          // Собираем только span целевого цвета: снятие цвета не должно
          // задевать вложенные обёртки другого цвета.
          if (styleColorToHex(el.style.color) === targetHex) {
            wrappers.add(el)
            matched = true
          }
        }
        el = el.parentElement
      }
      if (!matched) allMatch = false
    }
    node = walker.nextNode()
  }
  return { hasText, allMatch, wrappers: [...wrappers] }
}

/* ---------- toggle-операции ---------- */

/**
 * Toggle форматирования тегом (B/I/U/S).
 * Если текст не выделен (свёрнутая каретка или выделение без текста) — ничего
 * не делает и возвращает null: пустые обёртки не создаются.
 * Возвращает Range для восстановления выделения или null.
 */
export function toggleTag(editor: HTMLElement, range: Range, tag: string): Range | null {
  // Без выделения текста кнопки ничего не делают.
  if (range.collapsed) return null

  const { hasText, allInTag, wrappers } = analyzeTagSelection(editor, range, tag)

  // Выделение без текста (пустая строка, одни пробелы) — тоже ничего не делаем.
  if (!hasText) return null

  if (allInTag && wrappers.length > 0) {
    // Весь текст выделения уже отформатирован — снимаем форматирование со всех
    // обёрток в выделении (в т.ч. если Ctrl+A захватил края).
    const saved = range.cloneRange()
    for (const w of wrappers) unwrap(w)
    return saved
  }

  // Оборачиваем выделение и схлопываем вложенные обёртки того же тега,
  // чтобы повторные нажатия не плодили <b><b>…</b></b>.
  const el = document.createElement(tag.toLowerCase())
  const result = applyWrap(range, el)
  flattenSameTag(el)
  return result
}

/**
 * Toggle цвета текста. targetHex — нормализованный цвет вида #rrggbb.
 * Если текст не выделен (свёрнутая каретка или выделение без текста) — ничего
 * не делает и возвращает null: пустые span не создаются.
 * Возвращает Range для восстановления выделения или null.
 */
export function toggleColor(editor: HTMLElement, range: Range, targetHex: string): Range | null {
  // Без выделения текста кнопки ничего не делают.
  if (range.collapsed) return null

  const { hasText, allMatch, wrappers } = analyzeColorSelection(editor, range, targetHex)

  // Выделение без текста (пустая строка, одни пробелы) — тоже ничего не делаем.
  if (!hasText) return null

  if (allMatch && wrappers.length > 0) {
    // Весь текст выделения уже этого цвета — снимаем цвет.
    const saved = range.cloneRange()
    for (const w of wrappers) {
      if (hasOtherStyles(w)) w.style.removeProperty('color')
      else unwrap(w)
    }
    return saved
  }

  const span = document.createElement('span')
  span.style.color = targetHex
  return applyWrap(range, span)
}