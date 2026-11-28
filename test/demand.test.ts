import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '@demand/core'

/**
 * DEMAND.md 记的是用户对 SDK 行为的要求，按 SDK 的职责分节。
 * 这个仓库没有页面 DOM 区域，节对应的是源码里的一段实现。
 * 每加一节，这里要加一条「节名 → 实现它的符号」的映射，映射缺了测试红。
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 节名 → 实现该职责的源码文件与符号。 */
const IMPLEMENTED_BY: Record<string, { file: string; symbol: string }> = {
  overlay: { file: 'packages/react/src/index.tsx', symbol: 'function DemandOverlay' },
  color: { file: 'packages/react/src/index.tsx', symbol: 'export function regionColor' },
}

const doc = parse(readFileSync(resolve(root, 'DEMAND.md'), 'utf8'))

test('DEMAND.md 可解析，标题是仓库名', () => {
  assert.equal(doc.title, 'dev-demand')
  assert.ok(doc.global.length > 0, '有全局要求')
  assert.ok(doc.regions.length > 0, '至少一个分区')
})

test('DEMAND.md 的每一节都对应一段实现，每段实现都有节记录要求', () => {
  const ids = doc.regions.map((region) => region.id).sort()
  assert.deepEqual(ids, Object.keys(IMPLEMENTED_BY).sort(), '节与映射表双向一致')
  for (const [id, { file, symbol }] of Object.entries(IMPLEMENTED_BY)) {
    const source = readFileSync(resolve(root, file), 'utf8')
    assert.ok(source.includes(symbol), `${id} 的实现 ${symbol} 不在 ${file} 里`)
  }
})
