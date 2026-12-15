# CUA 能力矩阵（操作协议 / 服务契约 / 注册点 / 配置）

- 配套：[README.md](./README.md)（结论与路线）、[host-integration.md](./host-integration.md)（落点与测试）
- 权威来源：`dsh: packages/computer-use/cua/src/protocol.ts`（协议 schema）、`access.ts`（Remote）、`config.ts`（配置字段）、`client/mount.ts`（注册点）
- 说明：本文只描述「有什么、怎么约束」，不含实现代码

---

## 一、模型可见操作（25 个）

协议入口 `Request` / `SystemInputRequest`（`protocol.ts:107,110`）；判别字段 `method`，参数对象 `strict()`——**多传一个字段即拒绝**。

### 1.1 能力探测

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `getCapabilities` | 无 | `platform`、`permissions{accessibility,screenRecording}`、`appLevelAccessibility`、`systemInput`、`keyboard[]`、`sessionLocked`、`methods[]`、`coordinateSpace` | 不触发系统权限弹窗；Windows 的 `appLevelAccessibility=false`、`systemInput=true`、`keyboard=['window']`（`cua-windows/src/index.ts:15-27`） |

### 1.2 应用发现与选择

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `listApps` | 无 | 正在运行的可见应用（`id/name/bundleId/isRunning/pid`） | 原生枚举，不产生授权 |
| `findApps` | `query: string \| null` | 同上（按名称模糊匹配，上限 `maxAppMatches`，默认 20） | `query` 为 `null`/`''` 时动作行记为 `findAllApps` |
| `getApp` | `selector: string` | `{appHandle, name, bundleId?, running}` | **`appHandle` 是后续一切操作的唯一入口**；选择动作本身触发应用级同意 |
| `launchApp` | `appHandle` | `AppResult` | 启动后可立即读状态；失败保持原 handle 语义 |

### 1.3 窗口

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `activate` | `appHandle` | `ActionResult`（`dispatched`、`foregroundChanged`） | **前台聚焦**；返回的 `windowId` 只供事件旁路，模型不可见 |
| `show` | `appHandle`、`windowId?` | `ShowResult`（含 `windowId`、`foregroundChanged`） | **后台恢复**（不抢前台）；无 `windowId` 时由 provider 选 |
| `listWindows` | `appHandle` | `{windowId, appName, title, bounds, isOnScreen, onCurrentSpace}[]` | 全局屏幕坐标 bounds |

> **能力边界**：窗口操作只有「前台聚焦」与「后台恢复」两种，**没有 move / resize / minimize / close**。窗口的位置尺寸只能读（`bounds`），改了就等于换了上下文（见 1.4 校验）。

### 1.4 状态读取

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `getState` | `appHandle`、`windowId?`、`includeMenus?`、`details?`、`showDiff?`、`maxElements?`、`maxDepth?` | `{appHandle, windowId, focusedWindowId?, snapshotId, tree, windows, truncated, hasUnreadableElements?}` | `tree` 是人可读文本；`snapshotId` 是后续元素操作的门票；`showDiff` 走增量（原生默认 50 条通知） |
| `listActions` | `appHandle`、`windowId?`、`snapshotId`、`elementId` | `string[]`（该元素声明的动作名，可为空） | 读前校验 snapshot 归属 |

`getState` 有副作用：它记录「当前快照」，并在带 `windowId` 时确认窗口活动状态——这会推动 `WINDOW_CHANGED` 的判定基线。

### 1.5 动作执行

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `getActionSchema` | `action: string` | `{type:'object', properties:{argument}, required, additionalProperties:false}` | 动态 schema，模型据此构造 `performAction` 参数 |
| `performAction` | `snapshot` + `action` + `argument?` | `ActionResult` | 走可访问性（背景执行），不移动真实指针 |
| `invoke` | `snapshot` | `ActionResult` | 元素的默认动作；动作行记为 `performAction` |
| `setValue` | `snapshot` + `value: json` | `ActionResult` | 直接设值（不模拟键盘） |
| `selectText` | `snapshot` + `text` + `prefix?`/`suffix?`/`selectionType?` | `ActionResult` | `selectionType=cursor_before/cursor_after` 时是「放光标」语义 |

