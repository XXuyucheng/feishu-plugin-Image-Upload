import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appendPayload,
  namesStillMatch,
  newAttachment,
  replacePayload,
  rowsToRetry,
  uploadFileName,
  uploadMediaType,
} from './write.ts'

const before = [{
  name: 'old.jpg',
  size: 4,
  type: 'image/jpeg',
  token: 'old-token',
  timeStamp: 1,
  permission: { tableId: 'tbl', recordId: 'rec', fieldId: 'fld' },
}]

test('追加数组是旧对象再加新对象', () => {
  const uploaded = newAttachment({
    name: 'new.jpg',
    size: 8,
    type: 'image/jpeg',
    lastModified: 9,
  }, 'new-token')
  const payload = appendPayload(before, uploaded)
  assert.equal(payload[0], before[0])
  assert.deepEqual(Object.keys(payload[1]).sort(), ['name', 'size', 'timeStamp', 'token', 'type'])
  assert.equal(payload[1].name, 'new.jpg')
  assert.equal(payload[1].token, 'new-token')
})

test('替换只有新文件', () => {
  const file = { name: 'new.jpg', size: 8, type: 'image/jpeg' }
  const payload = replacePayload(file)
  assert.equal(payload, file)
  assert.equal(Array.isArray(payload), false)
})

test('文件名变了就整行跳过', () => {
  assert.equal(namesStillMatch(['old.jpg'], ['old.jpg']), true)
  assert.equal(namesStillMatch(['old.jpg'], ['other.jpg']), false)
  assert.equal(namesStillMatch(['old.jpg'], ['old.jpg', 'new.jpg']), false)
})

test('HEIC 上传名以 jpg 结尾', () => {
  assert.equal(uploadFileName('shot.heic'), 'shot.jpg')
  assert.equal(uploadFileName('shot.HEIF'), 'shot.jpg')
  assert.equal(uploadFileName('plain.png'), 'plain.png')
  assert.equal(uploadMediaType('shot.heic', ''), 'image/jpeg')
})

test('重试名单不含已成功的行', () => {
  const rows = rowsToRetry([
    { rowNumber: 1, status: 'success' as const },
    { rowNumber: 2, status: 'failed' as const },
    { rowNumber: 3, status: 'pending' as const },
  ])
  assert.deepEqual(rows.map((row) => row.rowNumber), [2, 3])
})
