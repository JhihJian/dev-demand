---
parent: ../../SPEC.md
depends-on:
  - ../core/SPEC.md
---

# pi-demand

## 功能意图

教 agent 把用户亲自声明的页面需求当回事：什么时候写进 DEMAND.md、怎么写、改页面前先读、冲突先问用户不自行改写。它是 pi 的 skill 包，通过 `pi install <路径>` 安装，skill 本身不解析 DEMAND.md，格式指向 `@demand/core` 的测试文件当范例。

## 关键功能与验收

### 何时写、怎么写

#### 验收

- SKILL.md 的 `description` 覆盖触发场景：用户提出或修改页面行为要求、为分区记录需求、修改已标 `data-demand-region` 的区域、项目里有 DEMAND.md。
- 列出要记的四类：入口在哪不在哪、用户否决过的做法、用户定的默认值与顺序、用户对形态的要求。列出不记的：实现细节、agent 自己的技术选择、用户没说过的话。
- 格式只有三条：一个一级标题、第一个二级标题之前是全局要求、每个二级标题是分区且 id 用小写字母数字短横线。正文是需求列表，不写状态、日期、实现。
- 不复述完整格式，指向 core 的 `test/parse.test.ts` 开头那段当范例。
- 给出项目测试里跑一次 `parse` 的最小代码。

### 分区怎么标

#### 验收

- 给出 `region('id')` 摊到已有元素上的最小写法，说明不加 DOM、不改布局。
- 分区是页面上的一块不是列表里的一行。折叠与展开两个分支标同一个 id。
- 给出 `check(regionIdsFromSource(...), parse(...))` 的一致性测试写法。

### 改页面前先读

#### 验收

- 找到区域的 `data-demand-region`，读对应分区与全局要求。
- 改动与其中任何一条冲突时先向用户确认，不得自行改写 DEMAND.md。计划里写「往 DEMAND.md 补一条」也算自行改写，只能写「待用户确认」。
- 项目有 SPEC.md 时两份都读。SPEC 管边界与验收，DEMAND 管用户约束，冲突以 DEMAND 为准并追问。
- 用户新提的要求，改完代码就写进 DEMAND.md，与代码同一次提交。

### 引入 SDK

#### 验收

- 最小接入：`DemandProvider` 包根，`source` 用 Vite 的 `?raw`，`enabled` 是必填布尔值。
- `references/loading.md` 按 Vite、Next.js、Webpack/Rspack、无构建器四种情况给出拿文件的方式，按 `import.meta.env.DEV`、URL 参数、localStorage 三种给出开关取法。
- 说明遮罩激活时页面冻结，`Esc` 与 `Ctrl/Cmd+Shift+D` 的行为，宿主占用这两个键时先与用户确认。