### 1.6 指针输入

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `mouseMove` | 三选一线制目标 + `useSystemInput?` | `HoverResult`（`hoverRoute`、`systemPointerMoved`） | 三条路径：可访问性 / 系统指针 / 窗口消息 |
| `toggleMouse` | `window` + `mouseButton?` + `direction: down\|up` | `ActionResult` | 按下与抬起分离，可与 `click` 组合做长按 |
| `click` | 三选一目标 + `clickCount?(1\|2)` + `holdMs?` + `mouseButton?` + `modifiers?` | `ActionResult` | 左键支持 1/2 次；右/中键只支持 1 次；`holdMs=0` 视为普通点击 |
| `scroll` | 绝对/相对坐标 + `deltaLinesX/Y`（各 −10..10） | `ActionResult` | 两轴同时为 0 时动作行摘要为「无」 |
| `drag` | 绝对/相对 from→to + `mouseButton?` + `modifiers?` | `ActionResult` | 宿主补 `durationMs`（默认 400）与 `steps`（默认 20） |

### 1.7 键盘与文本

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `pressKey` | `appHandle` + `key` + `modifiers?` + `windowId?` + `useSystemInput?` | `ActionResult` | 组合键；键位记法见 §六 |
| `sendKeyEvent` | 同上 + `direction: down\|up` | `ActionResult` | 长按/释放分离 |
| `typeText` | `appHandle` + `text` + `windowId?` | `ActionResult` | 逐字符输入（`textEventIntervalMs` 默认 0.25ms） |
| `paste` | `appHandle` + `text` + `format?: text\|html` + `windowId?` | `ActionResult` | 走剪贴板；上限 `maxClipboardBytes` 32MB、读回超时 1000ms |

### 1.8 截图

| method | 参数 | 返回要点 | 备注 |
|---|---|---|---|
| `screenshot` | `appHandle` + `windowId` | `ScreenshotResult`（PNG/JPEG/WebP/GIF、`pixelWidth/Height`、`bounds`、`coordinateSpace='screenshot-pixels'`） | 模型侧按长边与字节上限压缩；**同时设定后续绝对坐标的参照系** |

---

## 二、native-only 操作（6 个，不进模型 schema）

`protocol.ts:122-128`。宿主内部调用，模型完全不可见：

| method | 参数 | 用途 |
|---|---|---|
| `permissionStatus` | 无 | 系统 TCC 权限查询（macOS 辅助功能 / 屏幕录制） |
| `applicationIcons` | `paths: string[]` | 权限页应用图标（PNG data URL，≤64KB/个） |
| `requestPermission` | `permission: accessibility\|screenRecording` | 触发系统权限申请 |
| `openPermissionSettings` | 同上 | 打开系统设置对应面板 |
| `getHeldInputs` | 无 | 查询当前按住的键/鼠标（防卡死） |
| `releaseHeldInputs` | 无 | 释放残留按住状态 |

宿主补全的原生资源参数（模型也不可见）：`NativeResourceParameters`（`protocol.ts:113-120`）——`getState` 的遍历上限、`drag` 的时长/步数、`paste` 的剪贴板上限、`findApps` 的匹配上限。

---

## 三、坐标与校验规则

| 规则 | 内容 | 证据 |
|---|---|---|
| 默认参照系 | 绝对坐标 = **最近一次 `screenshot` 返回图片的像素**；`relative:false` 省略即默认 | `protocol.ts:29` |
| 相对坐标 | `relative:true` 时 `x`/`y` 为 **0–999 千分比**（整数），宿主派发前折算成窗口像素并**删除 `relative` 字段** | `protocol.ts:30`、`coordinates.ts` |
| 无截图 | 绝对坐标但当前帧无图 → `SCREENSHOT_REQUIRED` | `coordinates.ts:62` |
| 快照过期 | `snapshotId` 与当前帧不匹配 → `STALE_SNAPSHOT` | `coordinates.ts:60` |
| 窗口变化 | 可访问性边界与显示边界冲突（移动/缩放/DPI 变化）→ `WINDOW_CHANGED` | `types.ts:298` |
| 元素引用 | `elementId` 由 provider 定义，**至少在一个快照生命周期内有效** | `protocol.ts:25` |
| 坐标取值 | `point` 非负；相对坐标上限 999；`deltaLines` −10..10 | `protocol.ts:9-10` |

