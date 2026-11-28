import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, assert, test } from 'vitest'
import { DemandProvider, collectRegions, copyText, hitTest, region, regionColor, visibleRect, type RegionHit } from '../src/index.tsx'

const realGetComputedStyle = window.getComputedStyle

afterEach(() => {
  cleanup()
  document.head.innerHTML = ''
  document.body.className = ''
  window.getComputedStyle = realGetComputedStyle
})

const SOURCE = `# 试点页

不用 alert。

## sidebar
- 项目操作全部从右键菜单发起。

## main
- 打开自动选中第一个项目。
`

function App({ enabled = true }: { enabled?: boolean }) {
  return (
    <DemandProvider source={SOURCE} enabled={enabled}>
      <aside {...region('sidebar')}>侧栏</aside>
      <main {...region('main')}>主区</main>
    </DemandProvider>
  )
}

function toggle() {
  fireEvent.keyDown(window, { key: 'D', ctrlKey: true, shiftKey: true })
}

test('region 只返回 data 属性，不加 DOM', () => {
  assert.deepEqual(region('sidebar'), { 'data-demand-region': 'sidebar' })
  const { container } = render(<App enabled={false} />)
  assert.deepEqual(
    [...container.querySelectorAll('[data-demand-region]')].map((el) => el.getAttribute('data-demand-region')),
    ['sidebar', 'main'],
  )
  // 关闭时不挂面板，也不注入样式
  assert.equal(screen.queryByRole('dialog'), null)
  assert.equal(document.getElementById('demand-overlay-style'), null)
})

test('快捷键切换遮罩，激活时冻结页面，Esc 退出并解冻', () => {
  render(<App />)
  assert.equal(document.body.classList.contains('demand-freeze'), false)
  toggle()
  assert.equal(screen.getByRole('dialog').textContent?.includes('把鼠标移到页面的某个分区上'), true)
  assert.equal(document.body.classList.contains('demand-freeze'), true)
  assert.ok(document.getElementById('demand-overlay-style'))
  fireEvent.keyDown(window, { key: 'Escape' })
  assert.equal(screen.queryByRole('dialog'), null)
  assert.equal(document.body.classList.contains('demand-freeze'), false)
})

test('鼠标移到分区上显示该分区的需求，移到另一个分区就换', () => {
  render(<App />)
  toggle()
  // jsdom 没有布局，给每个分区一个矩形。
  const boxes: Record<string, DOMRect> = {
    sidebar: new DOMRect(0, 0, 200, 600),
    main: new DOMRect(200, 0, 800, 600),
  }
  for (const hit of collectRegions()) {
    Object.defineProperty(hit.element, 'getBoundingClientRect', { value: () => boxes[hit.id] })
  }
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('项目操作全部从右键菜单发起'))
  fireEvent.pointerMove(window, { clientX: 500, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('打开自动选中第一个项目'))
  assert.equal(screen.getByRole('dialog').textContent?.includes('右键菜单'), false)
})

test('没有命中时显示全局要求', () => {
  render(<App />)
  toggle()
  const main = collectRegions().find((hit) => hit.id === 'main')!
  Object.defineProperty(main.element, 'getBoundingClientRect', {
    value: () => new DOMRect(0, 0, 100, 100),
  })
  fireEvent.pointerMove(window, { clientX: 500, clientY: 500 })
  const dialog = screen.getByRole('dialog')
  assert.ok(dialog.textContent?.includes('不用 alert'))
  assert.ok(dialog.textContent?.includes('试点页'))
})

test('hitTest 取面积最小的命中，忽略被裁掉的分区', () => {
  const el = () => document.createElement('div')
  const outer: RegionHit = { id: 'outer', element: el(), rect: new DOMRect(0, 0, 800, 600) }
  const inner: RegionHit = { id: 'inner', element: el(), rect: new DOMRect(100, 100, 200, 200) }
  const clipped: RegionHit = { id: 'clipped', element: el(), rect: null }
  assert.equal(hitTest([outer, inner, clipped], 150, 150)?.id, 'inner')
  assert.equal(hitTest([outer, clipped], 150, 150)?.id, 'outer')
  assert.equal(hitTest([inner], 700, 500), null)
})

