/**
 * @demand/react：在真实页面上查看每个分区用户需求的遮罩层。
 *
 * 三个 API：
 * - DemandProvider：解析 DEMAND.md，持有开关状态，包在应用根。
 * - region(id)：返回一个 data 属性，摊到已有元素上就完成分区标记。不加 DOM，不需要 hook。
 * - DemandOverlay：开关打开时盖住页面，鼠标移到哪个分区就高亮并显示该分区的需求。
 *
 * 遮罩激活时页面整体冻结，面板是唯一可交互区域，Esc 退出，Ctrl/Cmd+Shift+D 切换。
 * 分区不是登记进来的，是激活时按属性从 DOM 里找的，所以标记可以是纯属性，
 * 与调用方已有的 ref、组件封装、布局都不冲突。
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { demandsOf, parse, type DemandDoc } from '@demand/core'

export { DemandParseError, check, parse, regionIdsFromSource, type DemandDoc, type Region } from '@demand/core'

/** 分区标记属性名。 */
export const REGION_ATTR = 'data-demand-region'

/**
 * 分区标记。摊到已有元素上即可，不需要 hook：
 *
 *   <aside {...region('project-list')}>
 *
 * 同一个分区在折叠与展开两个分支各出现一次时，两处都标，命中时取可见的那个。
 */
export function region(id: string): Record<typeof REGION_ATTR, string> {
  return { [REGION_ATTR]: id }
}

interface DemandContextValue {
  doc: DemandDoc | null
  /** 解析失败时的错误，面板直接显示它而不是空白。 */
  error: Error | null
}

const DemandContext = createContext<DemandContextValue | null>(null)

export interface DemandProviderProps {
  /** DEMAND.md 原文。怎么拿到它由调用方决定：Vite 用 `?raw`，其它构建器自己解决。 */
  source: string
  /** 是否启用遮罩。SDK 不读 import.meta.env、URL 或 localStorage，开关权交给调用方。 */
  enabled: boolean
  children: ReactNode
}

export function DemandProvider({ source, enabled, children }: DemandProviderProps) {
  const parsed = useMemo(() => {
    try {
      return { doc: parse(source), error: null }
    } catch (error) {
      return { doc: null, error: error instanceof Error ? error : new Error(String(error)) }
    }
  }, [source])
  const value = useMemo<DemandContextValue>(() => parsed, [parsed])
  return (
    <DemandContext.Provider value={value}>
      {children}
      {enabled ? <DemandOverlay /> : null}
    </DemandContext.Provider>
  )
}

/** 读当前文档，供调用方自己渲染入口（例如标题栏上一个「需求」按钮）。 */
export function useDemandDoc(): DemandContextValue | null {
  return useContext(DemandContext)
}

const TOGGLE_KEY = 'd'

/** 高亮框与需求面板。由 DemandProvider 在 enabled 时挂载，调用方不直接渲染它。 */
function DemandOverlay() {
  const context = useContext(DemandContext)
  const [active, setActive] = useState(false)
  const [hovered, setHovered] = useState<RegionHit | null>(null)

  useEffect(injectStyle, [])

  // 快捷键：Ctrl/Cmd+Shift+D 切换，Esc 退出。挂在 window 上，卸载时移除。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active) {
        event.preventDefault()
        setActive(false)
        return
      }
      if (
        event.key.toLowerCase() === TOGGLE_KEY &&
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault()
        setActive((previous) => !previous)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  // 激活时冻结页面：所有元素 pointer-events 关掉，面板自己开着。退出时清掉悬停态。
  useEffect(() => {
    if (!active) {
      setHovered(null)
      return
    }
    document.body.classList.add(FREEZE_CLASS)
    return () => document.body.classList.remove(FREEZE_CLASS)
  }, [active])

  // 指针移动时做命中测试。分区按属性现找，不缓存：折叠、切页、懒加载都会改 DOM。
  useEffect(() => {
    if (!active) return
    const onMove = (event: PointerEvent) => {
      const hits = collectRegions().map((entry) => ({
        ...entry,
        rect: visibleRect(entry.element),
      }))
      setHovered(hitTest(hits, event.clientX, event.clientY))
    }
    window.addEventListener('pointermove', onMove)
    const onLeave = () => setHovered(null)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [active])

  if (!active) return null

  const demands = hovered && context?.doc ? demandsOf(context.doc, hovered.id) : []
  return (
    <>
      {hovered?.rect ? <Highlight rect={hovered.rect} /> : null}
      <Panel
        hovered={hovered?.id ?? null}
        demands={demands}
        error={context?.error ?? null}
        doc={context?.doc ?? null}
      />
    </>
  )
}

interface RegionHit {
  id: string
  element: HTMLElement
  /** 与滚动祖先求交后的可见矩形；完全被裁掉时为 null，这种分区不参与命中。 */
  rect: DOMRect | null
}
export type { RegionHit }

/** 从 DOM 里找出所有标了分区的元素。 */
export function collectRegions(root: ParentNode = document): Array<Omit<RegionHit, 'rect'>> {
  return [...root.querySelectorAll<HTMLElement>(`[${REGION_ATTR}]`)].map((element) => ({
    id: element.getAttribute(REGION_ATTR) ?? '',
    element,
  }))
}

/** 元素是否裁切溢出。空值按不裁切处理：jsdom 与部分旧引擎里 overflow 可能算不出来。 */
function clipsOverflow(style: CSSStyleDeclaration): boolean {
  const x = style.overflowX
  const y = style.overflowY
  return (x !== '' && x !== 'visible') || (y !== '' && y !== 'visible')
}

/** 矩形与所有滚动祖先的可见区域求交，被裁掉的部分不画。 */
export function visibleRect(element: HTMLElement): DOMRect | null {
  const rect = element.getBoundingClientRect()
  let top = rect.top
  let bottom = rect.bottom
  let left = rect.left
  let right = rect.right
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (!clipsOverflow(getComputedStyle(node))) continue
    const clip = node.getBoundingClientRect()
    top = Math.max(top, clip.top)
    bottom = Math.min(bottom, clip.bottom)
    left = Math.max(left, clip.left)
    right = Math.min(right, clip.right)
  }
  if (right <= left || bottom <= top) return null
  return new DOMRect(left, top, right - left, bottom - top)
}

