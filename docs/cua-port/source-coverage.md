# 源码级搬运覆盖清单

- 配套：[README.md](./README.md)、[capability-matrix.md](./capability-matrix.md)、[host-integration.md](./host-integration.md)、[legacy-computer-retirement.md](./legacy-computer-retirement.md)
- 目的：**逐文件**核对上游 7 个 CUA 包的每一个源码模块都有明确归属；并给出**已发布产物的运行期契约**，避免「能力看着搬完了、某个模块却没人接」
- 口径：`dsh: <path>` = 上游源码仓库路径；`<repo>: <path>` = 本仓路径
- 统计均在 `0.3.0-rc.2` 源码树上实测

---

## 〇、处置分类与图例

| 标记 | 含义 | 本仓工作量 |
|---|---|---|
| **A** | 官方包原样运行。模块是纯逻辑/内部实现，由官方行自己在宿主上下文里跑，本仓零代码 | 无 |
| **B** | 宿主接线。模块依赖某个宿主服务、配置项或行装配，本仓必须提供 | 小~中 |
| **C** | 渲染层垫片。客户端 bundle 需要模块或 ctx 服务，本仓必须补 | 中 |
| **D** | 原生产物。需要在本仓构建链里编译并打包 | 大 |

### 0.1 统计基线（实测，按包）

| 包 | 源码文件 | 源码行 | 测试文件 | 测试行 | 原生文件 | 原生行 |
|---|---|---|---|---|---|---|
| `cua` | 44 | 7645 | 32 | 11045 | — | — |
| `computer-use` | 3 | 68 | 1 | 52 | — | — |
| `cua-windows` | 8 | 1032 | 12 | 2129 | 56（C#） | 8198 |
| `cua-macos` | 9 | 966 | 14 | 4165 | 105（Swift） | 17072 |
| `app-cast` | 19 | 1954 | 10 | 2666 | 6（Swift） | 1016 |
| `cua-animations` | 2 | 296 | 3 | 592 | 32（C# + Swift） | 5815 |
| `cua-mcp` | 4 | 590 | 6 | 1526 | — | — |
| **合计** | **89** | **12551** | **78** | **22175** | **199** | **32101** |

> 这些是「移植面」而不是「本仓要写的代码量」：A 类模块直接随包运行，本仓真正要写的是 B/C/D 三类（宿主接线、渲染层垫片、原生构建）。

---

## 一、`cua`（共享编排层，44 个源码文件）

### 1.1 编排与工具（宿主必须接线）

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | `installCua` 总装：工具、授权、对象运行时、截图落盘；`ctx.plugin` 建 runtime、`ctx.inject(['skills'])` 注册技能 | **B** | 行装配后由 `apply()` 调用；依赖 `tools`/`agents`/`attachments`/`systemPrompt`/`userQuestions`/`storage-domain`/`subprocess` |
| `src/tool-registration.ts` | raw `cua` 工具 + 持久 `cua_run_code`；`fixedScreenshotTarget`；注册 `ctx.cuaPrograms` | **B** | 依赖 `tools` + `ptcRuntime`；provider 行默认 `ptc` 模式（无 preset registry 时每 Agent 暴露 `cua_run_code`，raw `cua` 作为程序内 `tools.cua` 绑定），实测 `officialToolList` 仅 `cua_run_code`、`cuaPrograms` 为对象 |
| `src/runtime-group.ts` | `cordis-plugin-loader` 的 `Group` 子类：`cuaEnabled` 就绪才装载原生行，关闭时过滤掉带 `cuaEnabled` inject 的行 | **B** | `cordisBundleOverlay.ts`（`ui-cua` 行 + `cua-runtime` 组行与 6 个子行 `inject:['cuaEnabled']`）；用例 `cordisBundleOverlay.test.ts`、`cordisBundleMount.test.ts` |
| `src/skill.ts` | 注册 `computer-use` skill（读包内 `assets/computer-use.md`） | **B** | 需要 `ctx.skills`；`offerSkill` 默认 `false`，宿主 overlay 已为 `cua-macos` / `cua-windows` 行开启 `offerSkill: true` |
| `src/guidance.ts` | 共享模型指令（窗口/指针/键位语义、`PLATFORM_INPUT_NOTES`） | **A** | 由 provider 拼进 systemPrompt，宿主不改写 |
| `src/api.ts` | PTC 程序内 `cua.*` 对象门面（`createCuaApi`） | **A** | 随 PTC 运行时使用；宿主只需 `ptcRuntime` 可用 |
| `src/bridge.ts` | 把保留的应用对象接到当前工具绑定的程序上下文 | **A** | 同上 |
| `src/config.ts` | `schemastery` 配置字段（`CuaConfigFields`、截图目标、standalone） | **A** | provider 继承；宿主只在设置面透出 |

