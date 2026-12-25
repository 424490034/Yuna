# Agent Team v2 重做计划（2026-12-22）

> 目标：把 DSH Agent Teams 的设计模式更完整地落到 IDE 内核与 Super Agent 群聊；
> 成员默认固定（SA 群内 Bot / IDE 专家），**协调者（Lead）可以承担 subagent 树**；
> 全部完成后用 996day 的真实模型做实机验收。

## 已确认决策（用户口径）

1. SA 群成员保持固定（现有 Bot，默认扁平）；协调者（lead）可承担 / 派生 subagent 树。
2. Team Core 仍在 IDE 侧（TS）作为唯一权威，SA 经 `osa-bridge` 调用，不降级。
3. 群级共享工作区：开启团队时默认取协调者当前工作区，之后独立保存。
4. 任务板持久化：保留现有「每团队一 JSON 文件 + 串行 CAS」模型，补齐严格校验 / 损坏态 / 恢复语义，
   不重做成 DSH 的 Session 事件溯源投影。
5. IDE 专家团按 DSH Agent Teams 模型重做：去掉 8 阶段状态机 / 方案审批，Lead 以模型面工具自主拆任务，
   队友认领/完成；执行内核仍是 IDE 自己的 Yuna 内核。

## 目标架构

- **Team Core（IDE TS）**：任务板领域语义（已落地 v1）+ 版本化文件、严格字段校验、损坏检测、恢复语义。
- **SA 群聊（Rust）**：固定成员 + 团队工具/收件箱/等待中断（v1 已落地）；协调者作为 Lead，
  可派生 subagent 树（待做）。
- **IDE 专家团 v2**：Lead = 线程内 Lead Agent；teammates = Lead 通过 IDE 现有 subagent 能力派生的子代理；
  两者共享 Team Core 任务板与 `send_message` / `list_agents` / `wait_agent` / `interrupt_agent`。
  UI 改为常规对话 + 任务板 / 成员列表，移除旧流程卡片。
- **验收**：逻辑测试 + 真实 osa-server/IDE 桥 + 996day 模型实机（隔离端口与 userData）。

## 工作清单

### A. Team Core / 任务板补齐
- [ ] `team_task_create` 独立工具（v1.x 已加 schema + osa 分发，待接入 IDE 专家团工具面）
- [x] `writeScopes` 对绝对路径 / `..` 严格报错（不静默丢弃）
- [ ] 任务板文件版本化 + 损坏态错误码（`TEAM_STATE_CORRUPT`）
- [ ] 持久化确认语义（写盘失败不吞）
- [ ] 重启后 in_progress 任务的恢复/归一策略
- [ ] 团队成员退出 / 协调者变更时的任务归属规则
- [ ] 成员身份：把 actor/roster 的权威来源收口（不再只信任 SA 断言）

### B. SA 固定成员 + 协调者 subagent 树
- [ ] 设计并实现「协调者派生的 subagent」在 SA 内的表示（不进群成员列表）
- [ ] `subagent` / `subagent_fork`（或等价）与 `send_message` / `list_agents` / `wait_agent` / `interrupt_agent` 打通
- [ ] 嵌套深度/并发上限/回收
- [ ] 真实群聊验收：lead 派一个子代理干活，子代理认领任务并回复 lead

### C. IDE 专家团按 DSH 模型重做
- [ ] 移除 8 阶段状态机 / 方案审批 / preflight / 旧评审流程（以及对应 UI 依赖）
- [ ] Lead Agent 走 IDE 单代理（或专用 Lead loop）并拿到团队工具
- [ ] 队友 = Lead 通过现有 IDE subagent 能力派生的子代理，并拿到团队工具
- [ ] 任务板 teamId 固定到线程/轮次并可恢复（替换当前 `:r<timestamp>` 临时 teamId）
- [ ] 团队 UI 改造为对话 + 任务板 + 成员列表；移除旧 TeamSession 状态机消费
- [ ] 旧 teamSession 数据/旧轮次的兼容或迁移

### D. 996day 真实模型实机验收
- [ ] 从真实 Yuna userData 取 996-ai 配置（settings.models + yuanx-providers 的 apiKey）到隔离 userData
- [ ] 隔离端口启动 `start:debug:ide` 并确认模型可用（非 401）
- [ ] SA 群聊：真实模型走通建任务 → 认领 → 完成 → 留言 → 等待
- [ ] IDE 专家团 v2：真实模型 Lead 派生队友、任务板闭环、交付
- [ ] 明暗主题 UI 核对；取消/重复/异常路径

### E. 测试
- [ ] `expertTeamBridge` jest（已补 3 例）
- [ ] `send_message` / `list_agents` / `wait_agent` / `interrupt_agent` Rust 单测
- [ ] 真实 Electron osa-bridge（token/端口）+ osa-server 联调
- [ ] 并发 claim、重开恢复、真实 UI 路径


