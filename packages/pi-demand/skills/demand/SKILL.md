---
name: demand
description: "当用户提出或修改页面的行为要求、需要为页面分区记录需求、要修改已标了 data-demand-region 的页面区域、或项目里有 DEMAND.md 时使用。指导如何写 DEMAND.md、标分区、与 agent 自己定的实现约定区分开。"
---

# 用户需求

`DEMAND.md` 记录用户亲自声明的页面需求，按页面分区分节。它是用户对 agent 的输入，与记录工程事实的 `SPEC.md` 相反：agent 只能在冲突时追问，不能自行改写它。

用户的要求在长期迭代里被遗忘，根因是它和 agent 自己定的实现约定混在同一份文档、同一种格式里。DEMAND.md 把两者分开：这里每一条都是用户说过的，agent 分不清哪条是红线的问题就不存在了。

## 什么时候写

用户在对话里对页面行为提出要求、否决一个做法、定一个默认值时，写进对应分区。判断标准是「用户说了，而且 agent 下次可能违背」。下面这些要记：

- 入口在哪、不在哪。例如「项目操作全部从右键菜单发起，侧栏与内容栏都不提供按钮」。
- 用户否决过的做法。例如「不用 alert / prompt / confirm」。
- 用户定的默认值与顺序。例如「默认只看今天」。
- 用户对形态的要求。例如「详情是一篇连续文档，不切成表单块」。

不记：实现细节（路由键、接口路径、状态字段）、agent 自己做的技术选择、用户没说过的话。这些归 `SPEC.md`。

## 怎么写

格式只有三条，范例是 [`@demand/core` 的测试文件](../../../core/test/parse.test.ts)开头那段，不要凭记忆写：

1. 一个一级标题，是页面或项目的名字。
2. 第一个二级标题之前是全局要求，不属于任何分区。
3. 每个二级标题是一个分区，`## <id>`，id 用小写字母、数字与短横线。正文是需求列表，一句话一条，不写状态、日期、实现。

```
# SUMM-Todo 看板

整个看板不用 alert / prompt / confirm，错误就地显示。

## project-list
- 项目操作全部从右键菜单发起，侧栏与内容栏都不提供按钮。
```

写完在项目测试里跑一次解析，写错格式测试会红：

```ts
import { readFileSync } from 'node:fs'
import { parse } from '@demand/core'
test('DEMAND.md 可解析', () => {
  parse(readFileSync('DEMAND.md', 'utf8'))
})
```

## 分区怎么标

分区是页面上的一块，不是列表里的一行。给组件加标记只需要摊一个属性，不加 DOM，不改布局：

```tsx
import { region } from '@demand/react'

<aside {...region('project-list')}>
<div {...region('task-list')}>
```

- 一个分区对应一个能被一个矩形框住的东西。列表项的需求归列表所在的分区。
- 同一块在折叠与展开两个分支各出现一次时，两处都标同一个 id。
- 分区 id 与 `DEMAND.md` 的节双向一致，由测试守着：

```ts
import { check, parse, regionIdsFromSource } from '@demand/core'
test('分区与需求一致', () => {
  const doc = parse(readFileSync('DEMAND.md', 'utf8'))
  const ids = regionIdsFromSource(readFileSync('src/App.tsx', 'utf8')) // 把用到的文件都扫一遍
  expect(check(ids, doc)).toEqual([])
})
```

## 改页面之前

1. 找到要改的区域的 `data-demand-region`，读 `DEMAND.md` 里对应的节，全局要求也读。
2. 改动与其中任何一条冲突时，先向用户确认，不得自行改写 DEMAND.md。把「往 DEMAND.md 补一条」写进计划也算自行改写，计划里只能写「待用户确认」。用户确认后，才同时改两处。
3. 项目有 `SPEC.md` 时两份都读。SPEC 管边界与验收，DEMAND 管用户约束，冲突以 DEMAND 为准并追问。
4. 用户在对话里新提的要求，改完代码就写进 DEMAND.md，与代码同一次提交。

## 引入 SDK

`@demand/react` 不读 `import.meta.env`、URL 或 localStorage，开关由调用方决定。最小接入：

```tsx
import { DemandProvider } from '@demand/react'
import source from '../DEMAND.md?raw'

<DemandProvider source={source} enabled={import.meta.env.DEV}>
  <App />
</DemandProvider>
```

- `?raw` 是 Vite 的写法，其它构建器怎么拿文件见 [references/loading.md](references/loading.md)。
- 部署后的实例也要能开时，`enabled` 读 URL 参数或 localStorage，内容随构建固化，改了 DEMAND.md 要重新构建才能看到。
- 遮罩激活时页面冻结并铺浅幕，所有可见分区画边线标 id，每个分区一个颜色。鼠标悬停预览分区，点击锁定，再点同一分区或空白处解锁，点别的分区切换。锁定后每条可以改字再复制。`Esc` 解锁，再按退出。宿主若已占用这两个键，先与用户确认。