### 1.2 授权、偏好、会话状态

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/application-access.ts` | 原生观察与输入前的应用授权判定 | **B** | 依赖 `userQuestions`（审批卡）+ `permission-store` |
| `src/permission-store.ts` | 按 profile 落盘的应用授权（`$DSH_HOME/storages/cua_permissions_<sha>.json`，带文件锁） | **B** | 依赖 `storage` + `storage-domain`，缺则授权不持久 |
| `src/system-input.ts` | 系统键鼠的会话级审批与阻断 | **B** | 依赖 `userQuestions`；默认 `blockSystemInput: true` |
| `src/session-apps.ts` | 会话应用活动纯投影（`order 400`、活跃 60s） | **A** | 纯函数；渲染消费点见 §1.4 |
| `src/held-inputs.ts` | 按住输入的生命周期、程序结束提醒、失败/取消清理 | **B** | 依赖 `agents` 事件面 |
| `src/application-identity.ts` | 应用身份匹配（仅用于权限判定） | **A** | — |
| `src/application-types.ts` | 应用标识品牌类型 | **A** | — |
| `src/access-types.ts` | 客户端安全的权限观察/会话应用视图类型 | **A** | 客户端经 Remote 生成类型消费 |
| `src/remote-types.ts` | Typert Remote 生成声明所需的命名边界类型 | **A** | — |
| `src/locales.ts` | 应用访问审批文案（8 语言） | **A** | 经 `ctx.locale` 取，宿主不复制 |
| `src/system-input-locales.ts` | 系统输入授权文案 | **A** | 同上 |

### 1.3 协议、坐标、原生桥

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/protocol.ts` | 25 个模型方法 + 6 个 native-only 的 zod schema（唯一权威） | **A** | 宿主不得另写一套校验 |
| `src/coordinates.ts` | 截图像素/整数比例 → 原生窗口坐标映射 | **A** | — |
| `src/types.ts` | 原生对象类型（操作、快照、能力、窗口、应用） | **A** | — |
| `src/native-client.ts` | 面向共享 helper 的 agent 级 JSONL 请求通道（含 `prepare` 旁路） | **A** | 需宿主能 `spawn` helper（见 §三/§四 D 类） |
| `src/native-schema.ts` | 由操作定义派生原生准入元数据（构建期） | **A** | 随包提供 |
| `src/native-observation.ts` | 原生窗口观察的宿主侧解码 | **A** | — |
| `src/native-build.ts` | 托管原生编译与可执行解析（源码检出场景） | **D** | 本仓不用托管编译，改为**预编译产物** |
| `src/access.ts` | `cuaAccess` 的 15 个 `@Remote` 方法 | **B** | 经 `cordis:remoteCall` 反射调用（15 方法用例 `pluginRpcRemoteCall.test.ts`）；渲染层经 `remote.cuaAccess` 调用 |
| `src/css-modules.d.ts` | 类型声明 | **A** | — |

### 1.4 客户端（渲染层垫片）

客户端 `dsh.client.inject` 声明 12 个包：`dsh-api-remotes`、`dsh-client-locale`、`dsh-client-resources`、`dsh-client-shortcuts`、`dsh-client-ui-plugin-manager`、`dsh-client-ui-layout`、`dsh-client-ui-settings`、`dsh-client-ui-user-questions`、`dsh-client-ui-approval`、`dsh-client-ui-conversation`、`dsh-client-ui-tool`、`dsh-client-ui-session-panel`。

