# 第二轮深挖 - D01 W0 跑批手册

> 只读调查，除本文件外未修改任何文件；未执行 install/build，仅执行 `npm view`、文件读取与 `Test-Path`。
> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c29`（`git describe` = `v19.4.1-636-g2c974c4c29`），`packages/natives/package.json` = `19.4.1`。
> 下游：`D:\code\me\yuan-platform`，worker 锁 `build/ide-tool-poc/package.json` = `@oh-my-pi/pi-coding-agent@19.2.1`。
> 结论先行：**`@oh-my-pi/pi-coding-agent@19.4.1` 尚未发布（npm E404），W0 无法按原目标升级到 19.4.1；当前唯一可执行的版本落点是 `19.4.0`。**

---

## 版本可用性实测

### 0. 环境与 registry

```powershell
npm config get registry
# https://registry.npmmirror.com/
```

以下查询均走当前 registry（npmmirror），并额外用默认 registry 复查关键版本，结论一致。

### 1. `@oh-my-pi/pi-coding-agent`

```powershell
npm view "@oh-my-pi/pi-coding-agent" dist-tags --json
# { "latest": "19.4.0" }

npm view "@oh-my-pi/pi-coding-agent@19.4.1" version
# npm error code E404
# npm error 404 No match found for version 19.4.1

npm view "@oh-my-pi/pi-coding-agent@19.4.1" version --registry=https://registry.npmmirror.com
# 同样 E404
```

可用版本尾部（`npm view ... versions --json`）：`19.2.1, 19.3.0, 19.4.0`。**没有 19.4.1，也没有 19.4.x 更高补丁。**

### 2. `@oh-my-pi/pi-natives`

```powershell
npm view "@oh-my-pi/pi-natives" dist-tags --json
# { "latest": "19.4.1" }
```

`19.4.1` 已发布。其 `optionalDependencies`（`npm view @oh-my-pi/pi-natives@19.4.1 optionalDependencies`）声明六个平台 leaf 全部为 `19.4.1`。

### 3. 六平台 leaf 实测（`npm view @oh-my-pi/pi-natives-<tag> versions` 过滤 19.4.x）

| 平台 leaf | 19.4.0 | 19.4.1 | 备注 |
|---|---|---|---|
| `win32-x64` | ✅ | ✅ | 本机目标平台；`main=./pi_natives.win32-x64.node` |
| `win32-arm64` | ✅ | ✅ | `main=./pi_natives.win32-arm64.node` |
| `linux-x64` | ✅ | ✅ | |
| `linux-arm64` | ✅ | ✅ | |
| `darwin-x64` | ✅ | ❌ | 精确 `@19.4.1` E404 |
| `darwin-arm64` | ✅ | ❌ | 精确 `@19.4.1` E404 |

**关键事实：`pi-natives@19.4.1` 的 optionalDependencies 指向不存在的 darwin 19.4.1，macOS 上执行 `bun install` 会缺平台包。** Windows 构建不受影响，但六平台 CI 矩阵会失败。

### 4. 派生结论（决定 W0 目标版本）

- **严格 19.4.1：阻塞**。引擎包未发布，`bun install` 无法解析；不可执行。
- **可执行落点：19.4.0**。六个平台 leaf 全部存在（含 darwin），引擎 `19.4.0` 依赖 `pi-natives@19.4.0`，版本自洽。
- **重要事实核对**：使 bash 移除 `cwd` 参数的提交 `558861fbe5`（`refactor(bash): removed the cwd tool parameter`）已被 `v19.4.0` 包含（`git tag --contains 558861fbe5` → `v19.4.0`、`v19.4.1`）。`git show v19.4.0:packages/coding-agent/src/tools/bash.ts` 已出现 `notify?` 且无工具级 `cwd` 字段。
- **单 addon 破坏性变更只在 19.4.1**：`25a1c0e12e refactor(natives)!` 仅被 `v19.4.1` 包含；`@oh-my-pi/pi-natives-win32-x64@19.4.0` 的 `main` 仍为 `./pi_natives.win32-x64-baseline.node`，而 `19.4.1` 为 `./pi_natives.win32-x64.node`。选 19.4.0 可**规避** baseline/modern 去变体带来的加载面改造，代价是暂不获得 19.4.1 的单 addon 交付。

> W0 推荐：`$V = '19.4.0'` 先落地工具面（cwd 移除 + notify 已在 19.4.0），并在 19.4.1 引擎发布后另开一轮做 natives 单 addon 迁移。下文步骤以变量 `$V` 参数化，19.4.1 发布后可原样替换。

---

## 下游现状与改动清单

### 1. 现状（实测）

| 对象 | 路径 | 当前值 | 跟踪状态 |
|---|---|---|---|
| 引擎 pin | `build/ide-tool-poc/package.json` | `@oh-my-pi/pi-coding-agent: 19.2.1` | **git 跟踪** |
| poc 锁 | `build/ide-tool-poc/bun.lock` | 全量 `19.2.1`（引擎/pi-ai/pi-natives/六 leaf） | **git 跟踪** |
| staging 清单 | `build/ide/package.json` | `19.2.1`（脚本按 poc 覆盖） | 忽略（`build/ide/`） |
| staging 锁 | `build/ide/bun.lock` | `19.2.1` | 忽略 |
| 已装 worker | `build/ide/node_modules/@oh-my-pi/pi-coding-agent` | `19.2.1` | 忽略 |
| 已装 native | `build/ide/node_modules/@oh-my-pi/pi-natives{,-win32-x64}` | `19.2.1`，leaf `main=./pi_natives.win32-x64-baseline.node` | 忽略 |
| vendor | `build/ide/vendor/@oh-my-pi/{pi-natives,pi-natives-win32-x64}` | `19.2.1` | 忽略 |
| catalog | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` | bash 含 `cwd`、无 `notify`；14 个工具 | **git 跟踪** |
| 矩阵脚本 | `scripts/natives-matrix.mjs` | `ARM64_FALLBACK_VERSION='19.2.0'`、`ARM64_FALLBACK_JS_VERSION='19.2.1'` | git 跟踪 |
| 打包脚本 | `scripts/bundle-ide-tool.mjs` | `NATIVES_ARM64_FALLBACK_VERSION='19.2.0'` | git 跟踪 |
| 修复提示 | `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` | `REPAIR_HINT` 硬编码 `19.2.1` | git 跟踪 |
| 验证默认 | `scripts/lib/worker-staging-core.ts:5` | `DEFAULT_TARGET_VERSION='19.2.1'` | git 跟踪 |

