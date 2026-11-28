import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DemandParseError, check, parse, regionIdsFromSource } from '../src/index.ts'

/**
 * 这份样例同时是 DEMAND.md 格式的范例：demand skill 不手写格式说明，指向这里。
 */
const SAMPLE = `# SUMM-Todo 看板

整个看板不用 alert / prompt / confirm，错误就地显示。

## project-list
- 项目操作全部从右键菜单发起，侧栏与内容栏都不提供按钮。
- 打开页面自动选中活跃任务最多的项目。

## task-list
任务表按未完成优先、优先级和创建时间排序，已完成和已取消项置灰。
- 删除任务需要二次确认。
`

test('解析出标题、全局要求与按序排列的分区', () => {
  const doc = parse(SAMPLE)
  assert.equal(doc.title, 'SUMM-Todo 看板')
  assert.deepEqual(doc.global, ['整个看板不用 alert / prompt / confirm，错误就地显示。'])
  assert.deepEqual(
    doc.regions.map((region) => region.id),
    ['project-list', 'task-list'],
  )
  assert.deepEqual(doc.regions[0].demands, [
    '项目操作全部从右键菜单发起，侧栏与内容栏都不提供按钮。',
    '打开页面自动选中活跃任务最多的项目。',
  ])
})

test('列表项与段落都算需求，列表标记被去掉', () => {
  const doc = parse(SAMPLE)
  assert.deepEqual(doc.regions[1].demands, [
    '任务表按未完成优先、优先级和创建时间排序，已完成和已取消项置灰。',
    '删除任务需要二次确认。',
  ])
})

test('续行并入同一条需求，连续列表项各成一条', () => {
  const doc = parse('# X\n\n## a\n- 第一行\n  第二行\n- 下一条\n* 星号也算列表\n1. 有序也算\n')
  assert.deepEqual(doc.regions[0].demands, ['第一行 第二行', '下一条', '星号也算列表', '有序也算'])
})

test('空行分隔的两个段落是两条需求', () => {
  const doc = parse('# X\n\n## a\n第一段\n\n第二段\n')
  assert.deepEqual(doc.regions[0].demands, ['第一段', '第二段'])
})

test('分区 id 不合法时报行号', () => {
  const invalid: () => unknown = () => parse('# X\n\n## Project List\n- a\n')
  assert.throws(invalid, DemandParseError)
  try {
    invalid()
  } catch (error) {
    if (!(error instanceof DemandParseError)) throw error
    assert.equal(error.line, 3)
    assert.match(error.message, /Project List/)
  }
})

test('分区重复报错', () => {
  assert.throws(() => parse('# X\n\n## a\n- 1\n\n## a\n- 2\n'), /分区「a」重复/)
})

test('不支持三级及以下标题', () => {
  assert.throws(() => parse('# X\n\n## a\n### b\n'), /不支持 3 级标题/)
})

test('缺少一级标题报错', () => {
  assert.throws(() => parse('## a\n- 1\n'), /缺少一级标题/)
})

test('分区可以有节无需求，不会解析失败', () => {
  const doc = parse('# X\n\n## a\n\n## b\n- 1\n')
  assert.deepEqual(doc.regions[0].demands, [])
})

test('check 双向报告不一致', () => {
  const doc = parse(SAMPLE)
  assert.deepEqual(check(['project-list', 'task-detail'], doc), [
    { kind: 'region-without-demand', region: 'task-detail' },
    { kind: 'demand-without-region', region: 'task-list' },
  ])
  assert.deepEqual(check(['project-list', 'task-list'], doc), [])
})

test('从 TSX 源码扫出分区 id', () => {
  const tsx = `
    const a = region('project-list')
    <aside {...region("task-list")}>x</aside>
    <b {...region(  'task-list'  )} />
    <c data-demand-region="not-counted" />
    <d {...region(other)}>不算，不是字面量</d>
  `
  assert.deepEqual(regionIdsFromSource(tsx), ['project-list', 'task-list'])
})
