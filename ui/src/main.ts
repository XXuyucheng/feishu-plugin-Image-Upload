import {
  FieldType,
  ViewType,
  bitable,
  type IAttachmentField,
  type IGridView,
} from '@lark-base-open/js-sdk'
import './style.css'
import { judgeAppend, judgeReplace, judgeRestore, namesOf, summarizeQueue } from './classify'
import {
  buildPlanRequest,
  clampOpacity,
  contextChanged,
  appendRecordPage,
  explainPlanReason,
  MAX_RECORD_PAGES,
  RECORD_PAGE_SIZE,
  isWritableImage,
  modeLabel,
  parseSize,
  parseStartRow,
  previewKey,
  shouldClearPreview,
  targetRecordIds,
  unreadablePreview,
  viewFromPlan,
  type PlanResult,
  type PreviewCard,
  type PreviewInputs,
  type PreviewView,
  type TableView,
} from './preview'
import {
  appendPayload,
  namesStillMatch,
  newAttachment,
  replacePayload,
  rowsToRetry,
  uploadFileName,
  uploadMediaType,
  type AttachmentObject,
  type RowStatus,
} from './write'

const hostStatus = document.querySelector<HTMLElement>('#host-status')!
const contextText = document.querySelector<HTMLElement>('#context')!
const fieldSelect = document.querySelector<HTMLSelectElement>('#field')!
const startRowInput = document.querySelector<HTMLInputElement>('#start-row')!
const modeSelect = document.querySelector<HTMLSelectElement>('#mode')!
const reloadButton = document.querySelector<HTMLButtonElement>('#reload')!
const watermarkText = document.querySelector<HTMLInputElement>('#wm-text')!
const watermarkPosition = document.querySelector<HTMLSelectElement>('#wm-position')!
const watermarkSize = document.querySelector<HTMLInputElement>('#wm-size')!
const watermarkColor = document.querySelector<HTMLInputElement>('#wm-color')!
const watermarkOpacity = document.querySelector<HTMLInputElement>('#wm-opacity')!
const dropZone = document.querySelector<HTMLElement>('#drop')!
const picker = document.querySelector<HTMLInputElement>('#picker')!
const countText = document.querySelector<HTMLElement>('#count')!
const progressText = document.querySelector<HTMLElement>('#progress')!
const queueList = document.querySelector<HTMLElement>('#queue')!
const generateButton = document.querySelector<HTMLButtonElement>('#generate')!
const confirmWriteButton = document.querySelector<HTMLButtonElement>('#confirm-write')!
const confirmBox = document.querySelector<HTMLElement>('#confirm-box')!
const confirmText = document.querySelector<HTMLElement>('#confirm-text')!
const confirmReplaceButton = document.querySelector<HTMLButtonElement>('#confirm-replace')!
const confirmCancelButton = document.querySelector<HTMLButtonElement>('#confirm-cancel')!
const previewStatus = document.querySelector<HTMLElement>('#preview-status')!
const skippedText = document.querySelector<HTMLElement>('#skipped')!
const cards = document.querySelector<HTMLElement>('#cards')!

const queue: File[] = []
let recordIds: string[] = []
let grouped = false
let hasMore = false
let connected = false
let busy = false
let currentContext: TableView | null = null
let heldKey: string | null = null
let imageUrls: string[] = []
let previewBlobs: Blob[] = []
let previewCards: PreviewCard[] = []
let rowStates: Array<{ status: RowStatus, detail: string }> = []
let watermarkDone = 0
let writing = false
let inputsChangedDuringWrite = false
let deferredSelection: TableView | null = null

void boot()