## 进度（2026-12-22 第三轮）

- IDE team 模式分流改为**单代理 Lead 循环**（chatRpc 不再调旧 8 阶段 startTeamTurn；旧函数保留为 legacy export）。
- 新增 `ideAgentTeamTools.ts`：Lead 的 `team_task_create/list/get/update` + `team_snapshot`（teamId = `ide-thread:<threadId>`），注入 team 模式的工具集与 system prompt。
- 团队任务板损坏态（TEAM_STATE_CORRUPT）、离群 owner 释放、writeScopes 严格校验已落地并有测试。
- 待做：子代理队友的团队工具面、旧 8 阶段/旧 UI 清理、专家团 v2 界面、subagent 树（SA Lead）、996day 实机（等全部开发完成）。

### 进度（第 4 轮）
- Lead 的 subagent 队友也注入团队工具：子代理以 	askId（ta-N）作为 actorId 加入花名册（展示名 sub:ta-N）；花名册按并集保留，不会因 Lead 再次调用被踢出。
- 代码：ideAgentTeamTools.ts 增加 ctorId/actorName、markIdeThreadTeamMode/isIdeThreadTeamMode；uildIdeToolSet 对 team 线程的所有代理（Lead + 子代理）注入团队工具。
- 测试：ideAgentTeamTools 4 例通过（含子代理认领任务、花名册保留）。

### 进度（第 6 轮）
- Renderer v2 适配：team 模式且无旧 teamSession 时，live 流式尾部与过程区按普通 agent 对话渲染（旧 team 时间线仍保留）。
- 旧团队状态机的重启门特判移除（gateResumeCore）；team 模式交互门现在可按单代理语义续跑。


### 进度（第 7 轮）
- SA 群团队工作区生效（第一刀）：团队模式下的 ide_delegate 委派改用群级 	eam_workspace（覆盖成员个人工作区绑定）；显式 workspace 参数不在共享工作区时仍被拒。
- 还没有限制成员其它工具执行目录（仅 IDE 委派路径）。


## 完成度总览（2026-12-22 第 8 轮）

已完成：
- 任务板：create/list/get/update/snapshot、依赖、owner、revision CAS、writeScopes（严格校验 + 重叠提示）、墓碑、256 上限、损坏态 TEAM_STATE_CORRUPT、离群 owner 释放、schemaVersion。
- SA 群团队（固定成员）：team_enabled / team_workspace（默认继承协调者）、四个任务板工具 + send_message/list_agents/wait_agent/interrupt_agent、team_inbox、轮末进度、群设置 UI、任务列表。
- IDE 团队 v2：team 模式改走单代理 Lead 循环；Lead 与 subagent 队友都拿到 Team Core 任务板工具；策略 prompt；live 流与过程区按普通对话渲染；交互门可按单代理续跑。
- Team Core 唯一权威在 IDE，SA 经 osa-bridge / SA 窗口经 IPC。
- 测试：Jest team 相关 41 例 + gate 67 例；Rust team 5 例；typecheck:changed / ESLint / rules:check 通过。

未完成（如实记录）：
- 旧 8 阶段编排器代码与旧 Team UI 未删除（仅不再被 normal 派发，legacy export 保留）。
- IDE 团队 v2 没有专门的任务板/成员 UI（模型可通过工具读写，聊天流可显示）。
- SA 协调者 subagent 树未在 Rust 侧实现（目前’subagent 树‘由 IDE team 模式的 Lead 经既有 TaskCreate 子代理能力承担）。
- 成员其它工具（文件/终端）仍未按群工作区限制（只覆盖 ide_delegate）。
- wait_agent 仍是轮询近似；interrupt_agent 只在工具调用边界生效。
- 996day 真模型实机验收尚未（按要求等开发完成后统一做）。

### 进度（第 9 轮）
- wait_agent 收敛为 DSH 语义：只等自己的收件箱新留言；任务完成/成员空闲不再结束等待（要谁行动用 send_message）。schema 只剩 timeout_ms；策略提示同步更新。


### 进度（第 10 轮）：996day 真模型实机（IDE 团队模式 v2）

- 隔离 userData（来自真实 Yuna 的 settings/providers，带 996day key）+ 隔离端口启动 start:debug:ide（18766 / CDP 19765）。
- 通过 chatRpc 建线程并 `chat:send {mode:'team'}`，真实 996day 模型（super_agent_gateway）运行：
  - `team_task_create` 建 task-1 → 模型首次 `team_task_update(claim)` 未带 expected_revision → `TEAM_TASK_STALE_REVISION` → 读 `team_task_get` 拿 revision → claim（rev2）→ complete（rev3）→ 文本汇报。
  - 落盘 `team-core/ide-thread_<threadId>.json`：status=completed、ownerName=lead、revision=3。
