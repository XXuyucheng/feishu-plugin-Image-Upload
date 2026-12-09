import { isProbeImage, MAX_PROBE_BYTES, type QueueFile } from './classify.ts'

export interface WatermarkSettings {
  text: string
  position: string
  color: string
  opacity: number
  size: number
}

export interface PreviewInputs {
  files: QueueFile[]
  recordIds: string[]
  startRow: number
  mode: string
  fieldId: string
  grouped: boolean
  watermark: WatermarkSettings
}

export interface PlanRequestBody {
  files: QueueFile[]
  recordIds: string[]
  startRow: number
  mode: string
  existingNames: Record<string, string[]>
  grouped: boolean
}

export interface PlanRow {
  rowNumber: number
  recordId: string
  fileName: string
  existingNames: string[]
  resultNames: string[]
  removedNames: string[]
  mode: string
}

export interface PlanResult {
  ok: boolean
  reason: string
  skipped: string[]
  rows: PlanRow[]
}

export interface PreviewCard {
  rowNumber: number
  recordId: string
  fileName: string
  existingNames: string[]
  existingCount: number
  resultNames: string[]
  removedNames: string[]
  mode: string
  uploadAsJpeg: boolean
}

export interface PreviewView {
  ok: boolean
  reason: string
  skipped: string[]
  cards: PreviewCard[]
  watermarkDone: number
  writeDone: number
}

export interface TableView {
  tableId: string
  viewId: string
}

export function isWritableImage(file: QueueFile): boolean {
  if (file.size > MAX_PROBE_BYTES) return false
  return isProbeImage(file)
}

export function writableFiles(files: QueueFile[]): QueueFile[] {
  return files.filter(isWritableImage)
}

export function targetRecordIds(
  files: QueueFile[],
  recordIds: string[],
  startRow: number,
  grouped: boolean,
): string[] {
  if (grouped || startRow < 1) return []
  const accepted = writableFiles(files)
  const lastRow = startRow + accepted.length - 1
  if (accepted.length === 0 || lastRow > recordIds.length) return []
  return accepted.map((_, index) => recordIds[startRow - 1 + index])
}

export function buildPlanRequest(
  input: PreviewInputs,
  existingNames: Record<string, string[]>,
): PlanRequestBody {
  return {
    files: input.files.map((file) => ({ name: file.name, size: file.size, type: file.type })),
    recordIds: input.recordIds,
    startRow: input.startRow,
    mode: input.mode,
    existingNames,
    grouped: input.grouped,
  }
}

export function previewKey(input: PreviewInputs): string {
  return JSON.stringify(input)
}

export function shouldClearPreview(heldKey: string | null, input: PreviewInputs): boolean {
  return heldKey !== null && heldKey !== previewKey(input)
}

export function parseStartRow(value: string): number {
  if (!/^\d+$/.test(value)) return 0
  return Number(value)
}

export function parseSize(value: string): number {
  if (!/^\d+$/.test(value)) return 0
  return Number(value)
}

export function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) return 0.45
  return Math.min(1, Math.max(0, value))
}

export function willUploadAsJpeg(fileName: string): boolean {
  const name = fileName.toLowerCase()
  return name.endsWith('.heic') || name.endsWith('.heif')
}

export function modeLabel(mode: string): string {
  if (mode === 'append') return '追加'
  if (mode === 'replace') return '替换'
  return mode
}

export const RECORD_PAGE_SIZE = 200
export const MAX_RECORD_PAGES = 50

export interface RecordIdPage {
  recordIds: Array<string | null | undefined>
  hasMore: boolean
  pageToken?: number
}

export function appendRecordPage(
  ids: readonly string[],
  seenTokens: readonly number[],
  page: RecordIdPage,
): { ids: string[], hasMore: boolean, nextToken: number | undefined } {
  const next = [...ids]
  let added = 0
  for (const id of page.recordIds) {
    if (!id) continue
    next.push(id)
    added += 1
  }
  if (!page.hasMore || added === 0) {
    return { ids: next, hasMore: page.hasMore && added === 0, nextToken: undefined }
  }
  if (page.pageToken === undefined || seenTokens.includes(page.pageToken)) {
    return { ids: next, hasMore: true, nextToken: undefined }
  }
  return { ids: next, hasMore: true, nextToken: page.pageToken }
}

export function explainPlanReason(reason: string, hasMore: boolean, loadedCount = 0): string {
  if (hasMore && reason.includes('可见行不够')) {
    return `${reason}当前只读取了前 ${loadedCount} 条可见记录。`
  }
  return reason
}

export function contextChanged(
  previous: TableView | null,
  next: { tableId: string | null, viewId: string | null },
): boolean {
  if (!previous) return false
  return previous.tableId !== (next.tableId ?? '') || previous.viewId !== (next.viewId ?? '')
}

export function viewFromPlan(result: PlanResult, watermarkDone = 0): PreviewView {
  return {
    ok: result.ok,
    reason: result.ok ? '' : result.reason,
    skipped: result.skipped,
    cards: result.ok ? result.rows.map(toCard) : [],
    watermarkDone,
    writeDone: 0,
  }
}

export function unreadablePreview(reason: string, skipped: string[], watermarkDone: number): PreviewView {
  return {
    ok: false,
    reason,
    skipped,
    cards: [],
    watermarkDone,
    writeDone: 0,
  }
}

function toCard(row: PlanRow): PreviewCard {
  return {
    rowNumber: row.rowNumber,
    recordId: row.recordId,
    fileName: row.fileName,
    existingNames: row.existingNames,
    existingCount: row.existingNames.length,
    resultNames: row.resultNames,
    removedNames: row.removedNames,
    mode: row.mode,
    uploadAsJpeg: willUploadAsJpeg(row.fileName),
  }
}
