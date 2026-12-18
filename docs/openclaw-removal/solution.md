---
title: 内置 OpenClaw 移除改造方案（前端零耦合 + 后端按引用保留）
workflow: solution
solution_version: 3
status: draft
baseline_ref: 8004cce7c
baseline_branch: vite
audited_at: 2026-12-14
scope: 前端产品耦合全移除 / 后端按引用保留
author: opencode-audit
---

# 内置 OpenClaw 移除改造方案（v3）

> 只读审计 + 正式改造方案，未改任何源码、未 `git add/commit/push`。基线 `vite@8004cce7c`。

## 0. 目标 / 铁律

### 0.1 口径（Sir 两次澄清合并）

1. **前端（桌面渲染层 `src/renderer/src`）对 OpenClaw 的耦合一概移除**——不留任何 OpenClaw 产品 UI/状态/开关，包含壁纸窗口的 OpenClaw 状态。
2. **后端被其它功能引用的模块保留**（即使仍在 `openclaw/` 命名空间）。
3. 保留功能（主 AI、技能管理、MCP、CodeCli、壁纸、远程管理、Super Agent）在对 OpenClaw 去耦后必须**不回退**。

### 0.2 铁律

- **前端零耦合验收**：`git grep -i openclaw -- src/renderer/src` 结果仅允许出现在保留后端的调用点（如 `NodeIPCServerUrl` 常量）且产品 UI 概念为 0；产品词（状态/共享/继承/内置 Skills）不得残留。
- **后端引用可达裁剪**：删除「产品根」后按引用计数删除归零模块，保留仍被引用的。
- **不搬家、不迁凭证**：`getProviderApiKeyFromOpenClaw` 仍被主 AI 引用 → 原样保留（读磁盘 `~/.openclaw/**/auth-profiles`，不依赖 Gateway 进程）。

### 0.3 边界（`packages/ide` 即 yuna / Super Agent）

`packages/ide` 是独立包，是**保留功能**；其文件名含 `openclaw`（如 `openclawModelBridge.ts`、`useOpenClawProviderAccounts.ts`）且调用 `/openclaw/providers/list`、`/openclaw/models/catalog`、`/openclaw/accounts` 等**保留后端**。默认**不修改 yuna**（改名属「去品牌化」另一立项）。此点在 §11 待确认。

## 1. 现状盘点

| 层 | 路径 | 文件 | 行数 |
|---|---|---:|---:|
| 前端产品 UI | `src/renderer/src/features/openclaw` | 390 | 81,354 |
| 引擎运行时 | `src/main/utils/openclaw` | 149 | 35,890 |
| REST server | `src/main/utils/nodeServer/server/openclaw` | 157 | 8,434 |
| REST router | `src/main/utils/nodeServer/router/openclaw` | 17 | 4,899 |
| IPC | `src/main/ipcRenderer/openclaw` | 14 | 2,296 |

## 2. 前端耦合逐文件清单（`src/renderer/src`，必改）

### 2.1 整目录 / 整文件删除

| 文件/目录 | 说明 |
|---|---|
| `features/openclaw/**` | OpenClaw 产品 UI（390 文件） |
| `components/web-browser/**` | 仅产品 App 引用（`WebBrowserAnchor/Host/AddressControl`） |
| `features/manageRemote/apis/openclaw.ts` | 产品状态 API |
| `features/manageRemote/components/ManageMenuBar/OpenClawStatus.tsx` | 产品状态控件 |
| `features/manageRemote/providers/OpenClawStatusContext.tsx` | 产品状态 Provider |
| `features/wallpaper/themes/macos/components/MenuBar/RightSystemStatus/OpenClawStatus.tsx` | **壁纸窗口 OpenClaw 状态（明确移除）** |
| `features/wallpaper/themes/macos/components/MenuBar/RightSystemStatus/ExecApprovalPopup.tsx` | 依赖 openclaw 审批 store 的产品弹层 |
| `features/wallpaper/themes/macos/providers/MacOSOpenClawStatusProvider.tsx` | 壁纸 OpenClaw 状态 Provider |

### 2.2 去引 / 去概念（保功能）

