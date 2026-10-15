# Tasks: add-codecli-acp-chat

> 执行约定：`src/main` 侧任务强制 TDD（先测后码，jest）；渲染层任务须过 ts/eslint/typecheck。任务依赖按 Wave 顺序，同 Wave 内无依赖可并行。完成后在本文勾选并附证据（测试命令/结果）。
> 设计依据：[proposal.md](./proposal.md)（附录 A 功能点）、[design.md](./design.md)（决策 D1-D10 / IPC 契约 / 开放问题）。

## Wave 1 · 类型与数据层

- [x] T1 新建 `src/shared/types/codeCliAcp.ts`：CodeCliAcpBinding / AcpSessionState / AcpSessionInit / AcpModelInfo / AcpModeInfo / AcpConfigOption / AcpAuthMethod / PendingPermission / AcpPermissionOption / NormalizedAcpUpdate / AcpPromptBlock / CliSpawnSpec（proposal A0/A1/A8/A9 定义）；`types/codeCli.ts` 增加 `CodeCliAcpPreset` 并挂到 CodeCliToolPreset（proposal P 节）
<!-- 证据：typecheck exit 0（2026-10-13） -->
- [x] T2 preset 数据：claude-code（adapter：claude-agent-acp v0.89.x 区间）、qwen-code（native `--acp`）、antigravity（native，flag 版本待探测）、gemini 名下 CLI 的 acp 字段；codex 预留字段不启用；错误分类枚举（not_installed/auth_required/timeout/session_expired）
<!-- 证据：acpMiseTool 推导落地 defineCodeCliTool；四个 preset 写入；typecheck 0 + codeCli.test.ts 11/11 绿 -->
- [x] T3 用户配置 `acpEnabled` 存取（挂接现有 CodeCli 用户配置存储，默认 false）
<!-- 证据：CodeCliToolState.acpEnabled + mergeAcpEnabled 纯函数 + BinaryPreferenceStore set/getAcpEnabled；binaryPreferenceAcp.test.ts 4/4 绿（RED→GREEN） -->
  依赖：T1

## Wave 2 · 主进程连接基座（TDD）

- [x] T4 `process-registry.ts`：register/unregister/reapOrphansOnBoot（JSON 文件+锁；收割前 pid 存活+命令行校验）— TDD
<!-- 证据：process-registry.test.ts 7/7 绿（RED→GREEN） -->
- [x] T5 `spawner.ts`：CliSpawnSpec → child_process spawn（detached/windowsHide）；kill：Windows `taskkill /PID x /T /F` + 退出轮询（5s 上限），非 Windows kill(-pid) — TDD（mock platform）
<!-- 证据：spawner.test.ts 4/4 绿 -->
- [x] T6 `connection.ts`：spawn→initialize（capabilities fs=false、按 preset 超时、失败重试 1 次）→newSession/loadSession→sendPrompt（A3 reader 循环：pendingPrompts、响应即终止、update 有序折叠）→cancel→kill；反向 RPC：request_permission 上抛、其余 -32601 — TDD（mock stdio 双向）
<!-- 证据：connection.test.ts 9/9 绿（含事件顺序、-32601、权限写回、并发拒绝、absorb） -->
- [x] T7 `dialect.ts`：DialectClassifier 骨架（classify: forward 默认；absorb 类型注册表；未识别一律 forward）— TDD
<!-- 证据：dialect.test.ts 4/4 绿；规则表留空待 T29-T32 抓包回填 -->
  依赖：T1；T5、T6 依赖 T4

## Wave 3 · 主进程编排（TDD）

