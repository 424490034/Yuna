# R4-09：跨平台 / CI / natives 矩阵与 arm64 回退（只读）

> 只读调查。本轮仅执行 `npm view`、文件读取、二进制字节扫描与 `Test-Path`；未运行 install / build / package，未改业务代码。
> 上游：`D:\code\oh-my-pi`，19.4.1 线（HEAD `2c974c4c29`）。
> 下游：`D:\code\me\yuan-platform`，worker 锁 `build/ide-tool-poc/package.json` = `@oh-my-pi/pi-coding-agent@19.2.1`。
> 取证文件：`phase11-deep-01-w0-runbook.md`、`phase11-r3-07-w0-1940-verification.md`、`phase11-r3-09-cross-cutting-delivery-security.md`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`，并补充 `scripts/download-binaries.js`、`scripts/verify-worker-staging.ts`、`scripts/package-resources-manifest.cjs`、`piNativesVcs.ts`、`native/loader-state.js`、`native/version-sentinel.js`。
> 结论先行：**19.4.0 六平台 leaf 齐全，是唯一全平台自洽落点；19.4.1 引擎未发布且 darwin 两个 leaf 缺失。arm64 的 19.2.0 回退在新引擎下必然在 `dlopen` 阶段硬失败（版本戳校验），不可保留，应改为「同版要求 + fail-loud」。**

---

## 1. 背景

1. 引擎 `@oh-my-pi/pi-coding-agent@19.4.1` 未发布（`dist-tags.latest = 19.4.0`，19.4.1 为 E404），W0 可执行落点只有 19.4.0。
2. `@oh-my-pi/pi-natives@19.4.1` 已发布（`dist-tags.latest = 19.4.1`），但其 `optionalDependencies` 声明的 darwin 两个 leaf 不存在，macOS 无法安装。
3. 下游交付链：`bundle-ide-tool.mjs`（staging 安装 + `bun build` + natives 拷贝 + 矩阵 + 握手）→ `electron-builder` extraResources（`build/ide/dist → ide/`，`build/ide/vendor → ide/node_modules/`）→ 主进程 `piNativesVcs` 动态导入原生入口。
4. 本轮聚焦「跨平台矩阵、arm64 回退后果、CI 设计、打包布局、可验证边界」，不重复 W0 工具面/catalog/SBOM 结论。

---

## 2. 六平台 leaf 矩阵（实测 npm + 字节核验）

### 2.1 可用性

| 平台 leaf | 19.4.0 | 19.4.1 | 19.4.0 `main` | 19.4.1 `main` |
|---|---|---|---|---|
| `win32-x64` | ✅ 19.4.0 | ✅ 19.4.1 | `pi_natives.win32-x64-baseline.node` | `pi_natives.win32-x64.node` |
| `win32-arm64` | ✅ 19.4.0 | ✅ 19.4.1 | `pi_natives.win32-arm64.node` | `pi_natives.win32-arm64.node` |
| `darwin-x64` | ✅ 19.4.0 | ❌ MISSING | `pi_natives.darwin-x64-baseline.node` | — |
| `darwin-arm64` | ✅ 19.4.0 | ❌ MISSING | `pi_natives.darwin-arm64.node` | — |
| `linux-x64` | ✅ 19.4.0 | ✅ 19.4.1 | `pi_natives.linux-x64-baseline.node` | `pi_natives.linux-x64.node` |
| `linux-arm64` | ✅ 19.4.0 | ✅ 19.4.1 | `pi_natives.linux-arm64.node` | `pi_natives.linux-arm64.node` |

- 19.4.0：六平台齐全、依赖自洽，`bun install` 任意平台可解析。
- 19.4.1 缺口：`darwin-x64` / `darwin-arm64` 未发布；且 19.4.1 是「单 addon」破坏性变更（x64 去 `-baseline`/`-modern` 变体，`main` 改为 `pi_natives.<tag>.node`）。
- 结论：**可落地版本 = 19.4.0；19.4.1 只能等引擎与 darwin leaf 同时补齐后再开一轮。**

### 2.2 版本哨兵机制（决定回退是否可行）

读取 `build/ide/node_modules/@oh-my-pi/pi-natives/native/loader-state.js` 与 `version-sentinel.js`：

- 加载流程 `loadNative()` → `openNativeAddon()`（`process.dlopen`）→ `validateLoadedBindings()`。
- `validateLoadedBindings` 用 `bindingsReleaseVersion(bindings)` 对比 `packageJson.version`（即 JS 主包版本）。仅两种豁免：
  1. `isWorkspaceLoad`（本地 `packages/natives/native` 工作区，无 `node_modules` 段）；
  2. `isCompatiblePreSentinelNativeAddon`（addon **无任何 release 标识**，且暴露稳定 ABI 签名）。
- 字节核验：本机 `build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`（155 MB）内含 `PI_NATIVES_VERSION_STAMP:19.2.1` 与导出 `__piNativesBuildVersion`。故 19.2.x addon 属于**有 release 标识**的 addon，`bindingsHaveReleaseIdentity=true`，**不命中** pre-sentinel 桥接。
- 结论：**19.2.0 leaf 与 19.4.x JS 主包混装会在 `dlopen` 后立即抛错**（`Loaded ... reports @oh-my-pi/pi-natives@19.2.0, but this loader is @19.4.x`），既非静默，也非「先跑再报符号缺失」。
- 该 loader 同时被 Bun worker（`bundle-ide-tool` 握手）与 Electron 主进程（`piNativesVcs` 动态 `import` 同一 `native/index.js`）使用，结论对两条链路一致。

### 2.3 现有回退常量位置

| 文件 | 常量/逻辑 | 当前值 | 语义 |
|---|---|---|---|
| `scripts/natives-matrix.mjs:26` | `ARM64_FALLBACK_VERSION` | `19.2.0` | 允许的 arm64 leaf 版本 |
| `scripts/natives-matrix.mjs:28` | `ARM64_FALLBACK_JS_VERSION` | `19.2.1` | 仅在 JS=19.2.1 时放行回退 |
| `scripts/natives-matrix.mjs:253-261` | `fallbackAllowed` | — | arm64 且 leaf=19.2.0 且 JS=19.2.1 → `warn` |
| `scripts/bundle-ide-tool.mjs:65` | `NATIVES_ARM64_FALLBACK_VERSION` | `19.2.0` | win32-arm64 缺包时 `bun add` |
| `scripts/bundle-ide-tool.mjs:88-100` | `installArm64NativesFallback` | 仅 win32/arm64 | 补装 19.2.0 |
| `scripts/__tests__/natives-matrix.test.ts:152-165` | 回退用例 | 19.2.1/19.2.0 | `warn` 断言 |
| `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` | `REPAIR_HINT` | `19.2.1` | 文案硬编码版本 |
| `scripts/lib/worker-staging-core.ts:5` | `DEFAULT_TARGET_VERSION` | `19.2.1` | 验证默认版本 |

> 注意：`matrix` 的回退只放行「JS=19.2.1 + leaf=19.2.0」，当目标升到 19.4.x 时 `fallbackAllowed` 恒为 false，即**矩阵会 fail 而非回退**；`bundle-ide-tool` 的补装分支仅 win32-arm64 生效，且补装后仍会走到 loader 版本戳校验 → 硬失败。二者语义已不一致。

---

## 3. arm64 回退方案对比（同版要求 / fail-loud / 回退）

| 维度 | 方案 A：同版要求 | 方案 B：fail-loud | 方案 C：保留 19.2.0 回退 |
|---|---|---|---|
| 定义 | 强制 leaf 版本 == JS 主包版本；删除回退常量与补装分支 | 保留显式版本检查，但缺包/异版时**构建期**报错退出并给出可操作信息 | 沿用「目标 leaf 缺失时 `bun add` 19.2.0」 |
| 与 19.4.0 契合 | 完全契合（六平台齐全） | 完全契合（六平台齐全） | 不契合（19.4.x 无 19.2.0 对应 loader 兼容） |
| 与 19.4.1 契合 | 需 darwin leaf 补齐后成立 | 同左 | 仍不可行（单 addon 命名 + 版本戳） |
| 运行时后果 | 无（版本一致） | 无（版本一致） | **`dlopen` 硬失败**（版本戳 19.2.0 ≠ 19.4.x） |
| 错误可诊断性 | 构建期即暴露 | 构建期即暴露且信息明确 | 构建期 `warn` 通过、运行期崩溃（最差） |
| 对测试影响 | 删除 `natives-matrix.test.ts` 回退用例或改为「异版必 fail」 | 同左，断言错误文案 | 保留现用例但语义失真 |
| 维护成本 | 低 | 低 | 中（每次升级都要改回退常量，且永不生效） |
| 结论 | **推荐** | **推荐（与 A 合并实施）** | **废弃** |

### 3.1 推荐落地（A + B 合并）

1. `scripts/natives-matrix.mjs`：删除 `ARM64_FALLBACK_VERSION` / `ARM64_FALLBACK_JS_VERSION` 与 `fallbackAllowed` 分支；异版一律 `fail`，文案提示「leaf 必须与 JS 主包同版本，请升级平台 leaf 或等待上游发布」。
2. `scripts/bundle-ide-tool.mjs`：删除 `NATIVES_ARM64_FALLBACK_VERSION` 与 `installArm64NativesFallback`；`detectNativePackages` 缺平台子包时只做一次 `bun install` 修复，仍缺则 fail-loud（现有行为已具备）。
3. `scripts/__tests__/natives-matrix.test.ts`：把「arm64 允许回退并告警」改为「arm64 异版必须 fail」。
4. `piNativesVcs.ts:45` 与 `scripts/lib/worker-staging-core.ts:5` 随目标版本 `$V` 同步（属 W0 必改项 C4/C5）。
5. 矩阵注释与 `MANUAL` 文案统一为「同版要求」，避免误导后续维护者以为存在安全回退路径。

> 理由：19.4.0 六平台已齐全，回退在其上永不触发；19.4.1 的缺口在 darwin 而非 arm64，且单 addon 变更使旧 leaf 名不匹配。保留回退既无收益又掩盖真实故障。

---

## 4. CI 矩阵设计

### 4.1 平台 × 架构（六格）

GitHub 托管 runner 能真实安装并 `dlopen` 对应平台 addon，故必须「按目标平台/架构各起一个 job」，不能用 x64 宿主交叉验证 arm64 native。

| 目标 | runner | 说明 |
|---|---|---|
| `win32-x64` | `windows-latest` | 默认发布目标，必跑 |
| `win32-arm64` | `windows-11-arm` | 需确认账号可用 arm64 runner |
| `darwin-x64` | `macos-13` | Intel runner |
| `darwin-arm64` | `macos-latest` | Apple Silicon |
| `linux-x64` | `ubuntu-latest` | 默认发布目标，必跑 |
| `linux-arm64` | `ubuntu-24.04-arm` | 需 arm64 runner |

### 4.2 每个 job 的步骤

1. `checkout` → `pnpm/action-setup` → `setup-node`（Node 24，cache pnpm）。
2. `pnpm install --frozen-lockfile`（宿主依赖；不改根锁）。
3. `node scripts/download-binaries.js <platform_id> <arch>`：下载对应平台捆绑 Bun（`BUN_VERSION=1.4.5`，`assertBunSupportsNatives` 要求 ≥1.4.4）。
4. 版本门禁：`npm view @oh-my-pi/pi-coding-agent@$V version`，E404 即 fail（防写死未发布版本）。
5. 对齐 `build/ide-tool-poc/package.json` 为 `$V`（仅 canonical 分支提交，其余 job 用同值只读）。
6. `bun install --ignore-scripts`（供应链安全，见 R3-09 §2.3）→ 生成 `bun.lock`（仅 canonical job 回写）。
7. `bun dump-tools.ts` → 覆盖 `ide-tool-catalog.json`（仅 x64 + canonical job 执行一次，避免六格重复产物漂移）。
8. `node scripts/bundle-ide-tool.mjs`（install/build/vendor/矩阵/握手）。
9. `node scripts/natives-matrix.mjs --root build/ide/vendor --platform <tag> --check --json`：断言 `ok=true`、`jsVersion==expectedVersion==leafVersion==$V`。
10. **native 加载冒烟**：`pnpm verify:worker-staging -- --version $V --no-fallback`，断言 `native-call: hash=<4hex> diff=<n>`（真实 `hashlineFileHash` + `diffLines`）；`--no-fallback` 确保不同版混装。
11. `jest scripts/__tests__/natives-matrix.test.ts scripts/__tests__/worker-staging-core.test.ts --runInBand`。
12. 可选：`node scripts/smoke-13/run.mjs --keep` 做 UI/行为冒烟（仅 x64 图形 runner）。

### 4.3 native 加载冒烟的两层

- 构建期：`bundle-ide-tool` 的 `handshakeSelfCheck()` 启动 worker，收 `ready` → 发 `ping` → 收 `ok`，失败即非零退出。
- 验证期：`verify-worker-staging` 的 `native-call` 阶段在独立临时目录 `bun install`/`build`，以 `native-probe.ts` 直接调用原生函数，绕开 worker 协议，最贴近真实 addon 加载。

### 4.4 macOS 签名

- 现状：`package.json` `mac.notarize=false`、`hardenedRuntime=true`、entitlements 已配、`afterSign≈.erb/scripts/notarize.js`；`publish.yml` 的 mac job **无** `CSC_LINK`/`CSC_KEY_PASSWORD`/`APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID`。
- 设计：CI 注入证书与公证凭据 → `codesign --deep --options runtime`（含 `resources/ide/node_modules/**/*.node` 与 worker 产物）→ `notarytool submit --wait`。**未签名/未公证的 mac 包在 Gatekeeper 下无法直接启动**，属存量交付风险。
- 注意：arm64/x64 需各自签名（或 universal 双架构合并后再签），不可用 x64 产物代替 arm64。

### 4.5 Linux 依赖

- 构建：AppImage target；`publish.yml` 已 `apt-get install aria2` 并拷入 `assets/aria2/linux-<arch>/engine/`。
- 运行：AppImage 需 `libfuse2`（部分发行版需显式安装）；建议在文档/启动脚本声明。
- native：`pi-natives` 仅发单一 linux leaf（无 musl 变体），`bun install` 在 glibc 环境取 gnu 构建；**Alpine/musl 不可用**。`pnpm.supportedArchitectures` 含 musl 只影响宿主包，不影响 pi-natives。
- arm64 runner 需 `ubuntu-24.04-arm`，否则只能在 x64 上构建出 x64 leaf。

---

## 5. 打包资源布局

### 5.1 产物落点

| 层 | 源 | 打包目标 | 是否在 asar 内 |
|---|---|---|---|
| worker 产物 | `build/ide/dist/` | `resources/ide/` | 否（extraResources） |
| natives | `build/ide/vendor/` | `resources/ide/node_modules/` | 否（extraResources） |
| 宿主原生 | `*.node` / `*.dll` | `app.asar.unpacked` | 是（`asarUnpack` 通配） |
| 其它二进制 | `resources/bin*/**` | `resources/bin*` | 否（extraResources） |

- `asarUnpack` 只服务宿主 asar 内的原生依赖；**pi-natives 在 `resources/ide/node_modules`，本就在 asar 外，不依赖 `asarUnpack`**。
- `extraResources` 的 `to: ide/node_modules/` 是对 `node_modules` 目录名过滤的规避（`bundle-ide-tool.mjs:273-274` 注释已说明）。
- `package-resources-manifest.cjs` 中 `ide.vendor.requiredFiles: []`（不校验具体文件名），`ide.worker.requiredFiles: ['ide-tool-worker.js','ideTabWorkerEntry.js']`。

### 5.2 运行时二次解析

`piNativesVcs.prepareRuntimeEntry` 会把 `pi-natives` JS 包复制到 `userData/native-runtime/pi-natives-module/@oh-my-pi/`，并把平台 leaf 以 directory junction/symlink 复用；随后 `dynamicImport` 真实 ESM 入口。故：

- 安装目录只需 `resources/ide/node_modules/@oh-my-pi/{pi-natives,pi-natives-<tag>}` 完整存在。
- 复制时跳过 `.node`（插件由 leaf 目录提供），版本戳校验仍在 leaf `.node` 上执行。
- macOS/Linux 上 `symlinkSync(..., 'junction')` 的 `type` 被忽略，创建普通符号链接，可正常工作。

### 5.3 校验命令

```powershell
# 矩阵：全平台（CI）/ 当前平台（本机）
node scripts/natives-matrix.mjs --root build\ide\vendor --platform all --check --json
node scripts/natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json

# 打包资源清单
pnpm run check:package-resources
pnpm run verify:desktop-package

# SBOM / 许可证（worker bundle 面，补 R3-09 缺口）
pnpm run sbom
pnpm run deps:license-audit

# native 加载冒烟
pnpm verify:worker-staging -- --version 19.4.0 --no-fallback
```

期望：`natives-matrix` 的 `ok=true` 且三层版本一致；`check:package-resources` 断言 `ide/ide-tool-worker.js`、`ide/node_modules/@oh-my-pi/pi-natives-<tag>/<main>` 存在；`verify-worker-staging` 七阶段全 pass。

---

## 6. 风险

1. **（高）arm64 回退不可用**：19.2.0 leaf 带版本戳 19.2.0，与 19.4.x loader 混装必在 `dlopen` 抛错；当前回退常量与补装分支属「构建期放过、运行期崩溃」，必须删除。
2. **（高）19.4.1 darwin 缺口**：引擎未发布 + `pi-natives@19.4.1` 声明 darwin 却缺失；强行升 19.4.1 会让 macOS `bun install` 缺包、六平台矩阵 fail。
3. **（中）Windows arm64 无法在 x64 宿主验证**：`windows-latest` 是 x64，arm64 addon 只能在 `windows-11-arm` 真实加载；当前 CI 未覆盖 win-arm。
4. **（中）macOS x64/arm64 发布缺口**：`publish.yml` 只出 `mac-arm64`，x64 未构建；且 `notarize=false` 且无签名环境，Gatekeeper 风险。
5. **（中）Linux arm64 发布缺口**：只出 `linux-x64`；arm64 需 arm runner，且 musl 环境不可用。
6. **（中）asar 外的 `.node` 完整性**：natives 走 extraResources，`asarUnpack` 不覆盖；需在打包后用 sha256 清单/矩阵校验防止拷贝不完整。
7. **（低）`piNativesVcs` 的 `REPAIR_HINT` 与 `worker-staging-core` 默认版本漂移**：升级 $V 时必须同步，否则错误提示与验证默认值误导。
8. **（低）主进程与 worker 双链路加载同一 addon**：两条链路各自 `dlopen` 同一 `.node`，版本必须一致；任何一处打包了旧 leaf 都会导致其中一条链路失败。

### 6.1 本轮无法验证项

- 19.4.0 真实 `bun install`（会改 `build/ide`/`bun.lock`）与六平台实机 addon `dlopen`。
- Windows arm64、macOS x64/arm64、Linux arm64 的真实原生加载（无对应架构执行环境）。
- macOS 签名/公证结果与 Gatekeeper 启动。
- AppImage 在目标发行版的 `libfuse2`/glibc 运行表现。
- 19.4.1 的真相（引擎未发布、darwin leaf 缺失），只能等上游发版复测。

---

## 7. 验证分类

### 7.1 本机可验证（win32-x64）

| 项 | 命令 | 期望 |
|---|---|---|
| leaf 可用性 | `npm view @oh-my-pi/pi-natives-<tag>@<ver> version` | 六平台按矩阵表 |
| 构建链 | `node scripts/bundle-ide-tool.mjs` | 矩阵通过 + 握手通过 |
| 矩阵校验 | `node scripts/natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json` | `ok=true`，三层同版 |
| native 冒烟 | `pnpm verify:worker-staging -- --version 19.4.0 --no-fallback` | `native-call` pass |
| loader 版本戳 | 启动 worker / 主进程导入 | 加载成功、无版本戳报错 |
| 打包资源 | `pnpm run check:package-resources` | 必需文件齐全 |

### 7.2 CI 可验证（需对应 runner）

| 项 | runner | 判据 |
|---|---|---|
| 六平台安装/构建 | 六格 runner | `bun install` 成功、leaf 存在 |
| 六平台矩阵 | `natives-matrix --check` | `ok=true` |
| native 加载冒烟 | `verify-worker-staging` | 六平台 `native-call` pass |
| macOS 签名/公证 | `macos-13` + `macos-latest` | `codesign -dv` 通过、`spctl --assess` 通过 |
| Linux 依赖 | `ubuntu-latest` + `ubuntu-24.04-arm` | AppImage 构建成功、aria2 就位 |

### 7.3 需真机 / 人工确认

| 项 | 原因 |
|---|---|
| Windows arm64 原生运行 | 需 ARM Windows 设备或 arm runner 实机 |
| macOS x64（Intel）实机启动 | 需 Intel Mac 验证签名后 Gatekeeper |
| macOS arm64 实机启动 | 需 Apple Silicon 验证公证后启动 |
| Linux arm64 实机（含 musl 对照） | 需 ARM Linux 设备；musl 预期不可用需人工确认 |
| 用户侧更新包安装/回滚 | 需真实安装包与更新通道 |
| 13 步 UI 冒烟 | 需图形环境人工/自动化核对界面完整性 |

---

*证据边界：npm 元数据查询走当前 registry（npmmirror，关键项复测）；二进制版本戳为本地 155 MB addon 字节扫描结果；未运行 install/build/package；本文件为唯一写入的仓库文件。*
