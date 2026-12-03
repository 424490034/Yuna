# R3-07：W0 目标 19.4.0 实证核验

> 只读调查。已执行 `npm view` / `npm pack`（临时目录 `C:\Users\1\AppData\Local\Temp\opencode\r3-07-1940`）/ 上游 `git show|log|tag`；未安装到仓库、未改源码、未动 `pnpm-lock.yaml`。除本文件外未写仓库文件。
>
> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c29`（`v19.4.1-636-g2c974c4c29`）。
> 下游：`D:\code\me\yuan-platform`，worker 锁 `build/ide-tool-poc/package.json` = `@oh-my-pi/pi-coding-agent@19.2.1`。
> 结论先行：**19.4.0 可作为 W0 升级落点，且能完整满足 P0-01 的工具面（bash 去 `cwd` + 含 `notify` + catalog 重生成）；但 P0-02（natives 单 addon）与 P0-11（job id `bg_N`→slug）在 19.4.0 均不可满足，必须延后。19.4.1 引擎当前仍 E404，无法作为落点。**

---

## 1. 背景与目标

- 上游 19.4.1 源码已存在，但 `@oh-my-pi/pi-coding-agent@19.4.1` 未发布（npm E404），W0 不能锁 19.4.1。
- 本轮以真实 npm 元数据 + `npm pack` 解包 + 上游 git 为准，核验 19.4.0 是否可作 W0 目标，逐项判定 P0-01 / P0-02 / P0-11 是否落地。
- 关键版本节点（实测）：
  - `v19.4.0` = `b28a3d938dfc2dc51a94c4e068e7f5041f77379a`（`chore: bump version to 19.4.0`）
  - `v19.4.1` = `4d358eb90b1805528527240c7819dfe32edd3263`（`chore: bump version to 19.4.1`）

---

## 2. 19.4.0 包信息（`npm view`）

```text
@oh-my-pi/pi-coding-agent@19.4.0
version       : 19.4.0
dist.tarball  : https://registry.npmmirror.com/@oh-my-pi/pi-coding-agent/-/pi-coding-agent-19.4.0.tgz
engines.bun   : >=1.4.4
dist-tags     : { "latest": "19.4.0" }
```

依赖（全部对齐 19.4.0）：

| 依赖 | 版本 |
|---|---|
| `@oh-my-pi/pi-natives` | `19.4.0` |
| `@oh-my-pi/pi-ai` / `pi-tui` / `pi-wire` / `pi-utils` / `pi-agent-core` | `19.4.0` |
| `@oh-my-pi/omptype` / `omp-stats` / `pi-catalog` / `pi-mnemopi` / `snapcompact` | `19.4.0` |
| `puppeteer-core` / `axe-core` / `@babel/parser` / `yaml` | 外链常规依赖 |

> 结论：19.4.0 引擎包存在、依赖自洽、`pi-natives` 精确指向 `19.4.0`，`bun install` 可解析。19.4.1 引擎 `npm view ...@19.4.1` 返回 **E404**，`dist-tags.latest` 仍为 `19.4.0`。

---

## 3. 平台 leaf 矩阵（`npm view @oh-my-pi/pi-natives-<tag>@19.4.0`）

| 平台 leaf | 19.4.0 | 19.4.1（对比） | 备注 |
|---|---|---|---|
| `win32-x64` | ✅ 19.4.0 | ✅ 19.4.1 | 本机目标；`main=./pi_natives.win32-x64-baseline.node` |
| `win32-arm64` | ✅ 19.4.0 | ✅ 19.4.1 | |
| `darwin-x64` | ✅ 19.4.0 | ❌ MISSING | 19.4.1 未发布 |
| `darwin-arm64` | ✅ 19.4.0 | ❌ MISSING | 19.4.1 未发布 |
| `linux-x64` | ✅ 19.4.0 | ✅ 19.4.1 | |
| `linux-arm64` | ✅ 19.4.0 | ✅ 19.4.1 | |

`npm view @oh-my-pi/pi-natives@19.4.0 optionalDependencies` 声明的六个 leaf 全部精确指向 `19.4.0`，**19.4.0 六平台齐全**。

> 对比事实：`pi-natives@19.4.1` 的 `optionalDependencies` 也声明 darwin=`19.4.1`，但 darwin 两个 leaf 未发布 —— 即使引擎 19.4.1 将来发布，macOS 安装仍会缺平台包，六平台 CI 会 fail。这进一步说明 19.4.0 是当前唯一全平台自洽的落点。

---

## 4. tarball 核对（`npm pack @oh-my-pi/pi-coding-agent@19.4.0`）

- 临时目录：`C:\Users\1\AppData\Local\Temp\opencode\r3-07-1940`
- 产物：`oh-my-pi-pi-coding-agent-19.4.0.tgz`（20,323,065 字节）
- 解包结构：`package/{src,dist,scripts,examples,package.json,CHANGELOG.md,...}`
- `package.json`：`main=./src/index.ts`、`type=module`、`files` 含 `src` 与 `dist/cli.js`；`Settings` 由 `./config/settings` 导出，`BUILTIN_TOOLS`/`HIDDEN_TOOLS` 经 `./tools/registry` 导出（dump-tools 的 import 面仍成立）。

### 4.1 bash 工具 schema（`src/tools/bash.ts` 实测）

四种 schema 变体（第 544–575 行）：

| 变体 | 字段 |
|---|---|
| `bashSchemaBase` | `command` / `timeout?` / `pty?` |
| `bashSchemaWithAsync` | `command` / `timeout?` / `pty?` / `async?` / **`notify?`** |
| `bashSchemaWithService` | `command` / `timeout?` / `pty?` / **`notify?`** / `name?` / `ready?` |
| `bashSchemaWithAsyncAndService` | `command` / `timeout?` / `pty?` / `async?` / **`notify?`** / `name?` / `ready?` |

- **无 `cwd`**：所有变体均无 `cwd` 工具参数。`cwd` 仅作为运行时内部变量（`session.cwd`、`run.hostCwd` 等），不进入 wire schema。
- **含 `notify`**：async / service 变体均含 `notify?`（expr `"string"`）。默认 `async.enabled=true`、`launch.enabled=true`（`src/tools/settings.ts`），故 `dump-tools` 用的 `Settings.isolated()` + `hasUI:false` 会命中 `bashSchemaWithAsyncAndService`（第 1112 行），**重生成的 catalog 会带 `notify`**。
- **timeout 描述**：`BASH_TIMEOUT_DESCRIPTION = "timeout in seconds; 0 disables the command deadline; nonzero values are clamped to ${TOOL_TIMEOUTS.bash.min}-${TOOL_TIMEOUTS.bash.max}"`，实际渲染为 `clamped to 1-3600`。
  - ⚠️ 注意：schema/description 中**没有字面量 `maxTimeout`**；`maxTimeout` 只出现在第 1095 行注释与 `cfgToolsMaxTimeout` 代码里。runbook 中 `$b.description -match 'maxTimeout'` 的机械断言在 19.4.0 **会为 False**（语义上的上限钳制仍在，`tools.maxTimeout` 是设置项而非 wire 文本）。

### 4.2 async job id（`src/async/job-manager.ts` 实测）

`#resolveJobId`（第 1226–1235 行）：

