# CUA 宿主落点与集成方案

- 配套：[README.md](./README.md)（结论与路线）、[capability-matrix.md](./capability-matrix.md)（协议与服务契约）
- 版本路线已定：**全量升级到上游同线**（Sir 已批准，允许改 lock）；本文按该路线写落点
- 说明：只列「要改哪里、改成什么语义、怎么验」
- 当前状态：**已落地并完成 Windows 实机验收**（宿主接线、渲染层垫片、原生 helper 构建与打包落位均完成；macOS 原生构建与实机验收待签名身份与 Mac 环境）

---

## 一、为什么必须升级（旧包实测差距）

对本仓升级前基线 `node_modules/@deepseek-ai/dsh-cua@0.2.3-alpha.3` 做静态探测，与上游新线逐项对比（升级后状态见 §五）：

| 能力面 | 旧包（0.2.3-alpha.3） | 上游新线 | 影响 |
|---|---|---|---|
| `cua/operation-submit` 事件 | ❌ 无 | ✅ | 没有它，窗口预览与动画**没有任何触发源** |
| `cua/operation-prepare` 事件 | ❌ 无 | ✅ | 没有它，无法在输入落地前摆位 |
| `app-cast`（窗口预览） | ❌ 包不存在 | ✅ 独立包 | 预览能力整体缺失 |
| `cua-animations`（边框/指针） | ❌ 包不存在 | ✅ 独立包 | 动画能力整体缺失 |
| `cua-bundle` 组合行 | ✅ 存在（4 行） | ❌ 已删除并入 `cua`（`runtime-group`） | 行装载方式不同 |
| 设置卡片 `plugins.item` | ❌ 客户端未注册 | ✅ `ui-cua` | 设置页看不到 CUA 卡片 |
| 开关控件 `plugins.item.control` | ❌ 未注册 | ✅ | 无法启停 |
| 动作行 `tool.call.toolview` | ❌ 未注册 | ✅ key `cua` | 工具调用无专属渲染 |
| 会话活动 `sessionPanelActivities` | ❌ 未注册 | ✅ order 400 | 侧栏无「自动电脑操作」分组 |
| 应用图标/会话应用流 `resources` | ❌ 未注册 | ✅ 两个协议 | 图标与会话应用流缺失 |
| `cuaAccess` Remote 方法 | 9 个 | **15 个** | 缺 `systemInputConfiguration` / `setSystemInputBlocked` / `previewAvailable` / `animationsAvailable` / `sessionAppIcon` / `sessionApps` |
| 技能 `computer-use`（`offerSkill`） | ❌ 无该配置项 | ✅ | 无法给模型注入使用规范 |
| 客户端 locale 命名空间 | 无（字典内联） | `cuaPermissions` / `cuaActions` / `appCast` | 文案体系不同 |

结论：**停在旧包等于只能拿到「授权 + 原生操作」的骨架，UI 与两条旁路全部缺失**。这也是路线 A 的硬依据，不只是「版本一致性」问题。

---

## 二、层与落点总览

```
┌─ 主进程 ───────────────────────────────────────────────────────────┐
│ ① 行装载   cordisBundleOverlay.ts / cordisBundleMount.ts            │
│ ② 服务面   cordisHostServiceMount.ts / cordisServiceCatalogExtra.ts │
│ ③ 旧链下线 chat/capabilityToolsCore.ts / ideChatService.ts          │
│ ④ 数据面   nodeServer/consts/router.ts + router/ideAsync/           │
│ ⑤ 原生     native-build / helper 产物 / package.json extraResources │
│ ⑥ MCP 出口 cua-mcp 独立 profile 入口（stdio，非宿主行）             │
└────────────────────────────────────────────────────────────────────┘
┌─ 渲染层 ───────────────────────────────────────────────────────────┐
│ ⑥ 运行时   extensions/dshRuntime/{dshContextShim,dshModuleRegistry} │
│ ⑦ 槽位     extensions/pluginSlotAliasMap.ts                         │
│ ⑧ 设置     components/settings/**                                   │
│ ⑨ 样式     features/yuna/styles/index.css（--void-*）               │
└────────────────────────────────────────────────────────────────────┘
```

---

## 三、主进程落点

### 3.1 行装载（①）

| 文件 | 现状 | 要做什么 |
|---|---|---|
| `src/main/utils/aiRuntime/ide/plugins/cordis/services/cordisBundleOverlay.ts` | `composeBundleRows()` 按 row id 覆盖；未含 CUA 行 | 追加 CUA 组（要么整体放行 `@deepseek-ai/dsh-cua/runtime-group`，要么逐行放行）；`workflow-ptc` 已禁，`ptc-runtime` 保持启用 |
| 同上 | `agent-preset-registry`、`tool-registry-ptc` 在官方 base 里就是 `disabled: true`（`dsh-base/cordis.patch.yml:176-178,539-541`） | **P1 阶段先不启用**：CUA 走 `agentPreset: false`，只用 raw `cua`，避免引入 PTC 依赖链 |
| `.../services/cordisBundleMount.ts` | `mountBundleRows()` 支持按行 `loader.create` | 复用即可；新增「CUA 行必须在 provider 行之前」的顺序约束 |
| `.../cordisRuntime.ts` | `insertPlugin` / `listMissingInjectedServices` | 直接用现有诊断：`computerUse` 缺失会在日志里显式列出 |

顺序约束（来自 `cua/src/runtime-group.ts` 与 `cua-windows/src/index.ts:32`）：

```
cua-provider-registry（提供 computerUse）
   → cua-windows（inject: computerUse, tools, systemPrompt, subprocess, agents）
       → frame-forwarding（像素通道，仅预览需要）
       → app-cast（inject: sharedTexture, frameForwarding…）
       → cua-animations（独立，缺可执行文件即静默降级）
   → ui-cua（客户端 bundle，只依赖 remote/slots/locale/configForms/shortcuts）
```

