## Why

打包后的应用（app.asar）启动时主进程崩溃，报 `Cannot find module '@sinclair/typebox'`。
`elysia@1.4.29` 的运行时通过 `require('@sinclair/typebox')` 加载 schema 校验，但 `@sinclair/typebox`
只是 elysia 的 **peerDependency**，且本项目 `package.json` 的 `dependencies` 中没有声明它。
electron-builder 只把 `dependencies`（含传递依赖）打入 app.asar，因此打包产物缺失该模块。

## What Changes

- `package.json` `dependencies` 中新增 `@sinclair/typebox`（版本与 lockfile 中 elysia 解析到的 `0.34.49` 一致）
- `scripts/check-dependency-placement.mjs` 的 `RUNTIME_REQUIRED` 白名单加入 `@sinclair/typebox`，避免依赖放置检查误报
- 重新 `pnpm install` 更新 `pnpm-lock.yaml`
- 验证：打包产物 `app.asar` 中包含 `node_modules/@sinclair/typebox`，应用可正常启动

## Capabilities

### New Capabilities

<!-- 本次为打包修复，不引入新能力 -->

### Modified Capabilities

<!-- 无 spec 级行为变更 -->

## Impact

- `package.json`：新增运行时依赖
- `pnpm-lock.yaml`：依赖图更新
- `scripts/check-dependency-placement.mjs`：白名单更新
- 打包产物（`release/build/win-unpacked/resources/app.asar`）：新增 `@sinclair/typebox` 目录
