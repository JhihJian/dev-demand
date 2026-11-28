/**
 * @demand/core：DEMAND.md 的解析与校验。
 *
 * DEMAND.md 记录用户亲自声明的页面需求，按页面分区分节。它是用户对 agent 的输入，
 * 与记录工程事实的 SPEC.md 相反：agent 只能在冲突时追问，不能自行改写。
 *
 * 这个包零依赖，浏览器与 Node 都能用。格式只在这里定义一次，
 * 浏览器 SDK（@demand/react）与 demand skill 都引用它。
 */

/** 分区 id：小写字母开头，只含小写字母、数字与短横线。与 JSX 里的字符串字面量对得上，正则可扫。 */
export const REGION_ID = /^[a-z][a-z0-9-]*$/

export interface Region {
  /** 分区 id，对应页面上 `data-demand-region` 的值。 */
  id: string
  /** 该分区的需求，每条一段。 */
  demands: string[]
}

export interface DemandDoc {
  /** 一级标题，是页面或项目的名字。 */
  title: string
  /** 第一个二级标题之前的正文：不属于任何分区的全局要求。 */
  global: string[]
  /** 按 DEMAND.md 里出现的顺序排列。 */
  regions: Region[]
}

/** 解析失败：带行号，遮罩上直接显示，不静默返回空文档。 */
export class DemandParseError extends Error {
  /** 出错行号，从 1 起。 */
  line: number

  constructor(message: string, line: number) {
    super(`第 ${line} 行：${message}`)
    this.name = 'DemandParseError'
    this.line = line
  }
}

/** 列表项的标记：短横线、星号、加号或有序数字。 */
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/

/**
 * 把正文行归一成需求。规则：列表项开始即新条，续行并入当前条，非列表行各成一段。
 * 一条需求可能写成多行（续行缩进），遇到下一个列表项或空行时结算。
 */
function toDemand(lines: string[]): string {
  return lines
    .map((raw, index) => (index === 0 ? raw.replace(LIST_ITEM, '') : raw).trim())
    .filter(Boolean)
    .join(' ')
}

export function parse(source: string): DemandDoc {
  const doc: DemandDoc = { title: '', global: [], regions: [] }
  /** 当前正在收集的分区；为 null 表示还在全局部分。 */
  let region: Region | null = null
  /** 当前正在收集的一条需求，遇到空行或下一条列表项时结算。 */
  let buffer: string[] = []
  const seen = new Set<string>()

  const flush = () => {
    const text = toDemand(buffer)
    if (text) (region ? region.demands : doc.global).push(text)
    buffer = []
  }

  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)

    if (heading) {
      flush()
      const level = heading[1].length
      const text = heading[2].trim()
      if (level === 1) {
        if (doc.title) throw new DemandParseError('一级标题只能有一个', i + 1)
        doc.title = text
      } else if (level === 2) {
        if (!REGION_ID.test(text)) {
          throw new DemandParseError(`分区 id「${text}」不合法，只能用小写字母、数字与短横线，且以字母开头`, i + 1)
        }
        if (seen.has(text)) throw new DemandParseError(`分区「${text}」重复`, i + 1)
        seen.add(text)
        region = { id: text, demands: [] }
        doc.regions.push(region)
      } else {
        throw new DemandParseError(`不支持 ${level} 级标题，分区只用二级标题`, i + 1)
      }
      continue
    }

    if (line.trim() === '') {
      flush()
      continue
    }

    // 新的列表项开始：先把上一条结算掉。
    if (LIST_ITEM.test(line)) flush()
    // 非列表行也收：全局要求常写成一段话而不是列表。
    buffer.push(line)
  }
  flush()

  if (!doc.title) throw new DemandParseError('缺少一级标题', 1)
  return doc
}

export type Issue =
  /** 页面上标了分区，DEMAND.md 里没有对应节。 */
  | { kind: 'region-without-demand'; region: string }
  /** DEMAND.md 有节，页面上没有任何元素标这个分区。 */
  | { kind: 'demand-without-region'; region: string }

/**
 * 校验页面分区与 DEMAND.md 双向一致。
 * `regionIds` 是页面上实际标出的分区 id，由调用方从源码或运行时收集。
 */
export function check(regionIds: Iterable<string>, doc: DemandDoc): Issue[] {
  const onPage = new Set(regionIds)
  const inDoc = new Set(doc.regions.map((region) => region.id))
  const issues: Issue[] = []
  for (const id of onPage) if (!inDoc.has(id)) issues.push({ kind: 'region-without-demand', region: id })
  for (const id of inDoc) if (!onPage.has(id)) issues.push({ kind: 'demand-without-region', region: id })
  return issues
}

/** 从 TSX 源码里扫出 `region('...')` 的分区 id，供一致性测试使用。 */
export function regionIdsFromSource(tsx: string): string[] {
  const ids = new Set<string>()
  const pattern = /\b(?:useRegion|region)\(\s*['"`]([a-z][a-z0-9-]*)['"`]\s*\)/g
  for (const match of tsx.matchAll(pattern)) ids.add(match[1])
  return [...ids]
}

/** 按分区取需求；没有这个分区时返回空数组，遮罩据此显示「暂无需求」。 */
export function demandsOf(doc: DemandDoc, regionId: string): string[] {
  return doc.regions.find((region) => region.id === regionId)?.demands ?? []
}
