# CUA（电脑操作）能力搬运方案

- 状态：方案已定稿（路线 = 全量升级 + 完全 parity）；本文档只描述方案与落点，不含实现代码
- 当前进度：宿主接线、渲染层垫片、Windows 原生 helper 构建与打包落位均完成；复杂 WPS 演讲 PPT 的真实 CUA 验收仍未通过；macOS 原生构建与实机验收待签名身份与 Mac 环境
- 范围：把上游 DSH 的 Computer Use / CUA 全量能力搬入本仓，**含 CUA 启动之后的一整条窗口操作链路**（应用选择 → 窗口读取 → 指针/键盘输入 → 截图 → 预览 → 动画 → 会话面板活动 → 权限与同意）
- 当前基线：DSH 源码仓库 `master @ c66d0951286d`（包版本 `0.4.1-alpha.1`）；本文后续 `0.3.0-rc.2` 引用保留为方案期历史
- 术语：`CUA` = Computer Use 能力总称；`provider` = 平台原生提供方（Windows/macOS）；`helper` = provider 拉起的外部原生进程；`旁路` = 消费 CUA 事件做可视化/前端呈现的附加包
- 文档约定：`dsh: <path>` 指上游源码仓库内路径；`<repo>: <path>` 指本仓路径
- 阅读提示：§一、§四、§六保留方案期分析与决策依据；当前落地状态以 §2.2 与各配套文件顶部状态为准
- 最新同步：2026-12-30 已按 `0.4.1-alpha.1` 升级并适配，见 [upstream-0.4.1-alpha.1-sync.md](./upstream-0.4.1-alpha.1-sync.md)。`0.4.0-alpha.1` 记录见 [upstream-0.4.0-alpha.1-sync.md](./upstream-0.4.0-alpha.1-sync.md)；更早的 `0.3.0-rc.2` 基线与 Windows 验收属于方案期历史记录。

配套文档：

- [capability-matrix.md](./capability-matrix.md)：操作协议表、Remote 方法表、客户端注册点、配置项、错误码
- [host-integration.md](./host-integration.md)：宿主/渲染层/原生打包落点、差距矩阵、测试清单
- [legacy-computer-retirement.md](./legacy-computer-retirement.md)：自研「电脑控制」下线清单、下线顺序、存量迁移
- [acceptance-preset.md](./acceptance-preset.md)：仅隔离验收实例启用的原始 `cua` 工具面预设
- [严格 CUA 首次完整产物报告](../reports/2026-12-30-cua-strict-acceptance-result.md)：验收实例中 8 页完整 PPT 的产物、轨迹与效率结论

---

## 一、结论摘要

1. **能力形态是三层 + 一个独立出口**：共享编排层（`dsh-cua`：工具、授权、坐标、截图、程序运行时）+ 平台原生 helper 子进程（`cua-windows` C# / `cua-macos` Swift 签名 `.app`）+ 两条旁路（`app-cast` 窗口实时预览、`cua-animations` 边框与虚拟指针）；另有 `cua-mcp` 作为**独立 profile 应用**把 CUA 暴露成 MCP stdio 服务给外部客户端（与本仓 GUI 内的 CUA 是同名能力的另一入口，不同进程）。窗口操作本身只有 `show`（后台恢复）与 `activate`（前台聚焦），**没有 move/resize**。
2. **协议面可控**：模型可见 25 个方法 + 6 个 native-only 方法；传输是按行分隔 JSON（JSONL）；所有窗口校验失败都有固定错误码（`WINDOW_CHANGED` / `STALE_SNAPSHOT` / `SCREENSHOT_REQUIRED` 等）。见 [capability-matrix.md](./capability-matrix.md)。
3. **本仓宿主侧已补齐接线**：cordis 插件宿主能按包名装载官方行（`<repo>: src/main/utils/aiRuntime/ide/plugins/cordis/cordisRuntime.ts` 的 `loader.create({ name })` + 解析钩子），`tools / systemPrompt / subprocess / agents / attachments / ptcRuntime / userQuestions / approval` 均已挂载；原方案期所缺的 CUA 行、`computerUse` 单槽注册表与原生 helper 产物已按 §二、§五落地。
4. **本仓渲染层已补齐 dsh 客户端运行时垫片**（`<repo>: src/renderer/packages/ide/src/features/yuna/extensions/dshRuntime/`），`slots / locale / remote.$mount / configForms / sessionPanelActivities` 可直接承接 CUA 客户端 bundle；原方案期缺失的 `resources`、`pluginNavigation`、`connection.generation`、`sidebarRight.mounted`、`frameForwarding` 服务与 `plugins.item.control` 槽位均已补齐，客户端可正常激活。
5. **版本路线已裁决**：全量升级到上游同线（`0.3.0-rc.2`），允许改 lock；实测 253/262 个包已有该版本，6 个框架包走各自稳定线，`dsh-cua-bundle` 已删除需移除、`app-cast` / `cua-animations` 需新增——**没有装不上的硬阻塞**（见 §六）。
6. **「无差别」是可达的**：官方客户端 bundle 的运行时 require 只有 6 个模块，走本仓既有模块图机制即可原样运行，**不需要重写 UI**；真正要补的是 3 个致命小缺口（`zod` / primitives `/client` 子路径 / 15 个原语组件）+ 一层 `--dsw-*` 令牌桥接（见 §6.2、§6.3）。
7. **原生产物是第二硬约束，且要做两套**：Windows helper 需 `dotnet publish`（要求 .NET SDK 在 PATH）；macOS helper 必须是已签名 `.app` 并公证（否则 TCC 恒拒，只能跑「能力不可用」降级态）；animator 与 app-cast helper 各自还有独立可执行文件。**平台范围已定为 Windows + macOS 同批**，本仓打包链（`build.extraResources`、`resources/binaries/`）目前没有任何 CUA 产物位置，需要一次性按两平台铺开。
8. **既有 `computer` 工具整链下线**：本仓自研桌面后端（`<repo>: src/main/utils/aiRuntime/ide/computer/`，Windows/macOS/Linux 三平台均有实现，Windows 侧经常驻 PowerShell 输入 worker 做 `SendInput`）+ `ideChatService.ts` 的 `set['computer']` 与新 CUA 在工具名、审批门、设置开关、提示词上都正面冲突。**决策：下线旧链，桌面操作唯一实现 = CUA**；影响清单与下线顺序见 [legacy-computer-retirement.md](./legacy-computer-retirement.md)。