> 迁移要点：坐标校验发生在**宿主侧**（`coordinates.ts`）而非原生侧，因此本仓只要保证「截图产物 → 帧缓存 → 派发前复检」这三步顺序，就能复现全部错误码语义。

---

## 四、错误码

### 4.1 授权与系统输入

| 码 | 触发 | 模型应做 |
|---|---|---|
| `APP_ACCESS_REQUIRED` | 使用 `appHandle` 前未完成应用选择/同意 | 先 `getApp` |
| `APP_ACCESS_REVOKED` | 授权被撤销 / 复检 revision 变化 | 重新 `getApp`，不得重放输入 |
| `APP_ACCESS_DENIED` | 用户明确拒绝该应用 | 换方案，禁止绕过 |
| `SYSTEM_INPUT_PENDING` | 上一次系统输入审批未结算 | 等待 |
| `SYSTEM_INPUT_DENIED` | 本会话已拒绝系统输入 | 改用窗口定向动作 |
| `SYSTEM_INPUT_UNAVAILABLE` | 子代理不允许系统输入 | 上报主任务 |
| `SYSTEM_INPUT_APPROVAL_UNAVAILABLE` | 无人工应答者（无头/自动化场景） | 降级 |
| `SYSTEM_INPUT_APPROVAL_CANCELLED` | 审批被关闭 | 继续非系统输入路径 |

### 4.2 窗口与状态

| 码 | 含义 |
|---|---|
| `WINDOW_CHANGED` | 窗口移动/缩放/DPI 变化，输入未派发 |
| `WINDOW_OBSCURED` | 目标点被其它窗口或系统界面遮挡（不得原样重试） |
| `STALE_SNAPSHOT` | 元素快照过期 |
| `SCREENSHOT_REQUIRED` | 绝对坐标缺少参照截图 |
| `FOREGROUND_REQUIRED` | 该动作必须前台执行 |
| `NATIVE_PROTOCOL` | 原生回包与本请求不匹配（含截图窗口/尺寸不符、prepare 帧无对应请求） |

### 4.3 传输与生命周期（`native-client.ts`）

| 码 | 含义 |
|---|---|
| `NATIVE_IO` / `NATIVE_EOF` / `NATIVE_EXITED` | 通道异常或 helper 退出 → 必须重新取 handle |
| `NATIVE_TIMEOUT` | 超时（`timeoutMs` 默认 30s） |
| `NATIVE_BUSY` | 同一连接并发派发（必须串行） |
| `NATIVE_CANCELLED` | 取消且已确认未生效 |
| `NATIVE_CLEANUP` | **取消未确认**，可能已生效 → 必须先看现场再重试 |
| `NATIVE_CLOSED` / `NATIVE_DISPOSED` | 连接已关闭 |
| `NATIVE_REQUEST_LIMIT` / `NATIVE_RESPONSE_LIMIT` | 超过 `maxRequestBytes`(1MB) / `maxResponseBytes`(32MB) |

> `NATIVE_CLEANUP` 是移植时最容易漏的一条：它要求「先 `getState` 或 `screenshot` 确认现场，再决定是否重试输入」，不能在 UI 层做无脑重试。

---

## 五、服务与事件契约

### 5.1 服务

