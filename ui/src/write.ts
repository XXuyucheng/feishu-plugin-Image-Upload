import { willUploadAsJpeg } from './preview.ts'

export interface AttachmentObject {
  name: string
  size: number
  type: string
  token: string
  timeStamp: number
  permission?: {
    tableId: string
    recordId: string
    fieldId: string
  }
}

export type RowStatus = 'pending' | 'waiting' | 'success' | 'failed'

export function uploadFileName(fileName: string): string {
  if (!willUploadAsJpeg(fileName)) return fileName
  return fileName.replace(/\.(heic|heif)$/i, '.jpg')
}

export function uploadMediaType(fileName: string, blobType: string): string {
  if (willUploadAsJpeg(fileName)) return 'image/jpeg'
  return blobType || 'application/octet-stream'
}

export function namesStillMatch(previewNames: string[], currentNames: string[]): boolean {
  return previewNames.length === currentNames.length
    && previewNames.every((name, index) => name === currentNames[index])
}

export function newAttachment(
  file: { name: string, size: number, type: string, lastModified: number },
  token: string,
): AttachmentObject {
  return {
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    token,
    timeStamp: file.lastModified,
  }
}

export function appendPayload<T extends AttachmentObject>(
  before: readonly T[],
  uploaded: AttachmentObject,
): Array<T | AttachmentObject> {
  return [...before, uploaded]
}

export function replacePayload<T>(file: T): T {
  return file
}

export function rowsToRetry<T extends { status: RowStatus }>(rows: readonly T[]): T[] {
  return rows.filter((row) => row.status !== 'success')
}