function boot() {
  bindQueue()
  for (const element of [fieldSelect, startRowInput, modeSelect, watermarkText, watermarkPosition, watermarkSize, watermarkColor, watermarkOpacity]) {
    element.addEventListener('input', invalidatePreview)
    element.addEventListener('change', invalidatePreview)
  }
  reloadButton.addEventListener('click', () => {
    void loadContext()
  })
  generateButton.addEventListener('click', () => {
    void generatePreview()
  })
  confirmWriteButton.addEventListener('click', () => {
    if (modeSelect.value === 'replace') {
      openReplaceConfirm()
      return
    }
    void runWrite()
  })
  confirmReplaceButton.addEventListener('click', () => {
    hideConfirm()
    void runWrite()
  })
  confirmCancelButton.addEventListener('click', () => {
    hideConfirm()
  })
  window.addEventListener('pagehide', () => {
    revokeImages()
  })
  watchSelection()
  void loadContext()
  void applyTheme()
}

function bindQueue() {
  picker.addEventListener('change', () => {
    addFiles(picker.files)
    picker.value = ''
  })
  dropZone.addEventListener('dragover', (event) => {
    event.preventDefault()
    dropZone.classList.add('over')
  })
  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('over')
  })
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault()
    dropZone.classList.remove('over')
    addFiles(event.dataTransfer?.files ?? null)
  })
}

function addFiles(list: FileList | null) {
  if (!list) return
  for (const file of list) queue.push(file)
  renderQueue()
  invalidatePreview()
}

function renderQueue() {
  const summary = summarizeQueue(queue)
  countText.textContent = `文件数 ${summary.total}，其中图片 ${summary.images}，其他 ${summary.rejected}，超过 20MB ${summary.tooBig}`
  queueList.replaceChildren()
  queue.forEach((file, index) => {
    const item = document.createElement('li')
    item.textContent = `${file.name}（${file.size} 字节）`
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'secondary'
    remove.textContent = '移除'
    remove.addEventListener('click', () => {
      queue.splice(index, 1)
      renderQueue()
      invalidatePreview()
    })
    item.append(remove)
    queueList.append(item)
  })
}

function watchSelection() {
  try {
    bitable.base.onSelectionChange((event) => {
      const next = event.data
      const selection = { tableId: next.tableId ?? '', viewId: next.viewId ?? '' }
      if (!contextChanged(currentContext, selection)) return
      if (writing) {
        deferredSelection = selection
        return
      }
      void loadContext()
    })
  } catch {
    // 面板外没有 bitable。
  }
}

async function loadVisibleRecordIds(
  table: {
    getRecordIdListByPage: (params: { viewId: string, pageSize: number, pageToken?: number }) => Promise<{
      recordIds: Array<string | undefined>
      hasMore: boolean
      pageToken?: number
    }>
  },
  viewId: string,
): Promise<{ ids: string[], hasMore: boolean }> {
  let ids: string[] = []
  let pageToken: number | undefined
  const seen: number[] = []
  let hasMore = false
  for (let pageIndex = 0; pageIndex < MAX_RECORD_PAGES; pageIndex += 1) {
    const page = await table.getRecordIdListByPage({
      viewId,
      pageSize: RECORD_PAGE_SIZE,
      ...(pageToken === undefined ? {} : { pageToken }),
    })
    const collected = appendRecordPage(ids, seen, page)
    ids = collected.ids
    hasMore = collected.hasMore
    if (collected.nextToken === undefined) return { ids, hasMore }
    seen.push(collected.nextToken)
    pageToken = collected.nextToken
  }
  return { ids, hasMore: true }
}