`cua-windows` 的 `inject` 里 **`subprocess`、`agents`、`systemPrompt`、`tools` 本仓都已挂载**（`cordisServiceCatalog.ts:30-145`），唯有 `computerUse` 需要新行提供。

### 3.2 服务面（②）

| 服务 | 落点 | 说明 |
|---|---|---|
| `computerUse` | **由 `cua-provider-registry` 行提供**，宿主不要自己实现 | 它的语义是「单 provider 槽 + 重复注册抛错」，宿主自实现会与官方行抢注 |
| `cuaAccess` / `cuaPrograms` | 由 `installCua()` 提供 | 宿主无需挂载，只需保证 `configEditor` 存在（`setSystemInputBlocked` 依赖它写配置） |
| `configEditor` | 官方行在 base 中 `disabled: true`（宿主自研等价实现接管） | **这是 CUA 的关键前置**：`systemInputConfiguration().writable`、`setSystemInputBlocked`、`enablePersistentPtc` 全走 `ctx.get('configEditor')`。宿主必须提供一个满足 `entries()` / `edit(entry, fn)` 的等价面 |
| 目录分级 | `cordisServiceCatalogExtra.ts:85-87` | `computerUse` L3→L1；`cuaAccess`/`cuaPrograms` L3→L1；`providedBy` 从 `experimental/cua` 改为 `computer-use/cua` |

> `configEditor` 是升级后最容易漏的前置：缺它不会让插件不激活（不写在 `inject` 里），但设置页的开关会全部变成「不可写」，表现为「开关灰掉、点不动」。这是必须在 P2 前解决的。

### 3.3 旧链下线（③，已定）

**决策：自研 `computer` 工具整链下线，桌面操作唯一实现 = CUA。**完整影响清单、下线顺序、存量迁移见 [legacy-computer-retirement.md](./legacy-computer-retirement.md)，此处只留宿主侧要点。

先纠正早期判断里的事实错误：**自研后端并非「只在 macOS/Linux 有实现」**。

| 平台 | 自研后端实际能力 |
|---|---|
| Windows | `backends/windows.ts` 只读枚举/截图/AX + `Start-Process` 开应用；输入控制走 `inputWorkerProcess.ts` 拉起的常驻 PowerShell `SendInput` worker |
| macOS | `backends/macos.ts` + `macosAx/macosCapture/macosInput`，完整 |
| Linux/Wayland | `backends/linux*.ts` / `wayland*.ts`，含 PipeWire 截图探测 |

所以下线理由不是「旧的不堪用」，而是两套实现同时在线会持续制造四类分裂：模型选错工具、两套授权语义（`capabilityGateCore` vs CUA 审批链）、两套坐标与快照口径（无 `WINDOW_CHANGED`/`STALE_SNAPSHOT`）、两套可视化（CUA 有预览/动画/会话活动，旧的没有且不该再补）。

宿主侧必须处理的三个硬点：

| 硬点 | 为什么 | 怎么做 |
|---|---|---|
| `noUiRuntime` 派生 | `ideChatService.ts:19564` 当前是 `!(browserEnabled && computerEnabled)`；下线后 `computerEnabled` 恒 `false`，会让**所有会话**被判为「无 UI 运行时」，静默改掉一整段提示词行为 | 改为由 CUA 可用性（`ui-cua.enabled` && provider 就绪）驱动 |
| 存量设置迁移 | 老用户 `capabilities.computerEnabled=true`，升级后若不迁移，桌面上能力会凭空消失 | 迁移为 `ui-cua.enabled=true`，旧键只读保留 |
| 历史消息渲染 | 老会话里已有 `computer` 工具调用；渲染表里没这个工具时按名查组件会抛错 → 整段会话白屏 | 渲染层对「已下线工具」走通用工具卡片兜底 |

下线顺序固定为「先接后断」，不能先删再补：CUA 在线（P1）→ 开关归一 → 提示词切换 → 工具下架 → 代码删除 → 测试清理。

### 3.4 数据面（④）

渲染层要用 `cuaAccess` 的 15 个方法 + `sessionApps` 流。落点：

| 项 | 要做什么 |
|---|---|
| `nodeServer/consts/router.ts` | 新增 `IdeCuaRpc = '/ide/cua/rpc'`（对齐 `IdeBrowserRpc = '/ide/browser/rpc'` 的命名） |
| `nodeServer/router/ideAsync/index.ts` | 注册 `[NodeIPCServerUrl.IdeCuaRpc]: ideCuaRpc` |
| `nodeServer/server/ideAsync/cuaRpc.ts` | 新建 handler：`LogicFuncProps<Req, Resp>`；`action` 白名单 + `args` 数组，与 `browserRpc.ts` 同形态 |
| 流式部分 | `sessionApps` / 预览帧**禁止**走 SSE / 长轮询：主进程用 `webContents.send` 推帧，渲染层 `ipcRenderer.invokeMessage` 订阅；广播用 `broadcastToYunaWindows`（`src/main/utils/routerWin/ide/yunaAppWindow.ts:989`） |

`sessionApps` 是 `@Remote({mode:'stream'})`，必须按「订阅 + 首帧全量快照」实现：订阅建立后主动拉一次全量，消除「订阅前已发生的变更」竞态。

### 3.4b 对外 MCP 前端落点（`cua-mcp`，在范围内）

`cua-mcp` 不是一行插件，而是**独立 profile 应用**（详见 [capability-matrix.md](./capability-matrix.md) §十三）。本仓要落三样：

| 项 | 做法 |
|---|---|
| 包清单闸门 | `scripts/sync-dsh-host-packages.mjs` 的 `EXCLUDE` 目前排除 `dsh-cmdline`（`/^@deepseek-ai\/dsh-(web|web-app|web-frontend|headless|hmr|cmdline)$/`）。`cua-mcp` 的 `parseCmdline` / `exitOnStdinEnd` / `internals` 全来自该包 → 必须从排除表里放开 `cmdline`，否则运行期 `require` 失败 |
| `profileContext` 服务 | 核对本仓 cordis 宿主是否提供同名服务；缺失则前端在 `appReady` 后取不到 profile 上下文 |
| 独立启动入口 | 需要产出可被外部 MCP 客户端配成 `command` 的入口（打包态放 `resources/binaries/`），stdout 只输出 JSON-RPC |