| 服务 | 类型 | 语义 | 本仓状态 |
|---|---|---|---|
| `ctx.computerUse` | 单槽注册表（`Service`） | `register(name)` → disposer；**第二次注册直接抛错**，保证全应用只有一个 CUA 提供方 | 启用时由官方行提供（已落地） |
| `ctx.cuaAccess` | Typert Remote | 人类可见的控制面（见 5.2） | 启用时由官方行提供（已落地） |
| `ctx.cuaPrograms` | 服务 | `release(agent)` / `releaseInputs(agent)` / `screenshotRequestTarget(image)` | 启用时由官方行提供（已落地） |
| `ctx.cuaEnabled` | 反射/配置 | `ui-cua.enabled`，驱动 runtime-group 装卸全部 CUA 行 | 启用时由官方行提供（已落地，关闭时视为未提供） |
| `ctx.cuaInputPreference` | 偏好对象 | `blocked` / `register()` / `available()` | 启用时由官方行提供（已落地） |
| `ctx.cuaPreviewPreference` | 偏好对象 | 同上（app-cast 消费） | 启用时由官方行提供（已落地） |
| `ctx.cuaAnimationPreference` | 偏好对象 | 同上（animations 消费） | 启用时由官方行提供（已落地） |
| `ctx.cuaCompanionLauncher` | 服务（仅 macOS） | 启动签名伴随进程 | 随官方 `dsh-cua` 行提供；macOS 实机待签名环境 |

`*Preference` 的 `available()` 语义是**「有插件登记了消费方」**（`consumers.size > 0`），不是「功能可用」。迁移时不要照抄成功能探针，否则设置页开关的显示条件会失真。

### 5.2 `cuaAccess` Remote 方法（15 个）

| 方法 | 模式 | 用途 |
|---|---|---|
| `systemInputConfiguration()` | 单值 | `{blocked, writable}`（`blocked:null` = 平台不支持） |
| `setSystemInputBlocked(blocked)` | 写 | 落盘到 provider 配置项并重载 |
| `previewAvailable()` | 单值 | 是否有插件在显示预览 |
| `animationsAvailable()` | 单值 | 是否有插件在显示动画 |
| `ptcConfiguration()` | 单值 | `{persistent, writable}` |
| `enablePersistentPtc()` | 写 | 把 PTC 改成持久执行模式 |
| `applications()` | 单值 | `{allowedApps, blockedApps, persistentAvailable}` |
| `systemStatus()` | 单值 | 系统权限观察 + 原生进程元数据 |
| `applicationIcons()` | 单值 | 路径 → PNG data URL |
| `requestPermission(permission, locale)` | 写 | 申请系统权限 |
| `openSettings(permission, locale)` | 写 | 打开系统设置 |
| `revoke(id)` | 写 | 撤销「总是允许」 |
| `sessionAppIcon(sessionId, id)` | 单值 | 会话内应用图标 |
| `sessionApps(sessionId, signal)` | **stream** | 会话正在操作的应用列表（全量替换语义） |
| `retryApproval(id)` | 写 | 清掉「总是拒绝」，下次重新询问 |

### 5.3 事件

| 事件 | 类型 | 载荷 | 约束 |
|---|---|---|---|
| `cua/operation-submit` | `emit` | `sessionId`、`method`、`target{appId,appName,windowId?}`、`useSystemInput`、`finished: Promise<{windowId?}>` | 每次请求恰好一次；`activate`/`show` 的窗口 id 只能从 `finished` 拿 |
| `cua/operation-prepare` | `parallel` | 指针坐标与手势 | **仅 pointer 输入会等待**（最多 2s）；无监听者时宿主**不得**给原生请求加 `prepare:true` |

> `prepare` 是纯旁路：它的唯一作用是让动画/预览在「输入真正落地前」先摆好位置。移植时必须保留「有订阅才等待」的条件，否则每条点击白等 2 秒。

### 5.4 工具与技能

| 项 | 名称 | 触发条件 |
|---|---|---|
| raw 工具 | `cua` | Agent 的 preset 命中 `config.agentPreset`（默认 `'ptc'`） |
| 程序工具 | `cua_run_code` | 其余 Agent；程序内 `globalThis.cua` 由 initializer 注入 |
| 技能 | `computer-use` | `offerSkill:true` 且存在 `skills` 服务 |

`agentPreset: false` 可强制所有 Agent 走程序工具；反过来，想只要 raw `cua` 就要让 preset 命中。

---

## 六、动作行 49 个 kind（`cuaActions`）

`client/actions/ActionRow.tsx:49-61` + `action-model.ts`。移植时这张表就是「工具调用行图标 + 中文动词」的完整清单：