async function loadContext() {
  dropPreview(null)
  hostStatus.textContent = '正在连接多维表格…'
  connected = false
  updateGenerate()
  try {
    const table = await withTimeout(bitable.base.getActiveTable(), 8000)
    const view = await table.getActiveView()
    const [tableMeta, viewMeta, fields, loaded] = await Promise.all([
      table.getMeta(),
      view.getMeta(),
      table.getFieldMetaListByType(FieldType.Attachment),
      loadVisibleRecordIds(table, view.id),
    ])
    recordIds = loaded.ids
    hasMore = loaded.hasMore
    grouped = await viewIsGrouped(view, viewMeta.type)
    const warnings = await viewWarnings(view, viewMeta.type)
    const more = hasMore ? `已加载前 ${recordIds.length} 行，后面还有。` : `可见记录 ${recordIds.length} 行。`
    contextText.textContent = [
      `表：${tableMeta.name}`,
      `视图：${viewMeta.name}（${viewTypeName(viewMeta.type)}）`,
      more,
      ...warnings,
    ].join(' ')
    fillSelect(fieldSelect, fields.map((field) => ({ value: field.id, label: field.name })), '没有附件字段')
    currentContext = { tableId: tableMeta.id, viewId: view.id }
    connected = true
    hostStatus.textContent = '已连接当前多维表格。确认之前不会写入表格。'
  } catch (error) {
    connected = false
    currentContext = null
    recordIds = []
    grouped = false
    hasMore = false
    contextText.textContent = '没有读到表。'
    fieldSelect.replaceChildren()
    hostStatus.textContent = `当前页面不在多维表格插件面板里，或连接超时。拖放和文件数可以在这里看，预览需要把 http://127.0.0.1:5173 填进自定义插件。${errorText(error)}`
  }
  updateGenerate()
}

async function viewIsGrouped(view: { id: string }, type: ViewType): Promise<boolean> {
  if (type !== ViewType.Grid) return false
  try {
    const groups = await (view as IGridView).getGroupInfo()
    return groups.length > 0
  } catch {
    return false
  }
}

async function viewWarnings(view: { id: string }, type: ViewType): Promise<string[]> {
  const warnings: string[] = []
  if (type !== ViewType.Grid) warnings.push('当前不是表格视图，行号可能和屏幕上数的不一致。')
  if (grouped) warnings.push('当前视图有分组，不能按起始行写入。')
  if (type === ViewType.Grid) {
    try {
      await (view as IGridView).getGroupInfo()
    } catch (error) {
      warnings.push(`没有读到分组信息：${errorText(error)}`)
    }
  }
  return warnings
}

async function generatePreview() {
  if (!connected || busy || !fieldSelect.value) return
  busy = true
  updateGenerate()
  dropPreview(null)
  const input = currentInputs()
  const key = previewKey(input)
  const accepted = queue.filter((file) => isWritableImage(file))
  const urls: string[] = []
  const blobs: Blob[] = []
  watermarkDone = 0
  renderProgress(0)
  try {
    for (const file of accepted) {
      const blob = await watermarkFile(file)
      blobs.push(blob)
      urls.push(URL.createObjectURL(blob))
      watermarkDone += 1
      renderProgress(watermarkDone)
      if (previewKey(currentInputs()) !== key) {
        revoke(urls)
        dropPreview('预览已作废，请重新生成。')
        renderProgress(0)
        return
      }
    }
    const targets = targetRecordIds(input.files, input.recordIds, input.startRow, input.grouped)
    const existingNames: Record<string, string[]> = {}
    if (targets.length > 0) {
      const field = await currentField()
      for (let index = 0; index < targets.length; index += 1) {
        const recordId = targets[index]
        try {
          const current = await field.getValue(recordId)
          existingNames[recordId] = namesOf(current ?? [])
        } catch (error) {
          revoke(urls)
          if (previewKey(currentInputs()) !== key) {
            dropPreview('预览已作废，请重新生成。')
            renderProgress(0)
            return
          }
          const skipped = input.files.filter((file) => !isWritableImage(file)).map((file) => file.name)
          showPreview(unreadablePreview(
            `没有读到第 ${input.startRow + index} 行的附件：${errorText(error)}`,
            skipped,
            watermarkDone,
          ), [])
          heldKey = key
          return
        }
      }
    }
    if (previewKey(currentInputs()) !== key) {
      revoke(urls)
      dropPreview('预览已作废，请重新生成。')
      renderProgress(0)
      return
    }
    const result = await requestPlan(input, existingNames)
    const view = viewFromPlan(result, watermarkDone)
    view.reason = explainPlanReason(view.reason, hasMore, recordIds.length)
    if (!view.ok) {
      revoke(urls)
      previewBlobs = []
    } else {
      previewBlobs = blobs
    }
    showPreview(view, view.ok ? urls : [])
    heldKey = key
  } catch (error) {
    revoke(urls)
    dropPreview(`没有生成预览：${errorText(error)}`)
  } finally {
    busy = false
    updateGenerate()
  }
}

