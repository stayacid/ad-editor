<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  TAG_BY_FORMAT,
  type FormatName,
  normalizeHex,
  shortenHex,
  styleColorToHex,
  closestWithTag,
  closestColoredSpan,
  toggleTag,
  toggleColor as applyColorToggle,
  unwrapFullyCoveredWrappers,
} from './editorFormat'
import { copyToClipboard, serializeEditor, serializeRange } from './editorCopy'
import { looksLikeTaggedFormat, normalizePastedHtml, parseTaggedString } from './editorPaste'
import { buildServerLink, escapeServerLink, serverOptions } from './editorLink'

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
 *
 * Цвет выбирается через Element Plus ColorPicker (стандартный 6-значный hex),
 * а применяется как трёхзначное значение из плана: оставляются первый, третий
 * и пятый символы (#ff0000 → #f00).
 *
 * Кнопка «Копировать» (Этап 3): собирает tagged-строку из содержимого окна
 * (<b>, <i>, <s>, <u>, <#fff>…</color>) и кладёт в буфер через
 * navigator.clipboard.writeText с fallback; подтверждение — ElMessage.
 * При пустом окне кнопка задизейблена. После УСПЕШНОГО копирования
 * эмитится `copied` с tagged-строкой — из неё App.vue создаёт запись
 * истории (Этап 5).
 *
 * Native-копирование (Ctrl/Cmd+C) в окне ввода (Этап 4): вместо сырого текста
 * в буфер кладётся tagged-строка из выделения (если оно внутри окна и не
 * свёрнуто) или из всего окна. Событие `copy` перехватывается, буфер
 * перезаписывается через clipboardData.setData и эмитится тот же `copied`
 * (без ElMessage — обратную связь пользователю даёт сама ОС).
 *
 * Ссылки на серверы (Этап 4б): селект в тулбаре перечисляет серверы 97…111
 * (для экономии места отображаются только числа); при выборе опции в позицию
 * каретки вставляется элемент <server-link data-server="{N}">, который выглядит
 * как простой текст «[ССЫЛКА НА {N} СЕРВЕР]». При копировании сериализуется в
 * <link=500&500&{N}>…</link> (см. editorLink/editorCopy/editorPaste).
 *
 * Раскладка тулбара (mobile): тулбар форматирования находится ПОД окном ввода —
 * нативное меню выделения телефона всплывает над выделенным текстом и
 * перекрывает кнопки форматирования, если тулбар сверху панели.
 *
 * Перенос строки (Enter): браузер по умолчанию оборачивает новую строку в
 * <div>/<p>, а первая строка остаётся голым текстом — это расходилось с моделью
 * редактора (перенос = <br>, сериализуется в '\n') и ломало сериализацию: голый
 * текст первой строки склеивался со следующей. Перехватываем beforeinput
 * (inputType 'insertParagraph') и вставляем <br> сами (insertLineBreak) —
 * переносы строк едины для ввода, вставки и копирования.
 *
 * Вставка из истории: App.vue вызывает exposed-метод insertFromHistory —
 * содержимое окна заменяется на текст записи истории (подтверждение
 * показывает HistoryEntry, кнопка «стрелочка вверх»).
 */

const emit = defineEmits<{
  /**
   * Текст успешно скопирован (Этап 5): tagged-строка для записи истории.
   * Эмитится и кнопкой «Копировать» (Этап 3), и native-копированием Ctrl/Cmd+C (Этап 4).
   */
  copied: [tagged: string]
}>()

const editorRef = ref<HTMLElement | null>(null)

// Активные форматы для подсветки кнопок тулбара
const activeFormats = reactive({
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: null as string | null,
})

// Цвет: Element Plus ColorPicker отдаёт стандартный шестизначный hex (#rrggbb).
// По формату плана используется трёхзначное значение: оставляются первый, третий
// и пятый символы (#ff0000 → #f00). Перед применением укороченное значение
// нормализуется обратно в шестизначное (см. toggleColor).
const selectedColor = ref<string | null>('#fff')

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
  const editor = editorRef.value
  const range = editorRange()
  if (!editor || !range) return

  // ColorPicker отдаёт стандартный шестизначный hex; по плану обрезаем его до
  // трёхзначного (первый, третий и пятый символы), затем нормализуем обратно
  // в шестизначное — такое значение сравнивается со style.color в toggle.
  const short = shortenHex(selectedColor.value ?? '')
  const target = short !== null ? normalizeHex(short) : null
  if (!target) return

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
  updateEmptyState()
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

/**
 * Перехват вставки абзаца (Enter) в окне ввода. Браузер по умолчанию оборачивает
 * новую строку в <div> (Chrome) или <p>, а первая строка остаётся голым текстом —
 * это расходилось с моделью редактора, где перенос строки — <br> (сериализуется в
 * '\n'), и ломало сериализацию: голый текст первой строки склеивался со следующей.
 * Перехватываем inputType 'insertParagraph' и вставляем <br> сами
 * (insertLineBreak). IME-композицию не трогаем: при подтверждении ввода
 * isComposing === true.
 */
function onEditorBeforeInput(event: Event): void {
  const inputEvent = event as InputEvent
  if (inputEvent.inputType !== 'insertParagraph' || inputEvent.isComposing) return
  event.preventDefault()
  insertLineBreak()
}

function onSelectionChange(): void {
  updateActiveFormats()
}

/* ---------- вставка с форматированием ---------- */

/**
 * Вставляет DOM-фрагмент в позицию каретки (или в конец окна, если выделения
 * внутри редактора нет), затем ставит каретку сразу после вставленного
 * содержимого. Используется обработчиком paste.
 */
function insertFragmentAtCaret(editor: HTMLElement, fragment: DocumentFragment): void {
  const sel = window.getSelection()
  if (!sel) {
    editor.appendChild(fragment)
    return
  }

  let range: Range
  const existing = sel.rangeCount > 0 ? sel.getRangeAt(0) : null
  if (existing && editor.contains(existing.commonAncestorContainer)) {
    // Замещаем текущее выделение вставляемым содержимым.
    range = existing.cloneRange()
    // Если каретка внутри ссылки на сервер, выносим точку вставки за ссылку:
    // ссылка атомарна, а вставка внутрь вложила бы новый контент в
    // существующий <server-link> (при копировании получился бы вложенный
    // <link=…> тег) или испортила текст ссылки.
    range = escapeServerLink(editor, range)
    // Обёртки старого форматирования, целиком покрытые выделением, снимаем до
    // удаления содержимого: иначе они останутся пустыми и обернут ВЕСЬ
    // вставляемый контент, унаследовав форматирование удалённого текста
    // (например, цвет предыдущего сообщения).
    unwrapFullyCoveredWrappers(editor, range)
    range.deleteContents()
  } else {
    // Выделения внутри окна нет — вставляем в самый конец.
    range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
  }

  const lastInserted = fragment.lastChild
  range.insertNode(fragment)

  // Каретка — сразу после вставленного содержимого.
  const caret = document.createRange()
  if (lastInserted) {
    caret.setStartAfter(lastInserted)
  } else {
    caret.selectNodeContents(editor)
    caret.collapse(false)
  }
  editor.focus({ preventScroll: true })
  sel.removeAllRanges()
  sel.addRange(caret)
}

/**
 * Вставляет перенос строки <br> в позицию каретки (замещая выделение, если
 * оно есть). Используется перехватом Enter (onEditorBeforeInput): браузер по
 * умолчанию оборачивает новую строку в <div>/<p>, а первая строка остаётся
 * голым текстом — это расходилось с моделью редактора (перенос = <br>,
 * сериализуется в '\n') и ломало сериализацию: голый текст первой строки
 * склеивался со следующей. <br> вставляется внутрь текущей обёртки
 * (цвет/жирный), поэтому последующий ввод наследует форматирование строки.
 */
function insertLineBreak(): void {
  const editor = editorRef.value
  if (!editor) return
  const sel = window.getSelection()
  if (!sel) return

  let range: Range
  const existing = sel.rangeCount > 0 ? sel.getRangeAt(0) : null
  if (existing && editor.contains(existing.commonAncestorContainer)) {
    // Замещаем текущее выделение переносом строки.
    range = existing.cloneRange()
    // Если каретка внутри ссылки на сервер, выносим точку вставки за ссылку:
    // ссылка атомарна, а вставка внутрь испортила бы текст ссылки.
    range = escapeServerLink(editor, range)
    // Обёртки старого форматирования, целиком покрытые выделением, снимаем до
    // удаления содержимого: иначе они останутся пустыми и обернут ВЕСЬ
    // последующий контент, унаследовав форматирование удалённого текста.
    unwrapFullyCoveredWrappers(editor, range)
    range.deleteContents()
  } else {
    // Выделения внутри окна нет — переносим в самый конец.
    range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
  }

  const br = document.createElement('br')
  range.insertNode(br)

  // Каретка — сразу после вставленного <br>.
  const caret = document.createRange()
  caret.setStartAfter(br)
  caret.collapse(true)
  editor.focus({ preventScroll: true })
  sel.removeAllRanges()
  sel.addRange(caret)
  updateActiveFormats()
}

/**
 * Обработчик вставки (paste). Предотвращает стандартную вставку браузера и
 * сам приводит содержимое буфера к модели редактора:
 *  - tagged-формат кнопки «Копировать» (text/plain с <b>/<#fff>…</color>) имеет
 *    приоритет: браузеры часто кладут в text/html HTML-экранированную копию
 *    текста, из-за чего форматирование терялось бы → parseTaggedString;
 *  - иначе text/html (Word, веб-страницы) → normalizePastedHtml: остаются только
 *    <b>/<i>/<s>/<u> и цвет, всё остальное отбрасывается;
 *  - иначе text/plain → parseTaggedString: обычный текст (с переносами строк).
 */
function onPaste(event: ClipboardEvent): void {
  const editor = editorRef.value
  if (!editor) return
  event.preventDefault()

  const data = event.clipboardData
  if (!data) return

  const html = data.getData('text/html')
  const text = data.getData('text/plain')

  // Tagged-формат редактора приоритетнее text/html: браузеры кладут в text/html
  // HTML-экранированную копию текста, и <#cf4>…</color> отобразилось бы как текст.
  const fragment =
    html.trim() !== '' && !looksLikeTaggedFormat(text)
      ? normalizePastedHtml(html)
      : parseTaggedString(text)

  insertFragmentAtCaret(editor, fragment)
  updateActiveFormats()
}

/* ---------- ссылки на серверы (Этап 4б) ---------- */

// Серверы 97…111 для селекта (см. editorLink.serverOptions).
const serverList = serverOptions()
// Значение селекта сбрасывается после вставки, поэтому один и тот же сервер
// можно вставить повторно.
const selectedServer = ref<number | null>(null)
// Выделение редактора, сохранённое до открытия дропдауна селекта: клик по
// селекту уводит фокус из окна ввода, и выделение может быть потеряно.
// Восстанавливаем его перед вставкой ссылки (onServerSelect).
let savedRange: Range | null = null

/**
 * Capture-фаза mousedown на обёртке селекта: фокус ещё не ушёл из редактора,
 * выделение живо — сохраняем его. Capture-фаза срабатывает раньше
 * default-поведения браузера (передача фокуса селекту).
 */
function onServerSelectMouseDown(): void {
  savedRange = editorRange()
}

/**
 * Дропдаун селекта открыт. Если открыт с клавиатуры (mousedown не было),
 * сохраняем текущее выделение, но только если раньше ничего не сохраняли —
 * не затираем значение, снятое в capture-фазе mousedown. При закрытии
 * savedRange НЕ очищаем: change может прийти раньше visible-change(false),
 * а устаревшее значение всё равно перезаписывается при следующем открытии.
 */
function onServerDropdownVisible(visible: boolean): void {
  if (visible && savedRange === null) savedRange = editorRange()
}

/**
 * Выбор сервера в селекте: вставляет ссылку <server-link> в позицию каретки
 * (замещая выделение, если оно есть; иначе — в конец окна). Селект сбрасывается,
 * чтобы один сервер можно было вставить несколько раз.
 */
function onServerSelect(server: number): void {
  const editor = editorRef.value
  if (!editor) return

  if (savedRange && editor.contains(savedRange.commonAncestorContainer)) {
    setSelection(savedRange)
  } else {
    // Выделение не сохранилось (или устарело) — вставляем в конец окна.
    // Не полагаемся на editor.focus(): браузер ставит каретку в первую
    // редактируемую позицию — внутрь первого элемента (например, существующей
    // ссылки), и insertFragmentAtCaret вставил бы новую ссылку внутрь неё.
    const end = document.createRange()
    end.selectNodeContents(editor)
    end.collapse(false)
    setSelection(end)
  }
  savedRange = null

  const fragment = document.createDocumentFragment()
  fragment.appendChild(buildServerLink(server))
  insertFragmentAtCaret(editor, fragment)
  updateActiveFormats()

  selectedServer.value = null
}

/* ---------- копирование (Этап 3) ---------- */

const copying = ref(false)
// Пустое окно: кнопка «Копировать» задизейблена (нотификация не выводится).
const isEmpty = ref(true)

function updateEmptyState(): void {
  isEmpty.value = (editorRef.value?.textContent ?? '').trim() === ''
}

async function onCopyClick(): Promise<void> {
  const editor = editorRef.value
  if (!editor || isEmpty.value) return

  copying.value = true
  try {
    // Собираем tagged-строку из содержимого окна и кладём в буфер обмена.
    const tagged = serializeEditor(editor)
    const ok = await copyToClipboard(tagged)
    if (ok) {
      ElMessage({ message: 'Текст скопирован', type: 'success' })
      // Этап 5: запись истории создаётся только после успешного копирования.
      emit('copied', tagged)
    } else {
      ElMessage({ message: 'Не удалось скопировать текст', type: 'error' })
    }
  } finally {
    copying.value = false
  }
}

/**
 * Native-копирование (Ctrl/Cmd+C) внутри окна ввода (Этап 4).
 * В буфер вместо сырого текста кладётся tagged-строка: из выделения (если оно
 * внутри окна и не свёрнуто) или из всего окна. Отличия от кнопки «Копировать»:
 * нет ElMessage (обратную связь даёт ОС), а буфер пишется синхронно через
 * clipboardData.setData. Пустое окно не перехватываем — отдаём дефолту браузера.
 */
function onNativeCopy(event: ClipboardEvent): void {
  const editor = editorRef.value
  if (!editor) return
  const range = editorRange()
  const hasSelection = range !== null && !range.collapsed
  const tagged = hasSelection ? serializeRange(range) : serializeEditor(editor)
  if (tagged === '') return
  event.preventDefault()
  const data = event.clipboardData
  if (!data) return
  data.setData('text/plain', tagged)
  // Этап 5: native-копирование, как и кнопка, создаёт запись истории.
  emit('copied', tagged)
}

/* ---------- очистка окна ввода ---------- */

const clearConfirmVisible = ref(false)

function onClearConfirm(): void {
  const editor = editorRef.value
  if (editor) {
    editor.innerHTML = ''
    resetActiveFormats()
    updateEmptyState()
    editor.focus()
  }
  clearConfirmVisible.value = false
}

/* ---------- вставка записи истории в окно ввода ---------- */

/**
 * Заменяет содержимое окна ввода на текст записи истории (tagged-строка).
 * Вызывается из App.vue после подтверждения в HistoryEntry (кнопка
 * «стрелочка вверх»). parseTaggedString — та же функция, что рендерит
 * карточку истории, — форматирование (<b>/<i>/<s>/<u>, цвет, переносы,
 * <server-link>) воспроизводится в окне ввода. Фокус и каретка ставятся
 * в конец окна; состояние пустоты (кнопка «Копировать») пересчитывается
 * через updateActiveFormats.
 */
function insertFromHistory(tagged: string): void {
  const editor = editorRef.value
  if (!editor) return

  editor.replaceChildren(parseTaggedString(tagged))

  // Фокус на редактор, каретка в конец окна.
  editor.focus({ preventScroll: true })
  const sel = window.getSelection()
  if (sel) {
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }

  updateActiveFormats()
}

// Экспортируем метод для App.vue (template ref): вставка записи истории.
defineExpose({ insertFromHistory })

onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  updateEmptyState()
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
})
</script>

