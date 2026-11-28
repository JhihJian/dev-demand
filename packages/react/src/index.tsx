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

/** 分区颜色的调色板大小，15 度一格。按 id 哈希取色，同一个分区每次都一样。 */
const PALETTE = 24

/**
 * 分区的颜色。按 id 的字符和取模，同一个分区每次都是同一个颜色，
 * 不是真随机：真随机刷一次就变，就没法用它来认分区。
 * 饱和度与亮度固定，在灰幕和白色面板上都清楚。相邻 id 落在相邻格也不会撞色。
 */
/** 分区的主色相，0 到 360。 */
function regionHue(id: string): number {
  // FNV-1a：对「task-list / task-detail」这种只差后缀的 id 也能散开。
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return (hash % PALETTE) * (360 / PALETTE)
}

export function regionColor(id: string): string {
  // 黄绿段（hue 60 到 150）在白底上偏淡，亮度压低一截；其余段保持亮，在灰幕上清楚。
  const hue = regionHue(id)
  const light = hue >= 60 && hue < 150 ? 40 : 52
  return `hsl(${hue} 70% ${light}%)`
}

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
  // 点击分区后锁定：面板与高亮框不再跟鼠标走，方便改字与复制。
  const [pinned, setPinned] = useState<RegionHit | null>(null)
  // 滚动、resize、折叠切换会改分区矩形，边线靠它触发重算。
  const [layoutVersion, setLayoutVersion] = useState(0)

  useEffect(injectStyle, [])

  // 快捷键：Ctrl/Cmd+Shift+D 切换。Esc 两级：锁定了先解锁，没锁定才退出。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active) {
        event.preventDefault()
        setPinned((previous) => {
          if (previous) return null
          setActive(false)
          return null
        })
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

  // 激活时冻结页面：所有元素 pointer-events 关掉，面板自己开着。退出时清掉状态。
  useEffect(() => {
    if (!active) {
      setHovered(null)
      setPinned(null)
      return
    }
    document.body.classList.add(FREEZE_CLASS)
    return () => document.body.classList.remove(FREEZE_CLASS)
  }, [active])

  // 指针移动时做命中测试。分区按属性现找，不缓存：折叠、切页、懒加载都会改 DOM。
  useEffect(() => {
    if (!active) return
    const hitsAt = (x: number, y: number) =>
      hitTest(
        collectRegions().map((entry) => ({ ...entry, rect: visibleRect(entry.element) })),
        x,
        y,
      )
    const onMove = (event: PointerEvent) => setHovered(hitsAt(event.clientX, event.clientY))
    const onLeave = () => setHovered(null)
    // 点击：没锁定就锁命中的分区；锁定了，点同一分区或空白处解锁，点别的分区切换。
    const onClick = (event: MouseEvent) => {
      const hit = hitsAt(event.clientX, event.clientY)
      setPinned((previous) => {
        if (!previous) return hit
        if (!hit || hit.element === previous.element) return null
        return hit
      })
    }
    // 锁定的矩形会随滚动与窗口变化而过期，这两件事发生时重算。
    const refresh = () => {
      setLayoutVersion((v) => v + 1)
      setPinned((previous) => {
        if (!previous) return null
        const current = collectRegions().find((hit) => hit.element === previous.element)
        return current ? { ...current, rect: visibleRect(current.element) } : null
      })
    }
    // 页面自己改了 DOM（折叠、切页、懒加载）时矩形也会变。
    // 遮罩自己也在 body 里渲染，回调里排除自己的子树，否则会自激。
    const observer = new MutationObserver((mutations) => {
      const root = document.querySelector(`.${OVERLAY_CLASS}-root`)
      const external = mutations.some((m) => !(root && (m.target === root || root.contains(m.target as Node))))
      if (external) setLayoutVersion((v) => v + 1)
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] })
    // 首帧时样式可能还没算完（字体、异步 CSS），下一帧再量一次。
    const frame = requestAnimationFrame(() => setLayoutVersion((v) => v + 1))
    window.addEventListener('pointermove', onMove)
    window.addEventListener('click', onClick)
    window.addEventListener('resize', refresh)
    window.addEventListener('scroll', refresh, true)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('click', onClick)
      window.removeEventListener('resize', refresh)
      window.removeEventListener('scroll', refresh, true)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [active])

  if (!active) return null

  // 当前展示的分区（锁定的优先于悬停的），它的边线由高亮框画，常驻边线里跳过。
  const shown = pinned ?? hovered
  const shownRect = shown?.rect ?? null
  const demands = shown && context?.doc ? demandsOf(context.doc, shown.id) : []
  return (
    <>
      {/* 三层从下到上：全屏浅幕 → 所有分区的白色边线 → 当前分区的高亮框与面板。 */}
      <div className={`${OVERLAY_CLASS}-root`}>
        <div className={`${OVERLAY_CLASS}-veil`} aria-hidden="true" />
        <Outlines skip={shownRect} version={layoutVersion} />
        {shownRect ? <Highlight id={shown!.id} rect={shownRect} /> : null}
        <Panel
          key={shown?.id ?? 'global'}
          region={shown?.id ?? null}
          pinned={pinned !== null}
          demands={demands}
          error={context?.error ?? null}
          doc={context?.doc ?? null}
          onUnpin={() => setPinned(null)}
        />
      </div>
    </>
  )
}

