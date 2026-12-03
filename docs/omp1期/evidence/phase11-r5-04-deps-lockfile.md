# R5-04：依赖、lockfile、安装脚本、许可证差异分析（v19.2.1 → v19.4.0）

> 范围：上游只读仓库 `D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`），目标 `v19.4.0`（`b28a3d93`）。
> 下游只读映射：`build/ide-tool-poc`、`build/ide`、`scripts/bundle-ide-tool.mjs`、`scripts/natives-matrix.mjs`。
> 约束：本文件仅为证据文档，未修改任何业务代码，未执行任何 `bun install`。

## 1. 结论摘要

- 依赖面变化属于**大版本推进**：`@babel/* 7→8`、`@opentelemetry/* 2.9/0.220→3.1/0.301`、`react/react-dom 19.2.7→19.3.1`、`zod 3→4`、`js-yaml 4→5`、`katex 0.18→0.19`、`@napi-rs/cli 3.7→3.11`。
- 逻辑包层面**仅新增 2 个**（`@types/jsesc`、`@rolldown/binding-wasm32-wasi`），**移除 8 个**（arktype 全家 + `@opentelemetry/api-logs` / `sdk-trace-base` / `sdk-trace-node` / `emnapi`）。
- 仓库自身**没有任何** `postinstall`/`preinstall`/`install` 脚本，也未声明 `trustedDependencies`；`optionalDependencies` 只在 `pi-natives` 的历史约定中出现（本次未改）。
- 许可证面无新增 copyleft：上游根 `LICENSE` 未变更（MIT），14 个 workspace 包全部 `MIT`；`axe-core`（MPL-2.0 既存，版本 4.13.0→4.14.1）不改变类别。
- 供应链风险点集中在：`patchedDependencies` 只剩 `puppeteer-core@25.18.1` 自维护补丁；`onnxruntime-node@1.21.0` / `fastembed@3.0.0` 版本未变但仍为原生产物；lockfile 只保留 puppeteer 补丁。
- 下游 `build/ide-tool-poc/package.json:6`、`build/ide/package.json:6` 均精确 pin `@oh-my-pi/pi-coding-agent: 19.2.1`；`scripts/natives-matrix.mjs:26,28` 硬编码 arm64 回退 `19.2.0` / `19.2.1`，升级必须同步改这些常量。

## 2. 证据与命令

### 2.1 依赖文件总览

```text
$ cd D:\code\oh-my-pi
$ git diff --stat v19.2.1 v19.4.0 -- package.json packages/*/package.json bun.lock
 bun.lock                                        | 760 +++++++++++++-----------
 package.json                                    | 100 ++--
 packages/agent/package.json                     |   4 +-
 packages/ai/package.json                        |   2 +-
 packages/browser-relay/package.json             |   2 +-
 packages/catalog/package.json                   |   4 +-
 packages/coding-agent/package.json              |  20 +-
 packages/metaharness/package.json               |   6 +-
 packages/mnemopi/package.json                   |   2 +-
 packages/natives/package.json                   |  12 +-
 packages/omptype/package.json                   |   6 +-
 packages/snapcompact/package.json               |   2 +-
 packages/stats/package.json                     | 182 +++---
 packages/tui/package.json                       |   2 +-
 packages/typescript-edit-benchmark/package.json |   2 -
 packages/utils/package.json                     |   7 +-
 packages/wire/package.json                      |   2 +-
 17 files changed, 600 insertions(+), 515 deletions(-)
```

### 2.2 lockfile 规模与解析

```text
$ git show v19.2.1:bun.lock | wc -l   → 842 行
$ git show v19.4.0:bun.lock | wc -l   → 884 行
$ # 从 "packages": { 段提取 name@version（过滤 workspace / 嵌套键）
$ node parse.cjs lock-1921.json lock-1940.json
unique pkg pins 1921 = 439   1940 = 437
logical ADDED names = 2
logical REMOVED names = 8
distinct logical changed base names (含增删) = 116
```