---

## 二、基线核对

### 2.1 上游基线

| 项 | 值 | 证据 |
|---|---|---|
| 源码仓库版本 | `5cbf6b8d61`（`dsh-v0.3.0-rc.2` 同步点） | `git merge --ff-only origin/master` → `Updating bb6cdc3826..5cbf6b8d61` |
| CUA 包位置 | `packages/computer-use/`（原 `packages/experimental/`） | 目录树 |
| 包版本 | 全部 `0.3.0-rc.2` | 7 个包 `package.json` |
| 包数量与体量 | 7 包 / 约 571 个源文件；`cua-macos` 1.92MB、`cua` 1.27MB、`cua-windows` 0.74MB | 文件遍历统计 |

包清单与职责：

| 包 | 角色 | 关键导出 | 平台约束 |
|---|---|---|---|
| `dsh-cua` | 共享编排层：`cua` 工具、`cua_run_code` 程序运行时、应用授权、坐标换算、截图管线、原生客户端、guidance、技能、客户端 UI | `installCua`、`CuaBackend`、`CuaAccess`、`connectCua`、`NativeClient`、`CuaPrograms` | 无（含 `dsh.client`，web 平台客户端） |
| `dsh-computer-use` | 单槽注册表，仅提供 `ctx.computerUse`，保证全应用只有一个 CUA 提供方 | `ComputerUseRegistry` | 无 |
| `dsh-cua-windows` | Windows 提供方：C# helper、命名管道共享服务、WSL 桥 | `apply()` → `installCua` | `win32` / `linux`（WSL） |
| `dsh-cua-macos` | macOS 提供方：Swift helper、签名 `.app`、TCC 权限引导、companion 启动 | `apply()` → `installCua`，另 `provide('cuaCompanionLauncher')` | `darwin` |
| `dsh-app-cast` | 窗口实时预览：消费 `cua/operation-submit`，为被操作窗口开 GPU 帧通道 | `AppCast`（remote `appCast`） | 需 presentation host 的 `ctx.sharedTexture` |
| `dsh-cua-animations` | 操作可视化：窗口边框 + 虚拟指针（独立 animator 进程） | `apply`，消费 `prepare` / `submit` | `native/bin/<platform>-<arch>/dsh-cua-animator` |
| `dsh-cua-mcp` | 对外 MCP stdio 前端（`cua_get_api_reference` / `cua_run_code` / `cua_reset`） | `dsh.bundle.patch` → `cordis.patch.yml` | 与宿主 GUI 解耦 |

### 2.2 本仓现状