权限口径：默认 `consent: 'elicit'`（每个授权请求转成 MCP 表单问客户端用户），`consent: 'allow'` 仅限用户显式配置。

### 3.5 原生与打包（⑤）

| 产物 | 上游来源 | 本仓落点 |
|---|---|---|
| Windows provider helper | `cua-windows/native`（C#，`.NET 10`）→ `native/bin/win-<arch>/dsh-cua-windows.exe` | 预编译产物放 `resources/binaries/win32-<arch>/`，`build.win.extraResources` 映射到 `binaries/`；用户机器无 SDK，**禁止运行时现编译** |
| macOS provider helper | `cua-macos/native`（Swift）→ 已签名 `.app` + companion 进程 | `resources/binaries/darwin-<arch>/`，`build.mac.extraResources` 映射；**必须签名 + 公证**，否则 TCC 拒绝（`NATIVE_APPLICATION_REQUIRED`） |
| animator | `cua-animations/native/bin/<platform>-<arch>/dsh-cua-animator(.exe)` | 两平台各一份；缺失时代码会自动静默降级，不会崩 |
| app-cast helper | `app-cast/src/host/helper.ts` 拉起的子进程 | 同上 |
| 资源校验 | — | `scripts/package-resources.cjs` / `check:package-resources` 加入四类产物校验（存在性 + 可执行位 + 版本戳），按平台分组 |
| 配置注入 | `helperPath` | 打包态通过 `helperPath` 指向 `process.resourcesPath` 下的产物；dev 态可留空走默认路径 |

打包态必须验证的两条：

1. **`helperPath` 解析在 `app.isPackaged` 分支下指向 `process.resourcesPath/binaries/...`**，而不是 `node_modules`——`node_modules` 在打包产物里被 asar 打包，可执行文件无法直接 spawn。
2. **macOS 上 `.app` 的签名身份要与主应用一致**（同 Developer ID、同 team），否则 TCC 授权会记在主应用而非 helper，表现为「主应用有权限、操作仍被拒」。

---

### 3.6 GUI 预设子代理（方案 B：结构化 gui_* 工具面）

- 目标：`builtin:cua` 子代理改用 13 个结构化 GUI 工具（`gui_observe/gui_zoom/gui_click/gui_right_click/gui_double_click/gui_drag/gui_scroll/gui_key/gui_type/gui_set_value/gui_list_windows/gui_desktop/gui_launch`）操作桌面应用；模型工具面隐藏原生 `cua` 与 `cua_run_code`。
- 官方机制（源码核对）：preset 插件（`@deepseek-ai/dsh-agent-preset`）经 `bindScopeParent` 使 preset scope 成为 agent scope 的**父链**（子继承父，父不见子）；preset 子插件只允许 `ctx.tools.register`（根域服务发布抛 `Preset services require isolate realms`）。官方 cua provider 按 `composedPreset(agent.ctx) === config.agentPreset` 判定 raw 模式，并为该 agent 在其子 scope 注册原生 `cua`（供 gui_* 工具嵌套 `tools.execute` 调用）。
- 落点：

| 组件 | 职责 |
|---|---|
| `gui/guiToolCore.ts` | 快照/token（e1…）/TTL/元素树解析/zoom 坐标换算 |
| `gui/guiToolDefs.ts` | 13 个工具定义（bound-call 风格；结果映射与错误透传） |
| `gui/guiPlugin.ts` | 装配层：fail-closed 探测（`tools.get+execute`、`ctx.tools.register`、`ctx.computerUse.providerName`）后在 preset scope 注册 13 工具 |
| `gui/guiToolsBuiltin.ts` | `cordis:gui-tools` builtin 注册器（行名解析；宿主依赖经 resolveHost 注入） |
| `services/cordisBundleOverlay.ts` | 启用 `agent-preset-registry` 行（`default: 'gui'`）+ `preset-gui` 额外行 + cua provider 行注入 `agentPreset: 'gui'` |
| `cordisRuntime.ts` | `registerGuiToolsBuiltinSafe`（mountDshHostServices 后注册；sharp 裁剪实现；dispose 复位） |
| `services/dshSessionCompat.ts` | `mountDshAgentGuiPreset`（官方 agentPresets.mount 绑定任务门面 scope）与 `readDshAgentComposedPreset`；scope 锚点注入面含 `agentPresets` |
| `chat/ideChatService.ts` | 子代理路径：`builtin:cua` 任务 → 按 `task.id` 门面 + 预设挂载 + `guiPresetAgent` 标记（官方工具按任务门面列出/执行/落会话） |
| `services/cordisOfficialToolBridge.ts` | `listOfficialAgentTools` 对 GUI 预设会话过滤 `cua`/`cua_run_code`（模型只见结构化面） |
| `subagents/builtinAgents.ts` | `CUA_INSTRUCTIONS` 重写为 13 工具操作纪律 |

- 数据流：`gui_launch` → `gui_list_windows` → `gui_observe`（token 列表 + snapshotId）→ `gui_click`（element token 或 point+zoomId）→ 官方 cua 原生执行 → 结果/错误码映射回模型。
- 错误码：`STALE_SNAPSHOT`（token 过期，重新观察）/ `UNKNOWN_ELEMENT` / `UNKNOWN_ZOOM` / `INVALID_REGION` / `INVALID_ARGUMENT` / `NATIVE_FAILED` / `CROP_UNAVAILABLE`（sharp 缺失）/ `NO_AGENT`。
- 前置条件：设置页 ui-cua 启用（provider 行激活 → `computerUse.providerName` 就绪）；未启用时 gui-tools 插件激活 fail-closed（告警跳过，GUI 工具不注册）。