> 说明：`bun.lock` 为 JSONC 文本锁（`"lockfileVersion": 1`、`"configVersion": 1`），
> 平台子包（`*-win32-x64-msvc`、`*-linux-x64-gnu` 等）仅版本号变化，已按平台后缀归并统计，
> 因此“逻辑包变化 116、真正新增 2、真正移除 8”才是有效口径。

### 2.3 根 `package.json` catalog 节选（v19.4.0，行号）

`package.json:13-62`（root 的 `workspaces.catalog`）：

```jsonc
"@babel/generator": "^8.1.3",
"@babel/parser": "^8.1.3",
"@babel/traverse": "^8.1.3",
"@babel/types": "^8.1.3",
"@napi-rs/cli": "3.11.1",
...
"@opentelemetry/api": "^1.10.0",
"@opentelemetry/context-async-hooks": "3.1.1",
"@opentelemetry/exporter-logs-otlp-proto": "^0.301.2",
"@opentelemetry/sdk-logs": "3.1.1",
"@opentelemetry/sdk-trace": "3.1.1",
...
"fastembed": "3.0.0",
"katex": "^0.19.1",
"onnxruntime-node": "1.21.0",
"puppeteer-core": "25.18.1",
"react": "19.3.1",
"react-dom": "19.3.1",
...
"yaml": "^2.9.1"        // 新增于 catalog（package.json:62）
```

关键移除：catalog 中删除 `@opentelemetry/api-logs`、`@opentelemetry/sdk-trace-base`、`@opentelemetry/sdk-trace-node`、`@types/babel__generator`、`@types/babel__traverse`，并删除 `overrides: { "@ark/schema": "0.56.2" }`。

`package.json:191-193`（补丁仅剩 puppeteer）：

```jsonc
"packageManager": "bun@>=1.4.4",
"patchedDependencies": {
  "puppeteer-core@25.18.1": "patches/puppeteer-core@25.18.1.patch"
}
```

## 3. 依赖增删与升级

### 3.1 新增（逻辑包 2 个）

| 包 | 版本 | 引入来源 | 用途 | 风险 |
| --- | --- | --- | --- | --- |
| `@types/jsesc` | 2.5.1 | `@babel/* 8` 类型链 | 纯类型声明 | 无运行时 |
| `@rolldown/binding-wasm32-wasi` | 1.2.19 | `rolldown`/`vite` 8.3.8 的 wasm 兜底 | vite 打包器 wasm 运行时 | 仅 wasm 兜底，不执行原生脚本 |

### 3.2 移除（逻辑包 8 个）

| 包 | 旧版本 | 原因 |
| --- | --- | --- |
| `arktype` / `arkregex` / `@ark/schema` / `@ark/util` | 2.2.3 / 0.0.8 / 0.56.2 | omptype 不再以 arktype 为 devDependency，`overrides`+补丁一并删除 |
| `@opentelemetry/api-logs` | 0.220.0 | coding-agent 不再直接依赖，otel 3.x 生态收口 |
| `@opentelemetry/sdk-trace-base` | 2.9.0 | 被 `sdk-trace@3.1.1` 取代 |
| `@opentelemetry/sdk-trace-node` | 2.9.0 | 被 `sdk-trace@3.1.1` 取代 |
| `emnapi` | 1.11.3 | 旧 wasm 依赖链收缩 |

### 3.3 重点版本跃迁（逻辑包，非平台子包）