| 文件 | 现状 | 动作 |
|---|---|---|
| `consts/apps.ts:128-133` | 启动器 `OpenClaw` 项 | 删除该项 |
| `consts/windowRouter.ts:16` | `export * from '../features/openclaw'` | 删除 |
| `utils/afApps.ts:23` | `'OpenClaw'` 应用名 | 删除 |
| `features/manageRemote/components/ManageMenuBar/index.tsx`、`ManageRightStatus.tsx`、`providers/index.ts` | 引用 OpenClawStatus/Context | 摘接线 |
| `features/wallpaper/themes/macos/index.tsx`、`providers/index.ts`、`RightSystemStatus/index.tsx` | 引用 OpenClawStatus/Provider/ExecApprovalPopup | 摘接线 |
| `features/ai/pages/SkillManager/**` | `inheritOpenclaw` 开关、`openclaw:getSkillsDir`、`openclaw/apis/skill`（`useSkillSearch/Install/ConfigSet`） | 移除「继承 OpenClaw 内置 Skills」概念，技能列表/搜索/安装/开关改接 `apis/aiRuntime/skillManager`（见 §3） |
| `features/ai/pages/McpManager/**` | `shareWithOpenclaw` 标志、「OpenClaw 共享」徽标、表单开关、`mcpShapeAdapter` | 移除 `shareWithOpenclaw` 全链路（openclaw 已不存在，无共享对象） |
| `apis/aiRuntime/codeCli.ts:355` | 用 `NodeIPCServerUrl.OpenClawWebBrowserOpenExternal` | 改接非产品「外部打开」路由或移除该入口 |
| `shared/types/codeCli.ts` | `CodeCli.OPENCLAW` | 删除枚举项；同步 `main/.../ai/codeCli/runtime.ts` 的 `Exclude` |
| `shared/ide/skillProviders.ts` | `openclaw: 'plugin'` | 删除该 provider 项及优先级 |
| `packages/osa/src/components/IdeImport.tsx:5` | 仅注释提及 openclaw | 改写注释去品牌（rules:check 无溯源词即可） |

> 前端耦合（`src/renderer/src` 对 `features/openclaw` 的 import）改完后必须为 **0**。

### 2.3 不改（保留功能集成）

- `features/ai/yunaPanel/modelBridgePlatform.ts`：经 `packages/ide` 的 `fetchOpenClawModelBridge` 读平台模型，属保留功能链。
- `packages/ide/**`：yuna/Super Agent 本体，默认不动（见 §11-Q1）。

## 3. SkillManager 改接细则（前端去耦关键）

现状（`features/ai/pages/SkillManager`）混用旧 openclaw skill 概念；改接 `aiRuntime/skillManager`：

| 旧 | 新 |
|---|---|
| `useSkillSearch` | `useSkillManagerSearch` |
| `useSkillInstall` | `useSkillManagerInstall` |
| `useSkillConfigSet` | `useSkillManagerSetSkillEnabled` / `useSkillManagerToggle`（如缺 config 字段，新增接口，TDD） |
| `openclaw:getSkillsDir`（IPC） | `useSkillManagerListFiles` + 打开路径接口 |
| `inheritOpenclaw` 开关 | 移除；内置技能改由 skill-manager 的 system/discover 接口呈现 |

同步修改 `SkillConfigModal.tsx`、`useSkillMarket.ts`、`useInstalledSkills.ts`、`SkillInstalledView.tsx`、`index.tsx` 及测试 mock。

## 4. 后端：引用可达裁剪

### 4.1 保留（被非产品功能引用）

| 模块 | 外部引用 | 处置 |
|---|---:|---|
| `openclaw/utils/paths` | 26 | 保留 |
| `openclaw/services/providers/provider-service` | 24 | 保留 |
| `openclaw/utils/logger` | 8 | 保留 |
| `openclaw/services/providers/provider-runtime-sync` | 8 | 保留（裁剪向 Gateway 写操作） |
| `openclaw/shared/providers/{types,registry}` | 7/3 | 保留 |
| `openclaw/services/providers/provider-store` | 5 | 保留 |
| `openclaw/utils/openclaw-auth.ts` | 4（主 AI 直调） | 保留 |
| `nodeServer/server/openclaw/**` 中被 yuna/features/ai 引用的路由子树（providers/models/accounts/skills…） | 视引用 | 保留 |

### 4.2 删除（仅产品使用，动手前确认外部引用=0）

- `main/utils/openclaw/{gateway/**,main/**,approval/**,extensions/**,updater/**,cli-terminal.ts,index.ts}`
- `nodeServer/server/openclaw/` 中仅产品使用子目录（agents/channels/cron/bindings/groupChat/dreaming/devices/imageGeneration/files/gateway/webBrowser…，以引用为准）
- `nodeServer/router/openclaw/**`（若其 URL 全部无人引用）
- `ipcRenderer/openclaw/**`

### 4.3 保留模块的 import 裁剪

被保留模块若 import 已删产品模块（如 `provider-runtime-sync → gateway/manager`），做**单行裁剪/空实现**，签名不变。

## 5. 改造分期