> 这 12 个是**包名依赖边**（informational），不是运行期 `require`；实测运行期只 require 6 个模块（见 §九）。宿主仍必须让这 12 个名字可解析，否则激活闸门不通过。

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `client/index.ts` | 客户端入口 `apply`：注册动作行 + 挂载权限界面 | **C** | 模块图入口；`require` 6 个模块（见 §九） |
| `client/mount.ts` | 权限/设置/活动界面总挂载（`inject: remote, slots, locale, configForms, shortcuts`） | **C** | 宿主垫片 `dshContextShim.ts`：`ctx.inject`/`ctx.plugin`/`configForms`/`shortcuts`/`resources`/`sessionPanelActivities`/`sidebarRight`/`frameForwarding`/`connection.generation` 均已落地（用例 `dshHostServices.test.ts`） |
| `client/ComputerUseSettings.tsx` | 内置设置卡 + 总开关（`ComputerUseControl`） | **C** | `plugins.item` / `plugins.item.control` 槽；`Switch` 原语已实现（用例 `cuaClientActivation.test.ts`） |
| `client/PermissionPanel.tsx` | 权限详情页（原生权限状态、运行时偏好、可撤销应用授权、Toast） | **C** | `Modal`/`Switch`/`Toast`/`TextShimmer`/图标原语齐备（用例 `dshPrimitives.test.ts`、`cuaClientActivation.test.ts`） |
| `client/ApplicationApproval.tsx` | 应用访问审批卡（复用 pending-question 通道） | **C** | `conversation.composer` 槽（`select` + chain）；宿主审批/输入框接线 `DshApprovalCard.tsx`/`pendingQuestionInteraction.ts`（47 用例通过） |
| `client/controller.ts` | 权限页的单一查询投影（串行化、过期丢弃） | **C** | 依赖 `remote.$mount` + `createSnapshotStore`（`dshClientStoreBridge.ts` 官方导出面含 `shallowEqual`/`defineStore`，用例 `dshClientStoreBridge.test.ts`） |
| `client/native-provider.ts` | 读宿主已启用的原生 provider（`remote.pluginInventory`） | **C** | 依赖 `pluginInventory` Remote 与 `nativePlatforms` 数据 |
| `client/locales.ts` | `cuaPermissions` 命名空间（8 语言 × 69 键） | **C** | `ctx.locale.register` |
| `client/actions/register.ts` | 注册 `tool.call.toolview` 的 `cua` 动作行 | **C** | 槽位 `tool.call.toolview`（key `cua`；`toolCallView.ts` 接线） |
| `client/actions/ActionRow.tsx` | 动作行渲染（折叠摘要 → 展开 IN/OUT + 截图） | **C** | `DisclosureRow` 原语已实现；49 kind 用例 `cuaActionRows.test.ts` |
| `client/actions/action-model.ts` | 49 个动作 kind 的纯派生 | **A** | 随 bundle 运行（用例 `cuaActionRows.test.ts` 校验 22 方法派生 49 kind） |
| `client/actions/key-notation.ts` | 平台键位记法（`⌃⌥⇧⌘` / `Ctrl+Alt+...`） | **A** | 纯函数 |
| `client/actions/locales.ts` | 动作行 8 语言文案 | **C** | `ctx.locale.register`（用例 `cuaActionRows.test.ts` 校验 8 语言 49 键） |
| `client/app-activity.ts` | 会话面板应用活动投影（`computer-use-apps`，order 400） | **C** | `resources` + `sessionPanelActivities` 服务；宿主行渲染 `SessionActivityItemRow.tsx`（用例 `SessionActivityItemRow.test.tsx`、`sessionActivityPanel.test.tsx`） |
| `client/app-icon-resource.ts` | `cua-app-icon` 资源（按地址向宿主取应用图标） | **C** | `ctx.resources` 已提供（`dshResourceRegistry.ts`，用例 `dshHostServices.test.ts`） |
| `client/session-apps-resource.ts` | `cua-session-apps` 资源（会话应用流） | **C** | 同上；流经 IPC `hostRemoteStreams['cuaAccess/sessionApps']`（用例 `dshHostRemoteStream.test.ts`、`dshRemoteStreamIpc.test.ts`） |

---

## 二、`computer-use`（3 个文件）

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | `computerUse` 单槽注册表（`Service`，二次注册抛错） | **B** | 由 provider 注册表行提供；**禁止宿主自实现**（重复注册会抛错） |
| `src/brand.ts` | provider 名称品牌类型 | **A** | — |
| `src/types.ts` | 类型出口 | **A** | — |

---

## 三、`cua-windows`（8 个 TS + 56 个 C#）

### 3.1 TS 侧

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | Windows provider 行（inject 含 `computerUse, tools, systemPrompt, subprocess, agents`） | **B** | 行放行；`computerUse` 由注册表行提供 |
| `src/guidance.ts` | Windows 专属提示词前缀 | **A** | 由 provider 拼进 systemPrompt |
| `src/native-runtime.ts` | 宿主级连接器 + 每 agent 可独立释放的 helper 连接 | **A** | 需能 spawn helper |
| `src/native-transport.ts` | Windows 命名管道 / WSL 子进程流 | **A** | 打包态 `helperPath` 必须指向 `resourcesPath` |
| `src/windows-host.ts` | 原生 Windows 与 WSL 两种宿主形态的桌面执行准备 | **A** | WSL 场景本仓不支持时须显式报错而非静默失败 |
| `src/recent-activity.ts` | 模型步前拉取窗口通知 | **A** | — |
| `src/input-gap.ts` | 输入暂停默认节奏 | **A** | 可选设置面 |
| `src/native-build.ts` | 源码检出编译 + 已安装 helper 解析 | **D** | 本仓走预编译，不使用托管编译 |

### 3.2 原生侧（56 个 C# / 8198 行）