/**
 * 给每个可见分区画一圈白色边线，让人一眼看到页面被切成了哪几块。
 * 嵌套时子分区线更细更亮，外层线更粗更淡，两层能同时看见。
 * 边线不接事件，鼠标落点仍由命中测试决定。
 *
 * 矩形只在 version 变化时重算：指针移动不改矩形，滚动、resize、折叠切换才会。
 */
function Outlines({ skip, version }: { skip: DOMRect | null; version: number }) {
  // version 只用来让 React 在滚动、resize、DOM 变化后重跑这段；指针移动不会改矩形，不触发。
  void version
  const rects = collectRegions()
    .map((hit) => ({ id: hit.id, rect: visibleRect(hit.element) }))
    .filter((hit) => hit.rect)
  const same = (a: DOMRect, b: DOMRect | null) =>
    !!b &&
    Math.abs(a.left - b.left) < 1 &&
    Math.abs(a.top - b.top) < 1 &&
    Math.abs(a.width - b.width) < 1 &&
    Math.abs(a.height - b.height) < 1
  // 含住别人的是外层，线更粗更淡；被含住的是内层，线更细更亮。
  const contains = (a: DOMRect, b: DOMRect) =>
    a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1 && !(a.width === b.width && a.height === b.height)
  return (
    <>
      {rects.map((hit, index) => {
        if (same(hit.rect!, skip)) return null
        const outer = rects.some((other) => other !== hit && contains(hit.rect!, other.rect!))
        return (
          <div
            key={`${hit.id}-${index}`}
            className={`${OVERLAY_CLASS}-outline${outer ? ' is-outer' : ''}`}
            style={{
              left: hit.rect!.left,
              top: hit.rect!.top,
              width: hit.rect!.width,
              height: hit.rect!.height,
              borderColor: regionColor(hit.id),
            }}
            aria-hidden="true"
          >
            <span className={`${OVERLAY_CLASS}-outline-label`} style={{ background: regionColor(hit.id) }}>
              {hit.id}
            </span>
          </div>
        )
      })}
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

function Highlight({ id, rect }: { id: string; rect: DOMRect }) {
  return (
    <div
      className={`${OVERLAY_CLASS}-highlight`}
      style={{
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        borderColor: regionColor(id),
        background: `hsl(${regionHue(id)} 70% 50% / 0.14)`,
      }}
      aria-hidden="true"
    />
  )
}

/** 复制出去的一句话：粘进 agent 会话就能驱动一次修改。 */
export function demandPhrase(title: string, region: string | null, demand: string): string {
  return region
    ? `按 ${title}「${region}」分区的要求：${demand}`
    : `按 ${title} 的全局要求：${demand}`
}

/**
 * 写剪贴板。局域网用 IP 访问时不是安全上下文，navigator.clipboard 不存在，
 * 退到 execCommand：它被标记为废弃，但所有浏览器仍然支持，且不受安全上下文限制。
 * 两条路都不通才返回 false，调用方什么都不做：DEMAND 里常写着禁用 alert。
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 没权限或被策略拦下，走下面的回退。
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.top = '0'
  field.style.opacity = '0'
  document.body.appendChild(field)
  field.select()
  const ok = document.execCommand('copy')
  field.remove()
  return ok
}

function Panel({
  region,
  pinned,
  demands,
  error,
  doc,
  onUnpin,
}: {
  region: string | null
  pinned: boolean
  demands: string[]
  error: Error | null
  doc: DemandDoc | null
  onUnpin: () => void
}) {
  // 锁定后每条可以改字：改完再复制，把修正后的原话交给 agent 去改 DEMAND.md。
  const [edits, setEdits] = useState<Record<number, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const title = doc?.title ?? 'DEMAND.md'
  const textOf = (list: string[], index: number) => edits[index] ?? list[index]
  const copy = async (key: string, text: string) => {
    if (!(await copyText(text))) return
    setCopied(key)
    window.setTimeout(() => setCopied(null), 1200)
  }
  const copyAll = () => copy('all', demands.map((_, index) => textOf(demands, index)).join('\n'))
  return (
    <aside
      className={`${OVERLAY_CLASS}-panel`}
      role="dialog"
      aria-label="分区的用户需求"
      // 面板里的点击不能冒泡到 window，否则会被当成页面上的一次命中。
      onClick={(event) => event.stopPropagation()}
    >
      <header className={`${OVERLAY_CLASS}-head`}>
        <strong style={{ color: region ? regionColor(region) : undefined }}>{region ?? title}</strong>
        <span className={`${OVERLAY_CLASS}-hint`}>
          {pinned
            ? '已锁定 · 改字后复制 · Esc 解锁'
            : region
              ? '点击锁定 · Esc 退出 · Ctrl/Cmd+Shift+D 切换'
              : '把鼠标移到页面的某个分区上，点击锁定'}
        </span>
      </header>
      {error ? <p className={`${OVERLAY_CLASS}-error`}>DEMAND.md 解析失败：{error.message}</p> : null}
      {region && demands.length === 0 ? (
        <p className={`${OVERLAY_CLASS}-empty`}>这个分区还没有记录需求。</p>
      ) : null}
      {!region && doc && doc.global.length > 0 ? (
        <>
          <h4 className={`${OVERLAY_CLASS}-sub`}>全局要求</h4>
          <ol className={`${OVERLAY_CLASS}-list`}>
            {doc.global.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ol>
        </>
      ) : null}
      {region && demands.length > 0 ? (
        <div className={`${OVERLAY_CLASS}-actions`}>
          <button
            type="button"
            className={`${OVERLAY_CLASS}-copy`}
            onClick={() => void copyAll()}
            aria-label="复制这个分区的全部需求"
          >
            {copied === 'all' ? '已复制' : '复制整个分区'}
          </button>
          {pinned ? (
            <button
              type="button"
              className={`${OVERLAY_CLASS}-copy`}
              onClick={onUnpin}
              aria-label="解锁，回到悬停"
            >
              解锁
            </button>
          ) : null}
        </div>
      ) : null}
      <ol className={`${OVERLAY_CLASS}-list`}>
        {demands.map((original, index) => (
          <li key={index} className={`${OVERLAY_CLASS}-item`}>
            {pinned ? (
              <textarea
                className={`${OVERLAY_CLASS}-edit`}
                value={textOf(demands, index)}
                onChange={(event) =>
                  setEdits((previous) => ({ ...previous, [index]: event.target.value }))
                }
                rows={Math.max(2, Math.ceil(textOf(demands, index).length / 24))}
                aria-label={`第 ${index + 1} 条需求，可改字`}
              />
            ) : (
              <span>{original}</span>
            )}
            <button
              type="button"
              className={`${OVERLAY_CLASS}-copy`}
              onClick={() => void copy(String(index), demandPhrase(title, region, textOf(demands, index)))}
              aria-label="复制这条需求"
            >
              {copied === String(index) ? '已复制' : '复制'}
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
/* 面板及其后代要一起开：pointer-events 不会从 auto 继承，只开面板自身的话按钮和文本框仍然点不到。
   冻结规则带 !important，这里也必须带，同为 !important 时后声明的赢。 */
.${OVERLAY_CLASS}-panel, .${OVERLAY_CLASS}-panel * { pointer-events: auto !important; }
/* 三层从下到上：全屏浅幕 → 所有分区的白色边线 → 当前分区的高亮框与面板。 */
.${OVERLAY_CLASS}-root { position: fixed; inset: 0; z-index: 2147482999; pointer-events: none; }
.${OVERLAY_CLASS}-veil { position: absolute; inset: 0; background: rgba(15, 15, 15, 0.22); }
.${OVERLAY_CLASS}-outline { position: absolute; pointer-events: none; border: 1.5px solid rgba(255, 255, 255, 0.95); border-radius: 3px; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35), inset 0 0 0 1px rgba(0, 0, 0, 0.25); }
/* 含住别人的是外层：线更粗更淡。被含住的是内层：更细更亮。两层能同时看见。 */
.${OVERLAY_CLASS}-outline.is-outer { border-width: 2.5px; border-color: rgba(255, 255, 255, 0.55); }
.${OVERLAY_CLASS}-outline-label { position: absolute; left: 0; top: 0; transform: translateY(-100%); padding: 1px 6px; font: 11px/1.5 ui-sans-serif, system-ui, sans-serif; color: #fff; background: rgba(0, 0, 0, 0.7); border-radius: 3px 3px 0 0; white-space: nowrap; }
.${OVERLAY_CLASS}-highlight { position: fixed; z-index: 2147483000; pointer-events: none; box-shadow: 0 0 0 2px #d97706; border-radius: 4px; background: rgba(217, 119, 6, 0.08); }
.${OVERLAY_CLASS}-panel { position: fixed; z-index: 2147483001; top: 16px; right: 16px; width: 360px; max-height: calc(100vh - 32px); overflow: auto; pointer-events: auto; background: #fff; color: #111; border: 1px solid #d4d4d4; border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18); font: 13px/1.6 ui-sans-serif, system-ui, sans-serif; text-align: left; }
.${OVERLAY_CLASS}-head { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-bottom: 1px solid #e5e5e5; }
.${OVERLAY_CLASS}-hint, .${OVERLAY_CLASS}-sub { color: #737373; font-size: 12px; margin: 0; }
.${OVERLAY_CLASS}-list { margin: 0; padding: 8px 12px 12px; list-style: none; }
.${OVERLAY_CLASS}-item { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; border-bottom: 1px dashed #ececec; }
.${OVERLAY_CLASS}-item span { flex: 1; }
.${OVERLAY_CLASS}-actions { display: flex; gap: 8px; padding: 8px 12px 0; }
.${OVERLAY_CLASS}-edit { flex: 1; font: inherit; color: inherit; padding: 4px 6px; border: 1px solid #d4d4d4; border-radius: 4px; background: #fafafa; resize: vertical; min-height: 2.6em; box-sizing: border-box; }
.${OVERLAY_CLASS}-edit:focus { outline: 2px solid #d97706; outline-offset: -1px; background: #fff; }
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
