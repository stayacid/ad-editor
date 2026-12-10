<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'

/**
 * WYSIWYG-редактор (Этап 2).
 * Форматирование реализовано через Range API + кастомную сериализацию DOM,
 * без использования document.execCommand.
 *
 * Кнопки тулбара работают как toggle:
 *  - если выделение уже внутри обёртки с нужным тегом — обёртка снимается (unwrap),
 *    при этом вложенные обёртки (<b><i>…</i></b>) сохраняют своё форматирование;
 *  - иначе выделение оборачивается в новый элемент, а соседние однотипные
 *    обёртки склеиваются, чтобы DOM не распухал.
 */

const editorRef = ref<HTMLElement | null>(null)

// Активные форматы для подсветки кнопок тулбара
const activeFormats = reactive({
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: null as string | null,
})

// Поле ввода цвета: 3 символа hex (например #fff), валидация по плану
const colorInput = ref('#fff')
const colorInputValid = ref(true)

const previewColor = computed(() => normalizeHex(colorInput.value) ?? 'transparent')

const TAG_BY_FORMAT = {
  bold: 'B',
  italic: 'I',
  strike: 'S',
  underline: 'U',
} as const
type FormatName = keyof typeof TAG_BY_FORMAT

/* ---------- цвет ---------- */

/** Валидация hex цвета из плана: ^#?[0-9a-fA-F]{3}$ (допускаем и 6 символов). */
function normalizeHex(input: string): string | null {
  const m = input.trim().match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  if (!m) return null
  let h = (m[1] ?? '').toLowerCase()
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return `#${h}`
}