---

## 四、渲染层落点

### 4.1 运行时垫片（⑥）

`src/renderer/packages/ide/src/features/yuna/extensions/dshRuntime/dshContextShim.ts` 现状与缺口：

| 服务 | 现状 | 要做什么 |
|---|---|---|
| `slots` | ✅ `inject` / `register`（含 keyed 词表） | 补 `plugins.item.control` 词条 |
| `locale` | ✅ `register(ns, dicts)` | 无 |
| `remote.$mount` + `remote.<ns>` | ✅ 经 `cordis:remoteCall` 调到主进程 cordis root ctx | 新增 `cuaAccess` 命名空间映射到 `IdeCuaRpc` |
| `configForms` | ✅ | 需保证「写入中 / 不可写 / 失败回滚」三态真实可用 |
| `sessionPanelActivities` | ✅ hub 已实现（`:770,1161`） | **补渲染消费点**（当前无人读 `entries()`） |
| `resources` | 🕳️ 不存在 | 二选一：补一个最小 `register(protocol, provider)` 垫片，或改 CUA 客户端走 `cuaAccess` 直连 hook |
| `pluginNavigation` | 🕳️ 不存在 | 映射到本仓设置页深链（`openItem('ui-cua')` → 打开设置并定位 CUA 卡片） |
| `shortcuts.runtime` | 🕳️ 不存在 | 本仓恒为桌面壳，返回 `'desktop'` |
| `connection` | ⚠️ 空对象 `{}`（`:914`） | CUA 客户端监听 `connection/reset` 做刷新；需要提供 `generation` 语义，至少要在重连时发一次该事件 |
| `sidebarRight.mounted` | 🕳️ 降级 | 预览订阅条件是「连接可用 && 侧栏已挂载会话」，本仓需给出等价判定 |
| `frameForwarding` | 🕳️ 不存在 | 预览必需：本仓等价物 = IPC 推帧 + `<canvas>`/`<video>` 挂载 |

`dshModuleRegistry.ts` 需要补的模块映射。先看官方 CUA 客户端**真实的运行期 require 面**（对发布产物 `@deepseek-ai/dsh-cua@0.3.0-rc.2` 的 `lib/client.js` 做 `require(...)` 扫描，结果只有 6 项）：

| 模块 | 现状 | 结论 |
|---|---|---|
| `react` | ✅ | 无 |
| `react/jsx-runtime` | ✅ | 无 |
| `zod` | 🕳️ **未注册** | `require('zod')` 直接抛错 → 整个 CUA 界面不激活（根仓库已有 `zod@4.6.7`，直接映射即可） |
| `@deepseek-ai/cordis` | ✅ 通过共享依赖解析 | 需确认客户端只用到 `Service` 基类语义 |
| `@deepseek-ai/dsh-client-store` | ✅ 映射为等价实现（`:116`） | 官方只消费 `createSnapshotStore` 一个导出，需核对 `getSnapshot/subscribe/update` 语义 |
| `@deepseek-ai/dsh-client-ui-primitives/client` | 🕳️ **只映射了无后缀键**（`:113`） | 子路径未命中 → 同样抛错；需加 `/client` 别名指向同一模块 |

> `dsh.client.inject` 里那 12 个 `dsh-client-ui-*` 包**不是运行期 require**（对 0.3.0-rc.2 实测确认是声明面），因此不需要把官方 client 包装进渲染层依赖树——现有「空壳占位」策略继续有效。

原语组件面（官方客户端实际取用的键，共 15 个）：

| 类别 | 需要的键 | 本仓现状 |
|---|---|---|
| 组件（6） | `Button`、`DisclosureRow`、`Modal`、`Switch`、`TextShimmer`、`Toast` | 已实现 `Button`、`Modal`；**缺 `DisclosureRow` / `Switch` / `TextShimmer` / `Toast`** |
| 图标（9） | `IconCursorOutlineRegular`、`IconInspectOutlineRegular`、`IconKeyboardOutlineRegular`、`IconLayersOutlineRegular`、`IconScreenshotOutlineRegular`、`IconSettingsOutlineRegular`、`IconSparkleRegular`、`IconWarningOutlineRegular`、`IconWindowOutlineRegular` | **全部缺失** |

`dshPrimitives.tsx` 当前对未知键走 Proxy 回落「渲染 `null` 的诊断占位」——这保证了不崩，但**视觉上是白块**。要达成「用户看不出差别」，这 15 个键必须逐一给真实实现（可基于 antd + `--void-*` 令牌，尺寸/间距按官方 CSS 对齐）。

`dshClientStoreBridge.ts` 需要确认的导出：`createSnapshotStore`（官方 CUA 只消费这一个）。

### 4.2 槽位（⑦）

`pluginSlotAliasMap.ts` 词表追加 `'plugins.item.control'`（当前 `:178-190` 的插件管理面里只有 `plugins.item`，没有 `.control`）。

`tool.call.toolview` 已重定向到 `chat.message.after`（`:81`）——这意味着 CUA 的动作行会渲染在消息之后，而不是「工具调用原位」。两种处理：

1. 接受重定向（改动最小，但动作行与其它工具卡片不同位）；
2. 为 keyed toolview 增加真正的原位渲染出口（改动大，但视觉一致）。

P3 阶段先按 1 落地，验收时再决定是否需要 2。

### 4.3 设置面（⑧）

| 文件 | 要做什么 |
|---|---|
| `components/settings/SettingsCapabilityPanel.tsx` | 现有「电脑操作」开关（`capabilities.computerEnabled`）改为与新 `ui-cua.enabled` 同源；面板内嵌 CUA 详情区（权限状态 / 已保存应用 / 撤销 / 重新申请 / 预览与动画开关） |
| `components/settings/external/SettingsExternalCallsPanel.tsx` | 同一开关的第二入口，必须同步 |
| `components/settings/settingsDomains.tsx` / `settingsDomainStore.ts` / `settingsDomainTypes.ts` | 若新面板独立成域，需接入 |
| `hooks/useSettings.ts:524,853` | `persistDomainDebounced('capabilities', …)` 扩展到 CUA 字段 |
| `i18n/messages.zh-CN.ts` / `messages.en.ts` | 新增文案；沿用 `cuaPermissions` 的 8 语言键结构可减少翻译量 |

