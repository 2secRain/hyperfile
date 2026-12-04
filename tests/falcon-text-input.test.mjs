import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../src/utils/FalconTextInput.js', import.meta.url), 'utf8')
const TextInput = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

test('normalizes confirmed text and discards cancelled input', () => {
  assert.deepEqual(TextInput.normalizeTextEditResult({
    uuid: 'session-1',
    editConfirmed: true,
    value: '文件名'
  }), {
    uuid: 'session-1',
    confirmed: true,
    value: '文件名'
  })
  assert.deepEqual(TextInput.normalizeTextEditResult({
    editConfirmed: false,
    text: 'discarded'
  }), {
    uuid: '',
    confirmed: false,
    value: null
  })
})

test('normalizes serialized Falcon input results and reports malformed payloads', () => {
  assert.equal(TextInput.normalizeTextEditResult(
    JSON.stringify({ editConfirmed: true, text: '书名' })
  ).value, '书名')
  assert.throws(() => TextInput.normalizeTextEditResult('{bad'), /无效数据/)
})