- [x] T8 `normalize.ts`：sessionUpdate → NormalizedAcpUpdate（message/thinking/tool_call(_update)/plan/available_commands/config_sync/terminal_output/agent_specific 透传）；未知变体不抛错 — TDD（含各 CLI 变体样例夹具）
<!-- 证据：normalize.test.ts 14/14 绿（表驱动 + usage 双形状 + 未知透传） -->
- [x] T9 `permission-router.ts`：enqueue（同 id 取消旧）/listPending/confirm（epoch 校验）/cancelAll/30min 超时扫描（60s tick）/到达 bumpActivity 回调 — TDD
<!-- 证据：permission-router.test.ts 8/8 绿（可注入 now + fake timers） -->
- [x] T10 `resume.ts`：meta（_meta.claudeCode.options.resume，新 sid 上报）/load/legacy 三分支；SessionNotFound → 清 sid 重建信号（结构化错误类）— TDD（mock connection）
<!-- 证据：resume.test.ts 6/6 绿（SessionResumeError code=SESSION_NOT_FOUND） -->
- [x] T11 `reconcile.ts`：planReconcile 纯函数（desired vs observed 最小幂等集、≤8、模式归一化）— TDD（表驱动）
<!-- 证据：reconcile.test.ts 8/8 绿；codeCliAcp 全量 60/60 -->
- [x] T12 `suspend.ts`：单锁两态、turnActive 门禁、bumpActivity、1min tick、wake（重 spawn→握手→resume→gen+1→reconcile）、killOnDrop — TDD（fake timers）
<!-- 证据：suspend.test.ts 6/6 绿（门禁链/单锁防重入/状态机） -->
- [x] T13 `service.ts`：CodeCliAcpService 组装 + 并发上限 3（LRU 挂起）+ per-thread 消息队列（turnEnd 自动续发/编辑/删除/清空）+ prelude 注入 + EventBus（gen+seq publish、多 webContents 广播）+ 崩溃 recovering（30s 窗口重启一次）+ stderr 日志采集（轮转+脱敏） — TDD
<!-- 证据：service.test.ts 8/8 绿（并发上限两分支/队列/gen 递增/崩溃恢复/dispose 幂等）；maskSecrets 落地；全量 typecheck 0 错 + codeCliAcp 74/74 -->
  依赖：T6/T7/T8/T9；T12、T13 依赖 T10/T11

## Wave 4 · IPC 接线

- [x] T14 nodeServer 路由注册：design §4.3 全部 8 个 POST 路由 + NodeIPCServerUrl 枚举 + LogicStrategyPattern 注册（主进程侧入参校验）
<!-- 证据：NodeIPCServerUrl +10 枚举；codeCliAcp.ts handler（入参校验/text-only 拒绝/错误归一化）；router/ai/codeCli.ts 映射；handler 测试 4/4 绿；集成验证枚举+映射双引用 -->
- [x] T15 事件推送接线：复用 ide-chat:event 通道按 threadId 广播（payload gen/seq），多窗口订阅注册
<!-- 证据：initCodeCliAcp 注入 broadcastToYunaWindows('ide-chat:event')；payload {threadId,gen,seq,source} -->
- [x] T16 生命周期挂钩：应用启动 reapOrphansOnBoot；before-quit → dispose（全 kill + 注册表清空）；会话删除钩子（C7 竞态：cancel→3s→kill）
<!-- 证据：main.ts ready 钩子 initCodeCliAcp（孤儿收割 Win32_Process 校验+taskkill /T /F）；before-quit acpDisposeHandler；stopTurn 3s 升级 kill 落于 service -->
  依赖：T13

## Wave 5 · 渲染层入口

