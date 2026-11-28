import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, assert, test } from 'vitest'
import { DemandProvider, collectRegions, hitTest, region, visibleRect, type RegionHit } from '../src/index.tsx'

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