| 项 | 现状 | 证据 |
|---|---|---|
| 依赖线 | `@deepseek-ai/*` 主体已升级至 `0.3.0-rc.2`（273 个包）；`cordis` 等框架包走各自稳定线，`node-addon-system` 保持 `0.1.2` | `<repo>: package.json` |
| 已安装 CUA 包 | `dsh-cua`、`dsh-computer-use`、`dsh-cua-windows`、`dsh-cua-macos`、`dsh-app-cast`、`dsh-cua-animations`、`dsh-cua-mcp` 均为 `0.3.0-rc.2`；旧 `dsh-cua-bundle` 已移除 | `<repo>: package.json` |
| 宿主服务（已有） | `tools / commands / skills / systemPrompt / fs / subprocess / jobs / approval / userQuestions / workingDirectory / agents / sessions / llm / attachments / settings / ptcRuntime / typert / typertGateway` | `<repo>: .../cordis/cordisServiceCatalog.ts:30-145` |
| CUA 服务（已落地） | `computerUse` / `cuaAccess` / `cuaPrograms` / `cuaEnabled` / 三个偏好由官方 CUA 行在启用时提供，目录分级已更新为 L1 | `<repo>: .../cordis/cordisServiceCatalogExtra.ts:86-92` |
| 运行期接线 | 已落地：`ui-cua` 开关行 + `cua-runtime` 组行装载，子行带 `inject:['cuaEnabled']`，关闭时过滤不挂载；默认关闭，由设置卡开关激活 | `<repo>: .../cordis/services/cordisBundleOverlay.ts:131-211` |
| 既有平行能力 | 自研 `computer` 工具整链已下线；设置一次性迁移 `capabilities.computerEnabled → ui-cua.enabled` 与提示词/历史渲染切换已完成 | `<repo>: .../plugins/cordis/hostRowConfigStore.ts`、`docs/cua-port/legacy-computer-retirement.md` |
| 渲染层 dsh 运行时 | 已具备：`slots`（含别名映射）、`locale`、`remote.$mount`、`configForms`、`sessionPanelActivities`、`resources`（`cua-app-icon` / `cua-session-apps`）、`pluginNavigation`、`frameForwarding`、`plugins.item.control`、`sidebarRight` 最小实现、模块注册表 | `<repo>: .../features/yuna/extensions/dshRuntime/*` |
| 渲染层缺口 | 无（CUA 客户端所需服务面与槽位均已补齐） | `<repo>: .../extensions/dshRuntime/__tests__/cuaClientActivation.test.ts` |
| 原生产物 | Windows `resources/binaries/win32-x64/` 已包含 `cua-windows`、`cua-animations`、`cua-app-cast` 与 `dsh-cua-mcp.mjs`，打包 `extraResources` 已接入 `binaries/`；macOS 产物待签名身份与 Mac 环境 | `<repo>: package.json build.extraResources`、`resources/binaries/win32-x64/` |

---

## 三、能力全景

### 3.1 CUA 启动之后到底发生了什么（重点）

CUA 不是「一个截图 + 一次点击」，而是**先建立应用级授权与原生连接，再在授权作用域内逐次提交窗口操作，每次操作前后都有旁路与校验**。完整装载链：

```
profile 启用 ui-cua（默认关闭）
  └─ runtime-group 按 cuaEnabled 装卸下列行
       ├─ cua-provider-registry  → ctx.computerUse（单槽，重复注册直接抛错）
       ├─ cua-windows / cua-macos → apply()
       │     ├─ 准备 helperPath（源码构建 or native/bin 已发布产物）
       │     ├─ installCua()
       │     │     ├─ ctx.computerUse.register('dsh-cua')
       │     │     ├─ installCuaAccess()  → ctx.cuaAccess（权限 Remote + 权限库）
       │     │     └─ installCuaRuntime() → `cua` 工具 / `cua_run_code` / 事件 / 系统输入闸门
       │     └─ 返回 NativeClientConfig
       ├─ frame-forwarding       → 像素帧通道（app-cast 依赖）
       ├─ app-cast               → ctx.appCast（窗口预览）
       └─ cua-animations         → 边框/指针 animator 进程
```

单次窗口操作的时序（以 Windows 为例）：

1. 模型调用 `cua`（或程序内 `cua.window(...).click(...)` 经 `cua_run_code`）→ 参数按 `SystemInputRequest` 严格解析。
2. 取该 Agent 的原生连接；若请求带 `appHandle` 但当前连接尚未选应用 → `APP_ACCESS_REQUIRED`。
3. 解析系统输入路由（`useSystemInput` 是否走审批），必要时先发审批问题。
4. `access.run()` 在应用级锁内**复检**授权（`revoked` + `revision`），防止「授权后被撤销仍继续操作」。
5. 坐标换算：`relative: true` 按 0–999 千分比折算为窗口像素，并在派发前删除 `relative` 字段；绝对坐标必须有成功截图，否则 `SCREENSHOT_REQUIRED`。
6. 发 `cua/operation-submit`（`sessionId / method / target{appId,appName,windowId} / useSystemInput / finished`）。
7. 若存在 `cua/operation-prepare` 监听者，才在请求中附 `prepare:true`；helper 通过全部前置检查、即将动手时回 `prepare` 帧（仅指针操作等待，最多 2s），客户端收到后由动画/预览消费，再发 `dispatch`。
8. helper 侧执行前 `RequireUnchanged`：窗口移动/缩放/DPI 变化 → `WINDOW_CHANGED`；元素来自旧快照 → `STALE_SNAPSHOT`。
9. 结果回包 → 宿主解析（`activate` 返回的 `windowId` **只给事件**，模型只看到 action）→ `finished.resolve(reported)`。
10. 旁路消费：`app-cast` 为查看该会话的 viewer 开/复用窗口预览；`cua-animations` 画边框并 settle；`cuaAccess` 记账会话应用活动。

**关键取舍**：`prepare` 是纯旁路。没有动画/预览监听者时不得发 `prepare:true`，否则每条指针操作白等最多 2 秒。

### 3.2 事件与工具契约

