export interface NamedAttachment {
  name: string
}

export interface QueueFile {
  name: string
  type: string
  size: number
}

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']

export const MAX_PROBE_BYTES = 20 * 1024 * 1024

export function isProbeImage(file: QueueFile): boolean {
  if (IMAGE_TYPES.has(file.type)) return true
  const name = file.name.toLowerCase()
  return IMAGE_EXTENSIONS.some((extension) => name.endsWith(extension))
}

export function namesOf(list: NamedAttachment[]): string[] {
  return list.map((item) => item.name)
}

export interface QueueSummary {
  total: number
  images: number
  rejected: number
  tooBig: number
}

export function summarizeQueue(files: QueueFile[]): QueueSummary {
  const images = files.filter(isProbeImage)
  return {
    total: files.length,
    images: images.length,
    rejected: files.length - images.length,
    tooBig: images.filter((file) => file.size > MAX_PROBE_BYTES).length,
  }
}

export interface Verdict {
  ok: boolean
  detail: string
}

export function judgeAppend(before: string[], after: string[], addedName: string): Verdict {
  const expected = [...before, addedName]
  if (sameNames(after, expected)) {
    return { ok: true, detail: `原附件都在，新图加在末尾：${after.join('、')}` }
  }
  if (sameNames(after, [addedName])) {
    return { ok: false, detail: '单元格里只剩新图，原附件被换掉了' }
  }
  if (sameNames(after, before)) {
    return { ok: false, detail: '单元格没有变化，新图没有写进去' }
  }
  return { ok: false, detail: `结果和预期不一致：${after.join('、') || '（空）'}` }
}

export function judgeReplace(after: string[], addedName: string): Verdict {
  if (sameNames(after, [addedName])) {
    return { ok: true, detail: `单元格只剩新图：${addedName}` }
  }
  return { ok: false, detail: `替换后仍是：${after.join('、') || '（空）'}` }
}

export function judgeRestore(before: string[], after: string[]): Verdict {
  if (sameNames(after, before)) {
    return { ok: true, detail: `已写回：${after.join('、') || '（空）'}` }
  }
  return { ok: false, detail: `写回失败。期望 ${before.join('、') || '（空）'}，实际 ${after.join('、') || '（空）'}` }
}

function sameNames(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index])
}