- 发现的易用性问题：`expected_revision` 在 schema 里是可选的，真实模型第一次就漏了；已改为 **required**（并更新描述：先 get 取 revision）。
- 说明：这是 chatRpc 调用路径，不是页面点击的 UI 验收；SA 群聊的 996day 群消息此前（开发中）也验证通过一次。

### 进度（第 11 轮）
- SA 团队群（有共享工作区）的 ide_delegate 委派现在会以 IDE team 模式运行：IDE 侧由 Lead 承担 subagent 树（SA 调度员 → IDE Lead → subagents）。
- create_and_send 增加 team_mode 参数并在 chat.send payload 带 mode='team'；非团队群保持原 agent 模式。


### 进度（继续推进 - 1）
- SA 成员每轮开始时清除上一轮遗留的 interrupt_agent 标记，避免跨轮误伤第一个工具调用。


### 进度（继续推进 - 3）
- 新增 wait_agent 异步单测：有未读收件箱立即返回并置已读；空收件箱等到超时（任务状态不会结束等待）。Rust team::tests 现 7 例。


### 进度（继续推进 - 4）
- IDE 团队工具面新增 list_agents（返回 lead 与已登记的子代理队友），并有测试覆盖。


### 进度（继续推进 - 5）
- interrupt_agent 增强：router 的模型流读取循环增加团队中断检查（每个 chunk 边界），被中断时丢弃半截工具调用、保留已流出文本并终止本轮。


### 进度（继续推进 - 6）
- IDE 团队 v2 任务板 UI：新增 chatRpc 	eam:board 读取本线程 Team Core 快照；新增 TeamBoardStrip（消息区顶部显示任务条：计数 + 每任务标题/owner/状态）与 --void 令牌样式；仅 team 模式且有任务时显示。
- 未做页面实机核对。


### IDE 侧清理盘点（第 3 轮）
- chatRpc 旧团队派发入口已删；剩余旧引用集中在：ideTeamOrchestrator.ts 本体、useTeamSession/useStreamingChat/AppMainWorkspace 的旧 Team UI 恢复/事件处理、旧 teamTurns 历史、Team 专家设置。
- 这些是下一步清理目标（旧 Team UI 下线尚未完成）。


### 进度（IDE 越权清理 - 5）
- 旧 Team UI 数据面下线：useTeamSession.getTeamSession 总是 null、getTeamTurns 总是空（旧 Team 时间线/交换面板不再显示）。


### 下一步：旧 orchestrator 剩余引用（第 7 轮盘点）
- main 仍引用 ideTeamOrchestrator 的：chatRpc（getIdeTeamSessionSnapshot / getIdeTeamTurnSnapshots / respondTeamPlanApproval / abortTeamSessionIfRunning / isTeamSessionRunning / removeIdeTeamSessionRecord / IdeTeamExpert 类型）、settingsActionsRpc（clearIdeTeamStore 动态 import）、teamPeerCore 类型。
- 待做：删除这些旧 RPC（旧方案审批/旧 teamTurns 快照/清空旧 store）与类型依赖，再删 ideTeamOrchestrator 本体。
- 明色主题验收未做（需用 CDP Emulation.setEmulatedMedia light 或主题切换 UI）。


### 清理进度（旧 orchestrator 运行时引用归零）
- chatRpc 中所有 isTeamSessionRunning / abortTeamSessionIfRunning / removeIdeTeamSessionRecord / getIdeTeamSessionSnapshot / getIdeTeamTurnSnapshots / respondTeamPlanApproval 的运行时调用已移除；	eam:planApprovalRespond 返回 removed 错误。
- settingsActionsRpc 不再 import clearIdeTeamStore。
- 仅剩 IdeTeamExpert 类型引用（chatRpc / teamPeerCore）与 orchestrator 本体。


### 清理进度（第 2 轮）
- IdeTeamExpert 拆到 teamExpertTypes.ts；chatRpc / teamPeerCore 改为从新模块导入。src 非测试代码对 ideTeamOrchestrator 的 import 归零（仅剩注释）。
- ideTeamOrchestrator.ts 本体仍被旧测试引用。


### 清理完成：旧编排器本体与旧测试已删
- 删除 ideTeamOrchestrator.ts、ideTeamSessionSnapshot.test、teamCostGateWiring.test、ideToolTierExternalizeWiring.test、subagentUsageDedupeWiring.test、featureEnvelopeBypass.test；chatRpc 测试 helpers 的 jest.mock 旧编排器块全部移除。
- typecheck:changed 通过；chatRpcEditResendBranch 2 例通过。


### Team UI 剥离进度
- teamSession 类型拆到 teamSessionTypes.ts，21 个文件的 type-only import 已切换；useTeamSession 仍 re-export 类型并供 AppMainWorkspace 运行时使用。


### Team UI 剥离完成
- AppMainWorkspace 不再调用 useTeamSession，改为空操作占位；useTeamSession.ts 与两个旧 hook 测试已删；类型继续由 teamSessionTypes.ts 提供。