| 包 | v19.2.1 | v19.4.0 | 类型 | 风险标注 |
| --- | --- | --- | --- | --- |
| `@babel/{generator,parser,traverse,types}` | 7.29.x | 8.1.3 | **主版本** | 解析/代码生成 API 变更；`@babel/core` 仍留 7.x，存在 7/8 并存 |
| `@opentelemetry/*` | 2.9.0 / 0.220.0 | 3.1.1 / 0.301.2 | **主版本** | 遥测 API 变更，需核对 imports |
| `react` / `react-dom` | 19.2.7 | 19.3.1 | minor | 与下游 `^19.2.8` 兼容区间重叠 |
| `@types/react` | 19.3.0 | 19.3.1 | patch | 无 |
| `zod` | 3.25.76 | 4.6.7 | **主版本** | 间接依赖（inquirer 链）；Schema API 变动 |
| `js-yaml` | 4.3.2 | 5.5.0 | **主版本** | 间接依赖；YAML API 变动 |
| `katex` | 0.18.7 | 0.19.1 | minor(0.x) | 渲染输出，需视觉回归 |
| `@napi-rs/cli` | 3.7.2 | 3.11.1 | minor | 仅 natives 构建工具 |
| `puppeteer-core` | 25.3.0 | 25.18.1 | minor | **自定义补丁**随版本更新（187 行改动） |
| `axe-core` | 4.13.0 | 4.14.1 | patch | MPL-2.0 既存 |
| `vite` / `rolldown` | 8.3.0 / 1.2.9 | 8.3.8 / 1.2.19 | patch | 打包链 |
| `oxlint` / `oxfmt` | 1.85.0 / 0.65.0 | 1.95.0 / 0.80.0 | minor | 仅开发期工具 |
| `gpt-tokenizer` | 4.0.0 | 4.1.2 | minor | natives devDependency |
| `lucide-react` | 1.47.0 | 1.79.0 | minor | stats UI 图标 |

### 3.4 workspace 包清单级变化

- `packages/coding-agent/package.json:562-573`：移除 `@opentelemetry/api-logs`、`sdk-trace-base`、`sdk-trace-node`；新增 `yaml`（catalog）；`axe-core 4.13.0→4.14.1`；新增导出 `./autolearn/settings`（`packages/coding-agent/package.json:67-70`），删除 `./web/scrapers` 精确导出（保留 `./web/scrapers/*` 通配）。
- `packages/natives/package.json:48-53`：`cli-truncate 6.1.1→6.2.0`、`gpt-tokenizer 4.0.0→4.1.2`、`slice-ansi 9.0.0→10.0.1`、`string-width 8.2.2→9.0.0`（主版本）、`wrap-ansi 10.0.0→10.0.2`。
- `packages/omptype/package.json`：删除 devDeps `arkregex@0.0.8`、`arktype@2.2.3`。
- `packages/typescript-edit-benchmark/package.json`：删除 `@types/babel__generator`、`@types/babel__traverse`。
- `packages/metaharness/package.json`：`react/react-dom ^19.1.0→^19.3.1`、`@types/react ^19.1.0→^19.3.1`。
- `packages/stats/package.json`：仅重排 + 新增导出 `./client/ThemeToggle`（`packages/stats/package.json:56-59`），依赖未变。

## 4. 安装脚本/信任依赖

### 4.1 仓库自身脚本：无任何安装期脚本

```text
$ git grep -n -E '"(postinstall|preinstall|install)"\s*:' v19.4.0 -- 'package.json' 'packages/*/package.json'
（无输出）
$ git grep -n -E '"(postinstall|preinstall|install)"\s*:' v19.2.1 -- 'package.json' 'packages/*/package.json'
（无输出）
```

### 4.2 `trustedDependencies` / `optionalDependencies`

```text
$ Select-String -Path pkg-1921.json,pkg-1940.json -Pattern 'trustedDependencies|optionalDependencies'
（无命中；根 package.json 两版均未声明）
```

- `optionalDependencies` 只出现在 `packages/natives/package.json` 之外的产物约定中（本轮 `pi-natives` 的 package.json 未改该字段）。
- `packages/mnemopi/package.json` 的 `fastembed` / `onnxruntime-node` 为 devDependencies + optionalPeers，版本 `3.0.0` / `1.21.0` **未变**。

### 4.3 lockfile 无 install-script 标记

```text
$ (Select-String -Path lock-1940.json -Pattern 'hasInstallScript' -AllMatches).Count  → 0
```

`bun.lock`（v1）不记录 `hasInstallScript` 或依赖的脚本元数据，故“依赖包是否带 postinstall”无法从 lock 直接证明，需安装后核验（见 §7 待决）。

### 4.4 安装行为配置（`bunfig.toml` 未随版本变化）

`bunfig.toml`：

```toml
[install]
minimumReleaseAge = 259200          # 3 天冷却
minimumReleaseAgeExcludes = ["@types/bun", "bun-types", "kitty-vt-wasm", "@stencil-hq/vibemon"]
linker = "hoisted"
exact = true
saveTextLockfile = true
```