`.gitignore` 实测：`build/ide/`（第 128 行）整体忽略；`build/ide-tool-poc/node_modules/` 与 `build/ide-tool-poc/generated/` 忽略；`build/ide-tool-poc/package.json`、`bun.lock`、`dump-tools.ts`、`poc.ts` 均被跟踪。

### 2. 必改清单（W0 核心，5 处）

| # | 文件 | 改动 | 说明 |
|---|---|---|---|
| C1 | `build/ide-tool-poc/package.json` | `19.2.1` → `$V` | 唯一版本源 |
| C2 | `build/ide-tool-poc/bun.lock` | `bun install` 重新生成 | 跟踪文件，需提交 |
| C3 | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` | 重新 dump 后覆盖 | 跟踪文件 |
| C4 | `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` | `REPAIR_HINT` 内 `19.2.1` → `$V` | 文案与实际版本对齐 |
| C5 | `scripts/lib/worker-staging-core.ts:5` | `DEFAULT_TARGET_VERSION` → `$V` | 同步 `scripts/__tests__/worker-staging-core.test.ts:16` 期望值 |

### 3. 条件改动（版本哨兵/回退常量）

| # | 文件 | 何时改 |
|---|---|---|
| O1 | `scripts/natives-matrix.mjs` | 选择 `19.4.1` 时 `ARM64_FALLBACK_*` 过期（`19.4.1` 的 win32-arm64 已存在，回退永不触发；但若未来 arm64 缺包，`fallbackAllowed` 要求 JS=`19.2.1`，会直接 fail-loud）。建议把两个常量改为 `$V` 或删除回退分支。选 `19.4.0` 时可不动。 |
| O2 | `scripts/bundle-ide-tool.mjs:65` | 同上，`NATIVES_ARM64_FALLBACK_VERSION` 改 `$V` 或删除（选 `19.4.0` 可不动）。 |
| O3 | `scripts/__tests__/natives-matrix.test.ts` | 若改 O1/O2，`19.2.1/19.2.0` 夹具与断言需同步。 |

### 4. 不需要改（测试夹具，19.2.1 仅为示例值）

`src/__tests__/upgrade-regression/fWorkerRelay.regression.test.ts`、`src/main/utils/ai/tools/ide/__tests__/engineVersion.test.ts`、`src/main/utils/aiRuntime/ide/browser/v2/__tests__/*`、`src/main/utils/aiRuntime/ide/chat/__tests__/magicEditIntegration.test.ts`、`src/main/utils/nodeServer/server/ideAsync/__tests__/browserRelayRpc.test.ts`、`src/renderer/.../SettingsExternalCallsPanel.test.tsx` 等仅把版本当夹具字符串，不读取真实产物版本，可保持不动。

---

## 分步命令与期望

> 所有命令在仓库根 `D:\code\me\yuan-platform` 执行；`$bun` 指捆绑 Bun。
> 先决：关闭本仓库正在运行的 dev/Electron 实例，避免 Windows 文件锁与 dev 监视重启。

### Step 0：版本门禁（每次跑批必做）

```powershell
$V = '19.4.0'   # 若 19.4.1 已发布则改 '19.4.1'
npm view "@oh-my-pi/pi-coding-agent@$V" version
```

- 期望：输出 `$V`。
- 若 E404：说明目标引擎未发布，**停止升级**，回到本文件「版本可用性实测」选可用版本。

### Step 1：改版本源

编辑 `build/ide-tool-poc/package.json`：

```json
{ "dependencies": { "@oh-my-pi/pi-coding-agent": "19.4.0" } }
```

同时改 C4/C5：

```powershell
# 仅示意；实际用编辑工具改字符串
# piNativesVcs.ts: REPAIR_HINT ... 是否为 19.4.0
# worker-staging-core.ts: DEFAULT_TARGET_VERSION = '19.4.0'
```

### Step 2：安装 poc 依赖并更新 bun.lock

```powershell
$bun = "resources\binaries\win32-x64\bun.exe"
Push-Location build\ide-tool-poc
& "..\..\$bun" install
Pop-Location
```

期望：
- 生成/更新 `build/ide-tool-poc/bun.lock`，其中 `@oh-my-pi/pi-coding-agent`、`pi-natives`、六个 leaf 均为 `$V`（19.4.0 时 leaf URL 为 `...-19.4.0.tgz`）。
- `node_modules/@oh-my-pi/pi-natives-win32-x64` 存在且 `version=19.4.0`。
- 若网络失败，先确认代理/镜像；不要改根 `pnpm-lock.yaml`。

### Step 3：重生成 catalog（注意 cwd 陷阱）

`dump-tools.ts` 用相对路径 `mkdirSync('generated')`、`writeFileSync('generated/ide-tool-catalog.json')`，**必须在 `build/ide-tool-poc` 目录内执行**：

```powershell
Push-Location build\ide-tool-poc
& "..\..\$bun" dump-tools.ts
Pop-Location
```

期望：
- stdout：`dumped 16 tools to generated/ide-tool-catalog.json`。
- stderr：`[dump] failed=0`（若个别工具工厂因 settings 返回空会记失败，需逐项确认是否属预期）。
- 产物：`build/ide-tool-poc/generated/ide-tool-catalog.json`（gitignore）。

### Step 4：覆盖跟踪版 catalog

```powershell
Copy-Item "build\ide-tool-poc\generated\ide-tool-catalog.json" `
  "src\main\utils\ai\tools\ide\proxy\ide-tool-catalog.json" -Force
```

### Step 5：打包 worker（install + build + vendor + 矩阵 + 握手）

```powershell
node scripts\bundle-ide-tool.mjs
```

该脚本会：
1. 从 `build/ide-tool-poc/package.json` 读 `$V`；
2. 发现 `build/ide/package.json` 漂移 → 重写并对齐（`build/ide` 已忽略）；
3. 因 `packageJsonChanged` 自动执行 `bun install`（更新 `build/ide/bun.lock`、`node_modules`）；
4. `bun build --target=bun` 产出 `build/ide/dist/ide-tool-worker.js`；
5. 全量重拷 natives 到 `build/ide/vendor/@oh-my-pi/`；
6. 跑矩阵校验与 ready+ping 握手自检。

期望关键日志：
```
[bundle-ide-tool] 引擎版本漂移，package.json 已对齐 19.4.0
[bundle-ide-tool] natives 已拷贝到 staging/vendor
[bundle-ide-tool] 原生包矩阵校验通过 (win32-x64)
[bundle-ide-tool] worker ready (omp 19.4.0, tools: ...)
[bundle-ide-tool] 握手自检通过
[bundle-ide-tool] 完成: ...\build\ide\dist\ide-tool-worker.js
```
失败即非 0 退出；先看是否有 `natives 包缺失`、`矩阵校验失败`、`握手自检失败: worker 报错 ...`。

### Step 6：矩阵门禁（独立复核）

```powershell
node scripts\natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json
```

期望：`"ok": true`，`jsVersion="19.4.0"`、`expectedVersion="19.4.0"`、`leafVersion="19.4.0"`。
19.4.0 的 leaf `main` 应为 `./pi_natives.win32-x64-baseline.node`；若已是 19.4.1 则应为 `./pi_natives.win32-x64.node`。

### Step 7：隔离 staging 验证（安装/构建/握手/native 调用/daemon 入口）

```powershell
pnpm verify:worker-staging -- --version $V --no-fallback --evidence docs\omp1期\evidence
```

期望阶段全 pass：
```
stages: prepare, install, natives, build, handshake, native-call, daemon-entry
native-call: hash=<4hex> diff=<n>
```
说明：该脚本在系统临时目录独立 `bun install`/`bun build`，不碰生产 `build/ide`；`--evidence` 会写 `omp-p3-01-worker-staging.{json,md}`（如不希望覆盖证据则省略该参数）。

### Step 8：静态检查（仅改动文件）

```powershell
pnpm typecheck
pnpm lint
pnpm exec jest scripts/__tests__/worker-staging-core.test.ts scripts/__tests__/natives-matrix.test.ts --runInBand
```

期望：无类型/ESLint 错误；若改了 `DEFAULT_TARGET_VERSION` 或回退常量，对应测试需同步后全绿。

### Step 9：UI/行为冒烟（可选强门禁）

```powershell
node scripts\smoke-13\run.mjs --keep
```

期望：13 步 `pass` 或预期 `skip`，报告写到 `scripts/smoke-13` 输出目录的 `report.json`。该脚本自行拉起 vite debug 实例（独立端口/CDP），无需先手动 `pnpm start:debug`。

---

## catalog 重生成与比对

### 1. 命令与产物路径

| 项 | 路径 |
|---|---|
| 生成命令 | `cd build/ide-tool-poc && bun dump-tools.ts`（必须此 cwd） |
| 生成产物 | `build/ide-tool-poc/generated/ide-tool-catalog.json`（忽略） |
| 消费产物 | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`（跟踪） |
| 消费入口 | `ideToolCatalog.ts` → `getIdeToolCatalogEntry(tool: IdeToolName)`（缺失 fail-loud） |
| 生成源码 | `build/ide-tool-poc/dump-tools.ts`，固定名单 16 个：`read,write,edit,grep,glob,bash,ast_grep,ast_edit,think,hub,github,checkpoint,rewind,debug,lsp,eval` |
| 运行时名录 | `build/ide/src/main/utils/ai/tools/ide/worker/ideToolWorkerRuntime.ts:247`：`readyTools = Object.keys(BUILTIN_TOOLS) + CAPABILITY_TOOL_NAMES` |

### 2. 必查项（PowerShell，无需 jq）

```powershell
$c = Get-Content "src\main\utils\ai\tools\ide\proxy\ide-tool-catalog.json" -Raw | ConvertFrom-Json
$b = $c.bash
"cwd present : " + ($null -ne $b.parameters.properties.cwd)          # 期望 False
"notify present: " + ($null -ne $b.parameters.properties.notify)     # 期望 True（19.4.0/19.4.1）
"timeout desc has maxTimeout: " + ($b.description -match 'maxTimeout')
"tools: " + (($c.PSObject.Properties.Name) -join ', ')
```

期望（19.4.0/19.4.1）：
- `bash.parameters.properties` 不含 `cwd`；`additionalProperties` 仍为 `false`；
- 含 `notify`（async/service 变体）；
- `timeout` 文案包含 `tools.maxTimeout` 语义；
- 工具集与 `IDE_TOOL_NAMES`（`read,write,edit,grep,glob,ast_grep,ast_edit,bash,eval,lsp,think,debug`）+ 能力工具 `browser,computer` 的映射不出现缺项。

### 3. 全量工具名录比对（防止 registry 重构漏项）

上游 HEAD 的 `BUILTIN_TOOLS` 已扩展到 `read,security_scan,bash,edit,ast_grep,ast_edit,ask,debug,eval,github,gitlab,glob,grep,find,lsp,checkpoint,rewind,context_notes,new_context,task,wait,todo,web_search,write,memory_edit,retain,recall,reflect,learn,manage_skill`，`HIDDEN_TOOLS` 为 `think,yield,goal`。而 `dump-tools.ts` 只 dump 固定 16 个，**必然与 `readyTools` 全量不一致**（差值多为 settings/会话门控工具）。比对口径：

1. 取握手真实名录：Step 5 日志 `worker ready (omp <ver>, tools: a,b,c,...)`，或 Step 7 证据里 `handshake.tools`。
2. 与 `dump-tools.ts` 的 16 项、以及 `IDE_TOOL_NAMES` 12+ 能力工具分别做差集。
3. 判定标准：
   - `IDE_TOOL_NAMES` 中每个文件工具都必须在 catalog 中存在（否则 `getIdeToolCatalogEntry` fail-loud）；
   - 新增的 settings 门控工具（`find/todo/task/wait/web_search/goal/yield/...`）不在下游代理暴露范围，**允许缺失**，但要在 W0 记录中登记为“未暴露”；
   - 若上游把某个已暴露工具改名/合并（如新增 `security_scan`），必须同步 `IDE_TOOL_NAMES`、`BUILTIN_TOOLS` 名单与 catalog，否则运行时报缺项。

---

## bun 处理

### 1. 现状

- `resources/binaries/win32-x64/bun.exe` **存在**：115,378,776 字节（约 110 MB），`LastWriteTime=2026-11-19`。
- 实测 `& resources\binaries\win32-x64\bun.exe --version` → **`1.4.5`**，满足 pi-natives 引擎要求 `>=1.4.4`。
- `resources/binaries/.bun-version` 当前为空/缺失；版本真源在 `scripts/download-binaries.js:23` `BUN_VERSION='1.4.5'`。

### 2. 脚本如何定位 bun

| 脚本 | 定位方式 |
|---|---|
| `scripts/bundle-ide-tool.mjs:53-59` | 固定 `resources/binaries/<platform>-<arch>/{bun.exe\|bun}`；缺失直接 fail-loud 并提示 `pnpm run download:binaries` |
| `scripts/verify-worker-staging.ts:107-123` | 依次尝试 `--bun` 显式值 → `BUN_BIN` → 上述捆绑路径 → PATH 中 `bun`，并要求 `bun --version` 可执行 |
| `scripts/install-all.mjs` | 调 `pnpm run binaries:download`（`download-binaries.js`，带版本标记幂等） |

### 3. Windows 安装/复用方式

- **复用（推荐）**：直接使用仓库已捆绑的 `resources/binaries/win32-x64/bun.exe`，无需全局安装。
- **补装/升级**：`pnpm run binaries:download`（下载 `bun-windows-x64.zip`，版本 `1.4.5`；`YUAN_BUN_MIRROR=1` 时走 npmmirror）。
- **临时指定**：`$env:BUN_BIN='C:\path\to\bun.exe'` 或 `pnpm verify:worker-staging -- --bun C:\path\to\bun.exe`。
- **不要**用低于 1.4.4 的 bun（`assertBunSupportsNatives` 会抛错）。

---

## 回滚

### 1. 保留旧版本（升级前快照）

| 层 | 保留对象 | 方式 |
|---|---|---|
| 源码跟踪面 | `build/ide-tool-poc/{package.json,bun.lock}`、`src/.../ide-tool-catalog.json`、`scripts/*`、`piNativesVcs.ts`、`worker-staging-core.ts` | `git stash push` 或临时分支；也可记录 `git diff` |
| 已装 staging | `build/ide/{node_modules,vendor,dist,bun.lock,package.json}` | 升级前整体复制到 `build/ide.bak-19.2.1/`（目录已 gitignore，不会污染提交） |
| poc 安装 | `build/ide-tool-poc/node_modules` | 可连同 `bun.lock` 一起备份；回滚后由 `bun install` 复原 |
| 根锁 | `pnpm-lock.yaml` | **禁止改动**；W0 全程不应产生 diff |

### 2. 回滚命令（代码级）

```powershell
# 1) 还原跟踪文件到 19.2.1
git checkout -- build/ide-tool-poc/package.json build/ide-tool-poc/bun.lock `
  src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json `
  src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts `
  scripts/lib/worker-staging-core.ts scripts/natives-matrix.mjs scripts/bundle-ide-tool.mjs `
  scripts/__tests__/worker-staging-core.test.ts scripts/__tests__/natives-matrix.test.ts

# 2) 清理 staging 已升级产物（保留备份副本可选）
Remove-Item -Recurse -Force build/ide/node_modules, build/ide/vendor, build/ide/dist -ErrorAction SilentlyContinue
Remove-Item -Force build/ide/bun.lock, build/ide/package.json -ErrorAction SilentlyContinue

# 3) 重建 19.2.1
node scripts/bundle-ide-tool.mjs
```

期望：重新出现 `引擎版本清单已生成 (19.2.1)`、`worker ready (omp 19.2.1, ...)`、`握手自检通过`。

### 3. 快速恢复（有备份时）

```powershell
Remove-Item -Recurse -Force build/ide
Copy-Item -Recurse build/ide.bak-19.2.1 build/ide
```
（`build/ide` 为 gitignore，恢复不影响 git 状态。）

### 4. 回滚判定

- Step 0/Step 5/Step 7 任一 fail 且无法在 30 分钟内定位 → 执行上述回滚，保持 19.2.1 可用。
- 回滚后必须重跑 `node scripts/natives-matrix.mjs --platform win32-x64 --json` 确认为 19.2.1 且 `ok=true`。

---

## 风险

1. **目标版本不存在（P0，当前即命中）**：`@oh-my-pi/pi-coding-agent@19.4.1` npm E404，`dist-tags.latest=19.4.0`。原 W0 目标不可执行；强行写 `19.4.1` 会让 `bun install` 直接失败。必须降级到 `19.4.0` 或等待发布。
2. **darwin leaf 缺失（P0，跨平台）**：`pi-natives@19.4.1` 的 optionalDependencies 声明 `darwin-x64`/`darwin-arm64@19.4.1`，但二者均未发布（仅 19.4.0）。macOS 安装会缺包；六平台 `natives-matrix --check` 会 fail。即便引擎 19.4.1 将来发布，darwin 未跟上时也不能全平台升级。
3. **版本哨兵拒绝（P0，运行时）**：pi-natives loader 要求 JS 主包与平台 leaf 精确同版本。若手工把 `pi-natives` 提到 19.4.1 而引擎仍是 19.4.0（或反之），会 `Failed to load pi_natives native addon`。本次应让引擎依赖自动带入 natives，不要单独 `bun add pi-natives@...`。
4. **单 addon 破坏性变更只属 19.4.1（P1）**：19.4.0 仍用 `pi_natives.<tag>-baseline.node` 与变体 loader；19.4.1 改为 `pi_natives.<tag>.node` 且删除 `getAddonFilenames`/变体缓存。若本轮用 19.4.0，`piNativesVcs` 与 `bundle-ide-tool` 现有逻辑自洽；但 19.4.1 落地时必须重跑 Step 5/6/7，尤其确认 leaf `main` 与新 loader 在 junction 运行时副本下可加载。
5. **`build/ide` 产物被 gitignore（P1，交付可见性）**：`build/ide/` 整体忽略，升级产物不会进 git；真正需要提交的只有 poc `package.json`/`bun.lock`、catalog、脚本与 REPAIR_HINT。评审时不要误以为 `build/ide/vendor` 的改动会出现在 diff 中。
6. **根 `pnpm-lock.yaml` 不可改（P1）**：根锁当前仅含 `@mariozechner/pi-coding-agent@0.49.3`，与 OMP worker 无关。W0 只在 `build/ide-tool-poc` 内跑 bun；任何导致根锁变更的操作都应立即回退。
7. **catalog cwd 陷阱（P2）**：`dump-tools.ts` 用相对 `generated/`，若在仓库根执行 `bun build/ide-tool-poc/dump-tools.ts`，产物会写到根目录 `generated/`。必须进入 `build/ide-tool-poc` 再执行。
8. **catalog 固定名单与全量 registry 漂移（P2）**：`dump-tools.ts` 只 dump 16 个工具，而 HEAD `BUILTIN_TOOLS` 已扩到 30+。新增的 settings 门控工具不在下游暴露面属预期；但若 `IDE_TOOL_NAMES` 内工具被上游改名/合并，运行时会 `fail-loud`。W0 需按「catalog 重生成与比对」第 3 节做差集登记。
9. **arm64 回退常量过期（P2）**：`natives-matrix.mjs` 与 `bundle-ide-tool.mjs` 的 `19.2.0/19.2.1` 回退常量在目标版本为 19.4.x 时永不触发（fallback 还要求 JS=19.2.1）；真正缺包时会 fail-loud 而非回退。若需要 arm64 兜底，必须随 `$V` 同步更新常量。
10. **verification 默认版本漂移（P3）**：`verify-worker-staging` 默认仍是 `19.2.1`，W0 若不改 C5 就必须显式传 `--version $V`，否则会用旧版本做“验证”造成假通过。