| 契约 | 形态 | 语义 |
|---|---|---|
| `cua/operation-submit` | `emit`，每次请求一次 | 携带 `finished: Promise<{windowId?}>`；`activate`/`show` 的窗口 id 在结算后才可知 |
| `cua/operation-prepare` | `parallel` | 仅有 `pointer` 输入会阻塞等待；`key`/`text` 输入不等待 |
| `ctx.computerUse` | 单槽服务 | `register(name)` 返回 disposer；第二次注册抛错 |
| `ctx.cuaAccess` | Typert Remote | 权限查询/动作、应用名单、会话应用流（方法表见矩阵文档） |
| `ctx.cuaPrograms` | 服务 | `release(agent)` / `releaseInputs(agent)` / `screenshotRequestTarget(image)` |
| `cuaEnabled` / `cuaInputPreference` / `cuaPreviewPreference` / `cuaAnimationPreference` | 反射偏好 | `ui-cua` 配置项驱动；`enabled` / `blockSystemInput` / `blockPreview` / `blockAnimations` |
| 工具 | `cua`（raw）与 `cua_run_code`（持久程序） | `agentPreset` 命中者拿 raw，其余拿程序工具；程序内 `globalThis.cua` 由 initializer 注入 |
| 技能 | `computer-use` | `offerSkill` 开启且存在技能注册表时注册 |

### 3.3 四条窗口操作旁路

| 旁路 | 触发 | 产物 | 数据面 |
|---|---|---|---|
| 窗口预览 `app-cast` | `cua/operation-submit`（turn 打开、非 dismissed、有 `windowId`） | 浮层面板（每会话最多 3 个窗口，idle 60s、轮次结束 10s） | **像素不进 JSON**：状态里只有 `media.rx`（帧通道 id），画面经帧转发通道挂载 |
| 操作动画 `cua-animations` | `cua/operation-prepare`（pointer）与 `submit.finished` | 窗口边框 + 虚拟指针 | 子进程 JSONL 指令：`point` / `settle` / `clear` / `configure`；文件不存在则静默不注册 |
| 会话面板活动 | `sessionPanelActivities.register` | 「自动电脑操作」分组（order 400，排在后台任务 300 之后） | `cuaAccess.sessionApps` 流 + 应用图标资源；`running`（60s）→ `done` → `inactive` |
| 动作行 | `tool.call.toolview` key `cua` | 工具调用行（图标/标题/摘要/展开 IN-OUT/截图画廊） | 纯前端派生（49 个动作 kind），无新增后端调用 |

### 3.4 权限与同意（三类，互不替代）

| 类型 | 粒度 | 落盘 | 关键错误码 |
|---|---|---|---|
| 应用级同意 | 每应用 × 每会话，可「总是允许/总是拒绝」 | `$DSH_HOME/storages/cua_permissions_<sha256(profile)>.json`（文件锁） | `APP_ACCESS_REQUIRED` / `APP_ACCESS_REVOKED` |
| 系统键鼠输入 | 每会话一次审批，批准与否持续到会话关闭/应用重启；**批准不改变后续调用**，仍需每次传 `useSystemInput:true` | 仅内存 | `SYSTEM_INPUT_PENDING` / `SYSTEM_INPUT_DENIED` / `SYSTEM_INPUT_APPROVAL_UNAVAILABLE` / `SYSTEM_INPUT_UNAVAILABLE`（子代理禁止） |
| 系统 TCC（仅 macOS） | 辅助功能 + 屏幕录制 | 系统设置 | `permission-denied` 等 |

同意**不是弹窗**：它复用 User Questions 的 pending interaction，问题 id 固定为 `cua-app-access` / `cua-system-input`，`intent.kind === 'approval'`，客户端只在「单问题 + 该 id + approval」时接管输入区上方渲染审批卡。

---

## 四、渲染层资产（能不能直接复用）

上游客户端由 `ctx.slots` / `ctx.locale` / `ctx.resources` / `sessionPanelActivities` 声明式注册，**不改宿主页面代码**——这正是可以整体复用的前提。全部注册点只有 9 处：

| # | 注册面 | 名称 / key | 渲染内容 | 本仓承接情况 |
|---|---|---|---|---|
| 1 | `ctx.locale` | `cuaPermissions`（8 语言 × 69 键） | — | ✅ 垫片支持 |
| 2 | `conversation.composer`（`priority:-1`） | 链式 | 应用/系统输入审批卡 | ✅ 已接入审批卡判别（`pendingQuestionInteraction.ts`） |
| 3 | `plugins.item` | `id: 'ui-cua'`，order 50 | 插件卡片 + 详情页（示意图 + 权限面板） | ✅ 槽位已登记并启用 |
| 4 | `plugins.item.control` | `key: 'ui-cua'` | 启用开关 | ✅ 槽位已登记 |
| 5 | `shell.overlay` | `id: 'cua-permission-outcome'` | 全局 toast | ✅ `shell.overlay` 已有出口 |
| 6 | `sessionPanelActivities.register` | `id: 'computer-use-apps'`，order 400 | 会话活动分组 | ✅ 已接入渲染消费点（`dshSessionPanelActivityHub` + `SessionActivityPanel`） |
| 7 | `conversation.session.panel.activity.icon` | `key: 'computer-use-apps'` | 16px 光标图标 | ✅ 已登记并由宿主消费 |
| 8 | `resources.register` | `cua-app-icon` / `cua-session-apps` | 应用图标、会话应用流 | ✅ `dshResourceRegistry` 已支持 |
| 9 | `tool.call.toolview` | key `cua` | 动作行（49 kind） | ✅ 已映射到 `AgentToolCard` / `toolCallView` |