| 图标 | kind |
|---|---|
| 光标（27） | `click`、`doubleClick`、`rightClick`、`middleClick`、`mouseMove`、`rightDoubleClick`、`middleDoubleClick`、`rightDoubleClickAndHold`、`middleDoubleClickAndHold`、`clickAndHold`、`doubleClickAndHold`、`rightClickAndHold`、`middleClickAndHold`、`mouseDown`、`mouseUp`、`rightMouseDown`、`rightMouseUp`、`middleMouseDown`、`middleMouseUp`、`drag`、`rightDrag`、`middleDrag`、`scroll`、`performAction`、`selectText`、`placeCursorBefore`、`placeCursorAfter` |
| 键盘（6） | `typeText`、`paste`、`pressKey`、`keyDown`、`keyUp`、`setValue` |
| 取景框（1） | `screenshot` |
| 窗口（15） | `getCapabilities`、`listApps`、`findApps`、`findAllApps`、`getApp`、`launchApp`、`activate`、`show`、`listWindows`、`getState`、`getAppState`、`getStateChanges`、`getAppStateChanges`、`listActions`、`getActionSchema` |

派生规则（arg → kind）：

- `click`：`clickCount===2` → `doubleClick` 族；`holdMs>0` → `*AndHold` 族；否则普通点击；`mouseButton` 缺省 `left`
- `drag`：按 `mouseButton` 分三族
- `invoke` → `performAction`（动作名留在展开参数里）
- `findApps`：`query` 空 → `findAllApps`，否则 `findApps`
- `getState`：无 `windowId` → `getAppState`；`showDiff` → `getStateChanges` / `getAppStateChanges`
- `selectText` + `cursor_before`/`cursor_after` → `placeCursorBefore` / `placeCursorAfter`
- `toggleMouse` + `down`/`up` → `mouseDown`/`mouseUp`（按 button 细分）
- `sendKeyEvent` → `keyDown`/`keyUp`
- 未知 method → 无标签，用通用图标 + 原样 method 文本

摘要文本规则：`typeText`/`paste`/`selectText` 取 `text` 首行（≤200 字符，截断补 `…`）；`getApp` 取 `selector`；`pressKey`/`sendKeyEvent` 走键位记法；`scroll` 走方向文案；其余为「无摘要」。

---

## 七、键位记法（`key-notation.ts`）

| 维度 | 规则 |
|---|---|
| 平台判定 | 调用里出现单平台拼写（`command`/`cmd`/`option`/`fn` → macOS；`win` → Windows）> 已启用 provider > 兜底 Windows |
| 修饰键顺序 | macOS：`fn, control, option, shift, command, win`；Windows：`fn, win, control, option, shift, command` |
| 符号 | macOS `⌃⌥⇧⌘`；Windows 用 `+` 拼接 `Ctrl/Alt/Shift/Win` |
| 平台差异键 | `return`/`enter`：macOS `Return`、Windows `Enter`；`backspace`：macOS `Delete`、Windows `Backspace`；`del`：macOS `Forward Delete`、Windows `Delete` |
| 小键盘 | 前缀 `kp_` → `Numpad <key>` |
| 功能键 | `f1..f12` → 大写 |
| 未知键 | `capitalize(name)`；键名在全部语言里保持英文 |

---

## 八、客户端注册点（9 处）与本仓承接

| # | 上游注册面 | 名称 / key | 本仓承接 | 缺口 |
|---|---|---|---|---|
| 1 | `ctx.locale` | `cuaPermissions`（8 语言 × 69 键） | ✅ 垫片 `ctx.locale.register` | 无 |
| 2 | `conversation.composer`（priority −1） | 审批卡 | ⚙️ 别名表已登记 | 需确认「链式 + priority」消费语义 |
| 3 | `plugins.item` | `id:'ui-cua'` order 50 | ⚙️ 词表已登记 | 需确认 `view:'summary'/'page'` 两态渲染 |
| 4 | `plugins.item.control` | `key:'ui-cua'` | 🕳️ **未登记**（`pluginSlotAliasMap.ts:178-190` 无该项） | 必须补 |
| 5 | `shell.overlay` | `id:'cua-permission-outcome'` | ✅ 已有 | 无 |
| 6 | `sessionPanelActivities.register` | `id:'computer-use-apps'` order 400 | ⚙️ hub 已等价实现（`dshContextShim.ts:770,1161`） | **无渲染消费点** |
| 7 | `conversation.session.panel.activity.icon` | `key:'computer-use-apps'` | ⚙️ 词表已登记 | 依赖 #6 的消费点 |
| 8 | `resources.register` | `cua-app-icon` / `cua-session-apps` | 🕳️ **垫片无 `resources` 服务** | 必须补或改 hook |
| 9 | `tool.call.toolview` | key `cua` | ⚙️ 已重定向到 `chat.message.after` | 需按 49 kind 派生渲染 |