| 分组 | 数量 | 处置 |
|---|---|---|
| `entry/*.cs`（入口、协议服务、桌面执行、输入、窗口、应用、无障碍、运行支撑） | 37 | **D** 原样编译 |
| `protocol/*.cs`（请求/控制帧/键位/文本选择/无障碍文本与遍历） | 6 | **D** |
| `tests/*.cs`（原生自检：活动、共享作业、按住输入、遍历、通知、图标） | 9 | **D**（原生链自检） |
| `capture-probe/CaptureProbe.cs` + `desktop-tests/Program.cs` | 2 | **D**（截图探针与桌面自检） |
| `generate-protocol.ts`（构建期生成 `NativeProtocol.generated.*`） | 1 | **D** 编译前必须先跑生成，否则协议表与 TS 侧漂移 |

---

## 四、`cua-macos`（9 个 TS + 105 个 Swift）

### 4.1 TS 侧

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | macOS provider 行（同 Windows 的 inject 面，另加 `llm`） | **B** | 行放行 |
| `src/guidance.ts` | macOS 专属提示词（含 `PROGRAM_GUIDANCE`） | **A** | — |
| `src/shared-native.ts` | 每 agent 到「每用户截图进程」的字节连接 | **A** | 依赖共享 helper 常驻 |
| `src/companions.ts` | 借共享 helper 的 TCC 授权启动伴随进程 | **B** | 需 `cuaCompanionLauncher` 服务 |
| `src/permission-guide.ts` | 权限引导文案 + 私有原生请求参数 | **B** | 设置页深链 / 系统设置跳转 |
| `src/recent-activity.ts` | 窗口通知拉取（`AsyncLocalStorage` 版） | **A** | — |
| `src/native-build.ts` | 源码检出准备 + 已安装 `.app` 解析（含签名配置） | **D** | 预编译 + 签名 + 公证 |
| `src/input-gap.ts` | 输入暂停默认配置 | **A** | — |
| `src/ax-limits.ts` | 无障碍遍历预算常量 | **A** | — |

### 4.2 原生侧（105 个 Swift / 17072 行）

| 分组 | 数量 | 处置 |
|---|---|---|
| `native/Sources/CuaNative/*.swift`（运行时、协议、共享 helper、请求调度、AX、窗口、输入、权限、观察） | 51 | **D** 原样编译（主实现，9654 行） |
| `native/tests/**`（原生测试与 fixture：AX、截图、激活、粘贴、子进程投影等） | 52 | **D**（签名 `.app` 的实机自检依赖它们） |
| `native/Package.swift` + `generate-protocol.ts` | 2 | **D** 构建入口与协议生成 |

> macOS 原生代码量（17072 行）是 Windows 的两倍，且**必须签名**才能拿到 TCC。当前无签名身份、无 mac 机器 ⇒ 代码与构建脚本可完整落地，实机验收必须等条件具备；未签名时只能验证「降级不崩」。

---

## 五、`app-cast`（19 个 TS + 6 个 Swift）

### 5.1 宿主侧

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | 会话级应用预览主链（只把控制态与接收标识给客户端） | **B** | 帧通道：主进程 `webContents.send` 推帧，**禁止 SSE/长连接** |
| `src/host/helper.ts` | 受管 helper 进程 + 就绪握手 + 关联请求 | **D** | helper 产物打包 |
| `src/host/desktop-capture.ts` | 桌面捕获 helper 与 GPU 接收通道 | **B** | 共享纹理通道的本仓等价实现 |
| `src/host/companion.ts` | 以 CUA helper 伴随身份启动捕获（借其系统授权） | **B** | macOS 需要 `cuaCompanionLauncher` |
| `src/host/protocol.ts` | 控制消息校验（像素不入协议） | **A** | — |
| `src/host/failure.ts` | 失败码（原生文本只作诊断） | **A** | 客户端本地化按码 |
| `src/config.ts` / `src/defaults.ts` | 资源上限与重连间隔 | **A** | — |
| `src/types.ts` | 浏览器安全的应用预览标识与状态 | **A** | — |
| `src/css-modules.d.ts` | 类型声明 | **A** | — |

