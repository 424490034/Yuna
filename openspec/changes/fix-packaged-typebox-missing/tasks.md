# Tasks

> 状态图例：待办项使用未勾选方框标记，完成项使用勾选标记

## 修复任务

### T1: package.json 新增依赖

- [x] 在 `dependencies` 中添加 `"@sinclair/typebox": "0.34.49"`（字母序位于 `@paddleocr/api-sdk` 与 `@tiptap/extension-history` 之间）

**证据**：`git diff package.json` 显示新增条目

### T2: check-dependency-placement 白名单

- [x] `scripts/check-dependency-placement.mjs` 的 `RUNTIME_REQUIRED` 加入 `'@sinclair/typebox'`

**证据**：`git diff scripts/check-dependency-placement.mjs`

### T3: 更新 lockfile

- [x] 运行 `pnpm install`，确认 `pnpm-lock.yaml` 中 `@sinclair/typebox@0.34.49` 变为直接依赖（lockfile 顶层 `importers` 的 `dependencies` 出现该条目）

**证据**：`pnpm-lock.yaml` importers 段出现 `@sinclair/typebox: specifier 0.34.49 / version 0.34.49`

### T4: 依赖放置检查通过

- [x] 运行 `pnpm run rules:check`（含 `check-dependency-placement`），退出码 0

**证据**：命令输出 `✓ 所有依赖放置位置正确`（EXIT=0）

### T5: 打包验证

- [x] 重新打包（`electron-builder --dir --win --x64`，使用 `ELECTRON_MIRROR` 命中缓存）后，解包 `app.asar` 确认存在 `node_modules/@sinclair/typebox`
- [x] 用打包 app 的 electron 运行时直接 `require()` app.asar 内的 `elysia`/`@sinclair/typebox`/`@elysia/*`，全部 PASS
- [x] 启动打包应用，不再报 `Cannot find module '@sinclair/typebox'`，HTTP API 正常响应

**证据**：
- asar 清单：`PRESENT: @sinclair (1020 files)`、`PRESENT: elysia (98 files)`
- electron 运行时测试：`PASS elysia: object`、`PASS typebox.Type: object`、`PASS @elysia/bearer|cors|node: object`
- 应用启动日志无 typebox/Cannot find 错误，`POST /api/performance/* 200`