另外两个隐性依赖：

| 依赖 | 上游用法 | 本仓现状 |
|---|---|---|
| `pluginNavigation.openItem('ui-cua')` | 「打开设置」深链（卡片引导 + 预览失败按钮） | 垫片无该服务 → 需映射到设置页深链 |
| `ctx.shortcuts.runtime === 'desktop'` | 决定是否显示「实时预览」开关 | 需提供等价判定（本仓恒为桌面壳，可直接为 `true`） |

---

## 九、配置项

### 9.1 `ui-cua` 配置项（4 个，全部 Volatile）

| 字段 | 默认 | 语义 |
|---|---|---|
| `enabled` | `false` | 总开关；驱动 runtime-group 装卸全部 CUA 行 |
| `blockSystemInput` | `true` | **默认禁止系统键鼠**；设为可用才走审批链 |
| `blockPreview` | `false` | 反向语义：`false` = 未屏蔽预览 |
| `blockAnimations` | `false` | 反向语义：`false` = 未停用动画 |

> 注意 `blockPreview` / `blockAnimations` 的开关在 UI 上是「开 = 未屏蔽」，取值要取反。这是 UI 与配置语义不一致的唯一一处，移植时最容易写错。

### 9.2 共享 CUA 配置（`CuaConfigFields`，provider 继承）

| 分组 | 字段 | 默认 |
|---|---|---|
| 授权 | `blockSystemInput`、`requireSystemInputApproval` | 无默认 / `true` |
| 工具形态 | `agentPreset`、`offerSkill`、`standaloneRunCode` | `'ptc'` / `false` / `{}` |
| 截图 | `screenshotTarget{longEdge,maxBytes}` | 未设置（按模型路由推导） |
| 白名单 | `allowedApps[{id,name,executablePath,iconPath}]` | `[]` |
| 原生 | `helperPath`、`buildTimeoutMs`、`timeoutMs`、`connectTimeoutMs`、`screenshotTimeoutMs`、`axTimeoutMs`、`graceMs` | 无 / 300s / 30s / 5s / 5s / 3s / 3s |
| 资源上限 | `maxAppMatches`、`maxClipboardBytes`、`pasteReadTimeoutMs`、`maxRequestBytes`、`maxResponseBytes`、`maxElements`、`maxDepth` | 20 / 32MB / 1s / 1MB / 32MB / 2000 / 25 |
| 输入节奏 | `dragDurationMs`、`dragSteps`、`maxClickHoldMs`、`textEventIntervalMs` | 400 / 20 / 5000 / 0.25 |

### 9.3 `app-cast` 配置（预览）

| 字段 | 默认 | 语义 |
|---|---|---|
| `frameRate` | 15（1–120） | 可见时最大帧率 |
| `resizeSettleMs` | 120（≤2000） | 尺寸变化去抖 |
| `maxWindowsPerSession` | 3 | 每会话最多预览窗口数 |
| `minWindowSize` | 80 | 小于该尺寸不开窗 |
| `idleTimeoutMs` | 60000 | 最后一次操作后保留 |
| `turnEndTimeoutMs` | 10000 | 轮次结束后保留 |
| `helperTimeoutMs` | 10000 | helper 就绪/命令/退出超时 |
| `reconnectDelayMs` | 1000（Volatile，下发客户端） | 订阅重连间隔 |
| `axTimeoutMs` | 350 | 窗口 AX 查询超时 |
| `connectTimeoutMs` | 10000 | 帧接收端连接超时 |

### 9.4 `cua-animations` 配置