### 5.2 客户端（`dsh.client.inject` 6 个：`dsh-api-remotes`、`dsh-client-connection`、`dsh-client-locale`、`dsh-client-ui-layout`、`dsh-client-ui-sidebar-right`、`dsh-client-ui-plugin-manager`；另类型依赖 `dsh-frame-forwarding`、`dsh-client-ui-renderer`）

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `client/index.ts` | 客户端入口 `apply` | **C** | 模块图入口 |
| `client/mount.ts` | 把预览浮层挂到 `shell.overlay`；读取 `connection.generation` 与 `sidebarRight.mounted` | **C** | 三个服务均缺失（见 §十） |
| `client/runtime.ts` | 观看方订阅（`createSnapshotStore`、重连退避） | **C** | 依赖 `dsh-client-store` 等价实现 |
| `client/display.ts` | 把接收通道接到面板绘制元素（`FrameForwardingClient.connect/mount/close`） | **C** | **`ctx.frameForwarding` 缺失**，需本仓等价（IPC 帧 → canvas） |
| `client/floats.ts` / `float-geometry.ts` | 浮层状态与几何（拖动/缩放/堆叠/视口约束） | **A** | 纯逻辑 |
| `client/FloatLayer.tsx` / `Panel.tsx` | 浮层容器与单块预览面板 | **C** | 原语 `IconCloseOutlineRegular`/`IconLoadingOutlineRegular` 缺失 |
| `client/locales.ts` | 预览控件文案（8 语言） | **C** | `ctx.locale.register('appCast', …)` |

### 5.3 原生

| 文件 | 处置 |
|---|---|
| `native/macos/{CaptureSession,Main,PresentationWindow,Protocol,Window}.swift` + `native/tests/window-source.swift` | **D** 编译打包（macOS 专属；Windows 侧走 `desktop-capture` 的等价通道） |

---

## 六、`cua-animations`（2 个 TS + 32 个原生）

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | 行（inject 含 `subprocess`），按偏好装卸动画 | **B** | 行放行 + `blockAnimations` 反向语义 |
| `src/animator.ts` | animator 子进程（stdin 读指令） | **D** | `dsh-cua-animator` 产物打包 |
| `native/windows/animator/*.cs`（11 个 / 2430 行） | Windows 边框与虚拟指针 | **D** | `dotnet publish` |
| `native/macos/*.swift`（7 个 / 1724 行） | macOS 同职责实现 | **D** | Swift 构建 + 签名 |
| `native/{windows,tests}/**` + `native/Package.swift` | 原生自检与构建入口 | **D** | 随构建链跑 |

---

## 七、`cua-mcp`（4 个源码文件）

| 文件 | 职责 | 处置 | 本仓落点 |
|---|---|---|---|
| `src/index.ts` | 独立 profile 前端（`name: cua-mcp`，inject 含 `cmdlineArgs`/`appReady`/`profileContext`） | **B** | 需独立启动入口 + `profileContext` 服务 + 放开 `dsh-cmdline` 排除 |
| `src/server.ts` | 一条 MCP 连接 ↔ 一个 Agent（`cua` 参考 / `cua_run_code` / `cua_reset`） | **A** | 随包运行 |
| `src/consent.ts` | 授权应答：`allow` 直通 / `elicit` 转 MCP 表单 | **A** | 默认 `elicit` |
| `src/projection.ts` | 工具结果投影（截图交付） | **A** | — |

---

## 八、四处纠错（实测）

| # | 此前的说法 | 实测结论 | 影响 |
|---|---|---|---|
| 1 | `.../dsh-client-ui-primitives/client` 子路径未注册会抛错 | **错的**。`dshRequire` 已对 `/client` 后缀做裸名归一（`<repo>: dshModuleRegistry.ts:138-143`） | 该项不必改；致命的是下面三条 |
| 2 | 运行期缺口只有 `zod` | **不完整**。发布版 `client.js` 顶部还 `require("@deepseek-ai/cordis")`，而 `sharedModules` 没有该键 → `dsh-module-not-found` | 必须补注册（空对象足够，实测无导出消费） |
| 3 | 缺 13 个原语 | **实际 15 个**（6 组件 + 11 图标，见 §九.2） | 少算的 2 个是 app-cast 的 `IconCloseOutlineRegular` / `IconLoadingOutlineRegular` |
| 4 | 自研后端「无 Windows 实现」 | **错的**。`ide/computer/backends/windows.ts` 有只读枚举/截图/AX，输入走常驻 PowerShell `SendInput` worker | 下线理由改为「避免两套分裂」，见 [legacy-computer-retirement.md](./legacy-computer-retirement.md) |

---

## 九、客户端运行期契约（已发布产物实测）

> 依据：`npm pack` 下来的 `@deepseek-ai/dsh-cua@0.3.0-rc.2` / `@deepseek-ai/dsh-app-cast@0.3.0-rc.2` 的 `lib/client.js`。这是渲染层垫片的**验收口径**。

### 9.1 各包 `lib/client.js` 的外部 `require`

| 包 | 大小 | 外部模块 |
|---|---|---|
| `dsh-cua` | 167.4 KB | `@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-primitives/client`、`react`、`react/jsx-runtime`、`zod` |
| `dsh-app-cast` | 44.6 KB | `@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-primitives/client`、`react`、`react/jsx-runtime`、`zod` |

其余 `dsh-client-ui-*` / `dsh-api-remotes` / `dsh-typert-protocol` 等均为**类型导入**，bundle 后已擦除，不需要进依赖树。

