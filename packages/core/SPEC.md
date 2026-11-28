---
parent: ../../SPEC.md
---

# @demand/core

## 功能意图

`DEMAND.md` 格式的唯一定义。零依赖，Node 与浏览器都能引用，所以 SDK 和 skill 都能指向它而不用复制格式。同时提供分区与文档的双向校验，由页面项目自己的测试框架调用。它不依赖本仓库的任何其它包。

## 关键功能与验收

### 解析 DEMAND.md

#### 验收

- 给定一个一级标题、可选的全局段落、若干二级分区的 Markdown，返回 `DemandDoc`：`title`、`global: string[]`、`regions: Region[]`，每个 `Region` 有 `id` 与 `demands: string[]`。
- 分区 id 匹配 `/^[a-z][a-z0-9-]*$/`，不匹配时抛 `DemandParseError`，`line` 为出错的 1-based 行号。
- 第一个二级标题之前的内容是全局要求，按空行分段，每段一条。
- 分区正文里，列表项（`-` / `*` / `+` / `1.`）开始即新条，缩进续行并入前一条，非列表段落按空行分开各成一条。连续两个列表项是两条，不合并。
- 同一个分区 id 出现两次时抛错。
- Node 的 strip-only 模式下直接运行 `.ts` 源文件，不依赖构建器。测试文件开头的 `SAMPLE` 是格式的范例，skill 指向它。

### 分区与文档双向校验

#### 验收

- 给定页面上标出的分区 id 集合与一份 `DemandDoc`，`check` 返回 `Issue[]`：页面上有而文档没有的报 `region-without-demand`，文档有而页面上没有的报 `demand-without-region`。两边一致时返回空数组。
- `regionIdsFromSource(tsx)` 用正则从 TSX 源码扫出 `region('...')` 与 `useRegion('...')` 的字符串字面量，去重。非字面量参数不计入。
- `demandsOf(doc, id)` 返回某分区的需求列表，分区不存在时返回空数组。
