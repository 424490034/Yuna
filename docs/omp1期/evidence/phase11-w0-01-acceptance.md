# W0 验收证据（19.4.0）

> 工作区：`D:\code\me\yuan-platform-wt11\00-integration`（分支 `dev/p14-sync`）
> 基线：`e17b51000`（W0 前置改造）
> 目标版本：`19.4.0`
> 执行时间：2026-12-03

## 1. 全平台 native matrix

命令：

```powershell
node scripts/natives-matrix.mjs --root build/ide-tool-poc --check --json
```

结果：`ok=true`，六平台均 `19.4.0`：

| 平台 | leaf 版本 | 状态 |
|---|---|---|
| win32-x64 | 19.4.0 | pass |
| win32-arm64 | 19.4.0 | pass |
| darwin-x64 | 19.4.0 | pass |
| darwin-arm64 | 19.4.0 | pass |
| linux-x64 | 19.4.0 | pass |
| linux-arm64 | 19.4.0 | pass |

前置：`build/ide-tool-poc` 执行 `bun install --frozen-lockfile --ignore-scripts --os "*" --cpu "*"`，安装全部平台 optional leaf。原始输出见 `phase11-w0-02-natives-matrix.json`。

## 2. worker staging 完整验证

命令：

```powershell
pnpm verify:worker-staging -- --version 19.4.0 --bun <bun-1.4.5> --evidence docs/omp1期/evidence/phase11-w0-02-verify-worker-staging
```

结果：`exit=0`；`prepare / install / natives / build / handshake / native-call / daemon-entry` 全 pass；`回退 18.20.2: 通过`。
证据：`phase11-w0-02-verify-worker-staging/omp-p3-01-worker-staging.md`。

## 3. 13 步冒烟

命令：

```powershell
node scripts/smoke-13/run.mjs
```

结果：`pass=10 fail=0 skip=3 cleanup=ok`，`exit=0`。

| 步骤 | 结果 |
|---|---|
| 01 启动 | pass |
| 02 首轮 | pass |
| 03 流式 | pass |
| 04 搜索 | pass |
| 05 Git | pass |
| 06 设置 | pass |
| 07 LSP | skip（未安装 TypeScript 语言服务） |
| 08 终端 | pass |
| 09 relay | skip（浏览器扩展未安装） |
| 10 审批 | skip（写工具被自动放行策略覆盖，文件已成功落盘） |
| 11 压缩 | pass |
| 12 长会话 | pass |
| 13 退出 | pass |

首次运行步骤 10 失败，根因为工作区缺少 `resources/binaries/win32-x64/.bun-version`（只复制了 `bun.exe`）；补齐 bundled binaries 后写工具恢复正常。该问题属本地 worktree 环境准备，不是 W0 代码回归。
证据：`phase11-w0-03-smoke-13/report.json`。

## 4. SBOM

命令：

```powershell
pnpm sbom
```

结果：`[sbom] worker/native 依赖 66 条`；`[sbom] 已生成 955 个依赖包条目`。产物 `build/legal/sbom.spdx.json` 已包含：

- `@oh-my-pi/pi-coding-agent@19.4.0`
- `@oh-my-pi/pi-natives@19.4.0`
- 六个 `@oh-my-pi/pi-natives-*` leaf
- `puppeteer-core@25.18.1`

## 5. Rust 工具链

命令：

```powershell
pnpm rust:check
```

结果：`exit=0`；通道 `nightly-2026-11-08`，rustc `1.102.0`，cmake/ninja 均定位到 Visual Studio 2022 BuildTools。文档见 `24-Rust工具链固化.md`。

## 6. 门禁

| 门禁 | 结果 |
|---|---|
| `pnpm exec jest scripts/__tests__/{worker-staging-core,natives-matrix,rust-toolchain,sbom-groups,sbom-worker}` | 5 套件 / 26 用例通过 |
| `pnpm run typecheck` | exit 0 |
| `pnpm run rules:check` | 通过 |
| `pnpm run check:wiring` | exit 0 |
| `git diff --check` | 通过 |

## 7. 备注

- `build/ide`、`build/legal`、`resources/binaries` 均为 gitignored 本地产物。
- LSP/relay 两项需要外部组件，按冒烟脚本设计保留手工步骤；审批项因自动放行策略跳过，文件写入链路已验证成功。