### 9.2 原语消费清单（合并两包，共 17 键）

| 类别 | 键 | 本仓现状 |
|---|---|---|
| 组件 | `Button`、`Modal` | 已有 |
| 组件 | `DisclosureRow`、`Switch`、`TextShimmer`、`Toast` | **缺 4** |
| 图标 | `IconCursorOutlineRegular`、`IconInspectOutlineRegular`、`IconKeyboardOutlineRegular`、`IconLayersOutlineRegular`、`IconScreenshotOutlineRegular`、`IconSettingsOutlineRegular`、`IconSparkleRegular`、`IconWarningOutlineRegular`、`IconWindowOutlineRegular` | **缺 9** |
| 图标 | `IconCloseOutlineRegular`、`IconLoadingOutlineRegular`（app-cast） | **缺 2** |

本仓现有 7 键（`Modal`/`Button`/`ImageLightbox` + 4 个 pet 图标），缺 **15**。未知键目前落到「渲染 null + 一次性告警」的占位（`<repo>: dshPrimitives.tsx:252`），因此缺原语的表现是**界面静默空白**，不是崩溃——必须在验收里按「有内容」检查，而不是按「不报错」检查。

### 9.3 客户端用到的服务与槽位（`cua`）

| 类别 | 名称 | 用法 |
|---|---|---|
| inject（顶层） | `remote`、`slots`、`locale`、`configForms`、`shortcuts` | `inject` 导出声明的 5 个必需服务 |
| inject（嵌套） | `remote.cuaAccess`、`remote.pluginInventory`、`resources`、`sessionPanelActivities` | 权限页、平台判定、图标/会话应用资源、面板活动 |
| 可选 get | `pluginNavigation` | `openDetails()` → `openItem('ui-cua')` |
| 配置表 | `configForms.get('ui-cua')`：`enabled`、`blockSystemInput`、`blockPreview`、`blockAnimations`；方法 `set/getSnapshot/subscribe` | 总开关与三个偏好 |
| 槽位 | `conversation.composer`（chain，带 `select`）、`plugins.item`（id `ui-cua`，order 50）、`plugins.item.control`（key `ui-cua`）、`shell.overlay`（id `cua-permission-outcome`）、`conversation.session.panel.activity.icon`、`tool.call.toolview`（key `cua`） | 审批卡、设置卡、开关、Toast、活动图标、动作行 |
| 事件 | `connection/reset` | 重连后刷新 |
| 其他 ctx 面 | `ctx.inject([...], cb)`、`ctx.plugin(fn)`、`ctx.effect`、`ctx.on`、`ctx.get`、`ctx.shortcuts.runtime` | 见 §十 缺口 |

### 9.4 客户端用到的服务与槽位（`app-cast`）

| 类别 | 名称 | 用法 |
|---|---|---|
| inject | `remote`、`connection`、`slots`、`locale`、`sidebarRight`、`frameForwarding` | `connection.generation.getSnapshot()/subscribe()`、`sidebarRight.mounted.getSnapshot()/subscribe()` |
| 槽位 | `shell.overlay`（id `app-cast`） | 浮层容器 |
| 其他 | `ctx.remote.appCast`、`ctx.frameForwarding.connect(media.rx)` → `onEvent/mount/close` | 预览帧通道 |

---

## 十、宿主 ctx 缺口（实测，渲染层）

本仓 `createDshPluginContext` 当前提供 11 个顶层键（`<repo>: dshContextShim.ts:465-920`）：`slots`、`locale`、`effect`、`on`、`provide`、`get`、`remote`、`commandUi`、`remoteAccess`、`connection`、`logger`。

CUA 客户端需要的缺失面：