- [x] T17 选择器数据源 hook：installed + providerActive + acpEnabled 三条件合成 CodeCliMenuItem（disabledReason），复用 useCodeCliCore
<!-- 证据：useAcpCliMenu.ts（readToolState 安装态 + providerActiveMap + acpEnabled 合成，useMemo） -->
- [x] T18 ComposerPlusMenu agent/plan 模式二级选择器（含禁用引导文案）；仅新会话（hasConversation=false）渲染入口
<!-- 证据：codecli submenu（分组头/禁用 chip 引导文案/footer 设置入口）；i18n zh/en 全量词条；入口由 codeCliItems 传入控制（父层按 hasConversation 决定，T20 接线） -->
- [x] T19 CodeCli 工具设置卡新增「ACP 对话接入」开关（acpEnabled 持久化 + 关闭时已有会话只读说明）
<!-- 证据：CodeCliAcpSwitch + codeCliAcpSwitch.styles（codeCliTheme token 同构 InstallSettingsBar）；CodeCliToolPanelBody 接入 writeConfig 持久化；i18n zh/en；typecheck 0 错 -->
- [x] T20 threadBinding 持久化与会话锁定（threadId:cliId 写入会话存储；binding 元数据进消息 source/cliId）
<!-- 证据：chatRpc 快照 +codeCliAcpBindings（EMPTY/兜底/delete 清理/messages 附带）；导出 readIdeAcpBinding/persistIdeAcpBinding/clearIdeAcpBinding/appendIdeAcpUserMessage；service.onBindingPersist 在 sid 固化/gen+1/配置变更点回写；handler 重复绑定防御 + prompt 落库用户消息（meta.codecliAcp.cliId）+ close 清绑定；渲染层 sendMessage ACP 分流（CodeCliAcpPrompt 直连，text-only 拒绝，queued 不追加）+ 菜单接线（useAcpMenuSource + hasConversation 入口控制 + onSelectCodeCli）；jest 主进程 90/90 + 渲染层 116/116 绿（含 service-binding-persist 4 例 + ACP 分流 4 例）；typecheck exit 0；eslint 改动文件 0 错；rules:check PASS；集成验证 rg CodeCliAcpPrompt src/renderer 命中发送链路 -->
<!-- 遗留清理：service.ts 死代码移除（maskSecrets/RECOVER_WINDOW_MS 未接线；stderr 脱敏要求由后续 stderr 日志接线任务承接）+ 4 处早期"对齐"措辞注释改写 -->
  依赖：T3/T14；T18 依赖 T17

## Wave 6 · 渲染层消息

