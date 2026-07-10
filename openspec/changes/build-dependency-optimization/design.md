# 构建依赖优化 — 高层设计

## 方案概述

将 `package.json` 中的依赖按运行时归属重新分类：
- `dependencies` → 仅保留主进程（`src/main/`）运行时直接或间接依赖的包
- `devDependencies` → 渲染进程独用包、构建工具、类型定义

## 分类策略

### 分入 devDependencies 的条件（满足任一即可）

1. 包仅在 `src/renderer/`（渲染进程）的代码中使用
2. 包仅在构建/开发阶段使用（lint、test、typecheck、构建插件）
3. 包是类型定义（`@types/*`）
4. 包已被 Vite 完全打包到 `dist-electron/renderer/` 输出中

### 保留在 dependencies 的条件

1. 包在 `src/main/`（主进程）的代码中被 `import` / `require`
2. 包是 Electron 原生模块（`.node` 文件、N-API 模块）
3. 双面包：同时被 renderer 和 main 引用
4. 工具库（lodash、zod、date-fns、dayjs 等），无法确定引用方

### 分类决策树

```
该包在 package.json 中
    │
    ├─ 仅被 src/main/ 引用 → 保留在 dependencies ✅
    │
    ├─ 仅被 src/renderer/ 引用 → 移入 devDependencies 🔄
    │
    ├─ 同时被两边引用 → 保留在 dependencies ❓（双面包）
    │
    ├─ 构建/开发工具 → 移入 devDependencies 🔄
    │   （vite、typescript、eslint、jest、electron-builder 等）
    │
    └─ 类型定义 → 移入 devDependencies 🔄
```

## 识别方法

### 自动分析

使用脚本扫描 `src/main/` 目录的 `import` / `require` 语句，提取所有引用的 npm 包名。由于 `vite-plugin-electron` 将主进程代码的 `rollupOptions.external` 设为全部外部化，所以主进程实际需要的包 = `src/main/` 中 import 的 npm 包 + 它们的 transitive dependencies。

### 双面包识别

- `@ai-sdk/*` / `ai` — 主进程 AI 调度 + 渲染进程 AI Provider 配置
- `axios` — 渲染进程 useRequest + 主进程 API 调用
- `zod`、`date-fns`、`dayjs`、`lodash` — 通用工具，两边都可能用
- 用户指示：双面包暂时保留

## 预防机制（防复发）

### 问题

重新分类完成后，后续开发者在 `pnpm add <package>` 时可能仍将前端包加到 `dependencies`，导致问题复发。

### 方案

新增 `scripts/check-dependency-placement.mjs` 校验脚本，在 `rules:check` 中集成以下检查逻辑：

1. 读取 `package.json` 的 `dependencies` 列表
2. 扫描 `src/main/` 下所有 `.ts` 文件，提取 `import` / `require` 的 npm 包名，建立**主进程依赖白名单**
3. 对 `dependencies` 中不在白名单的包，检查其是否被 `src/renderer/` 引用（即是否为纯前端包）
4. 若是纯前端包 → 报错，提示应移至 `devDependencies`
5. 双面包（同时被 main 和 renderer 引用）→ 豁免不报错

### 集成方式

```
pnpm run rules:check
  ├─ check-rules.mjs          ← 现有：防规则文件复发
  └─ check-dependency-placement.mjs  ← 新增：防依赖分类复发
```

该检查在 `lint-staged`（pre-commit hook）和 CI 中自动执行。

## 验证方法

1. 移动完成后运行 `pnpm install` 确认依赖安装正常
2. 运行 `pnpm run dev` 确认开发服务器正常启动
3. 运行 `pnpm run typecheck` 确认类型检查通过
4. 运行 `pnpm run rules:check` 确认新增的依赖校验生效
5. 打包测试：打包前后对比 `asar` 体积和 exe 体积
