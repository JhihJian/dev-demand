# dev-demand

把用户亲自声明的页面需求记在 `DEMAND.md` 里，在真实页面上对着分区核对，并让 agent 改页面之前先读它。

- `packages/core`：`DEMAND.md` 的解析与校验，零依赖，浏览器与 Node 都能用。
- `packages/react`：页面遮罩层。引入后在分区元素上摊一个属性，按 `Ctrl/Cmd+Shift+D` 盖住页面，鼠标移到哪块就显示这块的需求。
- `packages/pi-demand`：pi skill，教 agent 何时写、改前先读、冲突先问。

格式以 [`packages/core/src/index.ts`](packages/core/src/index.ts) 为准，范例见 [`packages/core/test/parse.test.ts`](packages/core/test/parse.test.ts)。
