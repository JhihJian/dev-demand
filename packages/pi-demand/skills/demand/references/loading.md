# 把 DEMAND.md 交给前端

`@demand/react` 只接 `source: string`，怎么拿到文件由调用方决定。按构建器选一种。

## Vite

```ts
import source from '../DEMAND.md?raw'
```

开发服务器默认允许访问 workspace root 以内的文件，`DEMAND.md` 放在仓库任意位置都能导入。生产构建会把全文打进 bundle。

## Next.js（App Router）

在服务端组件读文件，作为 prop 传给客户端：

```tsx
// app/page.tsx
import { readFileSync } from 'node:fs'
import { DemandProvider } from '@demand/react'
import { DemandClient } from './demand-client'

export default function Page() {
  return (
    <DemandProvider source={readFileSync('DEMAND.md', 'utf8')} enabled={process.env.NEXT_PUBLIC_DEMAND === '1'}>
      <DemandClient />
    </DemandProvider>
  )
}
```

## Webpack、Rspack

```ts
import source from '../DEMAND.md?!raw'
```

需要配套的 raw loader，Rspack 内置 `!raw` 后缀，Webpack 5 要在 `module.rules` 里给 `.md` 配 `asset/source`。

## 没有构建器

把 `DEMAND.md` 一起部署，启动时 `fetch` 回来再渲染：

```ts
const source = await (await fetch('/DEMAND.md')).text()
```

这种方式内容不随构建固化，改完文件刷新页面就能看到。

## 开关

`enabled` 是必填的布尔值。三种常见取法：

- `import.meta.env.DEV`：只有开发服务器上有遮罩，Vite 特有。
- `new URLSearchParams(location.search).has('demand')`：URL 加 `?demand` 就开，部署后的实例可用。
- `localStorage.getItem('demand') === '1'`：用户自己开，刷新后保持。
