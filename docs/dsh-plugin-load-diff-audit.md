# dsh 插件加载逻辑差异审计（2026-12-12）

> 审计方式：官方 cordis@4.2.0 / cordis-plugin-loader / cordis-plugin-include / dsh-app-boot /
> dsh-tools / dsh-agent 源码逐行核对 × 宿主 `.worktrees/dsh-event-surface` 现状逐行核验。
> 本文件取代对话中早期子代理报告（该报告有 3 处失实，已在下文标注）。

## 一、子代理报告失实项（核验后剔除）

| 早期论断 | 核验证据 | 结论 |
|---|---|---|
| 「volatile 热更未实现，任何配置保存都重启插件」 | 宿主 `updatePluginConfig`（cordisRuntime.ts:646）走官方 `loader.update({config})`；官方 loader（cordis-plugin-loader/lib/index.js:761-763）本身实现 `volatileOnly → rawConfig 直写不重启`。宿主调用链完整落到官方逻辑。 | **已同步** ✅ |
| 「engines.dsh 版本门未实现」 | `pluginDshGate.ts:89-153`：闸门 1 = engines.dsh semver（includePrerelease + pkg@version 豁免），闸门 2 = @deepseek-ai/* peer 可解析性 | **已同步** ✅ |
| 「inject pending 无诊断」 | `cordisRuntime.ts:220-233 listMissingInjectedServices`（缺失键清单）+ `pluginDoctorRuntime.ts:60-119`（Doctor 报告含 missingServices/激活失败原因）+ `pluginCompatibilityCore.ts:68-89`（安装期拦截） | **已同步** ✅（诊断甚至比官方更完善） |

## 二、确认未同步的真实差异（按兼容性影响排序）

### 高危

1. **事件 scope 过滤缺失（scopeTarget + Context.filter）**
   - 官方：`tools/*`、`agent/*` 派发以 `scopeTarget(tools, exec.agent)` 为 thisArg，hook 按 `hook.global || filter(hook.ctx)` 过滤（cordis/lib/index.js:853-863；dsh-tools shared-B6s8-yfD.js:1392,1509,1614,1688）
   - 宿主：全仓 grep `scopeTarget|Context.filter` 零命中；根 Context 单例广播
   - 影响：agent-scoped 监听（`agent.ctx.on(...)`）收到全局事件；插件间事件串台。当前 bench 12 款插件实际用 agent 门面拿到的 `ctx.on` 是宿主 no-op 垫片（dshSessionCompat），等价于「收不到」而非「收错」——mnemon 的 per-agent 记忆门控、subagent 的 structured_output 捕获依赖此语义。

2. **agent/request-error 已声明未接线**
   - 官方：模型请求失败 → waterfall 认领 `{kind:'retry'}`（dsh-agent runtime-types.d.ts:279-287；mnemon L9561-9577 用它做 request-error 恢复）
   - 宿主：`emitCordisAgentRequestError`（cordisEventBus.ts:340）实现完整但全仓无调用点（grep 仅测试文件命中）
   - 影响小但修复成本低：ideChatService 失败路径（断流自愈判定前 L29111 / 回退链前 L29277）插一次 waterfall，插件认领即跳过宿主恢复链。

3. **官方 tool-* 工具行全族禁用**
   - 官方：dsh 插件预期 bash/fs/todo/subagent/web 等工具经 tool-* 行注册进 tools 注册表
   - 宿主：cordisBundleOverlay.ts:88-108 禁用 tool-bash/pwsh/jobs/fs/fs-search/goal/todo/web/subagent×3/workflow
   - 影响：官方 dsh 插件之间互相调用对方贡献的工具（如 mnemon guard 检查 `tools.get('run_code')`）时行为缺失；但 IDE 自有工具面替代了这些行，属**设计取舍**而非纯缺口——需要逐行评估哪些该恢复。

### 中危

4. **settings.register 三层语义垫片不完整**
   - 官方：schema default → composition base → 用户 section + `watch()` 订阅 + revision 防陈旧写（dsh-settings types/index.d.ts:20-134）
   - 宿主：cordisHostServiceMount.ts:728-787 垫片只落盘 JSON；无 watch 订阅
   - 影响：依赖 `settings.watch` 的官方插件收不到变更通知。

5. **bundle 子行 config 无独立热更**
   - 官方：Include journal → reconcile 差量 create/remove/update（cordis-plugin-include index.js:664-781）
   - 宿主：子行启停走 `setPluginBundleRowDisabled`（写回 patch 文件，pluginBundleRowToggle.ts:135-179 ✅），但子行 config 改动只能整插件重载；子行 config 也不进 pluginConfigStore 面板
   - 影响：dsh-marketplace 等多行插件改子行配置体验降级（功能可用、热更缺失）。

6. **`system-prompt/assemble` 未派发事件**
   - 官方：waterfall，插件按 agent 过滤改写组装结果（dsh-agent runtime-types.d.ts:273-286）
   - 宿主：宿主在**服务层**直接调 `service.assemble()`（cordisHostServiceMount.ts:958-979，ideChatService.ts:19433 消费）——插件经 `systemPrompt.section()` 注册的段落**生效**，但插件直接监听 `system-prompt/assemble` 事件的（mnemon L11691/13928/15229 用它做 per-agent 记忆视图引导）**收不到**。
   - 注意：这是「服务贡献面已通、事件面未通」的中间态。

### 低危（长尾）

7. **事件面覆盖率 ~21%**：`llm/stream`、`session/*`、`connection/request`、`workflow/*`、`hmr/*`、`schedule/*`、`agent/request`(配置选择 waterfall) 等未派发。bench 12 款核心插件未踩到，但新装深度集成插件可能静默失效。
8. **卸载写回 disabled:true**：官方 loader 在 fiber 意外结束时自动写回 patch 持久化（loader index.js:1049-1072）；宿主崩溃插件重启后可能反复崩（宿主有 Doctor 诊断兜底，但无自动持久化）。
9. **agentDefaultModel 中性默认**：deepseek/deepseek-chat 默认与 IDE 模型体系不一致（官方语义是宿主接线项，宿主有 agentDefaultModel 行但值偏中性）。
10. **双轨服务挂载**：宿主自研 tools/commands/skills + 官方 dsh-base 行双轨（官方单轨 boot）；已用 overlay 处理冲突，但服务 provide 顺序与官方 boot 存在语义漂移空间。

## 三、修复建议顺序

（2026-12-12 全量同步后更新：1-5 已实施，见 §五；第二轮长尾补齐见 §六；遗留裁决见 §七）

### 后续维护策略（2026-12-12 确认，用户拍板）

**按需驱动**：核心同步已完成（高危/中危清零，bench 生态消费面 100%，运行时警告清零），剩余约 40 个长尾事件（workflow/*/api-session/*/goal/*/forge/* 等）**不做预防性铺开**：

- 触发条件：新装插件运行时出现「事件静默失效」（插件监听了宿主未派发的键）或 cordis Doctor 报缺失
- 补齐模式：按 §六 第二轮模式实施（cordisEventBus 新增派发函数 + 宿主接线锚点 + 载荷形状对齐官方源码 + 单测覆盖），单事件半天级
- 新增事件派发时必须先核对官方包源码确认载荷形状与派发模式（目录键仅是事实数据，不是实现规格）

## 四、验证锚点（修复后必验）

- bench 实机：mnemon 空闲复盘（依赖 agent-scoped pre-step）、subagent structured_output（依赖 tools/result agent-scoped）、goal-round driver（已清零项回归）
- 日志锚点：`[cordis] event ... listener failed` 应保持零增长；~~`session "..." is not live in this store`~~ **已解决**（§七：门面 session 经官方 enter 登记 + 注册表挂 globalThis 跨 chunk 单例，2026-12-12 14:2x bench 实测清零）

## 五、全量同步实施记录（2026-12-12）

| # | 差异 | 实施方式 | 关键落点 |
|---|---|---|---|
| 1 | 事件 scope 过滤 | agent 门面 `ctx.on` 真实注册进 agent 作用域注册表；根 ctx 派发函数（emit/parallel/serial/waterfall）按载荷中的 facade 过滤转发；waterfall 中 agent-scoped 以外层包裹参与（官方 prepend 语义）；门面 dispose 随之回收监听 | dshSessionCompat.ts（agentScopedListeners 注册表）、cordisEventBus.ts（dispatchToAgentScopedListeners） |
| 2 | request-error 接线 | ideChatService 模型请求失败路径（断流自愈判定前）派发 waterfall；插件认领 `{kind:'retry'}` 时跳过宿主恢复链原样上抛 | ideChatService.ts（emitCordisAgentRequestError 调用点） |
| 3 | assemble 事件化 | readPluginPromptSections 在官方服务 assemble 结果上按当前会话门面转发 agent-scoped 监听器（官方服务内部已派发根级），改写后的 sections 反映回宿主消费 | cordisHostServiceMount.ts（readPluginPromptSections） |
| 4 | settings.watch | 兼容句柄补 `watch(listener)` 注册面 + update 后逐个通知（监听器异常吞掉） | cordisHostServiceMount.ts（ensureSettingsRegisterCompat） |
| 5 | 子行 config 热更 | 新增 `updateBundleRowConfig`（loader.update 官方语义）+ `setPluginBundleRowConfig`（patch 文件写回 + 热更）+ RPC `plugins:setBundleRowConfig` | cordisBundleMount.ts、pluginBundleRowToggle.ts、pluginRpc.ts |
| 6 | tool-* 行评估 | **维持禁用**（设计取舍确认）：IDE 自有工具面（bash/fs/todo/web/subagent 等）已替代官方行且语义更完整；恢复官方行会造成双工具注册表冲突（同名 fail-loud）。官方插件跨行依赖（如 tools.get('run_code')）在 PTC 通道仍有宿主等价实现 | cordisBundleOverlay.ts 维持现状 |

### scope 过滤匹配规则（#1 实现细节）

- `agent/*` 事件：载荷第一位 `{ agent }`（官方 `agentEvents.fused` 向所有 agent/* 载荷注入 agent）→ 按 `payload.agent` 与监听器登记 facade **同一实例**过滤
- `tools/*` 事件：exec 即首参（官方 `tools/result` 派发 `[exec, result]`、`tools/pre-execute` 瀑布 `[..., exec, next]`，exec 契约要求 `exec.agent` 存在）→ 统一按首参 `agent` 过滤
- `system-prompt/assemble`：由 readPluginPromptSections 单独转发（载荷 context.agent）
- 其余事件（fs/*、session/* 等）：无 agent 载荷时 scoped 监听器不投递（官方语义：未 scope 到任何 agent）
- 早退门豁免：`emitCordisAgentLifecycle` / `emitCordisAssistantStream` / `emitCordisToolResult` 的「根级无监听即跳过」判定在 agent 作用域有监听时不再短路（scoped 监听器独立可达）
- `agent/assistant-stream` 载荷补齐 `agent` 字段（官方 fused 注入语义，此前缺失导致 scoped 永不可达）
- waterfall 监听器官方惯例：`async (payload, next) => { const decision = await next(); ... }`（同步调用 next 只能拿到 Promise）

## 六、第二轮深度扫描：bench 实装插件消费面缺口（2026-12-12）

> 扫描方式：bench 12 款实装插件的 `.on(...)` 监听清单 × 官方包派发点逐项核对 × 宿主派发面交叉比对。
> 结论落盘后全部实施（见 §六实施记录）。

### 扫描发现（监听插件数 × 官方语义）

| 事件 | 监听插件 | 官方派发点与载荷 | 宿主实施 |
|---|---|---|---|
| `session/event` | 6 款（billion-context/better-sidebar/context/cost-meter/mnemon/vision-router） | dsh-session append 时 `[session, event]` emit | ✅ 助手消息落库（onFinish/onPersistPartial）投影 `message.append` |
| `session/created`/`disposed` | 3 款 | SessionStore enter/leave `[session]` | ✅ 轮次开始 created；threads:delete disposed |
| `llm/stream` | 2 款（cost-meter/vision-router） | waterfall 包装 adapterStream | ✅ wrapCordisLlmStream 包装 IDE 主对话流；官方 ctx.llm.stream 服务自身已带 |
| `settings/document-updated` | 3 款 | `(namespace, revision)` emit | ✅ settings 垫片 update 后派发（revision 按变更计数） |
| `agent/request` | 2 款（mnemon/vision-router） | waterfall 改写请求配置 | ✅ 轮级瀑布；provider/model/reasoningEffort 锁定（官方语义） |
| `agent/inbox/inserted` | 1 款（vision-router） | `{ message }` emit | ✅ chat:send 用户消息落库投影 |
| `llm/adapters-updated`/`llm/models-updated` | 2 款 | payload-free emit | ✅ settingsRpc models/roleModels 域变更后派发 |
| `subagent/provider-*` | 1 款（mnemon） | provider 注册/移除 emit | ✅ 官方 subagents 服务挂载时自带（无需宿主接线） |
| `connection/reset` | 4 款 | dsh-api-gateway **客户端**连接重连广播（非宿主域） | ⛔ 不实施：宿主 IDE 无 client 网关重连场景 |
| `settings/updated` | 1 款 | 非官方目录键（防御性监听） | ⛔ 不实施：官方键为 settings/document-updated，已覆盖 |
| `webserver/index-inject` | 1 款（vision-router） | 官方 webServer 服务 emit | ✅ 已由官方 webServer 行挂载自带（modules.webServer） |

### 实施记录（2026-12-12 第二轮）

| 落点 | 改动 |
|---|---|
| cordisEventBus.ts | 新增 `emitCordisSessionEvent/Created/Disposed`、`emitCordisSettingsDocumentUpdated`、`emitCordisAgentInboxInserted`、`emitCordisSubagentProviderChanged`、`emitCordisLlmAdaptersUpdated`、`emitCordisAgentRequest`（固定字段锁定）、`wrapCordisLlmStream`（默认流回落） |
| ideChatService.ts | 轮次开始派发 session/created；streamText 前派发 agent/request 合入 temperature/maxOutputTokens；adaptChatStream 后 llm/stream 包装 |
| chatRpc.ts | threads:delete 派发 session/disposed；onFinish/onPersistPartial 落库投影 session/event；chat:send 用户消息投影 agent/inbox/inserted |
| cordisHostServiceMount.ts | settings 垫片 update 后派发 settings/document-updated |
| settingsRpc.ts | models/roleModels 域变更后派发 llm/adapters-updated + llm/models-updated |

新增单测 6 例（32/32 通过）：session/event 双参载荷、session created/disposed、settings 双参、inbox 载荷、agent/request 固定字段锁定、llm/stream 包装与异常回落。

## 七、第三轮深度对比：运行时错误根因修复与遗留项裁决（2026-12-12）

### 根因修复：`session "..." is not live in this store`

- **现象**：每轮对话 3 条 warn（agent/pre-step ×2 + tools/execute ×1），调用链 mnemon → dsh-compaction-basic → dsh-session-checkpoint-policy `ctx.sessions.flush(agent.session)` → SessionStore.liveEntryFor 抛错
- **根因**：官方 SessionStore 经 WeakMap（attachments）跟踪 attached 会话；官方插件把 `agent.session`（宿主门面的自造对象）传给官方 API 时查表落空
- **修复**：门面创建时把 `facade.session` 经官方 `ctx.sessions.enter()` 登记进 store（官方公开 API，WeakMap 注册后 flush/announce/get/list 全链路可用）；门面销毁/重置时对齐 detach。宿主 session/created 仍走事件总线投影（不调官方 announce，防重复派发）
- **落点**：dshSessionCompat.ts（attachFacadeSessionToOfficialStore + facadeSessionDetachers）

### 服务方法面核验（21 个消费服务键逐一比对）

官方实现类直接挂载的键（方法面天然齐备）：sessions/llm/settings/sessionProjections/credentials/authorization/typert/webServer/pluginManager/systemPrompt/skills/web/configEditor/profileContext 等。
宿主等价面：`agents`（官方 dsh-agent 包挂载，get/create/isOwnedBy/currentInitiator 齐）、`connection`（宿主连接服务）、`shell`（官方 shell 行）。
数组方法（filter/map/push 等）为扫描正则误报，非服务调用。

### 遗留项裁决（§二 8/9/10）

| # | 遗留项 | 裁决 |
|---|---|---|
| 8 | 卸载写回 disabled:true（官方 fiber 意外结束自动持久化） | **维持现状**：宿主 IDE 长驻模型下运行期监听器异常已被事件总线吞掉；激活失败已有回收+Doctor+诊断三重兜底；复刻需 hook 官方 loader 内部 fiber 状态（违反「不复制官方内部逻辑」约束），收益不抵风险 |
| 9 | agentDefaultModel 中性默认 | **维持现状**：deepseek/deepseek-chat 仅是官方行配置默认值，IDE 模型体系（IDE_YUNA_SETTINGS_STORE）为真实权威源；改默认值反而引入两套模型体系漂移 |
| 10 | 双轨服务挂载 | **维持现状**：overlay 已处理同名冲突（fail-loud 面）；provide 顺序漂移未在 bench 12 款插件中产生实际差异 |

## 八、第四轮扫描：前端 UI 支持面（2026-12-12）

> 扫描方式：官方 `dsh-client-ui-*` 11 包（0.2.3-alpha.3）types/lib 逐包核对 × IDE 渲染层
> `src\renderer\packages\ide\src\features\yuna\extensions\` 现状盘点 × 双样板插件
> （dsh-connect-workbuddy / dsh-connect-trae）client.js 实消费面比对。
> 沿用 §三按需驱动策略：以下清单是「新装插件 UI 失效时的对照表」，不预防性铺开。

### 官方 UI 体系三层结构

1. **Slot 契约**（dsh-client-ui-slots）：`ctx.slots.register({name, kind, id/key, order, priority, store, inject, children, locale}, component)`；五种 kind（single/list/keyed/chain/hoc）+ scope 三档（root/session-maybe/session）+ Store seats + inject hooks compartment + children 声明即授权；崩溃 abdicate（single/keyed/list 弃位让幸存者顶上）。
2. **Shell 域包**：ui-layout（root/sidebar/main/rightbar/shell.*）、ui-conversation（composer/input/session.header/hero）、ui-chat（chat.flow/turnTail/assistant-actions/approval/plan-review）、ui-sidebar-*（panellist/right.pane.tab/settings）、settings（16 槽 + settings.section.view Factory）、plugin-manager（9 槽 + pluginChanges/pluginNavigation 服务）——槽位清单以各 shell 包 declaration-merge 为准，slots 包本身是空表。
3. **分发**（dsh-client-modules）：Node 半扫 Loader entries 中声明 `dsh.client {platform:'web', inject, immediately, external}` 的包 → 内容寻址组合脚本 + `/plugins` 路由 + HMR（rev/invalidate）；浏览器半 ClientModuleLoader（lazy CJS factory + `window.__ModuleLoader__`）。

### IDE 现状（已通的部分）

- 主进程发现面已对齐官方：`readPluginClientDeclaration` 消费官方 `dsh.client`（platform==='web' → 合成 `lib/client.js`）；`buildBundleRowClientEntries` 对 bundle 行包按 Loader entries 语义并入。
- 渲染层自建槽位体系：`pluginSlotsCore.ts` 13 个 HOST_SLOT_IDS + `PluginSlotOutlet`（chain 选举 + error boundary）+ 10 处已接线挂载点（composer.above/message.after/header.right/right.tab/plugins 设置五槽/quotaNotice/overlay/model.option.label）。
- 官方词汇映射：`pluginSlotAliasMap.ts` 17 条映射 + ~90 词官方词表（`listUnmappedOfficialSlotIds()` 即缺口诊断口）；workbuddy 样板 8 个高频槽位可吃下。

### 差距清单（按优先级）

**P0 框架语义（样板已踩到，触发即修）**

| # | 缺口 | 官方语义 | IDE 现状 | 触发样板 |
|---|---|---|---|---|
| U1 | scope 标准套件 | session/session-maybe 槽组件收 SessionStandardProps（session hooks + branded sessionId） | 自造 PluginSlotContext.threadId | workbuddy `conversation.composer.dock`（session scope） |
| U2 | store seats + inject hooks | register `{store}` → useStore + actions；`inject:(sessionId,actions)=>({hooks})` → `use<Name>` selector | shim 无此二机制（sidebar.settings seat 硬编码特例） | workbuddy `sidebar.settings` 探测 + openSection |
| U3 | children 声明授权 | register children 声明子槽 → renderSlot/renderSlotChain props | 无对应（`conversation.input.model.label` 是 model 的 child） | workbuddy 模型行徽标 |
| U4 | keyed/hoc kind + 同格冲突 | keyed cell shadowing；hoc 层叠（同 id 精确键替换通配层）；同格同 priority 抛错 | 无 hoc；keyed 靠 alias 特判吸收；冲突软告警 | 多插件同格 |
| U5 | chain fallback/overlay | ChainRenderOpts{fallback, fallbackOnly, overlay 保活} | elect 只做认领过滤，无 fallback 挂载点 | quota-notice 认领失败兜底 |

**P1 表面缺口（插件 UI 被丢弃，映射表加行即可吃下）**

词表 ~90 − 13 宿主槽 − 17 映射 ≈ 60 词未收编，集中区：会话内容面（chat.flow/node/user.before/aside/text-interaction/commandview/images、approval.card/detail、plan-review、session.panel.*）、输入面余量（input.overlay/attachments/plan/permission/activity/placeholder）、头部余量（header.leading/actions/lineage、hero.*）、设置面全套（settings.general.group+5 item 组、onboarding、notice/action/header/close/launcher）、插件页余量（plugins.add.actions、plugins.item、plugins.bundle.activation、plugins.detail.badge/section）、侧栏余量（sidebar.workspaces/footer.action/brand.*/panel.*）、工具面（tool.call.images、tool.view.cordis）、deliverables.file.actions、contextMenu.*。