样式面：全部 CSS Modules + `--dsw-*` / `--ds-*` 设计令牌，无硬编码色值。**不重写组件样式**（重写必然产生视觉差异），而是在渲染层根作用域做一层令牌桥接（`--dsw-*` → `--void-*`，明暗两套），组件样式保持官方原样。桥接作用域要收窄，避免污染宿主其它区域；细节见 [host-integration.md](./host-integration.md) §4.4。

---

## 五、本仓落点（摘要）

| 层 | 落点 | 说明 |
|---|---|---|
| 宿主行装载 | `<repo>: .../cordis/services/cordisBundleOverlay.ts` + `cordisBundleMount.ts` | 放行/挂载 4 个 CUA 行；`cua-provider-registry` 必须先于 provider |
| 宿主服务 | `<repo>: .../cordis/services/cordisHostServiceMount.ts` | 若宿主自提供 `computerUse`，在 `reflectProvide` 处登记；否则由 row 提供 |
| 服务目录 | `<repo>: .../cordis/cordisServiceCatalogExtra.ts:85-87` | `computerUse/cuaAccess/cuaPrograms` L3 → L1/L2 |
| 数据面 | `<repo>: src/main/utils/nodeServer/consts/router.ts` + `router/ideAsync/` | 新增 CUA RPC；流式/推送一律 IPC（`broadcastToYunaWindows`） |
| 渲染面 | `<repo>: .../features/yuna/extensions/dshRuntime/*`、`pluginSlotAliasMap.ts` | 补 5 个缺失服务 + `plugins.item.control` 槽 |
| 设置面 | `<repo>: .../components/settings/SettingsCapabilityPanel.tsx` | 现有「电脑操作」开关需与 CUA `ui-cua.enabled` 归一 |
| 原生产物 | `<repo>: package.json build.extraResources`、`resources/binaries/`、`scripts/download-binaries.js` | 三个可执行文件（helper / animator / app-cast helper） |
| 测试 | `<repo>: src/main/**/__tests__`、`src/renderer/**/__tests__` | 行挂载、服务面、RPC、卡片渲染、设置面板 |

详细落点与差距矩阵见 [host-integration.md](./host-integration.md)。

---

## 六、版本路线（**已裁决：全量升级，目标 = 用户无差别**）

Sir 已批准一次大的底层升级，且明确目标是「与上游毫无二致的 CUA 能力，用户使用起来几乎没差别」。据此锁定：

- **路线 A：全量升级**，允许修改 lock 文件。
- **不做能力裁剪**：窗口预览、操作动画、程序化运行（PTC）、会话活动全部在范围内，不再提供「先不做预览」「静态边框降级」这类替代方案。
- **不做 UI 重写**：直接复用官方客户端 bundle，靠补齐宿主垫片让它跑起来——这是「无差别」唯一可靠的达成方式（重写必然产生像素级与交互级差异）。

### 6.1 升级可行性（已实测，非推测）

| 项 | 实测结果 |
|---|---|
| 本仓 `@deepseek-ai/*` 依赖数 | 262（全部精确 pin） |
| `0.3.0-rc.2` 已发布可用的数量 | **253 / 262** |
| 不适用的 6 个框架包 | `cordis` → `4.2.0`、`cordis-plugin-group/include/loader` → `1.2.0`、`cordis-plugin-timer` → `1.3.0`、`cosmokit` → `1.10.0`、`schemastery` → `3.20.0`（独立版本线，稳定版已发布） |
| 已删除、必须移除的包 | `@deepseek-ai/dsh-cua-bundle`（`0.3.0-rc.2` 不存在，能力已并入 `@deepseek-ai/dsh-cua` 的 `runtime-group`） |
| 需新增的包 | `@deepseek-ai/dsh-app-cast`、`@deepseek-ai/dsh-cua-animations`（如需 macOS 还需 `dsh-cua-macos`） |
| 保持不变的包 | `@deepseek-ai/node-addon-system@0.1.2`（独立版本线） |
| `dsh-cua@0.3.0-rc.2` 声明的前置版本 | peer：`cordis ~4.2.0`、`cordis-plugin-loader ~1.2.0`；dep：`schemastery ~3.20.0`、`zod 4.6.6` |
| 本仓 `pnpm-lock.yaml` 规模 | 3645 个包条目 / 2543 个 snapshot；升级解析到 3400+ 条目时未见数量级膨胀（同一量级） |

结论：**升级路径是通的，没有「装不上」的硬阻塞**。

两个已实测到的操作细节（不是阻塞，但会浪费时间）：

1. **镜像源滞后**：本仓 `.npmrc` 走 `registry.npmmirror.com`，该镜像缺 `@deepseek-ai/dsh-linear@0.3.0-rc.2`（镜像最高只到 `0.3.0-rc.1`），直接 `pnpm install` 会报 `ERR_PNPM_NO_MATCHING_VERSION`。升级安装必须显式指向 `https://registry.npmjs.org`（`--registry=` 参数，不要改仓库 `.npmrc`）。
2. **`dsh-sdk-client` / `dsh-sdk-protocol` 必须一起升到 `0.3.0-rc.2`**（本仓当前是 `0.1.2-rc.1`）。`dsh-sdk-client@0.3.0-rc.2` 硬依赖 `@deepseek-ai/dsh@0.3.0-rc.2`（官方 CLI 装配包），因此它会额外拉入官方发行闭包——这是全量升级「一次性对齐、避免双实例」的必然代价，也是不能只升 CUA 包的又一实证。

