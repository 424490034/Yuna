# SA 团队体验迭代排期（2026-12-24 评审定稿）

> 来源：站在用户/成员/运营三视角的全面评审 + 实机暴露的工具调用问题。
> 排序原则：先修「不做会弃用」，再做「效率」，最后「加分」；工具有效性专项独立成列（R0，因为它决定所有智能体循环的可用性）。

## R0 — 工具调用有效性专项（决定可用性，先行）

实机已撞到的 4 种根因，逐个根治：

- [x] **R0.1 工具清单与角色错配**（2026-12-24，c185ab33a）：实机归因修正——Windows 无代码沙箱（place() 为空）时 run_code 本就不该提供，属平台限制而非清单错配；真正缺口是 Worker 自我说明未告知替代路径。已改：WORKER_PROMPT 明确「无 run_code=本机无沙箱，开发任务走 ide_delegate，纯问答直接推理；带前缀的名字不代表存在，查记忆用 search_memory」。已知剩余：子代理继承群工具面仍待评估（沙箱在 Windows 无解，ide_delegate 已覆盖主路径）。
- [x] **R0.2 幻觉工具名的自纠成本过高**（2026-12-24，c185ab33a）：建议算法抽纯函数 suggest_tools 并增强——查询名按分隔符切段（≥4 字符）关键词包含（memory__search → search_memory/search_posts 命中实测）+ 前后缀包含，取 3 个；单测覆盖关键词段/前缀幻觉/无关名三案。清单折叠待观察实际效果再定。
- [x] **R0.3 gated 工具在 Worker 的审批断路**（2026-12-24 核查后确认已由架构覆盖）：子代理经 tool_spawn_subagent 派生时 Dispatch.chat_id=群 id（team.rs），审批短路（approvals.rs 读 task.chat_id 的群策略）与群镜像（ask 模式）天然继承；等待时的镜像提示已补子代理身份标注「，子代理 sub:x/sub-N」便于群里辨认。
- [x] **R0.4 工具失败的可观测性**（2026-12-24 闭环）：数据面已有 GET /api/tasks/{id} 返回 steps（含 error 步骤）；展示面由 R1.1 的失败结果卡（含结果前 200 字）+ R1.4 的任务板详情展开承接。改派留言也带失败原因（strip_result_prefix）。剩余的「子代理流水逐行展示」并入 R2.4。

## R1 — 用户侧闭环（P0）

- [x] **R1.1 失败任务一键动作**（2026-12-24，af3a3e17b）：failed/cancelled 结果卡新增「重试」（复用既有 /osa/api/tasks/{id}/retry）与「请调度员改派」（新端点 POST /api/chats/{cid}/tasks/{tid}/reassign：校验团队群+终态 → groups::note 落留言 → groups::wake 以 agenda 语义唤醒 lead 异步拿群锁）；按钮 busy 状态机互斥防重复。Rust 单测 3 例（校验矩阵/落留言/唤醒冒烟）。
- [x] **R1.2 任务完成/失败系统通知**（2026-12-24）：走路径 A——teamIpc.broadcastSaTeamEvent 处检测 sa-group:* 任务状态变化，completed/failed 经 Electron Notification 弹 OS 级通知（✅ 任务完成/❌ 任务失败 + 任务名；群名在渲染层 localStorage 主进程不可得，未带群名），Map 记录上次状态去重 + 重启首帧抑制，点击通知聚焦 SA 窗口；Electron 侧可达而 Rust push 不通 SA 主进程聊天数据，未复用 push 模块。Jest 覆盖门禁/文案/去重/接线。
- [x] **R1.3 审批聚合**（2026-12-24，9d41a7b10）：胶囊浮层新增「待审批」区块（pending 时显示）：每项工具名/任务号/等待时长 + 允许/拒绝按钮，复用既有 WS approve 通道（store.approve），乐观更新+失败回滚；胶囊告警段并入「· M 个待审批」并置 warn 色。纯逻辑抽 teamApprovalQueue.ts，Jest 9 例。
- [x] **R1.4 任务卡直达详情**（2026-12-24，e3bee6bc8）：任务板卡片可点击展开（aria-expanded/键盘可操作/允许多卡同开/平滑 scrollIntoView），详情区显示全文 detail、创建者（formatOwnerPath）、创建时间、写范围逐条、依赖逐项带当前状态（墓碑/缺失→状态未知）；纯逻辑抽 taskDetailLines，Jest 新增组件展开/收起用例与 2 例纯逻辑用例。（revision 历史暂无独立数据源，任务卡上的 rN 与事件刷新已可观测；如需逐 revision 历史需 Team Core 事件溯源，另行排期。）

## R2 — 效率与感知（P1）