| 字段 | 默认 | 语义 |
|---|---|---|
| `timeoutMs` | 10000 | 单次指针手势上限，同时是停止宽限 |

可执行文件缺失时**整个插件不注册监听**（静默降级，CUA 仍可用）。

---

## 十、窗口操作全链路时序（移植验收基准）

```
[模型] cua{method:'click', params:{appHandle, windowId, snapshotId, elementId}}
   │
   ├─① 参数严格解析（protocol.ts strict）
   │     └─ 失败 → 直接抛 zod 错误，不产生事件
   │
   ├─② 取 Agent 原生连接
   │     └─ 无连接且用了 appHandle → APP_ACCESS_REQUIRED
   │
   ├─③ 系统输入路由
   │     ├─ useSystemInput=true 且本会话未决 → 发问题 cua-system-input（单问题 + intent.kind='approval'）
   │     │     ├─ 已 asking → SYSTEM_INPUT_PENDING
   │     │     ├─ 无应答者 → SYSTEM_INPUT_APPROVAL_UNAVAILABLE
   │     │     └─ 拒绝 → SYSTEM_INPUT_DENIED
   │     └─ 子代理 → SYSTEM_INPUT_UNAVAILABLE
   │
   ├─④ access.run() 授权复检（应用级锁内）
   │     ├─ 无选中 → APP_ACCESS_REQUIRED
   │     ├─ revoked / revision 变化 → APP_ACCESS_REVOKED
   │     └─ 用户拒绝 → APP_ACCESS_DENIED
   │
   ├─⑤ 坐标换算（coordinates.ts）
   │     ├─ relative:true → 千分比折算为像素并删除 relative
   │     ├─ 无截图 → SCREENSHOT_REQUIRED
   │     └─ snapshotId 不匹配 → STALE_SNAPSHOT
   │
   ├─⑥ emit 'cua/operation-submit'（携带 finished Promise）
   │     ├─ app-cast：turn 打开 + 有 windowId + 非 dismissed → 开/复用预览
   │     └─ animations：登记 settle 回调
   │
   ├─⑦ 有 prepare 监听者 → 原生请求附 prepare:true
   │     └─ helper 回 prepare 帧（仅 pointer，≤2s）→ 旁路先摆位 → 再 dispatch
   │
   ├─⑧ helper 执行前校验
   │     ├─ 窗口边界冲突 → WINDOW_CHANGED
   │     ├─ 目标点被遮挡 → WINDOW_OBSCURED
   │     └─ 需前台 → FOREGROUND_REQUIRED
   │
   ├─⑨ 结果回包 → 解析（activate 的 windowId 只进事件，不进模型结果）
   │
   └─⑩ finished.resolve → animations settle / app-cast 记活 / cuaAccess 记会话应用活动
         └─ 取消未确认 → NATIVE_CLEANUP（必须看现场再重试）
```

---

## 十一、应用授权状态机

```
未选择 ──getApp──> 询问中 ──允许（本会话）──> 已授权 ──revoke──> 已撤销
                     │                            │
                     ├──允许（总是）──> 持久允许 ────┘
                     ├──拒绝（本会话）──> 已拒绝 ──retryApproval──> 未选择
                     └──拒绝（总是）──> 持久拒绝 ──retryApproval──> 未选择
```

| 落点 | 值 |
|---|---|
| 问题 id | `cua-app-access`（应用）/ `cua-system-input`（系统键鼠） |
| 审批意图 | `intent.kind === 'approval'`；`intent.remember` 存在时卡上出现「记住」 |
| 持久化 | `$DSH_HOME/storages/cua_permissions_<sha256(profile)>.json`（带文件锁） |
| 系统输入持久性 | **仅内存**，会话关闭/进程重启即失效 |
| 复检时机 | 每次 `access.run()` 都复检 `revoked` + `revision`——授权中途撤销立即生效 |

---

## 十二、会话应用活动