| Phase | 主题 | 依赖 |
|---|---|---|
| P0 | worktree 隔离 + 五道门禁基线 | — |
| P1 | 前端去耦（§2、§3） | — |
| P2 | 后端引用裁剪（§4） | P1 |
| P3 | 引擎接线拆除（main.ts/IPC/路由注册/URL 常量） | P2 |
| P4 | 打包依赖清理（仅删保留代码不再需要的依赖/脚本/资源） | P3 |
| P5 | 测试/文档/门禁收尾 | P4 |

### 5.1 P3 接线拆除要点

- `main.ts`：删 `./utils/openclaw/main` import、`openclawStartup.load()`(:801)、`openclawUpdater`(:1324)
- `ipcRenderer/index.tsx:21`：删 `registerOpenClawIpc`
- `consts/index.ts:235-309`：删 `OpenClaw*` 通道枚举（保留被引用者）
- `startup/mainLazyModulesRegistry.ts`：删 openclaw 启动/退出 lazy 模块
- `nodeServer/index.ts:12`：处理 `setAcpChatServiceMainWindow`
- `router/lazyGroups.ts:137`：删 openclaw 路由组（若 URL 已无引用）
- `nodeServer/consts/{manageApi,router}.ts`：删**不再被引用**的 `OpenClaw*` URL
- `nodeServer/utils/{registerRouter,registerManageApiRouter}.ts`：删 `/openclaw/` 缓存特判

### 5.2 P4 打包依赖

- `package.json`：删 `openclaw`、`@openclaw/*`、渠道插件、`@larksuite/openclaw-lark`、`@tencent*/openclaw*`、`@wecom/wecom-openclaw-plugin`；删 `extraResources: build/openclaw/`、`resources/openclaw-plugins/`；删 `patchedDependencies.openclaw`。
- `pnpm-workspace.yaml` + `patches/openclaw@*.patch`：删。
- 脚本/资源：`bundle-openclaw*`、`openclaw-*`、`patch-browser-hint`、`patch-nsis-extract`、`after-pack` openclaw 段、`resources/openclaw-plugins/**`、`resources/cli/**/openclaw*`、`.gitignore` 的 `build/openclaw*`、`vite.config.ts` openclaw external/worker。
- **例外**：若保留代码仍 `require('openclaw')`（实测 `git grep "require('openclaw')\|from 'openclaw'"`），则该 npm 包保留，仅删分发目录/插件，并在文档记录理由。
- `pnpm install` 重算 lock（不手改）。

### 5.3 P5 收尾

- 删 `tests/rest/openclaw-features.rest-test.mjs`、`scripts/__tests__/openclaw-patch-integrity.test.ts`、endpoints 清单 openclaw 项。
- 更新 `AGENTS.md`/`README.md` 入口描述；`docs/omp1*` 等历史文档保持原样。
- 复用 `scripts/ai-retirement/importGraphCheck.ts` 增加退役门禁：禁止 import 已删产品路径。
- 门禁串行：`lint → typecheck → test → build → rules:check`。

## 6. 风险

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | 前端仍有 openclaw 产品概念残留 | 中 | §2 清单 + `git grep -i openclaw src/renderer/src` 门禁 |
| R2 | 误删被 yuna/features/ai 引用的后端路由 | 高 | P2 import 图 + 逐轮 typecheck，禁止整目录删 |
| R3 | 保留模块含 Gateway 副作用 | 中 | 编译驱动裁剪为空实现 |
| R4 | SkillManager/MCP 去概念后功能缺口 | 中 | TDD 补 skill-manager 接口；MCP 仅删共享标志不影响其它字段 |
| R5 | `require('openclaw')` 残留致依赖不能删 | 中 | 实测按需保留 |
| R6 | 并行会话触发 dev 重启 | 中 | worktree 隔离 |

## 7. 验收标准（DoD）

1. 桌面无 OpenClaw 应用入口；壁纸/远程管理无 OpenClaw 状态；MCP 无「共享给 OpenClaw」；技能管理无「继承 OpenClaw 内置 Skills」。
2. `git grep -i openclaw -- src/renderer/src` 无产品 UI 概念残留（仅允许保留后端调用点）。
3. 保留功能全部可用：主 AI、技能管理、MCP、CodeCli、壁纸、远程管理、Super Agent。
4. Gateway 进程不再启动；产品 REST/IPC 已摘除。
5. 打包产物无 `openclaw/`、`openclaw-plugins/`（若 npm 包仍被 require 另记理由）。
6. 五道门禁全绿 + 新增退役门禁。
7. 实机（`pnpm run start:debug:ide`）正反向验收通过并附档。

## 7.1 打包体积预估（基于 2026-12-12 实测产物）