```ts
const id = `bg_${this.#nextAutoId}`;   // bg_1, bg_2 ...
this.#nextAutoId += 1;
```

- **19.4.0 自动 job id 仍是数字 `bg_N`，不是 slug**。
- 上游 `v19.4.1` 的同文件 `#resolveJobId` 同样是 `bg_${#nextAutoId}` —— **19.4.1 也仍是 `bg_N`**。
- 改 slug 的提交 `1122fba3af feat(coding-agent): replaced bg_N job ids with two-token slugs`（2026-12-01）：
  - `git tag --contains 1122fba3af` → **空**（无任何 tag 包含）；
  - 位于 `v19.4.1` 之后 **38 个提交**，仅为 HEAD 祖先。
  - 即：`bg_N`→slug **既不在 19.4.0，也不在 19.4.1**，属尚未发版的后续版本。

### 4.3 `retainedPrompts` / `analyzeBashApproval`

| 标记 | 19.4.0 是否存在 | 溯源 |
|---|---|---|
| `retainedPrompts` | **不存在**（全 tarball grep 为空） | 相关提交 `a5faa71cf7`、`79de667589` 无 `v19.3/v19.4` tag → 在 19.4.1 之后，未发版 |
| `analyzeBashApproval` | **存在** | `bash.ts` 导入；定义于 `src/tools/bash-approval-policy.ts`；由 `5497f12fbc` 引入，`git tag --contains` = `v19.3.0,v19.4.0,v19.4.1` |

---

## 5. 工具名录差异（19.2.1 → 19.4.0）

- 下游 catalog（19.2.1，git 跟踪）14 项：`read,write,edit,grep,glob,bash,ast_grep,ast_edit,think,checkpoint,rewind,debug,lsp,eval`。
- 下游 `IDE_TOOL_NAMES`（12 项）：`read,write,edit,grep,glob,ast_grep,ast_edit,bash,eval,lsp,think,debug`；能力工具 `browser,computer` 按设置条件注册。
- 上游 `v19.4.0` 的 `BUILTIN_TOOLS`（`packages/coding-agent/src/tools/registry.ts:594`）：
  `read, security_scan, bash, edit, ast_grep, ast_edit, ask, debug, eval, github, gitlab, glob, grep, find, lsp, checkpoint, rewind, context_notes, new_context, task, wait, todo, web_search, write, memory_edit, retain, recall, reflect, learn, manage_skill`；`HIDDEN_TOOLS` = `think, yield, goal`。

比对结论：

1. `IDE_TOOL_NAMES` 的 12 个文件工具在 19.4.0 注册表中**全部存在**，无改名/合并；catalog 额外含 `checkpoint,rewind`，属既有行为，不构成缺项。
2. 19.4.0 新增的 `security_scan/ask/gitlab/find/context_notes/new_context/task/wait/todo/web_search/memory_*` 均为 settings/会话门控工具，**不在下游曝光面**，允许缺失（登记为“未暴露”）。
3. `dump-tools.ts` 固定名单含 `hub` 与 `github`：
   - `hub` 在 19.4.0 注册表中**已不存在**（改为 `github`/`gitlab`）→ dump 记入 `failed`（`工厂缺失: hub`），非致命；
   - `github` 的 `GithubTool.createIf` 在 isolated session 下返回 null → 记入 `failed`（`工厂返回空: github`），非致命。
   - 期望 `[dump] failed=2`，catalog 仍落 14 项，唯 `bash` 项更新（去 `cwd`、加 `notify`）。

> 判定：19.4.0 重生成 catalog 后，`ide-tool-catalog.json` 的 `bash.parameters` 不再有 `cwd`、新增 `notify`，`additionalProperties:false` 保持；下游 `getIdeToolCatalogEntry` 所需 12 项齐全，无 fail-loud 风险。

---

## 6. 19.4.0 → 19.4.1 关键 delta（`git log v19.4.0..v19.4.1`，共 384 个提交）

| 相关项 | 提交 | 归属 | 对 W0 影响 |
|---|---|---|---|
| natives 单 addon（x86-64-v2） | `25a1c0e12e refactor(natives)!: shipped one x86-64-v2 addon per x64 platform` | **仅 v19.4.1** | 决定 P0-02；19.4.0 仍用 `*-baseline.node` 变体 loader |
| bash 文件访问/变更上报 | `ce654b815a feat(bash): reported each run's file access and the files it changed` | **仅 v19.4.1** | B-3（P1），19.4.0 不具 |
| shell/readiness/vfs/tui 多项修复 | `3bcbe09b48`、`c03f33a3e1`、`6395e2087a` 等 | v19.4.1 | 非 P0 阻塞 |
| 高亮语法集切换 | `2883cecaef`、`04624a6a85` | v19.4.1 | 非 P0 |
| `bg_N`→slug | `1122fba3af` | **v19.4.1 之后（38 commits，未发版）** | 决定 P0-11；19.4.0/19.4.1 均无 |
| `retainedPrompts` | `a5faa71cf7`、`79de667589` | **v19.4.1 之后（未发版）** | 19.4.0 不具 |

> 版本面：`pi-natives@19.4.1` 已发布（win32/linux 齐全），但 darwin 两 leaf 缺失；引擎 `pi-coding-agent@19.4.1` E404。故 **19.4.1 现阶段不是可安装落点**。

---

## 7. W0 结论

| 目标 | 19.4.0 是否可完整满足 | 依据 / 处置 |
|---|---|---|
| **P0-01**：worker 19.2.1→19.4.0 + catalog 重生成 | **可满足（工具面）** | `cwd` 自 19.3.0 移除（`558861fbe5` 含于 v19.3.0/v19.4.0/v19.4.1），19.4.0 schema 无 `cwd`、含 `notify`；默认 settings 下 catalog 会生成 async+service 变体。**但 P0-01 条目里“job id 是 slug”这一前置不成立**（见 P0-11），该子项须从 P0-01 剥离/降级。 |
| **P0-02**：natives 单 addon 加载面改造 | **不可满足** | 单 addon 仅 `25a1c0e12e`（v19.4.1），19.4.0 仍为 `pi_natives.<tag>-baseline.node` + 变体 loader。**选择 19.4.0 即主动规避 P0-02，须延后到 19.4.1 引擎与 darwin leaf 全部发布后另开一轮。** |
| **P0-11**：异步 job id `bg_N`→slug | **不可满足** | slug 改动 `1122fba3af` 无 tag（v19.4.1 之后 38 commits），19.4.0 与 19.4.1 均为 `bg_N`。**必须等含该提交的版本发版。** |

**最终判定**：

1. **19.4.0 可作 W0 目标**，用于落地 P0-01 的 worker 升级与 catalog 重生成（cwd 移除 + notify）。
2. **P0-01 中的 “job id slug” 前置必须在 W0 计划中移除或标注延后**（它实属 P0-11）。
3. **P0-02（natives 单 addon）与 P0-11（job id slug）必须降级/延后**，待 19.4.1 引擎发布（且 darwin leaf 补齐）/ 含 `1122fba3af` 的版本发布后再做。
4. 19.4.0 的 `pi-natives` 六平台 leaf 全部存在，Windows 落下不受阻；引擎依赖自动带入 `pi-natives@19.4.0`，版本自洽。

---

## 8. 风险

1. **P0 目标版本仍不可用（P0）**：`pi-coding-agent@19.4.1` E404、`dist-tags.latest=19.4.0`。任何写死 19.4.1 的步骤会 `bun install` 直接失败；W0 只能用 19.4.0。
2. **darwin leaf 19.4.1 缺口（P0，跨平台）**：`pi-natives@19.4.1` 声明 darwin=`19.4.1` 但实际缺失，macOS 安装缺包、六平台矩阵 fail。未来升 19.4.1 前必须先确认 darwin 已发布。
3. **P0-11 被误判为“19.4.1 已具备”（P0，计划偏差）**：`deep-09` 将 slug 归入“19.2.1 至 19.4.1 期间”，但 `1122fba3af` 实为 v19.4.1 之后 38 个未打 tag 的提交。若按 19.4.0/19.4.1 排期 P0-11 将全部落空，必须更正为“等发版”。
4. **P0-02 的破坏性变更只在 19.4.1（P1）**：19.4.0 沿用 `*-baseline.node` 与变体 loader，`piNativesVcs` / `bundle-ide-tool` 现有逻辑自洽；一旦升 19.4.1 需重跑 install/build/matrix/握手，确认 leaf `main=pi_natives.<tag>.node` 与新 loader 在运行时副本下可加载。
5. **catalog 机械断言与实际不符（P2）**：runbook 用 `$b.description -match 'maxTimeout'` 校验，但 19.4.0 的 bash timeout 描述是 `clamped to 1-3600`，无 `maxTimeout` 字面量；应以“无 `cwd` + 有 `notify` + timeout 上限钳制语义”为准，避免假失败。
6. **dump-tools 名单滞后（P2）**：固定名单含已不存在的 `hub`，19.4.0 下会记 `failed=2`（hub/github）。非致命，但会污染 `[dump] failed` 计数，建议在 W0 时同步清理或明确预期值。
7. **`retainedPrompts` 未落地（P2）**：19.4.0 无此字段，相关修复在 19.4.1 之后；若后续方案依赖保留 prompt 字段，须等对应版本发布。

---

*证据边界：npm 元数据查询走当前 registry（npmmirror）并复测关键项；tarball 解包与 git 读均未改动仓库；本文件为唯一写入的仓库文件。*