async function watermarkFile(file: File): Promise<Blob> {
  const settings = currentInputs().watermark
  const body = new FormData()
  body.append('file', file, file.name)
  body.append('text', settings.text)
  body.append('position', settings.position)
  body.append('color', settings.color)
  body.append('opacity', String(settings.opacity))
  body.append('size', String(settings.size))
  const response = await fetch('/api/watermark', { method: 'POST', body })
  if (!response.ok) {
    throw new Error(await errorDetail(response))
  }
  return response.blob()
}

async function requestPlan(input: PreviewInputs, existingNames: Record<string, string[]>): Promise<PlanResult> {
  const response = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildPlanRequest(input, existingNames)),
  })
  if (!response.ok) throw new Error(await errorDetail(response))
  return response.json() as Promise<PlanResult>
}

async function errorDetail(response: Response): Promise<string> {
  try {
    const payload = await response.json() as { detail?: string }
    if (typeof payload.detail === 'string' && payload.detail) return payload.detail
  } catch {
    // 响应不是 JSON。
  }
  return `请求失败（${response.status}）`
}

function showPreview(view: PreviewView, urls: string[]) {
  revokeImages()
  imageUrls = urls
  previewCards = view.ok ? view.cards : []
  rowStates = previewCards.map(() => ({ status: 'pending' as const, detail: '' }))
  if (!view.ok) previewBlobs = []
  renderProgress(view.watermarkDone)
  previewStatus.textContent = view.ok ? '预览已生成。确认之前表格没有变化。' : view.reason
  skippedText.textContent = view.skipped.length ? `不进入预览：${view.skipped.join('、')}` : ''
  cards.replaceChildren()
  view.cards.forEach((card, index) => {
    const article = document.createElement('article')
    article.className = 'card'
    const lines = [
      `第 ${card.rowNumber} 行`,
      card.fileName,
      `现有 ${card.existingCount} 个：${card.existingNames.join('、') || '（无）'}`,
      `确认后：${card.resultNames.join('、') || '（无）'}`,
      `模式：${modeLabel(card.mode)}`,
    ]
    if (card.removedNames.length > 0) lines.push(`将消失：${card.removedNames.join('、')}`)
    if (card.uploadAsJpeg) lines.push('将以 jpeg 上传')
    for (const line of lines) {
      const paragraph = document.createElement('p')
      paragraph.textContent = line
      article.append(paragraph)
    }
    const status = document.createElement('p')
    status.className = 'row-status'
    article.append(status)
    const url = urls[index]
    if (url) {
      const image = document.createElement('img')
      image.src = url
      image.alt = card.fileName
      article.append(image)
    }
    cards.append(article)
  })
}

function openReplaceConfirm() {
  const lines = rowsToRetry(rowStates.map((state, index) => ({ status: state.status, index })))
    .map(({ index }) => {
      const card = previewCards[index]
      const gone = card.removedNames.join('、') || '（无）'
      return `第 ${card.rowNumber} 行将消失：${gone}`
    })
  confirmText.textContent = lines.join('\n')
  confirmBox.hidden = false
}

function hideConfirm() {
  confirmBox.hidden = true
  confirmText.textContent = ''
}