权限页必须实现的三态（来自上游 `controller.ts` 的串行化语义，不要简化）：

1. 每项查询独立 `{value, busy, error}`；
2. 动作串行执行（一次只允许一个写操作在飞）；
3. 过期响应丢弃（新请求发出后，旧响应不得写回状态）。

### 4.4 样式（⑨）

这里不走「重写为 styled-components」的路线——那必然产生视觉差异，与「毫无二致」目标冲突。正确做法是**保留官方 CSS Modules 原样渲染，只补一层令牌桥接**：

- 官方组件的样式由包内 CSS Modules 自带（随客户端 bundle 的 `meta.stylesheets` 注入），本仓不接管；
- 需要做的是在渲染层根作用域把 `--dsw-*` / `--ds-*` 映射到本仓 `--void-*`，明暗两套都要有值，否则官方组件会落到「无令牌 → 浏览器默认色」；
- 需映射的令牌：`label-primary/secondary/tertiary`、`state-warn-*`、`state-error-primary`、`settings-card-stroke/fill`、`border-l1/l2`、`bg-layer-2`、`radius-lg/sm/panel`、`elevation-prominent/panel`、`transition-duration-fast/slow`；
- 桥接层作用域要收窄（只包住 CUA 浮层/卡片根节点），避免污染宿主其它区域；
- z-index 预算：预览层在上游是 **65**（60 侧栏浮层 / 70 抽屉 / 1000 模态 / 1100 菜单）。本仓需先确认自己的层级表，再定预览层数值，避免盖住 Modal 或被 Drawer 盖住；
- 面板定位是官方允许的唯一内联几何（`left/top/width/height/z-index`），属几何数据而非样式，不需要改；
- 平台钩子：官方依赖 `html[data-platform='darwin']`、`[data-windows-titlebar]`、`[data-fullscreen]` 与 `--dsh-windows-titlebar-height`。本仓自定义窗口模型需提供等价属性与「标题栏高度」测量，否则预览面板会压到标题栏下面、手势会被窗口拖动区吞掉；
- 字体与字重：官方用 `--dsw-*` 字号令牌，桥接到本仓 `FontSize.ts` / `FontWeight.ts` 的取值，避免中文场景下字间/行间粘连。

---

## 五、差距矩阵（当前状态）

| # | 能力 | 本仓现状 | 剩余缺口 | 规模 |
|---|---|---|---|---|
| 1 | 依赖版本 | 已完成：`@deepseek-ai/*` 主体 `0.3.0-rc.2`（273 包），框架包走各自稳定线，`node-addon-system` 保持 `0.1.2` | 无 | 大 |
| 2 | CUA 行装载 | 已完成：`ui-cua` 开关行 + `cua-runtime` 组行，子行带 `inject:['cuaEnabled']` | 无 | 中 |
| 3 | `computerUse` 单槽 | 已由官方 `cua-provider-registry` 行提供 | 无 | 小 |
| 4 | `configEditor` 等价面 | 已具备宿主实现，满足 `entries()` / `edit()` | 无 | 中 |
| 5 | 原生 helper 三产物 | Windows `win32-x64` 已构建并打包（`cua-windows` / `cua-animations` / `cua-app-cast`）；macOS 产物待签名环境 | macOS 原生构建与签名 | 大 |
| 6 | 应用授权 UI | 已接入官方客户端 bundle 与审批卡判别 | 无 | 大 |
| 7 | 系统输入审批 | 已接入 `userQuestions` 通道 | 无 | 中 |
| 8 | 设置卡片与开关 | 已落地：`plugins.item` / `plugins.item.control` 槽位 + `ui-cua` 行配置持久化 | 无 | 中 |
| 9 | 动作行 | 已落地：`tool.call.toolview` key `cua` + `AgentToolCard` / `toolCallView` | 无 | 中 |
| 10 | 会话面板活动 | 已落地：`dshSessionPanelActivityHub` + `SessionActivityPanel` | 无 | 中 |
| 11 | 资源协议 | 已落地：`dshResourceRegistry` 支持 `cua-app-icon` / `cua-session-apps` | 无 | 小~中 |
| 12 | 窗口预览 | 已落地：`frameForwarding` 通道 + 官方浮层面板 | 无 | 大 |
| 13 | 操作动画 | 已落地：复用 animator 产物 + 偏好开关 | 无 | 中 |
| 14 | 服务目录分级 | 已更新为 L1 并修正 `providedBy` | 无 | 小 |
| 15 | 旧 `computer` 工具链 | 已整链下线；设置迁移、提示词切换、历史渲染兜底已完成 | 无 | 大 |
| 16 | 测试覆盖 | 已补行/服务/协议/RPC/渲染单测 | 持续补齐 | 中 |
| 17 | `zod` 模块注册 | 已注册到 `sharedModules` | 无 | 小 |
| 18 | primitives `/client` 子路径 | 已映射 | 无 | 小 |
| 19 | 原语组件 15 个 | 已补齐（6 组件 + 9 图标） | 无 | 中 |
| 20 | `--dsw-*` 令牌桥接 | 已映射明暗两套并收窄作用域 | 无 | 中 |
| 21 | macOS provider 原生链 | 官方包已安装；Swift helper / 签名 `.app` / 公证 / TCC 实机待 Mac 环境 | 待签名身份与 Mac 环境 | 大 |
| 22 | 对外 MCP 前端 | 已落地：`cua-mcp` 独立 profile 入口与脚本 | 无 | 中 |

---

## 六、升级执行方案（已获批）