### 6.2 「无差别」的达成方式

对发布产物 `@deepseek-ai/dsh-cua@0.3.0-rc.2` 的 `lib/client.js` 做运行时 require 扫描，实际依赖只有 6 个模块：

```
react / react/jsx-runtime / zod / @deepseek-ai/cordis
@deepseek-ai/dsh-client-store
@deepseek-ai/dsh-client-ui-primitives/client
```

也就是说，**只要宿主能把 6 个模块喂进去，CUA 的全部界面（权限页、设置卡、审批卡、动作行、会话活动）就能原样运行**，不需要重写任何组件。本仓已有这套机制（`dshRuntime` 垫片 + `__ModuleLoader__` 模块图）。方案期盘点出 3 个致命小缺口，均已补齐：

| 缺口 | 现状 | 后果 |
|---|---|---|
| `zod` 注册 | `sharedModules` 已注册 | 客户端 `require('zod')` 可用，CUA 界面正常激活 |
| `.../dsh-client-ui-primitives/client` 子路径 | 已补充子路径映射 | 同上 |
| 原语组件 | 已补齐 CUA 所需 15 个键（6 组件 + 9 图标） | 设置卡、开关与图标正常渲染 |

### 6.3 视觉一致的另一半：令牌桥接

官方组件用 `--dsw-*` / `--ds-*` 设计令牌着色。要「用户看不出差别地融进本仓主题」，必须在渲染层根节点补一层令牌映射（`--dsw-alias-*` → 本仓 `--void-*`），明暗两套都要有值。这不是可选优化，是视觉一致的前提。

### 6.4 已否决的替代路线

| 路线 | 否决理由 |
|---|---|
| B. 只升 CUA 包 | 双份 `cordis` / `schemastery` 实例会让 `Service` 跨实例失效，且 peer 不满足直接装不上 |
| C. 停在旧版自研补齐 | 实测旧包 `0.2.3-alpha.3` 缺 `cua/operation-submit` / `operation-prepare` 两个事件、缺 6 个 Remote 方法、客户端只注册 5 个槽位——预览与动画**没有触发源**，自研等于重做 |
| D. 源码内联 | 与上游脱钩，后续无法跟版；仅当 A 彻底失败才考虑 |

---

## 七、分阶段实施计划

> 以下阶段均已完成落地（Windows 实机验收通过；macOS 原生构建与实机验收待签名身份与 Mac 环境），保留作为实施依据；当前状态见 §2.2。
>
> 每阶段都要求：先补测试再实现（后端逻辑强制 TDD）、实机验收、明暗双主题核对、CLI 门禁串行执行。

### P0 升级落地与双平台原生链验证

- 依赖树升级（隔离 worktree）：253 包 → `0.3.0-rc.2`；6 个框架包 → 各自稳定线；移除 `dsh-cua-bundle`；新增 `app-cast` / `cua-animations` / `cua-macos`
- 门禁串行：`typecheck` → `lint` → `jest` → `build`，逐项通过再下一项
- 原生链验证（Windows）：`dotnet publish` 出 `win-x64` helper，隔离实例上跑通一次 `getCapabilities` / `listApps`
- 原生链验证（macOS）：Swift helper 产出签名 `.app`，跑通同两项；未签名时须落到「能力不可用」降级态而不是崩溃
- 探针：只读验证 `loader.create('@deepseek-ai/dsh-computer-use')` 能在宿主上下文提供 `computerUse`
- 产出：升级结果 + 回归清单（既有两个 `cordis` 实例检测、`configEditor` 等价面核对）

### P1 宿主最小闭环（只做窗口操作，不做 UI）

- 挂载 provider 行 + `cua-windows` / `cua-macos`；`agentPreset: false`（raw `cua` 工具先行，PTC 在 P3 接入）
- 打通 `installCua` 全链：`computerUse` 注册、`cuaAccess` Remote、helper 连接与清理
- 审批：应用同意复用现有 `userQuestions`，系统输入默认阻断（`blockSystemInput: true`）
- 验收：模型能完成「列出应用 → 选择应用 → 读窗口 → 截图 → 点击 → 再读状态」；窗口被移动后必须报 `WINDOW_CHANGED`（Windows 与 macOS 各一轮）

### P2 界面无差别（官方客户端原样运行）

- 补齐 3 个致命缺口：`zod` 注册、`primitives/client` 子路径别名、15 个原语组件真实实现（6 组件 + 9 图标）
- 补齐 5 个服务：`resources`、`pluginNavigation`、`connection.generation`、`sidebarRight.mounted`、`frameForwarding`
- 补槽位：`plugins.item.control`；补会话活动渲染消费点
- `--dsw-*` → `--void-*` 令牌桥接（明暗两套）
- 验收：设置卡 / 权限页 / 审批卡 / 动作行 / 会话活动**与上游同形同位**，不出现空渲染区块