async function runWrite() {
  if (!connected || busy || writing || heldKey === null || previewKey(currentInputs()) !== heldKey) return
  const pending = rowsToRetry(rowStates.map((state, index) => ({ status: state.status, index })))
  if (pending.length === 0) return
  busy = true
  writing = true
  hideConfirm()
  updateGenerate()
  try {
    const field = await currentField()
    for (const item of pending) {
      const stopped = await writeRow(field, item.index)
      renderProgress(watermarkDone)
      if (stopped) break
    }
  } catch (error) {
    previewStatus.textContent = `写入停止：${errorText(error)}`
  } finally {
    writing = false
    busy = false
    const selection = deferredSelection
    deferredSelection = null
    const inputsChanged = inputsChangedDuringWrite
    inputsChangedDuringWrite = false
    if (selection && contextChanged(currentContext, selection)) {
      void loadContext()
      return
    }
    if (inputsChanged) {
      dropPreview('预览已作废，请重新生成。')
      renderProgress(0)
    }
    updateGenerate()
  }
}

async function writeRow(field: IAttachmentField, index: number): Promise<boolean> {
  const card = previewCards[index]
  const blob = previewBlobs[index]
  const state = rowStates[index]
  if (!card || !blob || !state) return true
  state.status = 'waiting'
  state.detail = '正在写入…'
  setRowStatus(index, state.detail)
  let settled = false
  const started = Date.now()
  const timer = window.setTimeout(() => {
    if (settled) return
    setRowStatus(index, `仍在等待（${Math.round((Date.now() - started) / 1000)} 秒）`)
  }, 8000)
  let before: AttachmentObject[] | null = null
  let wrote = false
  try {
    const current = await field.getValue(card.recordId)
    before = (current ?? []) as AttachmentObject[]
    if (!namesStillMatch(card.existingNames, namesOf(before))) {
      state.status = 'failed'
      state.detail = '单元格已变化，没有写入。'
      setRowStatus(index, state.detail)
      return true
    }
    const name = uploadFileName(card.fileName)
    const file = new File([blob], name, {
      type: uploadMediaType(card.fileName, blob.type),
      lastModified: Date.now(),
    })
    if (card.mode === 'replace') {
      wrote = true
      await field.setValue(card.recordId, replacePayload(file))
    } else {
      const tokens = await bitable.base.batchUploadFile([file])
      const token = tokens[0]
      if (!token) throw new Error('没有返回上传结果')
      const uploaded = newAttachment(file, token)
      wrote = true
      await field.setValue(card.recordId, appendPayload(before, uploaded))
    }
    const after = namesOf((await field.getValue(card.recordId)) ?? [])
    const verdict = card.mode === 'replace'
      ? judgeReplace(after, name)
      : judgeAppend(namesOf(before), after, name)
    if (!verdict.ok) {
      const restored = await restoreRow(field, card.recordId, before)
      state.status = 'failed'
      state.detail = restored.ok ? verdict.detail : `${verdict.detail} ${restored.detail}`
      setRowStatus(index, state.detail)
      return true
    }
    state.status = 'success'
    state.detail = '已写入'
    setRowStatus(index, state.detail)
    return false
  } catch (error) {
    let detail = `调用失败：${errorText(error)}`
    if (before && wrote) {
      try {
        const restored = await restoreRow(field, card.recordId, before)
        detail = restored.ok ? `${detail} 已写回。` : `${detail} ${restored.detail}`
      } catch (restoreError) {
        detail = `${detail} 写回失败：${errorText(restoreError)}`
      }
    }
    state.status = 'failed'
    state.detail = detail
    setRowStatus(index, state.detail)
    return true
  } finally {
    settled = true
    window.clearTimeout(timer)
  }
}

async function restoreRow(field: IAttachmentField, recordId: string, before: AttachmentObject[]) {
  await field.setValue(recordId, before)
  const after = namesOf((await field.getValue(recordId)) ?? [])
  return judgeRestore(namesOf(before), after)
}