**P2 分发基础设施（单插件可跑，多插件/大包降级）**

| # | 缺口 | 官方 | IDE |
|---|---|---|---|
| U6 | 内容寻址/组合脚本/chunk 路由/HMR | rev + `/plugins` 路由 + invalidate | 单文件全量源码 + Blob import，无 rev/HMR |
| U7 | dsh.client 四字段 | inject（依赖到达顺序）/external（精确模块表）/immediately（引导预取）/isolation（realm/iframe/scoped style） | 全部不消费；inject 用空占位模块 + 宿主手写等价物 |
| U8 | Factory 体系 | registerFactory/useFactorySlot/renderFactorySlot（settings.section.view 即首例） | 无 |
| U9 | 崩溃 abdicate | single/keyed/list 崩溃弃位，幸存者顶上 | error boundary 只隔离不弃位，坏插件每次渲染重试 |

### 裁决与触发条件（2026-12-12 修订：用户拍板全量补齐，第四轮当日实施完毕）

**实施记录（2026-12-12 第四轮全量补齐）**：

| 项 | 实施方式 | 关键落点 |
|---|---|---|
| P0-U1 scope | 注册项携带 scope（root/session-maybe/session）；会话词汇缺省 session；出口按 isSessionScopedSlot 注入会话标准套件（context 即会话面） | pluginSlotsCore.ts（PluginSlotScope）、dshContextShim.ts（inferSlotScope） |
| P0-U2 store/inject | register {store} → Outlet createStoreSelectorHook 注入 useStore；inject(sessionId)→{hooks} 注册期解名表 → 组件 props use<Name> | pluginSlotsCore.ts（PluginSlotStoreDeclaration/injectHooks）、PluginSlotOutlet.tsx（composeEntryContext） |
| P0-U3 children | children 声明表注册期解析为宿主子槽名映射 → 组件 props renderSlot/renderSlotChain（声明即授权） | dshContextShim.ts（resolveChildrenSlotNames）、PluginSlotOutlet.tsx |
| P0-U4 keyed/hoc/冲突 | listKeyed（同格 shadowing）/listHoc（低 order 外层 + 精确 hocKey 替换通配层）/list 条目 id 同 priority 冲突告警（官方抛错降级） | pluginSlotsCore.ts（listKeyed/listHoc/register 冲突检测） |
| P0-U5 chain 完整语义 | elect 选举链 + fallback/fallbackOnly/overlay 保活；chain/hoc 崩溃不弃位 | PluginSlotOutlet.tsx（kind==='chain' 分支） |
| P0-U9 abdicate | single/keyed/list 崩溃经 registry.abdicate 弃位（WeakSet 标记 + 版本广播），幸存者顶上 | pluginSlotsCore.ts（abdicate）、PluginSlotOutlet.tsx（onCrash） |
| P0-U8 Factory | registerFactory/listFactory 独立轴；ctx.slots.registerFactory 桥 | pluginSlotsCore.ts（byFactory 轴）、dshContextShim.ts |
| P1 表面 | HOST_SLOT_IDS 13→55 词（会话内容/输入/头部/hero/侧栏/设置/插件页/工具面）；通配词 4 前缀（sidebar.brand.*/panel.*/settings.models.*/remoteConnection.*）；16 处新出口接线（settings.notice/action/close、plugins.add.actions/detail.badge、chat.flow/user.before/text-interaction/approval.card/detail/input.permission/input.activity/input.attachments/input.plan/hero.workspace/header.leading/sidebar.workspaces/footer.action/tool.call.images/deliverables.file.actions/plan-review.actions） | pluginSlotsCore.ts、pluginSlotAliasMap.ts、PluginSlotOutlet 接线的 12 个宿主组件 |
| P2-U7 | dsh.client inject/external/immediately 主进程透传（PluginClientDeclaration/EntryView 四字段）；渲染层 registerDshPlaceholderModules 占位（已有宿主等价物不覆盖）+ <pkg>/client 子路径归一 require + immediately 预取排序 | pluginClientManifestCore.ts、pluginClientRuntime.ts、dshModuleRegistry.ts、usePluginClientSlots.ts |
| P2-U6-lite | entryUrl 带 rev=mtime（文件更新 URL 变 → 渲染层缓存按 URL 键自然失效）；PluginSlotActivatorMount 8s 轮询快照对比触发重装配（HMR-lite） | pluginClientManifestCore.ts（buildPluginClientEntryUrl）、PluginSlotActivatorMount.tsx |