| 口径 | 当前 | 移除 OpenClaw 后 | 下降 | 方法 |
|---|---:|---:|---:|---|
| 安装包 `Yuna_Setup_0.0.5.exe` | 926.9 MB | ~839 MB | **约 -88 MB（-9%~-10%）** | 对 `resources/openclaw`(268.8MB)+`openclaw-plugins`(219.7MB) 做 xz-LZMA 实测：压缩后 40.4+47.6=88.0MB；NSIS 同为 LZMA solid，量级一致 |
| 安装后目录 `win-unpacked` | 3,365.2 MB | ~2,877 MB | **约 -488 MB（-14.5%）** | `resources/openclaw` 268.8MB + `resources/openclaw-plugins` 219.7MB |
| 构建中间产物 `build/openclaw` | 2,443.2 MB | 0 | **约 -2.4 GB（仅开发/打包机磁盘，非安装包）** | `build/openclaw` 实测（node_modules 2,329MB + dist 114MB） |

**为什么 `build/openclaw`（2.44GB）与安装包内 openclaw（268.8MB）差 9 倍？**

| `build/openclaw` 构成 | 大小 | 是否进安装包 |
|---|---:|---|
| `@openai/codex`（6 平台二进制：win32-x64/arm64、linux-x64/arm64、darwin-x64/arm64） | **1,979 MB** | 否——`after-pack.cjs:815 cleanupBundledCodexRuntime()` 全删（提交 `37d629400`：Codex 改运行时按需安装） |
| 其它跨平台原生（playwright/onnxruntime/sharp/esbuild 等非目标平台） | ~190 MB | 否——`cleanupKnownRuntimeJunk` + `runtimeCopyFilter` 按平台裁剪 |
| win32 运行时（JS + win32 原生）+ `dist` | ~269 MB | 是 |
| 插件 `openclaw-plugins`（dingtalk/whatsapp/feishu/discord/qqbot/wecom…） | 219.7 MB | 是 |

> 即：你在 `build/openclaw` 里「把依赖包都打进去」的 2.4GB，约 **1.98GB 是 6 平台 codex、~0.19GB 是跨平台原生**，打包时已被裁剪，**从未进入安装包**。安装包实际只带 488.5MB。若移除 OpenClaw，安装包只减少这 488.5MB（压缩后 ~88MB）；真正省下 2.4GB 的是 `build/openclaw` 这个**打包中间产物**（dev/打包机磁盘，不是用户安装包）。

- 依据：`release/build/win-unpacked` 实测 `resources/openclaw`=268.8MB、`resources/openclaw-plugins`=219.7MB（dingtalk 140MB、whatsapp 27MB、feishu 21MB、discord 15MB 等）。
- 附加（未计入上表、待确认）：`app.asar.unpacked/node_modules/@wecom` 44.6MB（若确认仅 OpenClaw 用，可再降；若其它渠道用则保留）；`app.asar` 内 openclaw 相关 chunk 与 `openclaw.png` 仅数 MB 级。
- 说明：精确值需实跑 `pnpm run package` 复核，预计安装包落在 **~835~845 MB**、安装目录落在 **~2.87 GB**。

## 8. 审计可复现命令

```powershell
# 前端耦合总览
git grep -l -i openclaw -- src/renderer/src
# 前端对产品目录的 import
git grep -n "features/openclaw" -- src/renderer/src ':!src/renderer/src/features/openclaw/*'
# 后端外部引用（区分保留/删除）
git grep -n "utils/openclaw" -- src ':!src/main/utils/openclaw/*'
# 凭证（保留）
git grep -n "getProviderApiKeyFromOpenClaw" -- src
# 是否仍 require openclaw
git grep -n "from 'openclaw'\|require('openclaw')" -- src
```

## 9. 决策记录

| # | 事项 | 结论 |
|---|---|---|
| D1 | yuna（`packages/ide`）是否去 openclaw | **本轮不动**（Sir 已确认）；去品牌化另立项。保留其 `/openclaw/providers|models|accounts` 调用。 |
| D2 | MCP「共享给 OpenClaw」`shareWithOpenclaw` | 按「直接移除该标志/开关/徽标」处理（openclaw 不存在后无共享对象）。 |
| D3 | SkillManager「继承 OpenClaw 内置 Skills」 | 移除该概念；内置技能改由 `skill-manager` 的 system/discover 呈现。 |
| D4 | 打包遇 `require('openclaw')` 残留 | 允许「保留 npm 包、仅删分发目录与插件」，并在交付说明记录理由。 |
| D5 | 是否复用 `mise-openclaw`(`b1f7fabed`) 打包脚本删改 | 作为 P4 起点复用，再按全量移除补齐。 |

> D2/D3 属「前端去 OpenClaw 产品概念」的直接推论，与 Sir「前端耦合一概移除」一致；如与预期不符请在实施前指出，否则按此执行。