- `exact = true` 与 `saveTextLockfile = true` 是锁文件格式稳定的根因；`minimumReleaseAge` 提供了 3 天发布冷却，属于供应链正向控制。
- 该文件 `v19.2.1` 与 `v19.4.0` **无 diff**（`git diff` 空）。

### 4.5 会触发安装脚本的下游调用点

`scripts/bundle-ide-tool.mjs:77-86` 直接执行 `bun install`，且 `:89-100` 会 `bun add @oh-my-pi/pi-natives-win32-arm64@19.2.0`。因此打包流水线里**会**执行 `pi-coding-agent` 依赖树的安装脚本（若依赖包声明了 postinstall）。当前仓库自身无脚本，风险来自依赖树，需按 §4.3 复验。

## 5. 许可证与供应链风险

### 5.1 许可证

```text
$ git diff --stat v19.2.1 v19.4.0 -- LICENSE 'COPYING*' 'NOTICE*' 'THIRD*'
（无输出）
$ git show v19.4.0:LICENSE | head -5
MIT License
Copyright (c) 2025 Mario Zechner
Copyright (c) 2025-2026 Can Bölük
Copyright (c) 2026 Stencil Labs, Inc.
$ git grep -n '"license"' v19.4.0 -- 'packages/*/package.json'
→ 14 个包全部 "license": "MIT"
```

- 根 `LICENSE` 与 14 个 workspace 包均为 MIT，未新增 GPL/AGPL/SSPL。
- `axe-core`（MPL-2.0）为**既存**依赖（v19.2.1 已有 `4.13.0`），本次仅 patch 升级，不改变 copyleft 类别；MPL-2.0 属文件级弱 copyleft，需在合规清单中登记，但非本轮新增。
- lock 文件无 license 字段，传递依赖许可证需借助 SBOM/registry 元数据核验（未在本次只读范围内）。

### 5.2 供应链风险点

| 项 | 证据 | 风险 |
| --- | --- | --- |
| puppeteer 自维护补丁 | `package.json:192-194` + `patches/puppeteer-core@25.18.1.patch`（187 行改动，注入 `MAIN_WORLD_DIRECTIVE`） | 补丁随上游升级需重新 rebase；补丁本身改写 `ElementHandle` 求值逻辑，属行为侵入 |
| 移除 ark 补丁 | `patches/@ark%2Fschema@0.56.2.patch` 删除（26 行） | 风险下降 |
| 原生二进制 | `onnxruntime-node@1.21.0`、`fastembed@3.0.0`（lock:1084/968） | 平台预编译二进制，下载/体积风险，但版本未变 |
| napi 工具链 | `@napi-rs/cli 3.11.1` + `@napi-rs/{lzma,tar,wasm-tools}` 全平台子包 | 大量平台包（147 个 os/cpu 约束条目），体积与镜像源依赖 |
| 网络 | 下游 `build/ide*/bun.lock` 指向 `registry.npmmirror.com` | 镜像可用性/一致性风险，与本次上游依赖版本无直接冲突 |

## 6. 下游 pin/打包建议

### 6.1 下游版本锚点（现状）

```text
$ Select-String -Path build\ide-tool-poc\package.json,build\ide\package.json,scripts\bundle-ide-tool.mjs,scripts\natives-matrix.mjs -Pattern '19\.2\.1|19\.2\.0'
build/ide-tool-poc/package.json:6     "@oh-my-pi/pi-coding-agent": "19.2.1"
build/ide/package.json:6              "@oh-my-pi/pi-coding-agent": "19.2.1"
scripts/bundle-ide-tool.mjs:65        const NATIVES_ARM64_FALLBACK_VERSION = '19.2.0';
scripts/natives-matrix.mjs:26         export const ARM64_FALLBACK_VERSION = '19.2.0';
scripts/natives-matrix.mjs:28         const ARM64_FALLBACK_JS_VERSION = '19.2.1';
```