**验证**：定向测试全绿（pluginSlotsCore/pluginSlotAliasMap/dshContextShim/dshModuleRegistry/pluginSlotActivator/agentChatPanelSlots/pluginClientManifestCore）+ ESLint 清零；tsc 全量 OOM（宿主既有问题，按既有经验以 jest 定向替代）。

**维持不实施**（同 §八 原裁决）：~~U6 HMR/chunk 全套~~（2026-12-12 第五轮用户拍板补齐，见 §八·五）；~~isolation~~（同轮补齐 style 域）。

### 八·五 第五轮：U6 全套 + isolation 补齐（2026-12-12 用户拍板「补齐吧」）

> 官方语义源码取证：dsh-client-modules（combo/chunk/rev/invalidate）、dsh-client-hmr（stat 三元组轮询）、dsh-client-ui-renderer（scopeStylesheet/DocumentStyles）、dsh-package-manifest（ClientModuleMeta/DshClientModuleManifest）。

**U6 全套（官方 combo/chunk/rev 语义的宿主等价）**：

| 项 | 官方语义 | 宿主实施 | 落点 |
|---|---|---|---|
| rev 内容寻址 | artifactRevision = framedHash('plugin-artifact',[mtimeMs,ctimeMs,size]) sha1 截 12 hex | 同口径 computePluginArtifactRev；entryUrl rev 从 mtime 升级 | pluginClientManifestCore.ts |
| combo 组合脚本 | GET /plugins/??pkg/client.js,...&rev=；prepareSource 剥 sourceMappingURL/sourceURL trailer + 分节 sourceURL 重标；全有全无 | GET /ide/plugin/combo?items=<base64url JSON>（寻址键+installDir+path），同 trailer 剥除 + 节头重标；响应头 X-Combo-Rev；复用 file 端点同款回环 Host/插件根/扩展名门禁 | pluginClientComboCore.ts（纯核心）+ nodeServer pluginClientCombo.ts + NodeIPCServerUrl.IdePluginCombo |
| 渲染层 combo 消费 | combo 单请求注册全部 factory | prefetchViaCombo：≥2 入口时单请求拉取，按各入口单文件 URL 预写源码缓存（putPluginClientSource），激活层 loadPluginClientModule 命中不再往返；combo 失败回退逐个单文件链路 | usePluginClientSlots.ts、pluginClientLoader.ts |
| chunk | load({id,chunk:'client.<name>.js',deps,factory}) 注册键 chunkId=<ownerId>/<fileName>；CLIENT_CHUNK_FILE 正则门禁 + deps 校验；require('./client.<name>.js') 经 makeRequire 闭包按 ownerId 解析（requireChunk） | 同口径：DshModuleLoadSpec 增 chunk/deps/meta；PendingFactoryEntry 携带 ownerId（chunk 内 ./ 请求同归包面）；makeDshRequire 附 require.asset（恒等返回，宿主无资产路由） | dshModuleRegistry.ts |
| HMR | dsh-client-hmr：主进程 stat 轮询 mtime/ctime/size 三元组 → rebuilt(id,rev) → 浏览器 invalidate(id,rev) 后走单包 combo（ClientEntries.reload） | rev 轮询已覆盖（HMR-lite 既有面）：三元组哈希翻新 URL → 8s 快照对比 → 重装配；invalidate 等价 = 按新 URL 键重建缓存 | 既有 PluginSlotActivatorMount.tsx（无改动，rev 口径升级自动生效） |