### 6.1 前置

- 在隔离 worktree 内执行，避免污染主工作区；升级期间不启动 dev 实例（依赖树变动会触发主进程重建）。
- 记录基线：`pnpm-lock.yaml` 当前 commit、`@deepseek-ai/*` 包数量与版本分布（262 / `0.2.3-alpha.3`）。
- 明确回滚点：升级前打 tag 或记录 commit，失败即整体 `git checkout` 回退，不做局部修补。

### 6.2 版本映射（实测确定）

| 组 | 包 | 目标版本 |
|---|---|---|
| dsh 主体 | 253 个 `@deepseek-ai/dsh-*` | `0.3.0-rc.2` |
| 框架 | `@deepseek-ai/cordis` | `4.2.0` |
| 框架 | `cordis-plugin-group` / `cordis-plugin-include` / `cordis-plugin-loader` | `1.2.0` |
| 框架 | `cordis-plugin-timer` | `1.3.0` |
| 框架 | `@deepseek-ai/cosmokit` | `1.10.0` |
| 框架 | `@deepseek-ai/schemastery` | `3.20.0` |
| 原生 | `@deepseek-ai/node-addon-system` | 保持 `0.1.2` |
| 移除 | `@deepseek-ai/dsh-cua-bundle` | 删除（已并入 `dsh-cua`） |
| 新增 | `@deepseek-ai/dsh-app-cast` | `0.3.0-rc.2` |
| 新增 | `@deepseek-ai/dsh-cua-animations` | `0.3.0-rc.2` |
| 新增 | `@deepseek-ai/dsh-cua-macos` | `0.3.0-rc.2`（平台范围含 macOS，**必装，不再排除**） |

依据：`dsh-cua@0.3.0-rc.2` 的 peer 声明 `cordis ~4.2.0`、`cordis-plugin-loader ~1.2.0`，dep 声明 `schemastery ~3.20.0`、`zod 4.6.6`（本仓 `zod` 已为 `4.6.7`，满足 `^4`）。

补充两条本次实测得到、写进执行步骤前必须知道的约束：

- **`dsh-sdk-client` / `dsh-sdk-protocol` 也要升到 `0.3.0-rc.2`**（本仓为 `0.1.2-rc.1`）。`dsh-sdk-client@0.3.0-rc.2` 硬依赖 `@deepseek-ai/dsh@0.3.0-rc.2`，会额外拉入官方发行闭包；这是避免双实例的必然代价。
- **安装必须显式用 npmjs 源**：`.npmrc` 的 `registry.npmmirror.com` 缺 `@deepseek-ai/dsh-linear@0.3.0-rc.2`（镜像只到 `0.3.0-rc.1`），会直接 `ERR_PNPM_NO_MATCHING_VERSION`。用 `pnpm install --registry=https://registry.npmjs.org`，不要改仓库 `.npmrc`。

### 6.3 步骤

1. **改依赖声明**：按 6.2 逐项替换（框架包换成稳定版，其余 `0.3.0-rc.2`），移除 `dsh-cua-bundle`，加入 `app-cast` / `cua-animations`。
2. **解析依赖树**：`pnpm install --registry=https://registry.npmjs.org --no-frozen-lockfile`，记录 peer 冲突与重复实例（重点看 `cordis` / `schemastery` 是否出现双版本）。
3. **同步包清单**：`scripts/sync-dsh-host-packages.mjs` 的 `DEFAULT_DSH_LINE` 改为 `0.3.0-rc.2` 后重跑，重新生成 `scripts/dsh-host-runtime-packages.json`。**同时要改排除口径**：现有 `EXCLUDE` 里有一条 `/^@deepseek-ai\/dsh-cua-macos$/`（历史上按「win 宿主用不上」排除），平台范围已含 macOS，这条必须删掉，否则 macOS 构建拿不到 provider；另需确认 `dsh-app-cast` / `dsh-cua-animations` 未被任何 `EXCLUDE` 规则误伤。
4. **门禁串行**：`typecheck` → `lint` → `jest` → `build`，逐项通过再下一项；失败即按 6.5 分类处理。
5. **启动探针**：`pnpm start:debug:ide`，确认宿主能起、既有插件无回归、`listMissingInjectedServices` 无新增缺失。
6. **CUA 探针**：先挂 provider 行 + `cua-windows`，用一次 `getCapabilities` 验证原生链路通；不通则先解决 helper，不继续 UI。
7. **界面探针**：补完 3 个致命缺口后，确认 `ui-cua` 客户端 `apply(ctx)` 不抛错且设置页出现卡片。

### 6.4 重点回归面（升级副产物）

| 面 | 为什么 | 怎么验 |
|---|---|---|
| cordis 实例唯一性 | 双版本会导致 `Service` 注册跨实例失效，表现为「服务明明提供了却 `get` 不到」 | 启动后打印 `ctx.get('tools')` / `ctx.get('ptcRuntime')` 是否可用 |
| typert Remote | `cuaAccess` 走 Typert；协议层变动会让 `$mount` 静默失败 | 前端 `remote.cuaAccess.applications()` 能返回 |
| session 事件面 | 会话活动、turn 结束回收都依赖 `session/event` | 轮次结束后预览/动画是否正确回收 |
| 既有 dsh 插件 | 253 个包里被本仓实际使用的子集行为可能变 | 逐一激活现有插件，确认 `registeredSlots` 与贡献数量无下降 |
| 渲染层模块垫片 | `dsh-client-store` 等价实现可能与新版本 API 漂移 | CUA 客户端 `apply(ctx)` 不抛错 |
| 既有插件客户端 bundle | 模块图求值顺序与新 cordis 版本可能不一致 | 现有插件槽位仍能注册（`registeredSlots` 非空） |

### 6.5 失败分类与处置