test('visibleRect 与滚动祖先求交，完全裁掉返回 null', () => {
  const scroller = document.createElement('div')
  scroller.className = 'scroller'
  const child = document.createElement('div')
  scroller.appendChild(child)
  document.body.appendChild(scroller)
  // jsdom 算不出 overflow，只对带 scroller 类的元素报告裁切。
  window.getComputedStyle = ((el: Element, pseudo?: string) =>
    el.classList.contains('scroller')
      ? ({ ...realGetComputedStyle(el, pseudo), overflowX: 'auto', overflowY: 'auto' } as CSSStyleDeclaration)
      : realGetComputedStyle(el, pseudo)) as typeof window.getComputedStyle
  Object.defineProperty(scroller, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(0, 0, 300, 300),
  })
  const box = { rect: new DOMRect(0, 200, 300, 300) }
  Object.defineProperty(child, 'getBoundingClientRect', {
    configurable: true,
    value: () => box.rect,
  })
  const rect = visibleRect(child)!
  assert.deepEqual([rect.top, rect.height], [200, 100])
  box.rect = new DOMRect(0, 400, 300, 100)
  assert.equal(visibleRect(child), null)
})

test('解析失败时面板显示错误而不是空白', async () => {
  render(
    <DemandProvider source="## 没有一级标题" enabled>
      <div>x</div>
    </DemandProvider>,
  )
  await act(async () => {
    toggle()
  })
  assert.ok(screen.getByRole('dialog').textContent?.includes('DEMAND.md 解析失败'))
})

test('StrictMode 下样式只注入一次', () => {
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  toggle()
  assert.equal(document.querySelectorAll('#demand-overlay-style').length, 1)
})

/** 给每个分区一个固定矩形，jsdom 没有布局。 */
function layout() {
  const boxes: Record<string, DOMRect> = {
    sidebar: new DOMRect(0, 0, 200, 600),
    main: new DOMRect(200, 0, 800, 600),
  }
  for (const hit of collectRegions()) {
    Object.defineProperty(hit.element, 'getBoundingClientRect', { configurable: true, value: () => boxes[hit.id] })
  }
}

test('点击锁定分区：鼠标移到别处不切换，每条可改字，复制的是改后的内容', () => {
  render(<App />)
  toggle()
  layout()
  const clip: string[] = []
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void clip.push(text) },
  })
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  const dialog = screen.getByRole('dialog')
  assert.ok(dialog.textContent?.includes('已锁定'))
  // 鼠标移到主区，面板仍然显示侧栏
  fireEvent.pointerMove(window, { clientX: 500, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('右键菜单'))
  assert.equal(screen.getByRole('dialog').textContent?.includes('第一个项目'), false)
  // 锁定后出现可编辑的文本框，改字后复制的是改后的
  const edit = screen.getByLabelText('第 1 条需求，可改字') as HTMLTextAreaElement
  fireEvent.change(edit, { target: { value: '项目操作只从工具栏按钮发起。' } })
  fireEvent.click(screen.getByLabelText('复制这条需求'))
  assert.deepEqual(clip, ['按 试点页「sidebar」分区的要求：项目操作只从工具栏按钮发起。'])
  // 复制整个分区
  fireEvent.click(screen.getByLabelText('复制这个分区的全部需求'))
  assert.equal(clip[1], '项目操作只从工具栏按钮发起。')
})

test('Esc 两级：锁定了先解锁回到悬停，再按才退出', () => {
  render(<App />)
  toggle()
  layout()
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('已锁定'))
  fireEvent.keyDown(window, { key: 'Escape' })
  assert.ok(screen.getByRole('dialog'))
  assert.equal(screen.getByRole('dialog').textContent?.includes('已锁定'), false)
  // 解锁后又跟鼠标走
  fireEvent.pointerMove(window, { clientX: 500, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('第一个项目'))
  fireEvent.keyDown(window, { key: 'Escape' })
  assert.equal(screen.queryByRole('dialog'), null)
})

test('点空白处不锁定，保持悬停态', () => {
  render(<App />)
  toggle()
  layout()
  fireEvent.click(window, { clientX: 600, clientY: 700 })
  assert.equal(screen.getByRole('dialog').textContent?.includes('已锁定'), false)
})

test('copyText：没有 navigator.clipboard 时退到 execCommand', async () => {
  // 局域网用 IP 访问不是安全上下文，navigator.clipboard 不存在。
  const saved = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
  let copied = ''
  document.execCommand = ((command: string) => {
    if (command !== 'copy') return false
    copied = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? ''
    return true
  }) as typeof document.execCommand
  try {
    assert.equal(await copyText('回退路径'), true)
    assert.equal(copied, '回退路径')
    // 临时 textarea 用完就删，不在 body 里留东西
    assert.equal(document.querySelectorAll('textarea[readonly]').length, 0)
  } finally {
    if (saved) Object.defineProperty(navigator, 'clipboard', saved)
  }
})

test('copyText：两条路都不通返回 false，不抛', async () => {
  const saved = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
  const realExec = document.execCommand
  document.execCommand = () => false
  try {
    assert.equal(await copyText('不会到剪贴板'), false)
  } finally {
    if (saved) Object.defineProperty(navigator, 'clipboard', saved)
    document.execCommand = realExec
  }
})