**isolation（U-isolation）**：

| 项 | 官方语义 | 宿主实施 | 落点 |
|---|---|---|---|
| 声明 | dsh.client.isolation ∈ 'script'/'style'/'scriptandstyle'（parseClientIsolation 门禁） | parsePluginClientDeclaration 合法枚举透传、非法丢弃；dsh.client 段两处合成声明 + EntryView 三处组装点透传 | pluginClientManifestCore.ts、pluginClientRuntime.ts |
| script 域 | 隔离行不进 combo batch，走独立 iframe Realm（PackageRealms） | 宿主以告警降级：渲染层无独立 JS Realm，主页面 Blob 求值是既有安全边界（声明面保留，不阻加载） | （无独立 Realm；语义记录于本表） |
| style 域 | meta().stylesheets 延迟 text() 产出 → isolation.style 时 scopeStylesheet 包装 @scope ([data-plugin=<owner>]) to ([data-plugin]:not(<owner>)) → DocumentStyles 按 owner+path 键挂 <style> 并随模块图刷新 | 同口径：load({meta}) 登记延迟元数据；collectDshModuleStylesheets 收集；useDshDocumentStyles 按 style 隔离集合包装安装（data-dsh-style + data-plugin-owner 标注），图收缩自动回收 | dshModuleRegistry.ts、dshDocumentStyles.ts（新建）、PluginSlotActivatorMount.tsx 接线 |