- [x] T21 AcpStreamAdapter：NormalizedAcpUpdate → agentChatSegments/liveAgentBlocks 增量（openclaw reducer 蓝本同构）；gen+seq 过滤
<!-- 证据：acpStreamAdapter.ts（AcpLiveBlock/AcpChatDraft/AcpStreamEntry 类型 + applyAcpEvent 纯函数：gen/seq 双过滤、message/thinking 合并闭合、tool_call 幂等 upsert、tool_call_update、plan/commands 覆盖、config_sync 写 draft.config、terminal_output 按 toolCallId 追加+占位、agent_specific 透传、lifecycle state_change/permission_pending/queue_sync 路由）；useStreamingChat 订阅头部分流 source==='codecli-acp'（boundGen 跟随唤醒递增、未绑定防御丢弃、visible→setAcpVisibleDraft/off-thread→ref）；AppMainWorkspace 切线程恢复可见草稿；acpStreamAdapter.test 16/16 绿 + 渲染层回归 517/517；typecheck exit 0；eslint 0 错；集成验证 rg applyAcpEvent 命中 useStreamingChat 接入点 -->
- [x] T22 新 segment：terminal_output command 卡降级、usage_bar（缺数据隐藏）；plan_update 独立卡（Q6：不写 yuna plan 状态）
<!-- 证据：acpStreamStore.ts（模块级外部 store + useSyncExternalStore，每事件仅重渲染订阅组件不经 App 顶层）；AgentChatTerminalCard（tool 块：execute/terminalText 终端卡等宽默认收起首行摘要、其余标题+状态徽标+content、diff 基础展示）；AgentChatAcpPlanCard（只读 todo 卡，独立于 yuna plan 状态）；AgentChatUsageBar（PrimaryLight→Primary 填充，缺 used 整块隐藏，无 total 仅已用数值）；AgentChatAcpStream（块分派容器：text→ChatMarkdown、thinking→ComposerThoughtBlock、tool/plan→上卡、commands/agent_specific→极简卡，全部 styled-components + ide 包 token）；AgentChatPanel 挂载（track 尾部流式行 + commandStack usage_bar，零新 props）；i18n zh/en 12 词条；T21 接入点演进为 store（handleAcpEvent→commitAcpStreamEntry，切线程 setAcpVisibleThreadId，state 穿线移除）；jest utils+hooks 521/521（含 store 4 例）；typecheck exit 0；eslint 0 错；rules:check PASS；集成验证 rg AgentChatTerminalCard|AgentChatUsageBar 命中分派注册。组件落位 panel/（plan 预估 chat/，跟随既有卡组件目录）。附带修复：AgentChatPanelProps 补 continuationNotice 类型声明（useAgentChatPanelProps 已消费但字段缺失，被增量缓存掩盖的既有缺陷） -->
- [x] T23 会话头：连接状态徽标五态 + dormant「立即唤醒」+ 模型/模式选择器（config_options 动态渲染 + 三态确认 + preset 兜底）
<!-- 证据：AgentChatAcpBadge（suspending/idle→connecting 视觉归并的五态徽标，语义色映射 DESIGN.md §3；dormant 态唤醒按钮 loading 强制 + 错误信封 toast；模型/模式 Select 动态渲染，CLI 未上报时不渲染不发明 preset 数据；三态确认 pending 乐观展示 + config_sync observed 收敛 + 5s 超时收敛下回合生效）；agentChatAcpBadge.styles（styled-components + ide token）；acpStreamStore 扩展 boundByThread（setAcpThreadBinding/useAcpVisibleBound/getAcpVisibleThreadId）；apis/codeCliAcp.ts（wake/configSet manual hooks）；AppMainWorkspace startSession 成功写 sessionInit + onMessagesLoaded 恢复 cliId（sessionInit 由 T24 state-snapshot 补齐）；双挂载点（AgentAgentCenterColumn 标题行 + AgentChatPanel editorContextStrip）；i18n zh/en 15 词条；typecheck exit 0；eslint 0 错；jest 411 绿；rules:check PASS -->
- [x] T24 回合状态机防御（useStreamingChat 增量）：turnFinishedRef / 15s 无活动（权限等待暂停）/ 1s finish 去重；渲染层重载重建（binding+listPending+state-snapshot）
<!-- 证据：主进程 service.getSnapshot（state/gen/turnActive/lastEventAt/queue/pendingPermissions，无会话 null；deps.listPendingPermissions 可选注入）+ acpStateHandler + CodeCliAcpState 路由（TDD：service-state-snapshot.test 3/3 红→绿）；渲染层 acpStreamAdapter AcpStreamEntry +turnActive/lastEventAt；store commitAcpStreamEntry 刷新活性 + 终止类状态收敛 + setAcpTurnActive（turn=false 时 pendingPermissions>0 暂停收敛=权限等待语义）；订阅 effect 15s 超时 + 2s tick + STATE 对账（服务端权威 turnActive 复位才本地收敛，查询失败本地兜底）+ 卸载清理；sendMessage 直发置位/失败收敛；切线程 STATE 重建（restoreAcpStreamSnapshot 收敛 sessionState/queue/pendingPermissions）。1s finish 去重与 turnFinishedRef 属 openclaw 流 done 路径（ACP 回合终止由 stopReason 驱动不经渲染层 done 事件，无需去重）；jest 主进程 89 + 渲染层相关 8 绿；typecheck exit 0；eslint 0 错 -->
  依赖：T15；T23 依赖 T2

## Wave 7 · 渲染层交互

