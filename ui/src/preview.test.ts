import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildPlanRequest,
  contextChanged,
  appendRecordPage,
  explainPlanReason,
  previewKey,
  shouldClearPreview,
  targetRecordIds,
  viewFromPlan,
  type PreviewInputs,
} from './preview.ts'

const input: PreviewInputs = {
  files: [
    { name: 'note.pdf', size: 20, type: 'application/pdf' },
    { name: 'a.jpg', size: 12, type: 'image/jpeg' },
    { name: 'big.jpg', size: 21 * 1024 * 1024, type: 'image/jpeg' },
  ],
  recordIds: ['rec-1', 'rec-2'],
  startRow: 1,
  mode: 'append',
  fieldId: 'fld',
  grouped: false,
  watermark: { text: '标记', position: 'bottom-right', color: '#ffffff', opacity: 0.45, size: 32 },
}

test('计划请求带上队列、可见行、起始行、模式和现有附件名', () => {
  const body = buildPlanRequest(input, { 'rec-1': ['old.jpg'] })
  assert.deepEqual(body.files.map((file) => file.name), ['note.pdf', 'a.jpg', 'big.jpg'])
  assert.deepEqual(body.recordIds, ['rec-1', 'rec-2'])
  assert.equal(body.startRow, 1)
  assert.equal(body.mode, 'append')
  assert.deepEqual(body.existingNames, { 'rec-1': ['old.jpg'] })
  assert.equal(body.grouped, false)
})

test('跳过的文件不占可见行', () => {
  assert.deepEqual(targetRecordIds(input.files, input.recordIds, 1, false), ['rec-1'])
  const view = viewFromPlan({
    ok: true,
    reason: '',
    skipped: ['note.pdf', 'big.jpg'],
    rows: [{
      rowNumber: 1,
      recordId: 'rec-1',
      fileName: 'a.jpg',
      existingNames: ['old.jpg'],
      resultNames: ['old.jpg', 'a.jpg'],
      removedNames: [],
      mode: 'append',
    }],
  }, 1)
  assert.equal(view.cards.length, 1)
  assert.deepEqual(view.skipped, ['note.pdf', 'big.jpg'])
  assert.equal(view.writeDone, 0)
})

test('替换预览列出将消失的原文件名', () => {
  const view = viewFromPlan({
    ok: true,
    reason: '',
    skipped: [],
    rows: [{
      rowNumber: 2,
      recordId: 'rec-2',
      fileName: 'shot.heic',
      existingNames: ['old-a.jpg', 'old-b.jpg'],
      resultNames: ['shot.heic'],
      removedNames: ['old-a.jpg', 'old-b.jpg'],
      mode: 'replace',
    }],
  })
  assert.deepEqual(view.cards[0].removedNames, ['old-a.jpg', 'old-b.jpg'])
  assert.equal(view.cards[0].existingCount, 2)
  assert.equal(view.cards[0].uploadAsJpeg, true)
  assert.equal(view.writeDone, 0)
})

test('输入一变，已生成的预览就作废', () => {
  const key = previewKey(input)
  assert.equal(shouldClearPreview(null, input), false)
  assert.equal(shouldClearPreview(key, input), false)
  assert.equal(shouldClearPreview(key, { ...input, startRow: 2 }), true)
  assert.equal(shouldClearPreview(key, {
    ...input,
    watermark: { ...input.watermark, text: '另一句' },
  }), true)
  assert.equal(shouldClearPreview(key, {
    ...input,
    watermark: { ...input.watermark, size: 64 },
  }), true)
  assert.equal(shouldClearPreview(key, {
    ...input,
    watermark: { ...input.watermark, color: '#000000' },
  }), true)
  assert.equal(shouldClearPreview(key, {
    ...input,
    watermark: { ...input.watermark, position: 'center' },
  }), true)
})

test('分组或行不够时不读取单元格', () => {
  assert.deepEqual(targetRecordIds(input.files, input.recordIds, 1, true), [])
  assert.deepEqual(targetRecordIds(input.files, ['rec-1'], 2, false), [])
})

test('阻塞原因不生成预览卡片', () => {
  const view = viewFromPlan({
    ok: false,
    reason: '当前视图有分组，不能按起始行写入。',
    skipped: [],
    rows: [],
  })
  assert.equal(view.ok, false)
  assert.equal(view.cards.length, 0)
  assert.match(explainPlanReason('可见行不够，不会新建记录。', true, 400), /400/)
  assert.equal(explainPlanReason('可见行不够，不会新建记录。', false, 10), '可见行不够，不会新建记录。')
})

test('可见记录按页接上，空 id 不占行', () => {
  const first = appendRecordPage([], [], {
    recordIds: ['rec-1', '', 'rec-2'],
    hasMore: true,
    pageToken: 200,
  })
  assert.deepEqual(first.ids, ['rec-1', 'rec-2'])
  assert.equal(first.nextToken, 200)
  const second = appendRecordPage(first.ids, [200], {
    recordIds: ['rec-3'],
    hasMore: false,
  })
  assert.deepEqual(second.ids, ['rec-1', 'rec-2', 'rec-3'])
  assert.equal(second.hasMore, false)
  assert.equal(second.nextToken, undefined)
})

test('分页标记重复或缺失时停止，并标明后面还有', () => {
  const repeated = appendRecordPage(['rec-1'], [200], {
    recordIds: ['rec-2'],
    hasMore: true,
    pageToken: 200,
  })
  assert.equal(repeated.hasMore, true)
  assert.equal(repeated.nextToken, undefined)
  const missing = appendRecordPage(['rec-1'], [], {
    recordIds: ['rec-2'],
    hasMore: true,
  })
  assert.equal(missing.hasMore, true)
  assert.equal(missing.nextToken, undefined)
})

test('点选单元格不当作换了表或视图', () => {
  const current = { tableId: 'tbl', viewId: 'vew' }
  assert.equal(contextChanged(null, { tableId: 'tbl', viewId: 'vew' }), false)
  assert.equal(contextChanged(current, { tableId: 'tbl', viewId: 'vew' }), false)
  assert.equal(contextChanged(current, { tableId: 'tbl', viewId: 'other' }), true)
})