/**
 * 指针落在哪些可见矩形内，取面积最小者。嵌套时子分区胜出，兄弟分区互不干扰。
 * 同一个 id 标在多处时（折叠与展开两个分支），只有可见的那处矩形非空。
 */
export function hitTest(hits: RegionHit[], x: number, y: number): RegionHit | null {
  let best: RegionHit | null = null
  let bestArea = Infinity
  for (const hit of hits) {
    const { rect } = hit
    if (!rect) continue
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
    const area = rect.width * rect.height
    if (area < bestArea) {
      best = hit
      bestArea = area
    }
  }
  return best
}

function Highlight({ rect }: { rect: DOMRect }) {
  return (
    <div
      className={`${OVERLAY_CLASS}-highlight`}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      aria-hidden="true"
    />
  )
}

function Panel({
  hovered,
  demands,
  error,
  doc,
}: {
  hovered: string | null
  demands: string[]
  error: Error | null
  doc: DemandDoc | null
}) {
  const [copied, setCopied] = useState<number | null>(null)
  const copy = async (index: number) => {
    const text = `按 ${doc?.title ?? 'DEMAND.md'}「${hovered ?? ''}」分区的要求：${demands[index]}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(index)
      window.setTimeout(() => setCopied(null), 1200)
    } catch {
      // 剪贴板不可用（非 https、非回环）时什么都不做：DEMAND 里常写着禁用 alert。
      setCopied(null)
    }
  }
  return (
    <aside className={`${OVERLAY_CLASS}-panel`} role="dialog" aria-label="分区的用户需求">
      <header className={`${OVERLAY_CLASS}-head`}>
        <strong>{hovered ?? (doc?.title ?? '需求')}</strong>
        <span className={`${OVERLAY_CLASS}-hint`}>
          {hovered ? 'Esc 退出 · Ctrl/Cmd+Shift+D 切换' : '把鼠标移到页面的某个分区上'}
        </span>
      </header>
      {error ? <p className={`${OVERLAY_CLASS}-error`}>DEMAND.md 解析失败：{error.message}</p> : null}
      {hovered && demands.length === 0 ? (
        <p className={`${OVERLAY_CLASS}-empty`}>这个分区还没有记录需求。</p>
      ) : null}
      {!hovered && doc && doc.global.length > 0 ? (
        <>
          <h4 className={`${OVERLAY_CLASS}-sub`}>全局要求</h4>
          <ol className={`${OVERLAY_CLASS}-list`}>
            {doc.global.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ol>
        </>
      ) : null}
      <ol className={`${OVERLAY_CLASS}-list`}>
        {demands.map((text, index) => (
          <li key={index} className={`${OVERLAY_CLASS}-item`}>
            <span>{text}</span>
            <button
              type="button"
              className={`${OVERLAY_CLASS}-copy`}
              onClick={() => void copy(index)}
              aria-label="复制这条需求"
            >
              {copied === index ? '已复制' : '复制'}
            </button>
          </li>
        ))}
      </ol>
    </aside>
  )
}

export const OVERLAY_CLASS = 'demand-overlay'
export const FREEZE_CLASS = 'demand-freeze'

/** 遮罩需要的全部样式，挂在固定类名下，不碰宿主选择器。 */
export const OVERLAY_CSS = `.${FREEZE_CLASS}, .${FREEZE_CLASS} * { pointer-events: none !important; }
.${OVERLAY_CLASS}-highlight { position: fixed; z-index: 2147483000; pointer-events: none; box-shadow: 0 0 0 2px #d97706, 0 0 0 9999px rgba(0, 0, 0, 0.25); border-radius: 4px; }
.${OVERLAY_CLASS}-panel { position: fixed; z-index: 2147483001; top: 16px; right: 16px; width: 360px; max-height: calc(100vh - 32px); overflow: auto; pointer-events: auto; background: #fff; color: #111; border: 1px solid #d4d4d4; border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18); font: 13px/1.6 ui-sans-serif, system-ui, sans-serif; text-align: left; }
.${OVERLAY_CLASS}-head { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-bottom: 1px solid #e5e5e5; }
.${OVERLAY_CLASS}-hint, .${OVERLAY_CLASS}-sub { color: #737373; font-size: 12px; margin: 0; }
.${OVERLAY_CLASS}-list { margin: 0; padding: 8px 12px 12px; list-style: none; }
.${OVERLAY_CLASS}-item { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; border-bottom: 1px dashed #ececec; }
.${OVERLAY_CLASS}-item span { flex: 1; }
.${OVERLAY_CLASS}-copy { flex: none; font: inherit; font-size: 11px; padding: 1px 6px; border: 1px solid #d4d4d4; border-radius: 3px; background: #fafafa; cursor: pointer; color: #525252; }
.${OVERLAY_CLASS}-error { margin: 0; padding: 10px 12px; color: #b91c1c; }
.${OVERLAY_CLASS}-empty { margin: 0; padding: 10px 12px; color: #737373; }`

/** 把样式注入文档。幂等。 */
export function injectStyle(): void {
  const ID = 'demand-overlay-style'
  if (document.getElementById(ID)) return
  const style = document.createElement('style')
  style.id = ID
  style.textContent = OVERLAY_CSS
  document.head.appendChild(style)
}