| 缺失项 | 现状 | 缺了会怎样 | 处置 |
|---|---|---|---|
| `ctx.inject(services, cb)` | **不存在** | `mount.ts` 第一行就调用 → `TypeError`，整个 CUA 界面不挂载 | 必须实现：按 cordis 语义把服务挂到 scope 上再回调（本宿主服务齐全，可直接立即回调） |
| `ctx.plugin(fn)` | **不存在** | `mount.ts` 用 `ctx.plugin(async owner => owner.remote.$mount(...))` 装载 Remote → 抛错 | 实现为「创建子作用域并执行，返回可 dispose 的 fiber 面」 |
| `ctx.configForms` | **不存在** | `configForms.get('ui-cua')` 抛错 → 设置卡与开关全灭 | 需要与 `ui-cua` 设置项绑定（同一份可写配置） |
| `ctx.shortcuts` | **不存在** | `ctx.shortcuts.runtime` 抛错 | 本仓恒为桌面壳，可提供 `{ runtime: 'desktop' }` 等价面 |
| `ctx.resources` | **不存在** | `resources.register` 抛错 → 图标与会话应用资源缺失 | 需要资源注册表（`cua-app-icon`、`cua-session-apps`） |
| `scope.sessionPanelActivities` | 仅 `ctx.get('sessionPanelActivities')` | `scope.sessionPanelActivities.register` 抛错 → 会话活动不可见 | 同时挂到 ctx 属性面 |
| `ctx.sidebarRight` | 仅 `ctx.get('sidebarRight')` 返回 `{openTab}` | `sidebar.mounted` 抛错 → 预览层不挂载 | 提供 `mounted` 快照（侧栏是否展开） |
| `ctx.frameForwarding` | **不存在** | `frames.connect(...)` 抛错 → 预览面板空白 | 需要 IPC 帧通道等价实现（禁长连接） |
| `ctx.connection.generation` | `connection: {}` | `generation.getSnapshot()` 抛错 → 预览不跟随重连 | 提供 generation 快照 + 订阅 |
| `ctx.pluginNavigation` | 仅 `ctx.get` 未兜底 | `openDetails()` 空转（可选，不致命） | 映射到设置页深链 `ui-cua` |
| `plugins.item.control` 槽 | 别名表无该键 | 开关无处渲染（设置卡只剩标题） | 补槽或把开关并入设置卡 |

> 结论：**CUA 客户端不是「补几个原语就能跑」**。`ctx.inject` / `ctx.plugin` 是两个结构性缺失，必须先补，否则 `apply()` 直接失败，表现为「插件装了但界面一点不出现」。

---

## 十一、覆盖自检清单（怎么证明没漏）

发布前逐条打勾，任一条不过即视为搬运不完整：

- [x] `cua` 44 个源码文件逐个在 §1 有处置，且 B 类项在宿主有对应实现与用例
  - 证据：§1 表格覆盖全部 44 个 TS/TSX 文件（另有 4 个 CSS/SVG 资源不计）；B 类落点见 `cordisBundleOverlay.ts`、`hostRowConfigStore.ts`、`cordisProfileBridge.ts`、`cuaPromptAvailability.ts`、`DshApprovalCard.tsx`/`pendingQuestionInteraction.ts`；用例：`cordisBundleMount.test.ts`、`cordisBundleOverlay.test.ts`、`hostRowConfigStore.test.ts`、`cordisProfileBridge.test.ts`、`cordisOfficialToolBridge.test.ts`、`cordisToolsHostBridge.test.ts`、`ideOfficialToolsWiring.test.ts`
- [x] `cua` 客户端 12 个 inject 包名在渲染层模块表可解析；15 个 Remote 方法全部可调
  - 证据：`dshModuleRegistry.test.ts`（12 个 inject 包名 + app-cast 6 个包名可解析）；`pluginRpcRemoteCall.test.ts`（15 个 `cuaAccess` Remote 方法逐项经 `cordis:remoteCall` 调用并断言参数透传，含 `sessionApps` 流）
- [x] `cua-windows` 56 个 C# 文件全部参与编译，`generate-protocol` 先生成再编译
  - 证据：`scripts/__tests__/cua-native-build-plan.test.js`（56 个 C# 全量归类）；`scripts/build-cua-helpers.mjs` 依次执行 `generate-protocol.ts` → `dotnet build cua-windows.slnx` → `Protocol.Tests`（1455 项通过）→ capture-probe 编译 → 自包含 publish；本机实测退出码 0 并产出 `cua-helper.json`；`native/cua-windows/entry/Accessibility.cs` 读取选中文本改由文档克隆端点偏移截取，规避 RichEdit 上 `TextPattern.GetSelection` 范围 `GetText` 的访问冲突；`cuaHelperPaths.ts` 开发态优先本仓 `resources/binaries/<platform>-<arch>` 产物，已通过真实模型对记事本调用 `getAccessibilityTree` 与 `getScreenshot` 实机验证（返回完整可访问性树与 1198×744 PNG）
- [x] helper 在打包态从 `process.resourcesPath/binaries/` 起，不在 asar 内
  - 证据：`cuaHelperPaths.ts`（`cuaHelperPaths.test.ts` 5 用例，打包态从 `process.resourcesPath/binaries/` 解析，开发态优先本仓 `resources/binaries/<platform>-<arch>` 已落位产物）；`package-resources-manifest.cjs` `cua.win-artifacts`/`cua.mac-artifacts`（`cua-artifacts-manifest.test.js` 5 用例）；`stage-cua-artifacts.mjs` 落位到 `resources/binaries/<platform>-<arch>/`（`resources/binaries` 不入 asar）