**验证**：定向测试全绿（pluginClientComboCore 8 例新增 / pluginClientManifestCore 32 例 / dshModuleRegistry 82 例含 chunk·meta·asset 新增 11 例 / pluginClientLoader 82 合并含预写 3 例新增 / dshClientActivator + goldenExternalPlugin 64 例合并）+ ESLint 清零（含测试文件 require→import 修正）。

**仍未实施（官方有而宿主无，记录边界）**：~~iframe Script Realm~~（2026-12-12 第五轮·B 用户拍板补齐，见下）；~~多 combo 分片~~（同轮补齐）；`/plugins/<pkg>/assets/<path>` 包资产路由（宿主 require.asset 恒等返回，插件资产暂无消费样本）。

## 十、实机测试记录（2026-12-13，`pnpm start:debug:ide` + userData 全量 13 插件 + CDP 驱动真实窗口）

### 链路验证结论（全链打通）

**主进程侧全绿**：13 插件 cordis 接入全部 `ok=true active=true`；bundle rows 58 base rows / 0 failed（1 未激活属官方行语义）；`plugins:getClientEntries` 返回全量条目。

**渲染层链路全通**：引导 → `plugins:getClientEntries` → combo 预取（GET 分片）→ `__DSH_BOOT__` 工厂注册（`__yunaPluginClientDebug.dshModules=10`）→ 逐插件 `apply(ctx)` 激活 → **6/10 用户 dsh 插件完全激活**（at-file 挂 `chat.composer.above`+`conversation.input.overlay`+`settings.plugins.detail`；screen-attention-perm 挂 `sidebar.right.tab`；connect-trae/cost-meter/marketplace/vision-router 激活成功）→ 插件管理页/市场页 UI 真实渲染。

### 实机暴露并当日修复的缺陷（5 处）

| # | 缺陷 | 根因 | 修复 | 落点 |
|---|---|---|---|---|
| L1 | `GET /api/ide/plugin/combo` 404 | 路由方法白名单 `NeedCustomPostRequestUrl` 漏登 `IdePluginCombo`（默认仅 POST，浏览器直接 GET 被外层 404） | 补 GET 注册 | nodeServer/router/index.ts |
| L2 | combo 多条目整单 500 | `getClientEntries` 对「声明了 dsh.client 但入口源码缺失」的插件（billion-context 等）与行包（dsh-typert-registry/api-gateway）仍下发条目 → 端点 readFileSync ENOENT 整单失败 | 两个 builder 补入口文件存在性门槛 | pluginClientRuntime.ts |
| L3 | combo 内除首个插件外全部 `dsh-module-not-registered` | 差集定位假设「一次求值=一个插件模块」，combo 共享求值一次注册多个模块、后续激活缓存命中无差集 | 按官方「模块 id 即插件包名」语义：名称精确/后缀定位优先，差集兜底 | dshClientActivator.ts |
| L4 | dsh-vision-router `requires the DSH package-local async client loader` | 插件校验 `require.async` 为函数，宿主 makeDshRequire 只有同步 chunk 面 | makeDshRequire 补 `require.async`（与同步 chunk 同口径包 Promise） | dshModuleRegistry.ts |
| L5 | dsh-at-file `createSnapshotStore is not a function` → 后续 `ctx.on is not a function` | `@deepseek-ai/dsh-client-runtime` 为空占位；ctx 缺事件订阅面 | ①client-runtime 别名指向 store 桥（createSnapshotStore 等价）；②ctx.on 宿主事件订阅面（订阅/退订语义先行，发布点 emitDshHostEvent 待连接状态接线）；③ctx.get('inputTriggers') 最小注册面（registerSource/sessionOf 降级语义） | dshModuleRegistry.ts、dshContextShim.ts |
| L6 | 激活循环中断（单插件崩溃静默终止后续装配） | 循环内 await 无兜底 | 循环级 .catch 按失败结果记录并继续 | usePluginClientSlots.ts |

