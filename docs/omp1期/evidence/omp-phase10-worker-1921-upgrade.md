# worker 19.2.1 升级说明（P10-01 / W1）

> 分支：`p9gap/11-worker-upgrade`；基线：`b18f3150253e1f02ae608a3398fed5f28810a937`。
> 范围：P1 环境与依赖、P2 代码必改 3 处、P3 测试校准、P4 relay、P5 文档。
> 状态：代码与依赖已落地；实机 relay / 打包 / 全量门禁待主控执行（见 §4）。

---

## 1. 版本矩阵

| 项 | 升级前 | 升级后 | 位置 |
|---|---|---|---|
| 引擎 `@oh-my-pi/pi-coding-agent` | 18.20.2 | **19.2.1** | `build/ide-tool-poc/package.json`（版本唯一源） |
| `pi-natives` | 18.20.2 | **19.2.1**（与 JS 主包同版本） | `build/ide-tool-poc/bun.lock` |
| Bun | 1.4.2 | **1.4.5**（floor 1.4.4） | `scripts/download-binaries.js` |
| `build/ide/package.json` | 18.20.2 | 随 bundle 由 poc 自动同步 19.2.1 | `scripts/bundle-ide-tool.mjs` |
| `engine-version.json` | 18.20.2 | bundle 生成 19.2.1 | `build/ide/dist/`（构建产物） |

说明：`build/ide/` 与 `resources/binaries/` 均在 `.gitignore` 内，由 `bundle-ide-tool` 与 `download-binaries`
在构建时生成，不进入提交；`engine-version.json` 由同一次 bundle 写入，与 natives 天然同版本。

---

## 2. 变更清单

### P1 环境与依赖

- `scripts/download-binaries.js`：`BUN_VERSION` 1.4.2 → 1.4.5，六平台 SHA-256 同步更新。
- `build/ide-tool-poc/package.json` / `bun.lock`：引擎与 `pi-natives` 全量 19.2.1。
- Bun 1.4.5 实测：`bun.exe --version` = `1.4.5`，ZIP SHA-256 校验一致。
- win32-arm64：上游 `pi-natives-win32-arm64` 仅有 19.2.0，`bundle-ide-tool.mjs` 增加暂用 19.2.0 的
  补装分支与显式告警；其余平台必须与 JS 主包同版本。

### P2 代码必改 3 处

- `worker/lspCapability.ts`：`ensureThemeSync` → `ensureTheme`（theme/runtime 契约）。
- `worker/ideToolWorker.ts`：删除 `launch/broker` `tryOld` 兼容层，daemon 只走 `daemon/server`。
- `ideToolVendor.d.ts`：根导出 `ensureTheme` 声明；删除 `launch/broker` 声明；relay 选项与 19.x 一致。

### P3 测试校准

- `scripts/lib/worker-staging-core.ts`：默认目标 19.0.1 → **19.2.1**，默认阻断探测关闭（19.1.0 缺陷已被
  19.2.1 覆盖），回退版本保持 18.20.2。
- `scripts/verify-worker-staging.ts`：帮助文本同步。
- 版本断言/夹具：`worker-staging-core.test.ts`、`engineVersion.test.ts`、`browserRelayRpc.test.ts`、
  `magicEditIntegration.test.ts`、`SettingsExternalCallsPanel.test.tsx`、`e2e-browser/fixtures/browserRelayV2.ts`
  更新为 19.2.1。

### P4 relay

- `worker/browserRelayServer.ts`：`extensionDir` → 隔离 `installRegistryFile`
  （`<userData>/browser-relay/engine-staging/installs.json`）；主 relay 不传 `chatOnly`（传了会关闭 `/ext`，
  浏览器扩展将无法接入）。
- `ideToolVendor.d.ts`：`RelayServerOptions` 与 19.x 一致（`chatOnly`/`onRestart`/`group`/`installRegistryFile`/`log`）。
- `scripts/generate-browser-relay-extension.mjs`：优先读取 19.x 内嵌扩展 `extension.generated.json` 的
  `background.js`，保留旧 `extension-assets` 兼容回退。
  - 注意：19.x 内嵌扩展改为原生消息架构，不再提供 Yuna 扩展依赖的 WebSocket relay 接口
    （`loadSettings`/`ws`/`token`）。脚本检测到接口缺失时**保留现有 relay 后台入口**并显式告警，避免生成
    不可用的扩展后台。

---

## 3. 实测记录

| 项 | 结果 |
|---|---|
| Bun 1.4.5 下载（win32-x64） | SHA-256 `815ab45e…de30` 与官方校验一致 |
| `bun install`（`build/ide-tool-poc`） | 成功，63 包；`pi-coding-agent@19.2.1` + `pi-natives-win32-x64@19.2.1` |
| 19.2.1 包内容核对 | `extension.generated.json` 存在；`extension-assets/` 与 `launch/broker` 已不存在 |
| `daemon/server` | 仍可通过 `./*` 导出解析 |
| `ensureTheme` | 存在于引擎主入口（`src/ui/theme/service.ts`） |

---

## 4. 未验证项（主控执行）

1. `pnpm verify:worker-staging -- --version 19.2.1 --fallback 18.20.2`（handshake / native-call / daemon-entry）。
2. `pnpm run bundle-ide-tool`（19.2.1 产物、`engine-version.json=19.2.1`、vendor natives、握手自检）。
3. `pnpm run typecheck` / `pnpm run lint -- <改动文件>` / `pnpm run rules:check`。
4. Jest：`src/main/utils/ai/tools/ide`、`src/main/utils/aiRuntime/ide/browser`、
   `src/main/utils/nodeServer/server/ideAsync`、`scripts/__tests__/worker-staging-core.test.ts`、
   `check:gates:phase6`。
5. 实机 relay：`/ext` WS 探针、扩展重装后 `versionMismatch=false`、真实浏览器读取冒烟。
6. win32-arm64 打包（本机 win32-x64 无法实测 natives 19.2.0 补装分支）。

---

## 5. 回滚步骤

1. 快路径（产物级）：停应用 → 用升级前备份的 `build/ide/dist` + `build/ide/vendor`
   （或安装目录 `resources/ide/`）整目录覆盖。
2. 慢路径：`build/ide-tool-poc/package.json` 改回 `18.20.2` → 重跑 `bundle-ide-tool` →
   重新打包；`engine-version.json` 与 vendor 由同一次 bundle 生成，保持一致。
3. 环境：如需回到旧 Bun，将 `scripts/download-binaries.js` 的 `BUN_VERSION` 与 SHA 改回 1.4.2 后重下。
4. 禁用带病打包：verify / 握手 / native probe / 实机 ready 任一失败即触发回滚。
