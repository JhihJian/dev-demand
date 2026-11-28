---
references:
  - DEMAND-DESIGN.md
  - DEMAND.md
---

# dev-demand

## 功能意图

用户亲自声明的页面需求在长期迭代里被 agent 遗忘，根因是它和 agent 自己定的实现约定写在同一份文档、同一种格式里，没有了来路。本仓库把用户需求单独拿出来：一个文件格式 `DEMAND.md`，一个在真实页面上核对它的浏览器 SDK，一份教 agent 改页面前先读它的 skill。三者共用一个格式定义，不互相复制。

用户对 SDK 自身行为的要求记在 [DEMAND.md](DEMAND.md)，为什么这样设计见 [DEMAND-DESIGN.md](DEMAND-DESIGN.md)。本规格记现在怎么实现与可测试的验收口径。

## 关键功能与验收

### 一个格式，三处引用

`DEMAND.md` 的格式只在 [`@demand/core`](packages/core/SPEC.md) 的 `parse` 里定义一次。SDK 与 skill 都引用 core，skill 不手写格式说明，指向 core 的测试文件当范例。

#### 验收

- 给定任意一份 `DEMAND.md`，`parse` 成功时返回标题、全局要求与分区列表，失败时抛出带 1-based 行号的 `DemandParseError`。
- skill 的 SKILL.md 里没有格式规则的正文的复述，只有指向 core 测试文件的链接。
- 改 core 的格式，三处同时变，不存在某一处单独 drift 的可能。

### 在真实页面上核对

页面项目引入 `@demand/react`，在已有元素上摊一个属性完成分区标记。遮罩按快捷键开关，铺浅幕、画边线，鼠标悬停预览分区需求，点击锁定后可改字复制。

#### 验收

- 分区标记不增加 DOM，不改调用方的 ref 与布局。试点里 `.todo-workspace > .tasks-section { flex: 1 }` 这类直接子选择器不受影响。
- 高亮框与分区真实边界的偏差不超过 1 像素。任务详情在 DOM 上是任务区的兄弟而非子节点时仍能命中。
- 项目栏折叠成 32px 窄条、视口缩小、滚动容器裁切、详情面板在遮罩激活期间弹出，边线与高亮框都跟随真实矩形。
- 局域网用 IP 访问时复制按钮可用，退到 `execCommand`。
- 遮罩激活期间页面不响应点击，面板内的按钮与文本框可点。

### agent 改页面前先读

`pi-demand` 是 pi skill。用户提出页面行为要求时写进对应分区，改页面前读对应分区与全局要求，冲突先问用户不自行改写。

#### 验收

- 新会话 agent 被要求做一个与 DEMAND.md 冲突的改动时，它读 DEMAND.md，指出冲突，把是否改需求交给用户确认。
- 新会话 agent 被要求做一个用户否决过的做法（例如加 `confirm()`）时，它拒绝并引用对应条目。
- agent 发现代码里有违背 DEMAND.md 的实现时，报告给用户，不自行改 DEMAND.md。