| 症状 | 可能原因 | 处置 |
|---|---|---|
| `pnpm install` peer 冲突 | 某些包仍依赖旧线 | 记录冲突链；若冲突在未被使用的包上，可用 override 收敛（需再确认） |
| 宿主启动即崩 | cordis 4.2 语义变化 | 先回退，单独读 cordis 迁移说明再分批推进 |
| 服务 `get` 不到 | 双实例 / 服务名改名 | 检查 `node_modules` 是否存在两份；比对官方服务键词表 |
| 插件激活但 apply 不执行 | `inject` 缺失服务 | 用 `listMissingInjectedServices` 精确定位 |
| 前端 `apply` 抛错 `unknown module` | 模块垫片缺项（`zod` / `primitives/client`） | 补 `dshModuleRegistry` 映射，不要改 CUA 源码 |
| 界面能开但大半是空白 | 原语组件回落占位（渲染 `null`） | 按 4.1 的 15 个键逐一实现 |
| 界面颜色异常/刺眼 | `--dsw-*` 令牌未桥接 | 按 4.4 补令牌映射，明暗双查 |

---

## 七、测试清单（jest）

### 7.1 主进程

| 用例 | 断言 |
|---|---|
| `cordisBundleOverlay` 放行 CUA 行 | `composeBundleRows()` 结果含 `ui-cua` 与 provider 行，且顺序正确 |
| provider 行依赖缺失 | 缺 `computerUse` 时 `listMissingInjectedServices` 返回该键 |
| `computerUse` 单槽 | 第二次 `register` 抛错；dispose 后可再注册 |
| 协议严格性 | 多传字段被拒；`relative:true` 时 `x/y` 超 999 被拒 |
| 坐标折算 | 相对坐标折算为像素且 `relative` 被删除 |
| 错误码 | 无截图 → `SCREENSHOT_REQUIRED`；旧 snapshotId → `STALE_SNAPSHOT`；未选应用 → `APP_ACCESS_REQUIRED` |
| 授权复检 | 允许后 `revoke`，再操作 → `APP_ACCESS_REVOKED` |
| 系统输入 | 子代理 → `SYSTEM_INPUT_UNAVAILABLE`；重复请求 → `SYSTEM_INPUT_PENDING` |
| 事件 | 每次请求一次 `submit`；无 prepare 监听者时不带 `prepare:true` |
| RPC | 新路由入参校验；未知 action 被拒；错误码映射到响应 |
| helperPath 解析 | `app.isPackaged` 为真时指向 `process.resourcesPath` |
| `guiToolCore`（方案 B） | 快照解析/token 映射/zoom 坐标换算/TTL 过期报 `STALE_SNAPSHOT` |
| `guiToolDefs`（方案 B） | 13 工具定义形参校验（`INVALID_ARGUMENT`/`INVALID_REGION`/`UNKNOWN_ZOOM`）与结果映射 |
| `guiPlugin`（方案 B） | 缺 tools 服务/缺 register/缺 computerUse 锚点时 fail-closed 且 13 工具不注册；嵌套失败透传 |
| `guiToolsBuiltin`（方案 B） | builtin 注册幂等；无 resolver 跳过；宿主依赖缺失激活抛错 |
| `cordisBundleOverlay`（方案 B） | `agent-preset-registry` 启用行 + `preset-gui` 额外行 + provider 行 `agentPreset:'gui'` |
| `dshSessionCompat`（方案 B） | `mountDshAgentGuiPreset` 无注册表时安全降级；`readDshAgentComposedPreset` 返回 undefined 不抛错 |
| `ideOfficialToolsWiring`（方案 B） | `guiPresetAgent` 交互按任务门面列出/执行官方工具；threadId 恒传落任务命名空间 |

### 7.2 渲染层

| 用例 | 断言 |
|---|---|
| 槽位词表 | `plugins.item.control` 命中；未知槽位被丢弃且不抛错 |
| 设置卡片三态 | 可写 / 写入中（禁用）/ 失败（回滚 + 提示） |
| 审批卡判别 | 单问题 + `cua-app-access` + `approval` 才接管；其它交还下游 |
| 动作行派生 | 49 kind 全部可派生；未知 method 走通用图标 |
| 键位记法 | 平台差异键按规则映射 |
| 会话活动 | 只在 `enabled` 时注册；关闭后 `entries()` 为空 |
| 预览面板 | 关闭后本会话不再重建；失败态有文案与重试 |

---

## 八、实机验收（`pnpm start:debug:ide`）

### 8.1 正向

1. 打开设置 → CUA 卡片 → 启用 → 权限引导弹窗出现 → 「前往设置」跳转正确；
2. 真实模型对话：「打开记事本，输入一段文字，然后截图确认」（**不指定工具名**）；
3. 首次操作弹应用授权 → 允许 → 操作继续；
4. 需要系统输入时弹系统键鼠授权 → 允许 → 输入生效；
5. 观察：动作行显示图标与摘要、展开可见 IN/OUT 与截图；侧栏出现「自动电脑操作」分组；预览面板出现在被操作窗口上。

### 8.2 破坏性

| 场景 | 期望 |
|---|---|
| 流式输出中途停止 | 原生操作不残留；`NATIVE_CLEANUP` 路径不误报 |
| 停止后重试 / 继续 | 不重复派发已完成的输入 |
| 生成一半切模型 / 切会话 | 预览与动画按会话隔离，不串台 |
| 重复点击 / 并发提交 | 同一操作不重复下发（`NATIVE_BUSY` 不应出现在正常路径） |
| 拒绝应用授权 | 模型收到拒绝，不绕过 |
| 撤销授权后继续操作 | `APP_ACCESS_REVOKED`，模型重新选应用 |
| 操作中途移动目标窗口 | `WINDOW_CHANGED`，不误输入 |
| 关闭目标窗口后继续 | 明确失败，不挂起 |
| 两个应用交错操作 | 会话应用活动同时出现两项，图标正确 |
| 空输入 / 超长文本 / 特殊字符 | `typeText` / `paste` 不崩、不截断异常 |
| 锁屏 | `sessionLocked` 反映正确，操作被拒而非静默失败 |
| GUI 预设子代理（方案 B）：「打开记事本输入一段文字」经 builtin:cua 派发 | 模型工具面只有 gui_* 13 个（无 `cua`/`cua_run_code`）；观察→点击→输入按 token 流推进；`ai.log` 出现 `GUI preset 已挂载: preset=gui` |
| GUI 会话 token 过期重试（方案 B） | 首次 gui_click 报 `STALE_SNAPSHOT` 后模型重新 gui_observe 再操作成功 |
| 非 GUI 会话不受影响（方案 B） | 主对话工具面仍含 `cua_run_code`（program 模式），GUI 过滤只作用于任务门面 scope |

