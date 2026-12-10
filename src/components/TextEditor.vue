<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import {
  TAG_BY_FORMAT,
  type FormatName,
  normalizeHex,
  styleColorToHex,
  closestWithTag,
  closestColoredSpan,
  toggleTag,
  toggleColor as applyColorToggle,
} from './editorFormat'

/**
 * WYSIWYG-редактор (Этап 2).
 * Форматирование реализовано через Range API + кастомную сериализацию DOM,
 * без использования document.execCommand. Логика toggle вынесена в ./editorFormat
 * и покрыта тестами (src/__tests__/editorFormat.spec.ts).
 *
 * Кнопки тулбара работают как toggle:
 *  - если весь текст выделения уже отформатирован — форматирование снимается
 *    (повторное нажатие убирает жирный/курсив/зачёркивание/подчёркивание/цвет);
 *  - иначе оно применяется, причём вложенные обёртки одного формата схлопываются,
 *    поэтому форматирование не накапливается;
 *  - если текст не выделен (каретка или выделение без текста) — кнопки ничего
 *    не делают, пустые теги не создаются.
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

  const result = toggleTag(editor, range, TAG_BY_FORMAT[format])
  if (result) setSelection(result)
  updateActiveFormats()
}

function toggleColor(): void {
  const target = normalizeHex(colorInput.value)
  colorInputValid.value = target !== null

  const editor = editorRef.value
  const range = editorRange()
  if (!editor || !range || !target) return

  const result = applyColorToggle(editor, range, target)
  if (result) setSelection(result)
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