- [x] **R2.1 成员负载条**（2026-12-24，9d41a7b10）：任务板顶部按成员汇总「进行中 n · 待认领 m」，子代理任务归到根成员（memberWorkloadRows 纯函数），随快照刷新，零新接口。
- [x] **R2.2 定时议程闭环**（2026-12-24，01a7553a1）：议程文本尾部带「（议程编号 AG-<rid>-<run_id>）」锚点（agenda_text 辅助函数，fire 与测试共用防漂移）；routine_runs 加 agenda_chat_id 列记录送达群，runs/last_run 输出 agendaChatId（前端数据面就绪）；单测断言锚点完整与群 id 写入。注：模型拆任务时自动携带锚点属 prompt 层引导（policy/议程文本已含编号），强绑定需 Team Core 事件溯源，暂不做。
- [x] **R2.3 #task-1 语法**（2026-12-24，6ca73c6f9）：Markdown 文本节点里独立成词的 task-1~task-9999 经 remark 插件转成内部链接，`Link` 渲染为 `.msg-task-ref` 徽标；点击后暂存待定位编号并派发 `osa-open-team-board`（detail.taskId），任务板挂载/已打开时消费该编号并展开、滚动到对应卡片（data-task-id 定位）。代码块、行内代码与已有链接里的编号不处理；115 个字符前后紧邻字母数字/下划线/连字符（subtask-3、my-task-8）不算。Jest taskRef 7 例（含语法树改写）。
- [x] **R2.4 子代理流水展开**（2026-12-24，10f41e5cd + 79ed76c0c）：Rust 建 team_task_map 映射表（Team Core 字符串 id ↔ osa 数字任务，spawn 成功即写入，upsert+校验）+ 查询函数与 `GET /api/team/map/{team_task}` 端点；前端任务板展开时按需两跳拉取（map → task detail steps），取末尾 5 条 tool/note 步骤渲染「子代理流水」小节（失败行标红），无映射/失败静默降级；快照状态机抽 useTeamBoardSnapshot hook、卡片拆 TeamTaskNode。Jest 48 例（新增 10 例）、Rust team 22 例全过。

## R3 — 运营与信任

- [x] **R3.1 审计数据面**（2026-12-24，90c9528d4）：新增 `audit.rs` 内存环形缓冲（50 条：审批直通/策略变更/团队开关与工作区变更），记录点接在 approvals 直通、set_approval_mode、set_team；查询端点 `GET /api/team/audit`。胶囊「最近操作」页（前端消费该端点）与改派/删除的记录点并入后续 UI 批次。
- [x] **R3.2 任务成本累计**（2026-12-24，edd99d506 + 8a10bf4e5）：memory::task_cost 查 llm_calls 汇总任务花费，结果卡显示「（模型花费 x.xx）」；团队群花费超过 `limits.team_task_cost_warn`（默认 5）时在群里提醒一次。
- [x] **R3.3 always 自动放行汇总**（2026-12-24，eac7d0554）：approvals 记录每任务被策略自动放行次数（AUTO_APPROVED map），router 任务收尾读数清零，团队群里落一条「本任务按群策略自动放行了 N 项…」汇总（完成/失败两种措辞），避免逐条刷屏。
- [x] **R3.4 留言超时提醒**（2026-12-24）：巡检告警并入 `inbox_stale_alerts`——超过 `limits.team_inbox_stale_hours`（默认 2，1~72 夹取）未投递（delivered=0）的留言按成员汇总提醒 lead 催办/handoff；单测覆盖（未超时静默/超时告警/已投递不报）。
- [x] **R3.5 任务板归档与周报导出**（2026-12-24，acb1b9b7d）：TeamTask 加 `completedAt`（complete 写入，reopen/claim/release 清空）与 `archivedAt`；`team.archive` 给已完成任务打归档时间戳（revision+1，默认 team.snapshot / team.list 隐藏，`includeArchived` 可取，归档任务不可再 reopen/edit，也不占任务板上限）；`team.report` 按传入周区间（本地周一 00:00 ~ 下周一 00:00）生成 Markdown：概览、成员产出表（本周完成/累计完成/全部任务/完成率）、本周完成、本周新建、仍未完成，归档任务按 completedAt 计入对应周。任务板头部加「归档已完成」（无已完成时禁用）与「导出本周周报」图标按钮，请求期间禁用并显示提示条；周报经 Blob 下载 `team-weekly-YYYY-MM-DD.md`。teamIpc 白名单与 osaIdeBridge 同步放行 team.archive / team.report。
- [x] **R3.6 成员画像**（2026-12-24，decb7091b + acb1b9b7d）：`team.stats` 按成员汇总已完成/进行中/待认领（子代理归到根成员，无任务成员不列）+ 最近 3 条任务（已按 updatedAt 倒序）；任务板顶部「成员画像」卡片展示每人三态计数、完成率（memberCompletionRate：已完成/全部任务取整百分比）与最近任务行。数据随快照并发拉取，画像失败不影响任务板。
- [x] **R3.7 跨群忙状态可见**（2026-12-24，c4934adfb）：list_agents 输出新增 crossBusy（成员在其它群的轮次忙或其它会话后台任务 running；groups::busy_all 提供全群忙快照），policy_block 提示调度员派急活前先看负载。成员负载条（R2.1）是任务板视角，crossBusy 是轮次视角，两者互补。

## 实施记录

（每完成一项在此登记：日期、提交号、验证方式）