| 概念 | 值 |
|---|---|
| 活动 id | `computer-use-apps` |
| 排序 | `order: 400`（排在后台任务 300 之后） |
| 活跃窗口 | 最近一次合格操作后 60s（且会话仍在运行）内保持 `running` |
| 状态流转 | `running` → `done` → `inactive`（handle 关闭） |
| 排序键 | `lastUsedAt` 降序 |
| 数据源 | `cuaAccess.sessionApps` 流（全量替换）+ `sessionAppIcon` |
| 挂载条件 | `ui-cua.enabled === true`，关闭即整体 dispose |

资格判定：只有「窗口级操作」与 `launchApp` 记入；`getState`/截图等只读动作不改变活跃时间。

---

## 十三、对外 MCP 前端（`dsh-cua-mcp`，在范围内）

关键认知：**它不是宿主里的一行插件，而是一个独立的 dsh profile 应用**。它把 CUA 暴露成 MCP stdio 服务给外部客户端，与本仓 GUI 内的 CUA 是**两条互不影响的入口**（同名能力，不同进程）。

### 13.1 形态

| 项 | 值 |
|---|---|
| cordis 前端名 | `cua-mcp`（`src/index.ts` 的 `name`） |
| 注入服务 | `cmdlineArgs`、`appReady`、`appExit`、`profileContext`、`agents`、`agentPresets`、`tools`、`systemPrompt`、`attachments` |
| 传输 | MCP stdio（`@modelcontextprotocol/server/stdio` 的 `StdioServerTransport`），**stdout 专属 JSON-RPC** |
| 装配方式 | 包内 `cordis.patch.yml`（`dsh.bundle.patch`），在空 profile 根上 `insert` 一整套行：session / persistence / storage / subprocess / sandbox / approval / tools / agent / agent-loop / preset-registry / computer-use / provider |
| 服务生命周期 | 一条 stdio 连接拥有一个 Agent；连接关闭或 `cua_reset` 前，程序环境保留状态 |
| 模型轮次 | **没有**模型适配器（`llm` 行挂载但无 adapter，`turn` 无法运行）——它只跑程序，不跑对话 |

### 13.2 暴露给外部客户端的工具

| 工具 | 语义 |
|---|---|
| `cua` API 参考 | 程序内可用的 `cua.*` 方法与参数说明 |
| `cua_run_code` | 在连接的 Agent 里运行一段 CUA 程序（状态跨调用保留） |
| `cua_reset` | 释放程序环境与原生连接、清除本次连接的会话级授权 |

### 13.3 配置（`Config`，两个字段）

| 字段 | 默认 | 语义 |
|---|---|---|
| `consent` | `'elicit'` | `allow` = 本次会话所有应用/指针授权自动允许（无人值守）；`elicit` = 每个授权请求转成 MCP 表单询问客户端用户 |
| `workspace` | `$DSH_HOME/cua-mcp/workspace` | 程序的起始工作目录，也是 `workspace-write` 根；必须是绝对路径，相对路径或无法创建时**打印 stderr 并以退出码 1 结束** |

环境变量映射：`DSH_CUA_CONSENT` → `consent`，`DSH_CUA_WORKSPACE` → `workspace`，`DSH_PERMISSION_MODE` → 沙箱策略（默认 `workspace-write`）。

### 13.4 落到本仓的三个前置（都不是小事）

| 前置 | 现状 | 影响 |
|---|---|---|
| `@deepseek-ai/dsh-cmdline` 可解析 | 宿主供包清单 `EXCLUDE` 里明确排除了 `dsh-cmdline`（按「CLI 应用形态」裁掉） | `cua-mcp` 的 `parseCmdline` / `exitOnStdinEnd` / `internals` 全部来自该包 → 必须放开这条排除，或提供等价替代 |
| `profileContext` 服务 | 本仓 cordis 宿主有自己的行装配，是否有同名服务面需核对 | 缺失则前端无法在 `appReady` 后取到 profile 上下文 |
| 独立启动入口 | 本仓没有「跑一个独立 dsh profile 并接 stdio」的 bin | 需要一个可被外部 MCP 客户端配置成 `command` 的入口（打包后是 `resources/binaries/` 下的可执行/脚本） |

> 权限口径必须与 GUI 内一致：`consent: 'allow'` 是**无人值守放行**，只应在用户显式配置时使用；默认保持 `elicit`，让外部客户端自己问用户。