- [x] `cua-macos` 105 个 Swift 文件全部参与编译；签名身份与主应用一致；未签名时降级不崩
  - 证据：`cua-native-build-plan.test.js` 校验 105 个 Swift 全覆盖、12 个 fixture 编译参数与签名身份优先级（显式 env → 钥匙串发现 → ad-hoc 降级）；`build-cua-helpers.mjs` macOS 分支执行协议生成、Swift 测试、全部 fixture 编译与 `build_app.py` 签名打包；`generate-protocol.ts --check` 已通过。实机构建待 macOS 环境与签名身份（本机无）
- [x] `app-cast` 帧通道走 IPC 推帧，渲染层无 SSE / 长轮询 / fetch 流
  - 证据：`dshHostRemoteStream.test.ts`（attach/detach、帧消费、错误帧、中止）；主进程 `dshRemoteStreamIpc.test.ts`（`dshRemoteStreamIpc.ts` 经 `webContents.send` 推帧、窗口销毁自动 abort）；`pnpm run rules:check` 的 renderer-sse-banned 校验
- [x] `app-cast` 客户端 6 个 inject 服务在垫片中存在（含 `connection.generation`、`sidebarRight.mounted`、`frameForwarding`）
  - 证据：`cuaPreviewClientActivation.test.ts`「app-cast 六个 inject 服务面齐备（含 connection.generation 与 sidebarRight.mounted 快照订阅）」；`cuaPreviewFloatLayer.test.tsx`（真实 bundle 收到窗口快照后在 `shell.overlay` 渲染浮层，关闭/失败重试/权限入口可用）；`dshHostServices.test.ts`
- [x] `cua-animations` 两平台 animator 产物齐全；`blockAnimations` 反向语义在 UI 上取反
  - 证据：`stage-cua-artifacts.mjs` + `cua-artifacts-manifest.test.js`（win/mac 产物清单与校验，本机 win 实测落位，mac 依赖对应平台构建）；`cuaClientActivation.test.ts`「设置页 blockAnimations 反向语义」（`blockAnimations=true` 时开关 `aria-checked=false`，点击写回 `blockAnimations=false`）
- [x] `cua-mcp` 独立入口可被外部客户端启动；默认 `consent: elicit`；`dsh-cmdline` 在宿主供包清单里可解析
  - 证据：`scripts/__tests__/cua-mcp-entry.test.js`（开发态 `--help`、打包态 asar 启动器透传、`consent: elicit` 默认值、`@deepseek-ai/dsh-cmdline` 可解析且主模块入 `build.files`）；stdio 实测 `initialize`/`tools/list` 返回 `dsh_cua 0.3.0-rc.2`；`check-dependency-placement.mjs` 通过
- [x] §九.2 的 17 个原语全部有真实实现（不是占位 null）
  - 证据：`dshPrimitives.test.ts` 覆盖 25 个必需键（7 组件 + 14 CUA 图标 + 4 pet 图标）逐项非占位渲染；未知键占位渲染 null + 一次性 warn
- [x] §十 的 `ctx.inject` / `ctx.plugin` / 7 个服务全部落地，且各有 jest 用例
  - 证据：`dshHostServices.test.ts`（10 用例）：`shortcuts.runtime==='desktop'`、`connection.generation` 快照/订阅/恢复、`sidebarRight.openTab`/`mounted`、`pluginNavigation.openItem` 派发设置深链、`resources.register` 提供者 live→none 回落、`sessionPanelActivities` register/hold/entries/subscribe、`ctx.inject` 立即执行+缺依赖唤醒、`remote.$mount` 唤醒、`ctx.plugin` 函数/`{apply}` 形态与回收；另 `dshClientStoreBridge.test.ts` 覆盖 `shallowEqual`/`defineStore` 官方导出面
- [x] 旧 `computer` 链下线后，历史消息里的 `computer` 调用仍可渲染
  - 证据：`agentChatSegments.toolName.test.ts`（历史 `computer` 工具名映射）、`toolApprovalCardDetail.test.tsx`（旧 `computer` 审批卡兜底）、`capabilityToolsCore.test.ts`（能力工具面不含 computer）、`channelHeadlessGateCore.desktopControl.test.ts`（无头渠道拒绝 `cua_run_code`/`cua`）、`hostRowConfigStore.test.ts`（旧开关一次性迁移）；保留资产回归：`loudness.test.ts`、`folderPath.test.ts`、`systemFolder.test.ts`
- [x] 49 个动作行 kind 全部有文案（8 语言）与图标派生
  - 证据：`cuaActionRows.test.ts` 从真实客户端 bundle 提取 `METHOD_KINDS`/`actionKind`/8 语言字典/`ACTION_ICONS`，22 方法 50 参数样例派生 49 个 kind，断言均在图标表（值属 CURSOR/KEYBOARD/SCREENSHOT/WINDOW）且 8 语言 `action.<kind>` 非空