### P3 操作可视化与程序化运行（PTC 必须落地）

- 动作行 49 kind 完整派生 + IN/OUT 展开 + 截图画廊
- 会话面板应用活动（order 400、running 60s 逻辑）
- `cua_run_code`（PTC 程序运行时）：启用 `tool-registry-ptc` + `agent-preset-registry`，复现上游默认 `agentPreset: 'ptc'`
- 验收：活动只在启用时出现；轮次结束按规则回收；程序内 `cua.*` 调用与 raw 调用行为一致

### P4 窗口预览与动画

- 预览：`frame-forwarding` / `shared-texture` 的本仓等价通道（IPC 推帧），**禁止渲染层对 nodeServer 建常驻长连接**
- 动画：复用 animator 原生产物（边框 + 虚拟指针），缺产物时按上游语义静默降级
- 验收：预览只在被操作窗口出现、最多 3 个、可关闭且关闭后本会话不再弹；动画可静态化，明暗主题下边框颜色正确

### P5 旧 `computer` 工具链下线

- 顺序固定「先接后断」：CUA 在线 → 开关归一 → 提示词切换 → 工具下架 → 代码删除 → 测试清理
- 存量迁移：`capabilities.computerEnabled=true` → `ui-cua.enabled=true`；老会话里的 `computer` 历史消息必须能渲染
- 验收：全新用户无残留开关/入口；老用户升级后能力不丢；关闭开关后模型明确拒绝而非静默失败
- 完整清单见 [legacy-computer-retirement.md](./legacy-computer-retirement.md)

### P6 对外 MCP 前端（`cua-mcp`，在范围内）

- 按上游 `dsh.bundle.patch` 的接线方式把 `cua-mcp` 暴露为 stdio MCP 前端
- 工具名与上游一致（`cua_get_api_reference` / `cua_run_code` / `cua_reset`），不复用宿主自研命名
- 验收：外部 MCP 客户端能完成「读 API 参考 → 跑一段程序 → 重置」，且与本仓 GUI 内的 CUA 共享同一份授权与 helper

---

## 八、测试与实机验收

### 8.1 自动化（jest）

| 层 | 用例 |
|---|---|
| 行装载 | CUA 行按序挂载；`cua-provider-registry` 缺失时 provider 不激活并给出缺失服务诊断 |
| 服务面 | `computerUse` 单槽：第二次 `register` 抛错；dispose 后可再注册 |
| 协议 | 25 方法参数严格性；`relative` 删除与折算；`APP_ACCESS_REQUIRED` / `WINDOW_CHANGED` / `SCREENSHOT_REQUIRED` |
| 事件 | `submit` 每次一次；无 prepare 监听者时不带 `prepare:true`；`finished` 在 `activate` 后带 `windowId` |
| 权限 | 会话允许 → 撤销 → 再操作报 `APP_ACCESS_REVOKED`；`always` 落盘/读回；`retryApproval` 清 deny |
| 系统输入 | 子代理禁止；重复请求 `SYSTEM_INPUT_PENDING`；拒绝后持续拒绝 |
| RPC | 新增 nodeServer 路由的入参校验与错误码映射 |
| 渲染 | 设置面板三态（可写/写入中/失败）；审批卡判别式；动作行 49 kind 派生 |

### 8.2 实机验收（强制覆盖正向与破坏性）

- 正向：真实模型在真实窗口完成多步操作（选应用 → 读 → 点 → 输入 → 截图确认）
- 破坏性：操作中途停止；停止后重试/继续；生成一半切模型/切会话；重复点击与并发提交；空输入/超长文本/特殊字符；用户拒绝应用授权；撤销授权；锁屏；窗口移动/缩放后继续操作；目标窗口被关闭；两个窗口交错操作
- 每次记录：操作路径、真实模型请求、UI 状态、异常与日志片段

---

## 九、风险登记

| # | 风险 | 影响 | 处置 |
|---|---|---|---|
| 1 | 版本代差（0.2.3 ↔ 0.3.0-rc.2） | 双份 cordis 实例导致服务不生效；类型面漂移 | 全量升级（已批准）；P0 逐包核对 `node_modules` 是否存在双份 |
| 2 | 原生 helper 供应链 | 用户机器无 .NET SDK，首次使用即失败 | 预编译进 `resources/`，纳入 `check:package-resources` |
| 3 | macOS 签名/公证 | helper 未签名无法获得 TCC 授权（`NATIVE_APPLICATION_REQUIRED`） | 发布链补签名与公证；先按「能力不可用」降级 |
| 4 | 渲染层长连接禁令 | 预览/权限流若走 SSE 会打满 6 连接池，接口整片 canceled | 流式一律 IPC（`broadcastToYunaWindows` + `invokeMessage` 订阅） |
| 5 | Modal 挂载 | 权限/授权弹窗被其他窗口遮挡 | 全部 `getContainer` 到当前窗口容器 |
| 6 | `localhost` 禁令 | 主机名解析挂起 | 回环一律 `127.0.0.1` |
| 7 | 插件路由反代边界 | 新增路由段被反代吞掉宿主接口 | 新路由登记 `HOST_RESERVED_ROUTE_PREFIXES`，只允许首段/挂载前缀命中 |
| 8 | 双轨冲突 | `computer` 与 `cua` 命名/审批/开关重叠，模型选错工具 | **已定：旧链整链下线**，见 [legacy-computer-retirement.md](./legacy-computer-retirement.md) |
| 9 | 安全 | 系统级键鼠是最危险的一档；错误授权等于把桌面交给模型 | 默认阻断 `blockSystemInput: true`；应用级授权按会话复检；子代理禁用 |
| 10 | 样式一致性 | 直接搬 CSS Modules + `--dsw-*` 会破坏 yuna 主题 | 按 yuna 共享类与 `--void-*` 重写，明暗双主题实机核对 |
| 11 | 会话活动无消费点 | 注册了但界面看不到 | 先补「活动分组渲染」再搬活动项 |
| 12 | `plugins.item.control` 缺槽 | 启用开关无处渲染 | 补槽或把开关并入设置面板 |