### 实机已知剩余缺口（下一期输入/服务桥）

- **3 插件激活失败**：dsh-context/dsh-mnemon `e.inject is not a function`、dsh-web-search-pro `undefined (reading 'get')`——缺口为 `betterSidebar/betterLocale/conversation/uiWorkspace` 等服务桥（部分是插件间 provide/get 共享，宿主表已进程级共享，待对具体服务形状）；
- **bundle:remote-access** 模块名定位不中（其 bundle 自注册 id 与行 id 推导均不匹配，待查其 client.js 注册名）；
- **input trigger 消费面**：at-file 的 `@` source 已登记，宿主输入框候选注入接线未做（占位符「@ 上下文」为宿主文案）；
- **connection/reset 事件发布点**：订阅面已提供，宿主连接状态桥接未接线。

### 实机环境备注（复测要点）

- dev 冷启动 App 分包超大（~3 万模块图）：vite dev 冷转换 >60s 引导预算 → 先用 worktree `warm-graph.cjs` BFS 预热（2892 模块）再 reload；vite 存活期缓存有效，electronmon 重启不受影响；
- vite「插件路由反代目标」在 vite 启动时一次性解析 `ready-ide.json`（此时本实例 ready 文件未生成 → 回落 13114）：与 /api 直连 nodeServer 无关（渲染层 RPC 直连各自实例端口），但多实例并存时 `/plugins`、`/dsh-*` 段会打到错误实例——多实例并存复测时注意该端口错配；
- electronmon 优雅重启经 before-quit 退出闸门，旧实例可能滞留占住 9223/13114 → 重启前先按 StartTime 精准清理 electron 进程树。

### 八·五·B 第五轮·B：iframe Script Realm + 多 combo 分片（2026-12-12 用户问「除包资产外还能同步吗」→ 全部同步）

> 官方语义源码取证：dsh-client-script-realm-iframe（hidden 同源 iframe + `<script src=blob>` 执行 + expose 只读绑定 + dispose）、dsh-client-modules partitionComboRecords（MAX_COMBO_URL_BYTES 3KB URL 分区）。

| 项 | 官方语义 | 宿主实施 | 落点 |
|---|---|---|---|
| iframe Script Realm | PackageRealms：isolation.script 行建 hidden iframe（name=`realm-iframe-<id>` + data-realm）；bundle 经 `<script src=url>` 在 iframe 文档执行；expose(bindings) 只读不可配置；dispose 按 abort/close 清理 | 同构：hidden 同源 iframe（name=`dsh-realm-<pkg>` + data-realm）+ Blob URL script 注入；共享注册面 `window.__ModuleLoader__` 以 defineProperty 只读不可配置绑进 frame window（官方 expose 等价）——bundle 求值只做 factory 注册落宿主 pendingFactories，物化仍归宿主激活链；dispose 回收 iframe+blob，重复执行先回收旧域 | dshScriptRealm.ts（新建） |
| script 域接线 | 隔离行不进 combo batch，走独立 realm | activatePluginClientSlots 对 isolation∈{script,scriptandstyle} 包先 realm 预执行源码（fetchPluginClientSource 同获取器），realm 失败降级主页面求值并告警（官方不回退语义已记录为宿主差异：功能正常性优先）；realm dispose 并入插件注销清单 + deactivate 兜底 | pluginSlotActivator.ts、pluginClientLoader.ts（fetchPluginClientSource） |
| 多 combo 分片 | partitionComboRecords：贪心累计至生成 URL 超 MAX_COMBO_URL_BYTES（3KB）即切下一片 | 同构：partitionComboItems 按「/ide/plugin/combo?items=<base64url> 全 URL ≤ 3KB」贪心分区逐片请求；单片失败静默回退该片单文件链路；编码改 btoa+TextEncoder 桥（渲染层无 Buffer） | usePluginClientSlots.ts（partitionComboItems/encodeComboItems 导出） |

**验证**：定向测试全绿（dshScriptRealm 5 例新增：生命周期/只读绑定/幂等回收/失败清理；pluginComboPartition 4 例新增：单片/超预算切分/预算上界/空清单；回归 dshModuleRegistry+pluginClientLoader+dshClientActivator+comboCore+manifestCore 142 例）+ ESLint 清零。

**宿主差异记录（官方语义 vs 宿主，均已留痕代码注释）**：① realm 失败宿主降级主页面求值（官方「never falls back to Main」）——功能正常性优先；② iframe 求值仅完成 factory 注册，物化统一归宿主（官方 materialize 同构，非差异）；③ 分片以 items JSON 编码字节计（官方以 combo URL 路径字节计），预算数值一致。

### 八·五·C 第五轮·C：包资产路由（2026-12-12 用户拍板补齐 → 宿主差距清单归零）