```text
$ build/ide-tool-poc/bun.lock
:8    "@oh-my-pi/pi-coding-agent": "19.2.1",
:31   "@oh-my-pi/pi-coding-agent": ["@oh-my-pi/pi-coding-agent@19.2.1", "https://registry.npmmirror.com/..."]
:35   "@oh-my-pi/pi-natives": ["@oh-my-pi/pi-natives@19.2.1", "https://registry.npmmirror.com/..."]
:45   "@oh-my-pi/pi-natives-win32-x64": ["@oh-my-pi/pi-natives-win32-x64@19.2.1", "https://registry.npmmirror.com/..."]
```

### 6.2 建议

1. **必须精确 pin**：`build/ide-tool-poc/package.json`、`build/ide/package.json` 保持精确版本（无 `^`），升级到 `19.4.0`；`scripts/bundle-ide-tool.mjs:175-204` 会按 poc manifest 自动对齐 staging，因此只需改 poc 清单即可联动。
2. **同步回退常量**：`scripts/natives-matrix.mjs:26,28` 与 `scripts/bundle-ide-tool.mjs:65` 的 arm64 回退 `19.2.0`/`19.2.1` 必须改为目标版本（`19.4.0`）；否则 `validatePlatform` 会因 leaf/JS 版本不一致 fail-loud（`scripts/natives-matrix.mjs:244-260`）。
3. **自建 lockfile 延续**：`build/ide-tool-poc/bun.lock`、`build/ide/bun.lock` 已存在且指向 npmmirror，升级后应重新生成并提交，保留独立锁定（不要复用上游 `bun.lock`）。
4. **`--ignore-scripts` 待评估**：`pi-natives` 依赖的是预编译 optionalDependencies 平台包，理论上不依赖 install script；但因上游依赖树未被证明无 postinstall，建议先在独立 worktree 以 `bun install --ignore-scripts` 试跑 `bundle-ide-tool.mjs` 的 worker 自检（`:314-383`），通过后再写入流水线。**不得直接默认开启**。
5. **补丁同步**：`patchedDependencies` 的 puppeteer 补丁只作用于上游 workspace，下游 `bun install` 拉取 `pi-coding-agent@19.4.0` 发布产物时不会重放补丁；需确认发布产物已包含补丁效果（属 R 系列其他任务核验点）。

## 7. 风险与待决

| # | 风险/待决 | 说明 | 处置建议 |
| --- | --- | --- | --- |
| D1 | `@babel` 7/8 并存 | `@babel/core` 仍 7.29.7，而独立 `@babel/*` 升 8.x，lock 中出现双份 | 确认无符号冲突；关注 dist 体积 |
| D2 | otel 3.x 迁移 | `sdk-trace-base/node`、`api-logs` 被替换/移除，imports 已由上游改 | 依赖上游编译通过，下游不直接引用 |
| D3 | `zod 3→4`、`js-yaml 4→5` | 传递依赖主版本跃迁，运行时行为差异未知 | 回归 inquirer 交互与 YAML 解析路径 |
| D4 | 依赖树 install script 未证明 | lock 无 `hasInstallScript`，未安装无法核验 | 在隔离 worktree 安装后扫描 node_modules 的 scripts |
| D5 | arm64 natives 回退版本 | 下游硬编码 `19.2.0`，目标版本可能无 win32-arm64 leaf | 升级时先验证 19.4.0 是否发布 arm64 leaf |
| D6 | puppeteer 补丁重放 | 补丁只在上游 workspace 生效 | 核验发布产物或下游 patch 重放 |

## 8. 结论

v19.2.1→v19.4.0 的依赖变化是“**一次主版本推进 + 一次依赖收敛**”：新增逻辑包仅 2 个、移除 8 个，但 `@babel`、`@opentelemetry`、`zod`、`js-yaml` 等出现主版本跃迁，需按主版本对待。仓库与 workspace 包**没有任何安装期脚本、无 trustedDependencies、许可证无新增 copyleft**，供应链面主要由 puppeteer 自维护补丁与原生二进制依赖构成。下游升级的关键不是“装什么”，而是**同步精确 pin 与 arm64 回退常量、重新生成自建 lockfile、并复验依赖树是否带 install script**。
