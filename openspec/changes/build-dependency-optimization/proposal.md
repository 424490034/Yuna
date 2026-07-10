## Why

Electron 打包时（electron-builder）会将 `package.json` 中 `dependencies` 下的所有 npm 包打包进 asar 内。当前项目将全部 400+ 依赖（含 react、antd、styled-components、@tiptap/*、echarts、monaco-editor 等纯前端包）都放在了 `dependencies` 中。

实际上，Vite 构建渲染进程时已将上述前端包**编译打包**到 `dist-electron/renderer/` 的静态 JS 文件中，运行时不再需要这些包的原始 `node_modules` 副本。重复打包导致 exe 体积不必要增大，安装和启动时间变长。

## What Changes

- 将**渲染进程独用**的 npm 包从 `dependencies` 迁移到 `devDependencies`
- 保留**主进程运行时需要**的包在 `dependencies` 中
- **双面复用**的包（renderer 和 main 都引用）暂保留在 `dependencies`
- 不改变任何代码逻辑、不修改 import 路径、不影响开发流程

## Capabilities

构建配置优化，非功能特性变更，不引入新的 capability。

## Impact

- **受影响文件**: `package.json`（仅 `dependencies` / `devDependencies` 分类调整）
- **无运行时影响**: 渲染进程代码已被 Vite 打包，`import` 语句在构建时 resolve；主进程代码通过 `external` 机制在运行时从 `node_modules` 加载，只依赖实际用到的包
- **开发流程无影响**: `pnpm install` 仍会安装所有 deps + devDeps
- **exe 体积**: 预期可减少 30-50% 的 asar 体积