<template>
  <div class="editor-container">
    <!--
      Окно ввода.
      Этап 6 (mobile): autocorrect/autocapitalize отключают автозамену и
      автозаглавные буквы iOS (играют против текста объявлений), spellcheck
      убирает красные подчёркивания на десктопе.
    -->
    <div
      ref="editorRef"
      class="editor-content"
      contenteditable="true"
      data-placeholder="Введите текст…"
      autocorrect="off"
      autocapitalize="off"
      spellcheck="false"
      @input="onEditorInput"
      @beforeinput="onEditorBeforeInput"
      @paste="onPaste"
      @copy="onNativeCopy"
      @mouseup="updateActiveFormats"
      @keyup="updateActiveFormats"
      @keydown="onEditorKeydown"
    ></div>

    <!--
      Тулбар под окном ввода: на мобильных нативное меню выделения телефона
      всплывает над выделенным текстом и перекрывает кнопки форматирования,
      если тулбар находится над окном ввода.
    -->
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
        <el-color-picker v-model="selectedColor" title="Цвет текста" aria-label="Цвет текста" />
        <button
          type="button"
          class="toolbar-btn apply-color-btn"
          title="Применить цвет к выделенному тексту"
          @mousedown.prevent
          @click="toggleColor"
        >
          Применить цвет
        </button>
      </div>

      <!-- Селект серверов (Этап 4б): при выборе опции вставляется ссылка на сервер -->
      <div class="toolbar-group toolbar-group-server" @mousedown.capture="onServerSelectMouseDown">
        <el-select
          v-model="selectedServer"
          class="server-select"
          size="large"
          placeholder="Сервер"
          title="Вставить ссылку на сервер"
          aria-label="Сервер"
          @visible-change="onServerDropdownVisible"
          @change="onServerSelect"
        >
          <el-option
            v-for="server in serverList"
            :key="server"
            :label="String(server)"
            :value="server"
          />
        </el-select>
      </div>
    </div>

    <!-- Кнопки под окном ввода (Этап 3) -->
    <div class="editor-footer">
      <el-popover
        v-model:visible="clearConfirmVisible"
        placement="top"
        :width="220"
        trigger="click"
      >
        <template #reference>
          <button type="button" class="clear-btn" :disabled="isEmpty" title="Очистить окно ввода">
            Очистить
          </button>
        </template>
        <div class="clear-confirm">
          <p class="clear-confirm-text">Очистить?</p>
          <div class="clear-confirm-actions">
            <button type="button" class="clear-confirm-cancel" @click="clearConfirmVisible = false">
              Нет
            </button>
            <button type="button" class="clear-confirm-ok" @click="onClearConfirm">Да</button>
          </div>
        </div>
      </el-popover>

      <button
        type="button"
        class="copy-btn"
        :disabled="copying || isEmpty"
        title="Скопировать текст с тегами"
        @click="onCopyClick"
      >
        <span class="copy-btn-icon" aria-hidden="true">⧉</span>
        Копировать
      </button>
    </div>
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
  /* Тулбар под окном ввода: отделить его от окна — рамкой сверху. */
  border-top: 1px solid var(--border);
  gap: 0.5rem;
  flex-wrap: wrap;
}