---

## 十、决策记录（已定，不再待决）

| # | 决策项 | 结论 |
|---|---|---|
| 1 | 版本路线 | **全量升级**到上游同线 `0.3.0-rc.2`，允许改 lock |
| 2 | UI 实现方式 | **复用官方客户端 bundle**，不重写组件、不重写样式，只补垫片与令牌桥接 |
| 3 | 能力裁剪 | **不裁剪**：预览、动画、程序化运行（PTC）、会话活动全部在范围内 |
| 4 | 既有自研 `computer` 工具 | **整链下线**，桌面操作唯一实现 = CUA（见 [legacy-computer-retirement.md](./legacy-computer-retirement.md)） |
| 5 | 平台范围 | **Windows + macOS 同批**，不做「先 Windows 后 macOS」的分批 |
| 6 | 对外 MCP（`cua-mcp`） | **在范围内**，随 CUA 主链一起落地 |
| 7 | PTC 程序运行时 | **一并开发**，对齐上游默认行为（`agentPreset: 'ptc'`） |

### 10.1 这些决策带来的硬性要求

| 决策 | 直接后果 |
|---|---|
| 旧链下线 | 必须先让 CUA 在线再删旧工具；`noUiRuntime` 派生语义必须重算；存量 `capabilities.computerEnabled=true` 要迁移成 `ui-cua.enabled=true`；老会话里的 `computer` 历史消息必须能渲染 |
| Windows + macOS 同批 | 两条原生链并行：C# helper（`dotnet publish`）与 Swift 签名 `.app`（公证 + TCC 引导）；打包脚本、`resources/binaries/`、CI 都要同时覆盖两平台 |
| `cua-mcp` 在范围内 | 需要一份 stdio MCP 前端入口与本仓 MCP 生态共存，工具名与上游一致 |
| PTC 一并开发 | 需要在宿主启用 `tool-registry-ptc` + `agent-preset-registry` 两行，并确认 `ptcRuntime` 与 CUA 的 `cuaPrograms` 打通 |

### 10.2 仍需 Sir 提供的外部条件

| 项 | 为什么需要 |
|---|---|
| macOS 签名身份（Developer ID + 公证凭据） | CUA macOS helper 是签名 `.app`；未签名拿不到 TCC 授权，`permissionStatus` 会恒为 `permission-denied`，macOS 侧只能跑「能力不可用」的降级态 |
| macOS 构建/验证机（或 CI runner） | 当前开发机是 Windows，macOS 原生链无法在本机编译与实机验收 |

---

## 十一、证据索引

- 上游包结构：`dsh: packages/computer-use/{cua,computer-use,cua-windows,cua-macos,app-cast,cua-animations,cua-mcp}`
- 协议与坐标：`dsh: packages/computer-use/cua/src/protocol.ts`、`coordinates.ts`、`guidance.ts`
- 编排与授权：`dsh: packages/computer-use/cua/src/index.ts`、`access.ts`、`application-access.ts`、`permission-store.ts`、`system-input.ts`、`session-apps.ts`、`tool-registration.ts`
- 平台提供方：`dsh: packages/computer-use/cua-windows/src/index.ts`、`native-build.ts`、`native-runtime.ts`；`cua-macos/src/shared-native.ts`、`companions.ts`、`permission-guide.ts`
- 旁路：`dsh: packages/computer-use/app-cast/src/index.ts`、`client/mount.ts`；`cua-animations/src/index.ts`、`animator.ts`
- 客户端 UI：`dsh: packages/computer-use/cua/src/client/{mount.ts,PermissionPanel.tsx,ComputerUseSettings.tsx,ApplicationApproval.tsx,actions/*}`
- 上游组合：`dsh: packages/bundle/web-app/cua.patch.yml`
- 本仓宿主：`<repo>: src/main/utils/aiRuntime/ide/plugins/cordis/**`
- 本仓渲染：`<repo>: src/renderer/packages/ide/src/features/yuna/extensions/dshRuntime/**`、`pluginSlotAliasMap.ts`
- 本仓原生/打包：`<repo>: package.json`、`scripts/dsh-host-runtime-packages.json`、`scripts/download-binaries.js`、`resources/binaries/`
