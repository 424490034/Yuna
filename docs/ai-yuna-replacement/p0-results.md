# P0 技术验证结果

## A3 Vite 虚拟模块接入与字体核对

### 交付内容

- 新增 `scripts/yuna-scope/plugin.ts`：提供 `virtual:yuna-scope.css` 虚拟模块，读取 8 个 yuna 源样式（`index`、`tokens`、`theme-dark`、`theme-light`、`motion`、`mac-codex`、`terminal-window`、`appended`），逐个经 `transformCss` 改写为 `.yuna-scope` 作用域后拼接返回。
- `vite.config.ts` 以 `yunaScopePlugin()` 作为首个插件注册，dev 与 build 均启用。
- `src/renderer/index.tsx` 在 `./index.css` 之后引入 Inter 400/500/600/700 与虚拟模块。
- 新增 `scripts/yuna-scope/__tests__/plugin.test.ts`，覆盖 id 解析、产物内容、缓存、根级重置剥离与入口静态断言。

### 字体核对结论

`@fontsource/inter@^5.3.0` 已在依赖中，主应用入口此前未引入；本次补齐 4 个字重引入后，无需新增依赖或样式文件。

### 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm jest scripts/yuna-scope --runInBand` | 通过（4 个测试套件 / 39 个用例） |
| `pnpm exec eslint --no-ignore scripts/yuna-scope --ext .ts` | 通过（无输出） |
| `pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop scripts/yuna-scope/plugin.ts` | 通过（无输出） |
| `node scripts/typecheck-split.mjs` | 通过（main 与 renderer 两个类型单元均无报错） |

### HMR 行为

插件在 `configureServer` 中显式将 8 个源文件所在目录加入 watcher；命中 `.css` 变化时清空进程内缓存、使虚拟模块图节点失效，并发送 `full-reload` 作为保底刷新。源样式未被模块图直接引用，无法稳定定位到具体模块实例，因此采用整页刷新。

### 遗留风险

- 本任务仅完成静态与单测验证，真实 dev 注入与 HMR 效果留待 A4 在应用内确认。
- 源样式目录内新增其它 `.css` 也会触发整页刷新（当前仅改写 8 个固定文件，新增文件不进入产物）。