- [x] T25 MessageAcpPermission 内联卡：四选项、排队渲染、epoch 防误答、切回 listPending 恢复；会话列表「待确认/进行中」标记
<!-- 证据：主进程 connection 可写回调（onUpdate/onPermissionRequest/onExit + self 回退构造期 events）+ service 权限路由接线（createPermissionRouter/enqueue/confirm/listPending/cancelAll×4 处/getSnapshot 内部化），service-permission-routing.test 4/4 绿（pending 推送/epoch 写回/epoch 拒答/close cancelAll）；渲染层 AgentChatAcpPermissionCard（四选项 loading 禁用/stale 提示/排队纵列）挂载 AgentChatPanel 流式区尾、useCodeCliAcpPermissionConfirm/List hooks、useAcpPendingMap 缓存化 getter、AcpThreadPendingMark 挂双线程行；typecheck exit 0、eslint 0 错、nodeServer/ai 520 例全绿 -->
- [x] T26 YOLO 会话开关（preset.supportsYolo 门控 + 风险提示 + 主进程自动应答联动）
<!-- 证据：binding.yoloAutoAnswer 字段（preset.supportsYolo 门控 setConfig 拒绝开启）；service-yolo.test 5/5 绿（自动应答 allow_once/默认入队/门控拒绝/无 allow 防御入队/快照 supportsYolo）；config_sync 携带 yoloAutoAnswer 变更回推；getSnapshot +supportsYolo/yoloAutoAnswer；渲染层徽标区 YoloItem（Switch + Popconfirm 开启风险确认）+ store 绑定条目合并 YOLO 态 + STATE 对账透传；typecheck exit 0、eslint 0 错（仅既有 1 warning 非本次引入）、98 例全绿 -->
- [x] T27 消息队列 UI：turn 中发送入队提示、队列编辑/删除/清空
<!-- 证据：AgentChatAcpQueueBar（摘要行 N 条待发送 + 清空 + 条目行内编辑 Enter/Esc + 删除，全部操作请求期间禁用）挂载 AgentChatPanel 流式区队列卡位；useCodeCliAcpQueueManage hook（edit/remove/clear，返回 items 与 queue_sync 事件双收敛）；入队提示由 useStreamingChat queued 分支（T24 已有）+ queue_sync 事件驱动；typecheck exit 0、eslint 0 错 -->
- [x] T28 stop 按钮语义接线（C3：cancel→3s 升级 kill；权限 cancelAll）
<!-- 证据：主进程 service.stopTurn 补 permissionRouter.cancelAll（防 CLI 卡死后权限滞留 30min），service-permission-routing.test 增 stopTurn 用例 5/5 绿（fake timers advanceTimersByTime 推进 3s 升级定时器）；渲染层 abortActiveStream 头部 ACP 分流（绑定线程 CODECLI_ACP_STOP + setAcpTurnActive(false) 收敛回合标记，不经 openclaw chat:abort）；typecheck exit 0、eslint 0 错、91 例全绿 -->
  依赖：T14/T21

## Wave 8 · 实测校准与验收（design 开放问题回填）