> 官方语义源码取证：dsh-client-modules/src/assets（PACKAGE_ASSET_MEDIA_TYPES 9 种白名单 / packageAssetMediaType 末段扩展名判定 / packageAssetReference 文档相对引用）+ index.js assetResponse（createRequire exports 解析 / nosniff / SVG script-src 'none' CSP / etag 304）。资产字节随插件包落盘（files: lib/assets + exports: ./assets/*），路由只读盘回包——宿主打包体积增量 ≈0。

| 项 | 官方语义 | 宿主实施 | 落点 |
|---|---|---|---|
| 资产路由 | GET /plugins/<pkg>/assets/<path>：exports 解析 + 白名单外 404 + nosniff + SVG CSP + etag 304 协商 | GET /ide/plugin/asset?installDir=&path=：同五道门禁（回环 Host/插件根/路径包含/media type 白名单/解码归一拒越级）+ 同响应头语义；二进制读盘 | pluginClientAssetCore.ts（纯核心）+ nodeServer pluginClientAsset.ts + NodeIPCServerUrl.IdePluginAsset |
| require.asset | resolveAsset：引用 → 文档相对 URL `plugins/<pkg>/assets/<path>` | 激活链注入资产上下文（installDir + nodeServer 基址）→ require.asset 把包内相对引用翻译成宿主分发 URL；绝对 URL/根路径/无上下文恒等返回（可选能力无害降级） | dshModuleRegistry.ts（resolveDshAssetReference/setDshAssetContext）、pluginSlotActivator.ts（注入）、usePluginClientSlots.ts（baseUrl 透传） |

**验证**：定向测试全绿（pluginClientAssetCore 11 例新增：白名单对齐/路径归一拒越级/响应头/引用 URL；dshAssetReference 4 例新增：翻译/归一/绝对引用降级/无上下文降级；回归 registry/activator/realm/loader/comboCore 115 例）+ ESLint 清零。

**宿主差距清单（至本轮）**：**归零**。全部官方 dsh.client 契约面（slot 五 kind/scope/store/inject/children/hoc/abdicate/Factory/dsh.client 五字段/combo/chunk/HMR-lite/rev/isolation script+style/包资产路由）均已同步，仅存的语义差异（realm 失败降级、资产缓存策略 no-store）均已记录于代码注释与本表。

## 九、第六轮：harness 0.2.3-alpha.3 → 0.3.0-rc.1 前后端逻辑对比（2026-12-12）

> 方式：拉取 deepseek-harness 源码仓至最新（`D:\code\dsh-src-tmp`，841f76d3c5 → bb6cdc3826），双子代理并行扫描前端半（client/web）与后端半（Host/node），主任务对照宿主实际消费面逐项裁决。区间内触达 packages/client 的提交 7656 个，结论以核心契约文件全文对比 + 定向 diff 为准。

### 前端半差异（对照宿主已同步面）

| # | 差异 | 上游变化 | 宿主影响裁决 |
|---|---|---|---|
| F1 | **provided 模块表 + ui-react 包**（高危链） | `DshClientModuleManifest` 新增 `provides?: Record<string, ClientModuleFactory>`（仅 immediately 行 entry 可带，非法携带拒绝整个注册）；新包 dsh-client-ui-react 以 provides 供给 react/jsx-runtime/react-dom/@tanstack/react-virtual；dsh-client-web seed React 全部移除（getStaticModules 只剩 cordis/zod/client-store） | **维持分叉（裁决）**：宿主 0.2.3 形态自供 React（dshModuleRegistry.sharedModules 宿主等价面），不消费官方 roster。何时翻案：宿主若切「官方 ui-react 行 roster」组合时必须实现 provides 表（assertMayProvide/provided Map/invalidate 按 ownerId） |
| F2 | **session-panel 大改**（高危组） | 删 `conversation.session.panel.indicator` 槽；新增 5 个 activity keyed 槽（icon/item.status/item.details/item.content/item.actions）；新 cordis 服务 `sessionPanelActivities`（register {id,order,title,observe}，status 八态）；注入面 +hooks.island/watchIsland/watchActivityItems；PanelDetailsStatus{state?,label,time?} | **触发即修**：官方 ui-subagent/ui-jobs/ui-agent-team/sidechat 新版插件的 panel 全部迁到 activity API，`inject:['sessionPanelActivities']` 不满足即激活失败。宿主需：服务键目录加 `sessionPanelActivities`（L1/L2）+ 词表加 5 个 activity 槽 + shim 提供 observe 面 |
| F3 | ui-chat 中危 | 新槽 `conversation.chat.user-actions`（list/session）；ChatNodeHookContext.hooks +`presentation` SlotHookFactory；删 `PresentationInjected` | 触发即修：宿主词表加 user-actions 槽；hookContext 复刻面补 presentation |
| F4 | ui-layout 中危 | `AppFrameInjected.hooks` +`sidebarOccupied: HostObservable<boolean>`；布局宽度 localStorage 持久化 | 低适用（宿主 yuna 布局自有），词表可不动 |
| F5 | ui-plugin-manager 中危 | 删 settings.section 的 Plugins 入口（官方提交 aadb3c2c97） | 宿主设置页插件入口自有，无影响 |
| F6 | ui-renderer 稳定化 中危 | GuardedEntry/FactoryOutletBody/RootEntryOutlet 拆分；onEntryError 全改 useCallback 稳定引用；abdicate 语义不变（kind!=='chain'） | 宿主 PluginSlotOutlet 已自建（chain 选举 + abdicate），建议对齐回调稳定化经验：onCrash/elect 回调确保 useCallback，防错误边界不必要重挂 |
| F7 | ui-conversation 低危 | `ConversationSnapshot` +`inheritedHistoryFolded?`；`isSurfaceEvent` 导入子路径迁移（/surface → /types） | 宿主 shim 不引用该子路径，无影响 |
| F8 | cordis-client-runner slot-catalog 中危 | 快照 +activity.*/session-drop/ExecHost/IM connector/devices 等新目录行；删 Command/MarkdownDelegate/Message/Workspace/Git/旧 indicator 行 | 宿主 `cordis_inspect` 等价查询面的期望快照若对照官方目录需更新（非阻塞） |
| F9 | 其余低危 | ui-directory-picker 新槽 2、ui-model-selection 控制器导入迁移、ui-message-feedback +inject sessions、ui-workspace +sessions-archived 事件、connection.followsBrowserNetwork、新包 ui-device-info、experimental 增删（app-cast/exec-host/im-connector/session-auto-resume 等） | 按需驱动：插件装上且激活失败时对照补 |

**前端半结论**：宿主已同步面（slots 五 kind/scope、WebBoot wire、dsh.client 声明、asset 白名单、chunk 正则、HMR 帧、script-realm）在 rc.1 **全部零变化**——第五轮同步面依然有效。新增面集中在 provided 模块表（F1，宿主分叉不适用）与 session-panel activity 体系（F2，新版插件激活的硬前提）。

### 后端半差异（对照宿主已实现面）