test('激活后页面冻结，但面板里的按钮和文本框仍然可点', () => {
  // 这条用注入的真实样式表算，jsdom 的 getComputedStyle 能算 pointer-events。
  render(<App />)
  toggle()
  layout()
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  const aside = document.querySelector('aside[data-demand-region="sidebar"]')!
  assert.equal(getComputedStyle(aside).pointerEvents, 'none', '页面元素被冻结')
  assert.equal(getComputedStyle(screen.getByLabelText('第 1 条需求，可改字')).pointerEvents, 'auto', '面板里的文本框可点')
  assert.equal(getComputedStyle(screen.getByLabelText('复制这条需求')).pointerEvents, 'auto', '面板里的按钮可点')
})

test('激活后铺一层浅幕，每个可见分区画白色边线并标 id；当前分区由高亮框画，不重复', () => {
  render(<App />)
  layout()
  toggle()
  const veil = document.querySelector('.demand-overlay-veil')!
  assert.ok(veil, '有浅幕')
  assert.equal(getComputedStyle(veil).pointerEvents, 'none', '幕不接事件')
  const labels = [...document.querySelectorAll('.demand-overlay-outline-label')].map((el) => el.textContent)
  assert.deepEqual(labels.sort(), ['main', 'sidebar'])
  const outline = document.querySelector('.demand-overlay-outline')!
  assert.equal(getComputedStyle(outline).pointerEvents, 'none', '边线不接事件')
  assert.equal(getComputedStyle(outline).borderTopStyle, 'solid')
  // 悬停侧栏后，侧栏的边线消失，由高亮框代替
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  const after = [...document.querySelectorAll('.demand-overlay-outline-label')].map((el) => el.textContent)
  assert.deepEqual(after, ['main'])
  assert.ok(document.querySelector('.demand-overlay-highlight'))
})

test('完全被裁掉的分区不画边线', () => {
  render(<App />)
  // 侧栏的矩形为空（被裁光），只有主区有线
  const boxes: Record<string, DOMRect> = { sidebar: new DOMRect(0, 0, 0, 0), main: new DOMRect(200, 0, 800, 600) }
  for (const hit of collectRegions()) {
    Object.defineProperty(hit.element, 'getBoundingClientRect', { configurable: true, value: () => boxes[hit.id] })
  }
  toggle()
  const labels = [...document.querySelectorAll('.demand-overlay-outline-label')].map((el) => el.textContent)
  assert.deepEqual(labels, ['main'])
})

test('分区颜色按 id 定：同一个 id 每次一样，不同 id 不一样，边线与高亮框与面板标题同色', () => {
  assert.equal(regionColor('project-list'), regionColor('project-list'))
  assert.notEqual(regionColor('project-list'), regionColor('task-list'))
  render(<App />)
  layout()
  toggle()
  // jsdom 会把 hsl() 读回成 rgb()，所以用计算值比对，不比字符串。
  const colorOf = (id: string) => {
    const probe = document.createElement('i')
    probe.style.color = regionColor(id)
    document.body.appendChild(probe)
    const value = getComputedStyle(probe).color
    probe.remove()
    return value
  }
  const sidebarLine = document.querySelector<HTMLElement>('.demand-overlay-outline')!
  assert.equal(sidebarLine.style.borderColor, colorOf('sidebar'))
  assert.notEqual(colorOf('sidebar'), colorOf('main'))
  // 悬停后高亮框与面板标题都用这个分区的颜色
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  const highlight = document.querySelector<HTMLElement>('.demand-overlay-highlight')!
  assert.equal(highlight.style.borderColor, sidebarLine.style.borderColor)
  const title = screen.getByRole('dialog').querySelector<HTMLElement>('strong')!
  assert.equal(title.style.color, sidebarLine.style.borderColor)
})

test('再点锁定的分区就解锁；已锁定时点空白也解锁；点别的分区切换', () => {
  render(<App />)
  layout()
  toggle()
  fireEvent.pointerMove(window, { clientX: 100, clientY: 300 })
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('已锁定'))
  // 再点同一分区：解锁
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  assert.equal(screen.getByRole('dialog').textContent?.includes('已锁定'), false)
  // 重新锁定，然后点别的分区：切换
  fireEvent.click(window, { clientX: 100, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('已锁定'))
  assert.ok(screen.getByRole('dialog').textContent?.includes('右键菜单'))
  fireEvent.click(window, { clientX: 500, clientY: 300 })
  assert.ok(screen.getByRole('dialog').textContent?.includes('已锁定'))
  assert.ok(screen.getByRole('dialog').textContent?.includes('第一个项目'))
  // 已锁定时点空白：解锁
  fireEvent.click(window, { clientX: 600, clientY: 700 })
  assert.equal(screen.getByRole('dialog').textContent?.includes('已锁定'), false)
})
