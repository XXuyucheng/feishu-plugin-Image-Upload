import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  judgeAppend,
  judgeReplace,
  judgeRestore,
  summarizeQueue,
} from './classify.ts'

test('队列总数在筛选图片之前就算上', () => {
  const summary = summarizeQueue([
    { name: 'a.jpg', type: 'image/jpeg', size: 10 },
    { name: 'b.png', type: '', size: 10 },
    { name: 'c.pdf', type: 'application/pdf', size: 10 },
    { name: 'big.heic', type: '', size: 21 * 1024 * 1024 },
  ])
  assert.equal(summary.total, 4)
  assert.equal(summary.images, 3)
  assert.equal(summary.rejected, 1)
  assert.equal(summary.tooBig, 1)
})

test('追加成功是原名单再加新文件名', () => {
  const verdict = judgeAppend(['旧图.jpg'], ['旧图.jpg', '新图.png'], '新图.png')
  assert.equal(verdict.ok, true)
})

test('只剩新图不算追加成功', () => {
  const verdict = judgeAppend(['旧图.jpg'], ['新图.png'], '新图.png')
  assert.equal(verdict.ok, false)
  assert.match(verdict.detail, /换掉/)
})

test('替换成功是单元格里只剩新图', () => {
  assert.equal(judgeReplace(['新图.png'], '新图.png').ok, true)
  assert.equal(judgeReplace(['旧图.jpg', '新图.png'], '新图.png').ok, false)
})

test('写回要按原顺序恢复文件名', () => {
  assert.equal(judgeRestore(['a.jpg', 'b.jpg'], ['a.jpg', 'b.jpg']).ok, true)
  assert.equal(judgeRestore(['a.jpg', 'b.jpg'], ['b.jpg', 'a.jpg']).ok, false)
})