function setRowStatus(index: number, text: string) {
  const article = cards.children[index]
  const line = article?.querySelector('.row-status')
  if (!line) return
  line.textContent = text
  if (rowStates[index]?.status === 'success') line.setAttribute('data-state', 'success')
  else line.removeAttribute('data-state')
}

function invalidatePreview() {
  if (!shouldClearPreview(heldKey, currentInputs())) return
  if (writing) {
    inputsChangedDuringWrite = true
    return
  }
  hideConfirm()
  dropPreview('预览已作废，请重新生成。')
  renderProgress(0)
}

function dropPreview(message: string | null) {
  hideConfirm()
  revokeImages()
  heldKey = null
  previewBlobs = []
  previewCards = []
  rowStates = []
  cards.replaceChildren()
  skippedText.textContent = ''
  previewStatus.textContent = message ?? ''
}

function revokeImages() {
  revoke(imageUrls)
  imageUrls = []
}

function revoke(urls: string[]) {
  for (const url of urls) URL.revokeObjectURL(url)
}

function renderProgress(done: number) {
  watermarkDone = done
  const written = rowStates.filter((state) => state.status === 'success').length
  progressText.textContent = `水印已完成 ${done}，写入已完成 ${written}`
}

function currentInputs(): PreviewInputs {
  return {
    files: queueFiles(),
    recordIds: [...recordIds],
    startRow: parseStartRow(startRowInput.value),
    mode: modeSelect.value,
    fieldId: fieldSelect.value,
    grouped,
    watermark: {
      text: watermarkText.value,
      position: watermarkPosition.value,
      color: watermarkColor.value,
      opacity: clampOpacity(Number(watermarkOpacity.value)),
      size: parseSize(watermarkSize.value),
    },
  }
}

function queueFiles() {
  return queue.map((file) => ({ name: file.name, size: file.size, type: file.type }))
}

async function currentField(): Promise<IAttachmentField> {
  const table = await bitable.base.getActiveTable()
  return table.getField<IAttachmentField>(fieldSelect.value)
}

function updateGenerate() {
  generateButton.disabled = !connected || busy || !fieldSelect.value
  const ready = connected && !busy && heldKey !== null && previewCards.length > 0 && previewKey(currentInputs()) === heldKey
  const remaining = rowsToRetry(rowStates)
  const finished = ready && remaining.length === 0
  confirmWriteButton.hidden = !ready
  confirmWriteButton.disabled = !ready || finished
  if (finished) confirmWriteButton.textContent = '已全部写入'
  else if (rowStates.some((state) => state.status === 'success')) confirmWriteButton.textContent = '重试未完成的行'
  else confirmWriteButton.textContent = '确认写入'
  if (!ready) hideConfirm()
}

function fillSelect(select: HTMLSelectElement, options: Array<{ value: string, label: string }>, empty: string) {
  select.replaceChildren()
  if (options.length === 0) {
    const option = document.createElement('option')
    option.value = ''
    option.textContent = empty
    select.append(option)
    return
  }
  for (const item of options) {
    const option = document.createElement('option')
    option.value = item.value
    option.textContent = item.label
    select.append(option)
  }
}

function viewTypeName(type: ViewType): string {
  const names: Partial<Record<ViewType, string>> = {
    [ViewType.Grid]: '表格',
    [ViewType.Kanban]: '看板',
    [ViewType.Gallery]: '画册',
    [ViewType.Gantt]: '甘特',
    [ViewType.Form]: '表单',
    [ViewType.Hierarchy]: '层级',
    [ViewType.Calendar]: '日历',
  }
  return names[type] ?? `类型 ${type}`
}

async function applyTheme() {
  try {
    const theme = await withTimeout(bitable.bridge.getTheme(), 3000)
    document.documentElement.dataset.theme = theme
    bitable.bridge.onThemeChange((event) => {
      document.documentElement.dataset.theme = event.data.theme
    })
  } catch {
    document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'DARK' : 'LIGHT'
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('超时')), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}
