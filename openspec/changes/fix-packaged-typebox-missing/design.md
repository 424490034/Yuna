## 修复方案

### 根因

- `elysia@1.4.29` 将 `@sinclair/typebox` 声明为 **peerDependency**（`>= 0.34.0 < 1`），运行时 `dist/index.js` 顶层 `require('@sinclair/typebox')`。
- 本项目 `dependencies` 未声明 `@sinclair/typebox`。开发态下依赖通过 `shamefully-hoist=true` 从 pnpm store 提升（`node_modules/@sinclair/typebox` 存在），开发正常。
- electron-builder 仅打包 `dependencies` 声明的包（含其传递依赖）到 `app.asar`，peerDependency 不在其中 → 打包产物缺失，运行时 `Cannot find module`。

### 修复动作

1. **`package.json` `dependencies` 新增**：

   ```json
   "@sinclair/typebox": "0.34.49"
   ```

   - 版本精确到 lockfile 已解析的 `0.34.49`，满足 elysia peer range（`>= 0.34.0 < 1`），不引入多余变体。
   - 置于 `dependencies`（而非 devDependencies），确保 electron-builder 打入 asar。

2. **`scripts/check-dependency-placement.mjs` 白名单**：

   在 `RUNTIME_REQUIRED` Set 中加入 `'@sinclair/typebox'`，注明原因：主进程 chunk 通过 `require('elysia')` 间接加载，`src/main/` 中无直接引用。

3. **`pnpm install`** 更新 `pnpm-lock.yaml`（`@sinclair/typebox` 从 peer 隐式提升改为直接依赖）。

4. **验证**：
   - 解包 `release/build/win-unpacked/resources/app.asar`，确认存在 `node_modules/@sinclair/typebox`。
   - 启动打包应用，确认不再报 `Cannot find module '@sinclair/typebox'`。

### 不改动

- 不升级/降级 elysia 版本。
- 不修改 `src/main/utils/aiRuntime/gateway/` 任何代码（根因在依赖声明，不在源码）。