/** Приводит значение style.color (в т.ч. rgb(...) от браузера) к #rrggbb. */
function styleColorToHex(styleColor: string): string | null {
  const c = styleColor.trim().toLowerCase()
  if (!c) return null
  if (c.startsWith('#')) return normalizeHex(c)
  const m = c.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  if (!m) return null
  const hex = (n: string | undefined) =>
    Number.parseInt(n ?? '0', 10).toString(16).padStart(2, '0')
  return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`
}

function hasOtherStyles(el: HTMLElement): boolean {
  const style = el.getAttribute('style') ?? ''
  return style
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^color\s*:/i.test(s)).length > 0
}

/* ---------- DOM-хелперы ---------- */

function elementOf(node: Node | null): HTMLElement | null {
  if (!node) return null
  return node instanceof HTMLElement ? node : node.parentElement
}

/** Ближайший предок внутри редактора с данным тегом (или null). */
function closestWithTag(node: Node | null, tagName: string, root: HTMLElement): HTMLElement | null {
  let el = elementOf(node)
  while (el && el !== root) {
    if (el.tagName === tagName) return el
    el = el.parentElement
  }
  return null
}

/** Ближайший предок-span с установленным цветом (или null). */
function closestColoredSpan(node: Node | null, root: HTMLElement): HTMLElement | null {
  let el = elementOf(node)
  while (el && el !== root) {
    if (el.tagName === 'SPAN' && el.style.color) return el
    el = el.parentElement
  }
  return null
}

/** Полный ли range лежит внутри элемента. */
function rangeWithinElement(inner: Range, outerEl: HTMLElement): boolean {
  const outer = document.createRange()
  outer.selectNode(outerEl)
  return (
    outer.compareBoundaryPoints(Range.START_TO_END, inner) <= 0 &&
    outer.compareBoundaryPoints(Range.END_TO_START, inner) >= 0
  )
}

function sameFormat(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName) return false
  const styleOf = (el: Element) => (el instanceof HTMLElement ? el.style.cssText : '')
  return styleOf(a) === styleOf(b)
}

/** Склеивает el с соседними слева/справа элементами того же формата. */
function mergeWithSiblings(el: Element): void {
  let prev = el.previousElementSibling
  while (prev && sameFormat(prev, el)) {
    const anchor = el.firstChild
    while (prev.firstChild) el.insertBefore(prev.firstChild, anchor)
    prev.remove()
    prev = el.previousElementSibling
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
function rangeOver(el: HTMLElement): Range {
  const range = document.createRange()
  const first = el.firstChild
  const last = el.lastChild
  if (first && last) {
    range.setStartBefore(first)
    range.setEndAfter(last)
    return range
  }
  const parent = el.parentNode
  if (parent) {
    const index = Array.prototype.indexOf.call(parent.childNodes, el)
    range.setStart(parent, index)
    range.setEnd(parent, index)
  }
  return range
}

/**
 * Снимает форматирование: заменяет элемент его содержимым.
 * Вложенные обёртки (<i> внутри <b>) остаются нетронутыми.
 */
function unwrap(el: HTMLElement): Range {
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
function applyWrap(range: Range, el: HTMLElement): Range {
  const contents = range.extractContents()
  el.appendChild(contents)
  range.insertNode(el)
  mergeWithSiblings(el)
  const result = document.createRange()
  result.selectNodeContents(el)
  return result
}

/* ---------- выделение ---------- */

function editorRange(): Range | null {
  const editor = editorRef.value
  const sel = window.getSelection()
  if (!editor || !sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0).cloneRange()
  if (!editor.contains(range.commonAncestorContainer)) return null
  return range
}

function setSelection(range: Range): void {
  const editor = editorRef.value
  if (!editor) return
  editor.focus({ preventScroll: true })
  const sel = window.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}

/* ---------- toggle-форматирование ---------- */

function toggleFormat(format: FormatName): void {
  const editor = editorRef.value
  const range = editorRange()
  if (!editor || !range) return

  const tag = TAG_BY_FORMAT[format]
  const existing = closestWithTag(range.startContainer, tag, editor)

  if (existing && rangeWithinElement(range, existing)) {
    // Формат уже применён ко всему выделению — снимаем обёртку.
    setSelection(unwrap(existing))
  } else {
    // Иначе оборачиваем выделение (вложенные обёртки корректно сохраняются).
    setSelection(applyWrap(range, document.createElement(tag.toLowerCase())))
  }
  updateActiveFormats()
}

function toggleColor(): void {
  const target = normalizeHex(colorInput.value)
  colorInputValid.value = target !== null

  const editor = editorRef.value
  const range = editorRange()
  if (!editor || !range || !target) return

  const existing = closestColoredSpan(range.startContainer, editor)

  if (
    existing &&
    rangeWithinElement(range, existing) &&
    styleColorToHex(existing.style.color) === target
  ) {
    // Тот же цвет уже применён — снимаем.
    if (hasOtherStyles(existing)) {
      existing.style.removeProperty('color')
      setSelection(rangeOver(existing))
    } else {
      setSelection(unwrap(existing))
    }
  } else {
    const span = document.createElement('span')
    span.style.color = target
    setSelection(applyWrap(range, span))
  }
  updateActiveFormats()
}

/* ---------- состояние тулбара ---------- */

function resetActiveFormats(): void {
  activeFormats.bold = false
  activeFormats.italic = false
  activeFormats.underline = false
  activeFormats.strike = false
  activeFormats.color = null
}

function updateActiveFormats(): void {
  const editor = editorRef.value
  const sel = window.getSelection()
  if (!editor || !sel || sel.rangeCount === 0 || !sel.anchorNode) {
    resetActiveFormats()
    return
  }
  const anchor = sel.anchorNode
  if (!editor.contains(anchor)) {
    resetActiveFormats()
    return
  }
  activeFormats.bold = closestWithTag(anchor, 'B', editor) !== null
  activeFormats.italic = closestWithTag(anchor, 'I', editor) !== null
  activeFormats.underline = closestWithTag(anchor, 'U', editor) !== null
  activeFormats.strike = closestWithTag(anchor, 'S', editor) !== null
  const span = closestColoredSpan(anchor, editor)
  activeFormats.color = span ? styleColorToHex(span.style.color) : null
}

/* ---------- обработчики ---------- */

function onEditorInput(): void {
  const editor = editorRef.value
  // После полного удаления текста возвращаем :empty, чтобы снова появился placeholder
  if (editor && editor.textContent === '' && editor.innerHTML !== '') {
    editor.innerHTML = ''
  }
  updateActiveFormats()
}

function onEditorKeydown(event: KeyboardEvent): void {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 'b') {
    event.preventDefault()
    toggleFormat('bold')
  } else if (key === 'i') {
    event.preventDefault()
    toggleFormat('italic')
  } else if (key === 'u') {
    event.preventDefault()
    toggleFormat('underline')
  }
}

function onColorInput(): void {
  colorInputValid.value = normalizeHex(colorInput.value) !== null
}

function onSelectionChange(): void {
  updateActiveFormats()
}

onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
})
</script>

<template>
  <div class="editor-container">
    <!-- Тулбар -->
    <div class="editor-toolbar" role="toolbar" aria-label="Форматирование текста">
      <div class="toolbar-group">
        <button
          type="button"
          class="toolbar-btn"
          :class="{ active: activeFormats.bold }"
          :aria-pressed="activeFormats.bold"
          title="Жирный (Ctrl+B)"
          @mousedown.prevent
          @click="toggleFormat('bold')"
        >
          <span class="toolbar-btn-text">B</span>
        </button>

        <button
          type="button"
          class="toolbar-btn"
          :class="{ active: activeFormats.italic }"
          :aria-pressed="activeFormats.italic"
          title="Курсив (Ctrl+I)"
          @mousedown.prevent
          @click="toggleFormat('italic')"
        >
          <span class="toolbar-btn-text toolbar-btn-text--italic">I</span>
        </button>

        <button
          type="button"
          class="toolbar-btn"
          :class="{ active: activeFormats.strike }"
          :aria-pressed="activeFormats.strike"
          title="Зачёркнутый"
          @mousedown.prevent
          @click="toggleFormat('strike')"
        >
          <span class="toolbar-btn-text toolbar-btn-text--strike">S</span>
        </button>

        <button
          type="button"
          class="toolbar-btn"
          :class="{ active: activeFormats.underline }"
          :aria-pressed="activeFormats.underline"
          title="Подчёркнутый (Ctrl+U)"
          @mousedown.prevent
          @click="toggleFormat('underline')"
        >
          <span class="toolbar-btn-text toolbar-btn-text--underline">U</span>
        </button>
      </div>

      <div class="toolbar-group toolbar-group-color">
        <button
          type="button"
          class="color-swatch"
          :class="{ invalid: !colorInputValid }"
          :style="{ backgroundColor: previewColor }"
          title="Применить цвет к выделенному тексту"
          aria-label="Применить цвет"
          @mousedown.prevent
          @click="toggleColor"
        ></button>
        <input
          v-model="colorInput"
          class="color-input"
          :class="{ invalid: !colorInputValid }"
          type="text"
          placeholder="#fff"
          maxlength="7"
          spellcheck="false"
          autocomplete="off"
          title="Цвет текста: 3 символа hex, например #fff"
          @input="onColorInput"
          @keydown.enter.prevent="toggleColor"
        />
      </div>
    </div>

    <!-- Окно ввода -->
    <div
      ref="editorRef"
      class="editor-content"
      contenteditable="true"
      data-placeholder="Введите текст…"
      @input="onEditorInput"
      @mouseup="updateActiveFormats"
      @keyup="updateActiveFormats"
      @keydown="onEditorKeydown"
    ></div>
  </div>
</template>

<style scoped>
.editor-container {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.editor-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.5rem;
  background: var(--panel-bg);
  border-bottom: 1px solid var(--border);
  border-radius: 1rem 1rem 0 0;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.toolbar-group {
  display: flex;
  gap: 0.25rem;
}

.toolbar-group-color {
  align-items: center;
  gap: 0.375rem;
}

.toolbar-btn {
  padding: 0.375rem 0.5rem;
  background: var(--panel-hover);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  color: var(--text);
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 2rem;
}

.toolbar-btn:hover {
  background: var(--accent);
  color: #fff;
}

.toolbar-btn.active {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}

.toolbar-btn-text {
  font-size: 0.875rem;
  line-height: 1;
}

.toolbar-btn-text--italic {
  font-style: italic;
  font-family: Georgia, serif;
}

.toolbar-btn-text--strike {
  text-decoration: line-through;
}

.toolbar-btn-text--underline {
  text-decoration: underline;
}

.color-swatch {
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  cursor: pointer;
}

.color-swatch.invalid {
  border-style: dashed;
}

.color-input {
  width: 4.5rem;
  height: 1.75rem;
  padding: 0 0.5rem;
  background: var(--panel-hover);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  color: var(--text);
  font-size: 0.8125rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.color-input:focus {
  outline: 1px solid var(--accent);
}

.color-input.invalid {
  border-color: #ef4444;
}

.editor-content {
  flex: 1;
  padding: 1rem;
  overflow-y: auto;
  outline: none;
  background: var(--panel-bg);
  border-radius: 0 0 1rem 1rem;
  min-height: 12rem;
  line-height: 1.5;
  overflow-wrap: break-word;
}

.editor-content:focus {
  outline: 1px solid var(--accent);
}

.editor-content:empty::before {
  content: attr(data-placeholder);
  color: var(--text-muted);
  font-style: italic;
  pointer-events: none;
}
</style>