.toolbar-group {
  display: flex;
  gap: 0.375rem;
}

.toolbar-group-color {
  align-items: center;
  gap: 0.5rem;
}

.toolbar-btn {
  padding: 0.5rem 0.75rem;
  background: var(--panel-hover);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  color: var(--text);
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 2.75rem;
  /* Этап 6: 44px тач-таргет (iOS HIG / WCAG 2.5.5). */
  min-height: 2.75rem;
  /* Этап 6: без двойного тапа-зума и без выделения подписи кнопки. */
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.toolbar-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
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
  font-size: 1rem;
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

.apply-color-btn {
  padding: 0.5rem 0.875rem;
  font-size: 0.875rem;
  white-space: nowrap;
}

/* Color Picker — крупнее под тач (по умолчанию 32px). */
.toolbar-group-color :deep(.el-color-picker) {
  width: 2.75rem;
  height: 2.75rem;
}

/* Селект серверов (Этап 4б): отображаются только числа 97…111. */
.toolbar-group-server {
  align-items: center;
}

.server-select {
  width: 6.5rem;
}

/* Этап 6: тач-таргет селекта ≥44px (Element Plus `large` — только 40px). */
.server-select :deep(.el-select__wrapper) {
  min-height: 2.75rem;
}

.editor-content {
  flex: 1;
  padding: 1rem;
  overflow-y: auto;
  outline: none;
  background: var(--panel-bg);
  /* Верх панели — окно ввода (тулбар перенесён под него): скругляем верхние углы. */
  border-radius: 1rem 1rem 0 0;
  /*
   * Этап 6: явные 16px — iOS не приближает страницу при фокусе поля с
   * font-size < 16px; минимальная высота мала, т.к. панель ввода сжимается
   * при открытой клавиатуре (раскладка Этапа 6), а не растёт страницу.
   */
  font-size: 1rem;
  min-height: 4rem;
  line-height: 1.5;
  overflow-wrap: break-word;
  /* Этап 6: прокрутка внутри окна не «перетекает» на страницу. */
  overscroll-behavior: contain;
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

/* ---- Кнопка «Копировать» под окном ввода ---- */

.editor-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.5rem;
  background: var(--panel-bg);
  border-top: 1px solid var(--border);
  border-radius: 0 0 1rem 1rem;
}

.copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 44px;
  /* Этап 6: тач-таргет */
  padding: 0.5rem 1rem;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 0.5rem;
  color: #fff;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.15s ease,
    opacity 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.copy-btn:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

.copy-btn:hover {
  background: #2f6fd6;
}

.copy-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.copy-btn-icon {
  font-size: 1rem;
  line-height: 1;
}

/* ---- Кнопка «Очистить» и popover-подтверждение ---- */

.clear-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  /* Этап 6: тач-таргет */
  padding: 0.5rem 1rem;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  color: var(--text-muted);
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    color 0.15s ease,
    border-color 0.15s ease,
    opacity 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.clear-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.clear-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: var(--text-muted);
}

.clear-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.clear-confirm-text {
  margin: 0 0 0.75rem;
  font-size: 0.875rem;
  color: var(--text);
}

.clear-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.clear-confirm-cancel,
.clear-confirm-ok {
  /* Этап 6: тач-таргет ≥44px и внутри поповера. */
  min-height: 44px;
  padding: 0.25rem 1rem;
  border-radius: 0.375rem;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--border);
  transition:
    opacity 0.15s ease,
    background 0.15s ease;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.clear-confirm-cancel:focus-visible,
.clear-confirm-ok:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.clear-confirm-cancel {
  background: transparent;
  color: var(--text-muted);
}

.clear-confirm-cancel:hover {
  color: var(--text);
}

.clear-confirm-ok {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.clear-confirm-ok:hover {
  background: #2f6fd6;
}
</style>
