---
parent: ../../SPEC.md
depends-on:
  - ../core/SPEC.md
references:
  - ../../DEMAND-DESIGN.md
---

# @demand/react

## 功能意图

在真实页面上核对 DEMAND.md。引入后在分区元素上摊一个属性完成标记，按快捷键盖住页面，铺浅幕、画边线，鼠标移到哪块就显示那块的用户需求，点击锁定后可改字复制。SDK 不读环境、URL 或 localStorage，`enabled` 与 `source` 都是必填 prop，开关权交给调用方。

## 关键功能与验收

### 分区标记只是一个属性

`region(id)` 是纯函数，返回 `{ 'data-demand-region': id }`，摊到已有元素上。不调 hook，不注册，不包装 DOM。

#### 验收

- `region('x')` 的返回值 deep equal `{ 'data-demand-region': 'x' }`。
- 标记前后的 DOM 结构相同，调用方已有的 `ref` 不受影响。
- 同一个 id 标在折叠与展开两个分支上时，只有可见的那处参与命中。

### 命中由矩形决定

分区在遮罩激活时按属性从 DOM 现找，不缓存。每个分区的矩形与所有滚动祖先的可见区域求交，指针落在哪些矩形内取面积最小者。

#### 验收

- 鼠标停在项目栏，面板标题是该分区 id，内容是该分区在 DEMAND.md 里的需求。
- 高亮框与分区 `getBoundingClientRect` 的最大偏差不超过 1 像素。
- 详情面板在 DOM 上是任务区的兄弟节点，鼠标停在它上面命中它而不是任务区。
- 分区完全被滚动祖先裁掉时不参与命中，也不画边线。
- `getComputedStyle().overflowX` 为空串时按不裁切处理。jsdom 与部分引擎里它算不出来，空值当成裁切会把一切裁光。

### 浅幕、边线与颜色

激活时铺一层灰幕，每个可见分区画一圈边线并在左上角标 id。每个分区一个颜色，边线、高亮框、面板标题三处同色。

#### 验收

- 进入遮罩即有全屏幕，不跟鼠标。幕 `pointer-events: none`。
- 每个可见分区一圈边线，`pointer-events: none`，落点仍由命中测试决定。
- 颜色按 id 的 FNV-1a 哈希从 24 格调色板取，饱和度 38%。同一个 id 每次颜色一样，`task-list` 与 `task-detail` 不撞色。
- 悬停的分区由高亮框画，边线跳过它，不叠加。
- 边线矩形在滚动、resize、页面改 DOM 时重算，指针移动不触发。页面改 DOM 靠 `MutationObserver` 监听 body，回调排除遮罩自身子树。
- 遮罩激活期间页面弹出新分区（如详情面板），边线自动加上。

### 点击锁定与改字复制

悬停预览，点击锁定。锁定后每条变成文本框，复制的是改后的内容。

#### 验收

- 未锁定时点击分区，面板显示「已锁定」，鼠标移到别处面板不变。
- 已锁定时点击同一分区或空白处，解锁回到悬停。点击别的分区，切换锁定目标。
- 锁定后每条需求是 `textarea`，改字后点复制，剪贴板里是 `按 <标题>「<id>」分区的要求：<改后的文字>`。
- 「复制整个分区」复制该分区所有条目，换行分隔。
- 面板内的点击不冒泡到 window，不触发命中切换。
- `Esc` 两级：锁定了先解锁，没锁定才退出。
- 切换分区时编辑内容清掉。

### 冻结页面但面板可点

激活时 body 加 `demand-freeze`，所有后代 `pointer-events: none !important`。面板及其后代一起 `pointer-events: auto !important`。

#### 验收

- 激活时页面元素的 `pointer-events` 计算值为 `none`。
- 面板内的按钮与 `textarea` 的 `pointer-events` 计算值为 `auto`，`elementFromPoint` 落在按钮上时命中按钮自身。
- 退出时 `demand-freeze` 移除，页面恢复可点。

### 局域网下复制可用

`navigator.clipboard` 只在安全上下文存在。用 IP 访问时退到 `document.execCommand('copy')`。

#### 验收

- `navigator.clipboard` 为 `undefined` 时 `copyText` 返回 `true`，`execCommand` 收到正确文本，临时 `textarea` 用完移除。
- 两条路都不通时返回 `false`，不抛，不弹提示。

### 开关与文件来源交给调用方

#### 验收

- `enabled={false}` 时不挂面板，不注入样式，DOM 里没有 `.demand-overlay-*`。
- `source` 解析失败时面板显示错误信息与行号，不显示空白。
- StrictMode 下样式只注入一次。