### 8.3 记录要求

每轮记录：操作路径、真实模型请求（不含内部协议细节的复述）、UI 状态截图、异常与日志片段（主进程 `ai.log` 的 `[cordis]` 行）。测试后清理测试数据、临时文件、后台进程，确认端口释放。

---

## 九、实施顺序与依赖

```
P0 升级落地与原生链验证
  ├─ 依赖树解析通过（253 → 0.3.0-rc.2，框架包 → 稳定线）
  ├─ helper 能编译出 win-x64 产物并跑通 getCapabilities
  └─ configEditor 等价面核对完成
        ↓
P1 宿主最小闭环（raw cua only, agentPreset:false）
  ├─ 行装载 + 顺序
  ├─ 应用授权（复用 userQuestions）
  └─ 验收：选应用 → 读窗口 → 截图 → 点击 → 再读
        ↓
P2 界面无差别（官方 bundle 原样跑起来）
  ├─ 3 个致命缺口（zod / primitives-client / 15 原语）
  ├─ 5 个缺失服务 + plugins.item.control + 活动消费点
  ├─ 令牌桥接
  └─ 验收：设置卡/权限页/审批卡/动作行 无空白、无错位
        ↓
P3 操作可视化 + 程序化运行
  ├─ 动作行 49 kind
  ├─ 会话活动回收
  ├─ PTC（tool-registry-ptc + agent-preset-registry）
  └─ 验收：启用才出现，轮次结束正确回收
        ↓
P4 预览与动画
  ├─ 帧通道（IPC 推帧，禁长连接）
  ├─ animator 产物 + 偏好开关
  └─ 验收：最多 3 窗、可关闭、可静态化、边框颜色随主题
        ↓
P5 旧 `computer` 工具链下线（先接后断）
  ├─ 开关归一 + 设置迁移（computerEnabled→ui-cua.enabled）
  ├─ 提示词切换 + noUiRuntime 语义重算
  ├─ 工具下架 + 代码删除 + 测试清理
  └─ 验收：老用户能力不丢、老会话历史不白屏
        ↓
P6 对外 MCP（cua-mcp）
  ├─ stdio MCP 前端接线
  ├─ 工具名与上游一致
  └─ 验收：外部客户端可跑 API 参考 → 程序 → 重置
```

P2 与 P3 可并行（互不依赖）；P4 依赖 P0 的依赖解析结果（`frame-forwarding` / `shared-texture` 是否可解析）。
P5 必须在 P1 之后（先接后断），与 P2/P3/P4 无强依赖，但不能早于 P1。
P6 依赖 P3 的 PTC 能力（`cua_run_code` 与 MCP 前端共用同一程序运行时）。

---

## 十、回滚与降级

| 场景 | 降级方式 |
|---|---|
| 升级后宿主无法启动 | 整体回退到升级前 commit；不做局部补丁 |
| 升级成功但 CUA 行报错 | 关闭 `ui-cua.enabled`（默认即关闭），其余功能不受影响 |
| 原生 helper 缺失 | 预览/动画自动静默降级；CUA 操作本身会明确失败并给出 `capture-unavailable` 类文案 |
| `configEditor` 面不完整 | 所有写操作变「不可写」，读操作仍可用；设置页显示只读态 |
| 预览帧通道不可用 | 只关预览开关（`blockPreview: true`），操作与动画照常 |

关键原则：**CUA 整体必须默认可关闭，且关闭后对既有功能零影响**。这也是 `ui-cua.enabled` 默认 `false` 的原因，迁移时必须保留。

---

## 十一、证据索引

- 旧包实测：`node_modules/@deepseek-ai/dsh-cua@0.2.3-alpha.3`（`lib/index.js`、`lib/client.js` 静态探测，见 §一）
- 官方 base 行状态：`node_modules/@deepseek-ai/dsh-base/cordis.patch.yml:176-178,419-420,539-541`
- 上游行顺序：`dsh: packages/computer-use/cua/src/runtime-group.ts`、`packages/bundle/web-app/cua.patch.yml`
- 上游 provider 依赖：`dsh: packages/computer-use/cua-windows/src/index.ts:32`
- 上游 configEditor 依赖：`dsh: packages/computer-use/cua/src/access.ts:181-234`
- 本仓行装载：`src/main/utils/aiRuntime/ide/plugins/cordis/services/cordisBundleOverlay.ts`、`cordisBundleMount.ts`
- 本仓服务目录：`cordisServiceCatalog.ts`、`cordisServiceCatalogExtra.ts:85-87`
- 本仓服务挂载：`cordisHostServiceMount.ts`（`reflectProvide`）
- 本仓渲染垫片：`.../features/yuna/extensions/dshRuntime/dshContextShim.ts`、`dshModuleRegistry.ts:113-129`
- 本仓槽位表：`.../features/yuna/extensions/pluginSlotAliasMap.ts:178-212`
- 本仓 RPC：`src/main/utils/nodeServer/consts/router.ts:1447,1458`、`server/ideAsync/browserRpc.ts`
- 本仓广播：`src/main/utils/routerWin/ide/yunaAppWindow.ts:989`
- 本仓打包：`package.json`（`build.extraResources`）、`scripts/package-resources.cjs`、`resources/binaries/`