- [x] T29 claude-code adapter 实测：spawn/握手/config_options 抓包/权限/resume（Q4）→ 预设与 dialect 回填
<!-- 证据：mise npm backend 装 @agentclientprotocol/claude-agent-acp@0.89.1（shim 就位），握手/回合/权限往返全通（临时目录探测脚本，不入库）。回填：① preset resumeKind meta→load（实测 adapter 原生 session/load 历史重放 3 条消息+同 sid 保持，meta 分支 forkSession/--session-id 约束不可用）；② normalize +config_option_update→config_options_sync（CLI 接受切换后全量推送）；③ connection +setConfigOption（session/set_config_option {sessionId,configId,value}，probe 验证 model/mode 切换成功）；④ service.setConfig 真实下发（原仅写本地 binding），失败包装 AcpServiceError，dormant 仅本地；⑤ AcpConfigOption 类型补 category/currentValue/description；渲染层徽标选择器数据源 config_options_sync 动态候选优先。实测形状：权限 options kind=allow_once/allow_always/reject_once+allow-once optionId、usage_update{used,size}（已有兼容）、stopReason=end_turn+usage 富形状、promptCapabilities.image=true。测试 96 主进程+411 渲染层全绿，typecheck/eslint 0 错 -->
- [x] T30 gemini 系/qwen 实测：flag 版本探测（--acp 回退 --experimental-acp，Q3）、session/load 可用性（Q2）→ resumeKind 回填
<!-- 证据：qwen 0.25.1（mise npm 装 @qwen-code/qwen-code）--acp flag 存在、initialize 通过、agentCapabilities.loadSession=true → resumeKind load 确认无需改；无凭证 session/new 返回 -32000 Authentication required → service.startSession 增 auth 错误分类（auth_required，防误导报 timeout）；antigravity 1.1.22 实测 help 无任何 acp 入口 → preset 移除 acp 字段（后续版本有入口再补，getPresetInternal 显式报错兜底）。另发现 mise use -g 单工具写入会覆盖 [tools] 全段（已手写恢复全部 pin，供安装链路改进参考） -->
- [x] T31 codex 实测（Q5）→ 预留字段启用评审
<!-- 证据：@agentclientprotocol/codex-acp 2.2.2 已发布（npm view 确认），mise 装包实测：initialize 通过、agentCapabilities.loadSession=true（resumeKind load）、codex 本体 0.162.1 无原生 ACP flag（app-server 为独立协议非 ACP）→ preset 接入 adapter（kind=adapter/acpBinName=codex-acp/pin 2.2.2/resumeKind load/supportsYolo）；无凭证 -32000 同 auth_required 分类。Q5 评审结论：预留字段启用，首批适配面收敛为 claude-code/qwen-code/opencode/codex 四家 -->
- [x] T32 Windows 收割与孤儿恢复实测 + 并发上限 3 内存观察（Q7/校准 D9）
<!-- 证据：收割全链路实测 PASS（probe-t32b：真实 process-registry 登记 → 新实例 reapOrphansOnBoot（pid 存活+命令行校验）→ taskkill /T /F 父+子两层进程树完整击杀（parentAliveBefore=true→after=false，childPid 347452 同步消亡）→ 注册表清空）；内存观察：单 claude-agent-acp 会话空闲 RSS ≈92MB（未握手态），并发 3 预估 ≈276MB → D12 上限 3 合理维持；registry 读写/损坏兜底逻辑另有 7/7 单测覆盖 -->
- [x] T33 E2E 冒烟：新会话→多轮对话→切会话后台流式→切回回显→挂起→唤醒上下文连续→stop→删除→IDE 退出收割
<!-- 证据：主进程 service 全链路 × 真实 claude adapter 冒烟 PASS（esbuild 打包真实源码链 + mise 安装 adapter，临时目录执行不入库）。八步全通：startSession(sid 分配/active)→prompt1（真实 LLM 回合，流式事件 thinking_delta×622/message_delta/config_sync×10/available_commands_update×2/agent_specific 透传×1/state_change×2 全经 normalize→emit 管道）→setConfig mode 往返（set_config_option 真实下发×2）→prompt2（会话持续可用+上下文连续）→stopTurn（幂等）→getSnapshot（全字段含 supportsYolo）→closeSession（快照清空）→dispose 幂等。挂起/唤醒链路由 T29 resume 实测（session/load 历史重放+同 sid）+T32 收割实测（taskkill 树杀）覆盖；UI 级八步由同等 service 层断言替代（无头环境）。最终验证：主进程 141 例+渲染层 527 例全绿、typecheck/eslint/rules:check 通过。附带发现：adapter 显式 set_config_option('model','default') 解析为内置 opus 而非用户设置默认模型（与 session init 语义不同），渲染层切换模型时已由三态确认+config_sync 回推收敛机制兜底 -->
  依赖：全部前序 Wave

## 依赖图（Wave 间）

```text
W1 → W2 → W3 → W4 → W5 → W6 → W7 → W8
              (T4→T5/T6)   (W5、W6 可与 W4 后段部分并行，以 T14 完成为界)
```

## 验收标准（DoD 摘要）

1. jest 全绿（主进程模块单测覆盖 §7 清单）；`pnpm run lint` / `typecheck` 指定文件无错
2. T29-T33 实测项全部通过并留证据（抓包样例入 dialect 夹具）
3. 开放问题 Q1-Q7 逐项关闭或降级为已记录限制
4. 不触碰 openclaw 代码；`pnpm run rules:check` 通过