| # | 差异 | 上游变化 | 宿主影响裁决 |
|---|---|---|---|
| B1 | agent-loop 破坏组（高危） | Config.agents → `never`（配置即校验失败）；AgentLoop 不再 implements AgentFactory（createAgent/resume 转 private，改 ctx.agents.setFactory(含 createFromData)）；static inject 新增 `sessionData` | **宿主无影响（裁决）**：宿主目录 `agentLoop` 为 L2（宿主自有轮次体系），官方 loop 不在宿主运行时激活；宿主未复刻 config.agents/createAgent 直调 |
| B2 | dsh-session 不再提供服务（高危） | 「provides no service: the Session Store plugin provides ctx.sessions」；Session.create/fromRestore 等删除 → SessionConstructionOptions{mode}；`sessions.prepare(id, options)` → `prepare(data, {mode})`；SessionPreparation/foldSurface/SurfaceManager/validateSessionLog 迁出或更名；bundle base session row 改挂 dsh-session-store | **触发即修**：宿主目录 `sessions` 键标 L1 providedBy dsh-session——rc.1 起须改挂 `dsh-session-store`（新包 sessionData/sessionDataPersisted 同批入目录）；宿主若直用官方 Session 构造面需迁移 SessionConstructionOptions |
| B3 | sessionData 新服务键（高危） | AgentLoop inject 新增 sessionData；core/session-data + session/session-data-persisted 新包；AgentRegistry 新增第三方法 `createFromData`；resume 的 interruptedTurnClosers 职责下沉 SessionDataService.open | 宿主自有轮次不激活 loop → 无即崩面；但**新装官方插件若 inject sessionData 将缺服务**——目录需加键（L2 桥接宿主会话存储） |
| B4 | 工具 parent 形态（高危） | `ToolExecutionInput.parent`：ToolExecutionToken → `ToolCallParent{token, host}`；ToolDefinition +`host?`(bound/explicit/independent)/origin/resolveHost；新错误码 HOST_UNSUPPORTED/HOST_UNAVAILABLE；ToolsService.setHosts | **宿主无影响（裁决）**：宿主瀑布自建最小面（CordisToolExecuteExec：callId/name/arguments/signal/agent），不透传官方 exec.parent；官方工具包不在宿主激活树 |
| B5 | cordis 4.2.0 emit 语义（高危） | listener 同步 throw 不再短路后续监听 → 全部执行后聚合抛 AggregateError；rejected promise 经 logger；serial/bail/waterfall 跳过已注销 hook | **宿主需核（唯一高危适用项）**：宿主 cordisEventBus/水falls 若依赖旧短路语义或未捕获 AggregateError 需适配；上游多包已随之改（permission-presets failureMessage、agent dispatch） |
| B6 | 加载器（高危组） | `readPluginInventory(ctx)` → `(ctx, metaOf)` 第二参必填；PluginManager.listBundles +ListBundlesOptions 按名过滤；bundle rows 组合语义破坏性变化（1c3c02b9b6「从 bundle 选定的包加载行」app-boot profile/resolver 大改）；dsh.client +provides 字段校验 | 宿主 loader 自建（bundle rows 组合是宿主等价实现）→ 官方签名不适用；但 **rows 行来源语义变化需记录**：宿主按 0.2.3「bundle 包本身提供行」口径，rc.1 官方改为「从选定包提供」——宿主行清单与官方新行清单（session-data-persisted/working-directory-context 新 row、agent-loop row 删 agents config）对齐时以此为准 |
| B7 | session origin +rewind（中危） | SessionOrigin 三值 +`'rewind'`；sqlite schema origin enum 同步；sessionProjections.snapshot deprecated → `getProjections(subject, keys)`（ProjectionSnapshot +error） | 宿主会话校验自有 → 无即崩面；宿主投影消费（若用官方 projection 包）需跟进 getProjections + error 字段 |
| B8 | agent-instructions 中危 | pre-step 读取面不变（agent.inbox.nextStep/surface.nodes 门面仍有效）；新软依赖 execHosts/toolExecHosts/workingDirectory.host(session)；项目指令链跟随 host checkout；新文件 snapshot.ts | **宿主门面无变化（好）**——第三轮修复的 inbox/surface 契约在 rc.1 原样保留；exec-host 软依赖缺省回退本地行为（宿主未实现时旧行为仍工作） |
| B9 | 环境包改名（高危→不适用） | experimental/environment(-local/-ssh/-ssh-config) 删除 → exec-host(-local/-ssh/-ssh-config)；cordis-host-runner api-catalog 删 `environments` 键加 `execHosts/toolExecHosts` 等 | 宿主目录本就无 `environments` 键 → 不适用；按需加 execHosts 系键 |
| B10 | api 控制器 RPC 删除（高危→不适用） | session-controller 删 modelCatalog/canOpenWorkspacePath/openWorkspacePath/initializeDefaultModel 等 Remote 面 → desktopFiles（workspace-files）+ ModelController（settings-controller models namespace）；wire 错误码删 2 个 | 宿主以 chatRpc 等价提供（L2）→ 不适用；目录 providedBy 建议更新为新归属 |
| B11 | 其余低危 | create_worktree 并入 enter_worktree；personaPrefix/Suffix 改 Volatile；agent-preset select 锁定条件改按投影状态 + 新投影键 agentPresetSelectable；sandbox-policy contextPolicy 按 host cwd；cua 系 new rows；sdk server 待核 | 按需驱动；宿主未复刻对应面 |

### 裁决汇总（宿主行动清单）

**无即崩面**（宿主未消费官方已删面）：B1/B4/B9/B10 均因宿主自有等价体系（自有轮次/自建瀑布/目录无 environments/chatRpc 等价）豁免；前端已同步面零变化。

**建议跟进（非阻塞，按需驱动）**：
1. `sessions` 服务键 L1 归属改 `dsh-session-store`（B2）+ 目录新增 `sessionData/sessionDataPersisted`（B3，官方新插件 inject 硬键）+ `sessionPanelActivities`（F2，新版面板插件硬键）；
2. cordis emit AggregateError 聚合语义核对宿主事件总线/瀑布观察者（B5，唯一可能踩坑的高危适用项）；
3. F2 activity 五槽 + F3 user-actions 槽进宿主词表（新版官方插件激活前提）；
4. bundle rows 行清单对齐 rc.1（session row 改挂 session-store、新增 session-data-persisted/working-directory-context row）（B6）；
5. PluginSlotOutlet 回调稳定化对齐（F6 经验）。

**明确维持分叉**：F1 provided 模块表（宿主自供 React 形态）；何时翻案已记录触发条件。

### 九·跟进实施记录（2026-12-12 用户拍板「持续推进同步」当日完成）

| 跟进项 | 实施 | 落点 |
|---|---|---|
| 1. 服务键目录 | `sessions` L1 归属改 `dsh-session-store`（rc.1 起原归属不再提供服务）；Extra 表新增 `sessionData`/`sessionDataPersisted`/`sessionStore`/`sessionPanelActivities` 四键（L2 桥接口径） | cordisServiceCatalog.ts、cordisServiceCatalogExtra.ts |
| 2. AggregateError 语义 | 核对结论：宿主事件总线/瀑布/agent-scoped 全路径均为「吞错 + 记录」面，rc.1 聚合抛出天然兼容，无行为改动；logListenerFailure 增强——AggregateError 逐条展开落日志（`listener failed (aggregated)`），保留各失败监听器独立堆栈 | cordisEventBus.ts |
| 3. 词表 + activity 面 | 词表新增 6 词：activity 五槽（icon/item.status/item.details/item.content/item.actions）+ `conversation.chat.user-actions`；`ctx.get('sessionPanelActivities')` 提供 SessionPanelActivityHub 等价面（register {id,order,title,observe}/entries/subscribe；per-plugin register 包装使注销函数自动进插件 disposers 成组回收） | pluginSlotAliasMap.ts、dshContextShim.ts |
| 4. bundle rows 对齐 | 裁决修正：宿主 rows 为官方组合数据驱动（cordisBundleMount 消费官方行），无硬编码行清单——rc.1 行变化（session row 改挂 session-store、新增 session-data-persisted/working-directory-context row）在官方包升级时自动生效；宿主在 `dsh-session` 直挂处加升级前瞻注释（升级时 requiredImport 同步改 session-store，否则 ctx.sessions 缺失） | cordisHostServiceMount.ts |
| 5. 回调稳定化 | 核验结论：宿主 `handleCrash` 已是 useCallback 稳定引用（依赖 [slotId]），且是 Boundary 唯一函数型 prop——官方 renderer 稳定化经验已达标，零改动 | PluginSlotOutlet.tsx |

**验证**：定向测试 218/218 全绿（cordisServiceCatalog/cordisEventBus/pluginSlotAliasMap/dshContextShim 及关联套件）+ ESLint 清零。

### 原始触发条件（按需驱动，供后续新缺口参考）
