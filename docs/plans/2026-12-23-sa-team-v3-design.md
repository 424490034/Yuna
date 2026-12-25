# SA 智能体团队 v3 设计：多层智能体树（定稿 2026-12-23）

状态：用户已确认全部设计要点，进入实现阶段。
范围：SA 群团队（固定成员）接入 IDE 智能体团队；IDE 自身 v2 单代理 Lead 保持不变。
前置：`2026-12-22-agent-team-v2-rework.md`。SA 接入此前暂停，本设计恢复并升级。

## 1. 已锁定的决策

- 成员默认固定（现有 Bot），是**独立智能体**：有自己的身份、会话上下文、收件箱和任务归属，不是调度员的 subagent。
- 只有**用户 → 调度员**是顶层任务来源。调度员创建顶层任务并派给成员；成员不能建顶层任务。
- 成员只能**给自己派生的子代理**再分发任务。要转给平级成员 → 主动 @调度员 请求安排（由调度员改派）。
- 子代理不进群花名册、不能被 @；归属显示为 `member-1 / sub-2` 这样的路径，产出由所属成员汇总。
- 权限遵循“公司架构”：任务 owner 可给自己的子代理建子任务；只有调度员能跨成员改派；子代理写范围继承所属任务。
- 调度员有**定时巡检**：只提醒、不自动改派；调度员自行决定催办/改派/继续等。巡检默认 60 秒，可配置，仅团队开启且有未完成任务时运行。
- **右侧栏**新增只读团队任务板（参考 DSH 的团队任务 UI）：树形，显示状态、owner 路径、依赖、revision、最近活动。
- 每个成员可按任务自行选择执行方式：IDE 单智能体 / IDE 智能体团队（team 模式）/ 自己的 subagent 树。不强制所有任务走团队。
- 生命周期：取消/中断成员任务级联回收其子代理；成员离群释放其未完成子任务；重启可续。

## 2. 组织模型

```
用户
  └─ 调度员（lead，成员之一，带协调权）
       ├─ member-1（独立智能体）
       │    ├─ sub:member-1/sub-1（临时执行体）
       │    └─ sub:member-1/sub-2
       ├─ member-2（独立智能体）
       └─ …
```

- `lead`、`member-1…` 是持久花名册成员；`sub:*` 是任务级的执行身份，任务结束即回收。
- 子代理身份带路径；层级可递归（子代理也可派生自己的子代理，受深度上限约束）。
- 通知：成员要转派 → @调度员。子代理的交流只在所属成员执行内部，群消息只见成员级归属。

## 3. 任务板模型（Team Core）

现有 TeamTask 字段之上新增：

- `parentTaskId?: string`：`undefined` 表示顶层（仅 lead 可建）。
- `createdBy: string`：`lead` / `member-N` / `sub:...`，用于审计与权限判断。
- `ownerId` 仍是执行者身份：成员为 `member-N`，子代理为 `sub:member-N/sub-M`。
- `depth` 可由 `parentTaskId` 推导，不落盘或落盘均可；默认上限 3 层、单团队任务仍受 256 上限约束。

权限矩阵（v3 初版）：

| 动作 | 允许者 |
|---|---|
| 建顶层任务 | 仅 lead |
| 建子任务 | 任务 owner（其下给子代理）|
| 认领/完成自己的任务 | owner、lead |
| 跨成员改派 / 编辑他人任务 | 仅 lead |
| 释放/重开 | owner、lead |
| 把自己的任务派给子代理 | owner（建子任务 → owner 为 sub 身份）|
| 删除 | lead（或 owner 删自己未开始的子任务）|

约束：`parentTaskId` 必须存在且未被删除；禁止环；`dependsOn` 仍校验完成态；子代理 owner 必须等于 `<父owner>/sub-*` 形态；writeScopes 继承父任务，并必须通过原有严格校验。

## 4. 接口与工具

- `team_task_create` 增加可选 `parent_task_id`（顶层创建只有 lead 可用，其他身份调用返回 forbidden）。
- `team_task_update` 支持 owner 为子代理建子任务/改派自己名下子任务；跨成员改派仍仅 lead。
- 新增/复用：`send_message`（成员 @调度员 请求转派）、`list_agents`（花名册只列持久成员，不含子代理）。
- IDE 侧 Team Core 是唯一权威；SA 仍经 `teamCoreBridge`/`handleTeamBridgeAction`，不降级。
- SA 成员执行载体：每个成员是一个能独立完成任务的智能体循环，具备派生子代理（TaskCreate 形态）与按任务选择执行方式的工具面；具体 API 在实现阶段按现有 `ide_delegate`/`TaskCreate` 能力对齐。

## 5. 巡检（调度员定时任务）

- SA 服务端按团队（team-enabled 群）注册巡检循环；有未完成任务时每 N 秒（默认 60，配置项）生成一次“团队巡检”输入给 lead。
- 巡检只读任务板，输出异常/变化（无主 pending、in_progress 停滞、依赖阻塞、临近超时）；没有变化不打扰。
- 提醒以 lead 的收件箱/可见系统消息进入；lead 自行决定 @成员、改派或等待。巡检自身不解任务、不改任务。
- 有并发去重（同一团队同一时刻只有一个巡检轮次）与重启恢复；无未完成任务自动停。

## 6. 右侧栏任务板

- 右侧栏新增“团队任务”视图（只读树）：顶层任务 → 子任务，显示状态徽标、owner 路径、依赖、revision、最近活动时间。
- 数据来自 Team Core 快照（类似 `team:board` 的读取接口），随任务事件/轮次刷新；不提供编辑按钮（编辑走任务板工具）。
- 视觉遵循 yuna `--void-*` 令牌与共享类；明暗两套主题都要核对（参照 DSH 的团队任务面板信息组织）。

## 7. 执行方式选择

- 成员在接到任务时按复杂度选择：
  - IDE 单智能体：`ide_delegate` 普通模式；
  - IDE 智能体团队：`ide_delegate` 的 team 模式（IDE Lead + TaskCreate 子代理）；
  - 自己的 subagent 树：成员直接派生子代理并回收结果。
- 不强制所有任务走团队；调度员/成员不可越权替别的成员选择。

## 8. 生命周期与恢复

- 取消/中断（`interrupt_agent` 或任务终止）→ 级联销毁该成员名下子代理并释放其未完成子任务（owner 清空 → pending，或按调度员后续决定）。
- 成员离群/花名册变化 → 释放其未完成子任务并标 revision+1；`completed` 保留 owner。
- 子代理是非持久成员；其未完成任务在重启后按所属成员回收。
- 巡检状态、任务父子关系、归属路径都持久化在 Team Core JSON（沿用每团队一文件 + 串行 CAS）。

## 9. 测试与验收

- Jest（Team Core 纯逻辑）：父子创建权限、跨成员禁止、子代理归属路径校验、环/深度上限、级联回收、依赖与 CAS、墓碑过滤。
- Rust（osa team）：成员子代理身份生成/解析、@调度员转派请求、巡检计时器提醒节流、右侧栏读取接口。
- 真实验收：用 996day 模型做一次真实开发任务——例如“设计并实现一个前端 H5 页面 + 后端登录接口”，按用户 → 调度员 → 成员 → 子代理的链路在群聊里跑通：调度员建顶层任务、成员领取并再分发、结果落盘、右侧栏树形显示；明/暗两套主题截图核对。
- 回归：既有 IDE 团队 v2 的 typecheck/eslint/Jest 与 996day 页面用例保持通过。

## 10. 实施顺序

1. 本设计文档（本轮）。
2. Team Core 数据模型 + 权限（parentTaskId、createdBy、owner 路径、级联、深度限制）+ Jest。
3. bridge/SA team 工具面的父子任务与 @调度员 转派语义 + Rust 单测。
4. 成员独立智能体执行方式与 subagent 下放（按现有 IDE `ide_delegate`/TaskCreate 能力）。
5. 右侧栏只读任务板（Team Core 快照读取 + UI）。
6. 调度员巡检定时器。
7. 真实开发任务验收（H5 + 登录接口）+ 明暗主题 + 回归。

## 实施进度
- [x] Team Core: parentTaskId/createdBy；顶层仅 lead；子任务仅 owner；子任务 owner 仅自己/自己的子代理（含嵌套）。
- [x] Team Core: sub:* actor 认领/完成；深度上限 3；删除级联墓碑后代；roster 变更时子代理 owner 随根成员保留/释放。
- [x] bridge / SA schema: parent_task_id 透传；team_task_create 描述更新。
- [x] SA 成员独立智能体循环 + @调度员转派 + subagent 下放。
- [x] 右侧栏只读任务板。
- [x] 调度员巡检定时器。
- [x] 996day 真实 H5 + 登录接口开发任务验收（功能面全部通过；任务板收尾因 SA 侧 996day 网关当日 token 预算耗尽未走完最后两步 complete，详见下文）。

### 进度（2026-12-24）

- SA 成员子代理下放：Rust 侧新增 `team_spawn_subagent` 工具（schema + 注册），成员在自己负责且进行中的任务下建子任务并派生 `sub:<成员>/sub-N` 子代理；子代理跑独立 Worker 循环（`Task.team_actor` 贯穿 dispatch/taskstore，重启可续），工具面带团队任务板、任务板动作按子代理身份记账，禁止 send_message/wait_agent/interrupt_agent；结果由成员汇总，失败/超时自动释放子任务回 pending；策略提示同步改写（独立成员、转派找 lead、子代理边界）。
- 调度员巡检：`team::patrol_loop` 每 5 秒 tick、按团队 `limits.team_patrol_interval_s`（默认 60，夹取 5~3600）到期检查；基线持久化在 `team_patrol` 表（重启恢复、开关/工作区变更清基线、并发去重）；输出变化摘要（新增/状态/负责人/revision/删除）与异常（无主待认领、依赖阻塞、停滞/接近停滞，`limits.team_patrol_stall_s` 默认 300）；只提醒不修改任务板，经 `woke=patrol` 唤醒 lead，不触发假委派纠正；无未完成任务只记检查时间。
- 巡检展示改版（2026-12-24 下午，用户确认后实施）：巡检状态不再写入对话流（实测占位且打断阅读），改为 SA 群聊左上角小胶囊——状态点+计数文案（「巡检正常 / 巡检 · N 项待关注」），悬浮/点击弹出告警明细（列表+检查时间），明细内「查看任务板」一键切到右侧栏团队任务标签。数据链：Rust 每轮巡检 `server::broadcast` `team_patrol` 帧 → SA 页面 WS 分发存入 store → 胶囊组件渲染；lead 的巡检输入与催办行为不变。
- 胶囊并入任务状态（2026-12-24 傍晚，用户确认后实施）：巡检帧扩展携带任务板三态计数（待认领/进行中/已完成）与任务摘要（编号/状态/负责人/标题）；胶囊改为两段式——状态计数段（中性色）+ 告警段（绿/琥珀），悬浮明细增加任务清单段；旧版帧（无 counts/tasks）自动退化只显示告警。
- 定时任务群感知（2026-12-24 晚，用户确认方案 D 后实施）：`routines` 表新增 `chat_id`（汇报地群聊，空=旧行为落 Bot 私聊）与 `lead_agenda`（团队群议程模式）两列（迁移在建表之后追加）；编辑表单新增「结果发到哪」（执行者所在群下拉）与团队群的「交调度员安排」开关；`fire()` 分流——直接执行模式 Dispatch 落群、结果任务卡落群、on_done 在群里落一条仅终态记录（完成/失败/无新内容），议程模式经 `groups::wake` 以 `woke=agenda` 唤醒群调度员（不派后台任务、运行记录落 delivered 终态）；router turn_block 复用巡检的系统输入语义。实机验证：真实 UI 建任务，直接执行模式的任务卡与「[定时] xx 完成」记录、议程模式的 lead 回复均在群里出现；迁移顺序（alter 必须在建表后）由 routines 单测覆盖。
- 终态记录精确复验（2026-12-24 晚）：首轮验收的终态检测是宽匹配（可能误中任务卡 goal 文本），已用与 goal 分离的精确匹配重跑——群里原样出现「[定时] 终态复验乙 完成：乙任务执行流水正常。」（on_done 终态落群确证）；失败路径亦经实机（一次 goal 不当导致 Worker 挣扎后失败，群里出现失败任务卡）。经验教训：给后台 Worker 的 goal 不能要求「往群里发消息」（Worker 无群发工具），其结果经「[任务 #N 结果]」与「[定时] xx 完成」两条记录落群。
- 群审批策略与群内直通（2026-12-24 深夜，用户确认后实施）：团队群新增群级审批策略 `team_approval_mode`（ask 每次询问 / always 总是执行 / never 总是拒绝），群设置里下拉配置（经 `team::set_approval_mode` 落 chats 表并广播）；审批生成时按任务所在团队群的策略短路（总是执行自动放行、总是拒绝自动拒绝，提问类不短路）；策略为 ask 时审批请求在群里镜像一条提示（回复「允许/拒绝 #编号」即可），群聊与渠道群会话的用户消息在进调度前经 `team::approval_direct` 直通审批（群成员均可，校验编号归属本群），resolve 后群里落简短回执防抢答；渠道用户无需再去 Bot 私聊。实机核对：设置下拉改档落盘读回一致（always↔ask）；直通解析/越权/回执/重复回复由单测覆盖。已知限制：镜像提示与直通的真实模型触发依赖其自选 gated 工具（本次实测 996day 模型未选择），逻辑路径由单测与编译覆盖，策略提示（policy_block）已告知模型当前策略。
- 右侧栏任务板：SA 群右栏新增「团队任务」标签（仅 team_enabled 群显示），只读树形（顶层→子任务缩进），显示状态徽标、owner 路径（`sub:` 翻译为 `member-N / sub-N`）、依赖、revision、相对活动时间；数据走 `sa-team:invoke team.snapshot`，经 preload `sa-team:event` IPC 订阅 `team/*` 事件自动刷新（无 HTTP 长连接）；旧群设置平铺任务列表下线；桥缺省 roster 不再把 enabled 写回 true。
- 测试：Rust `team::tests` 12 例（子代理路径/收尾、巡检告警与差异、team_actor 持久化等）；Jest team 相关 6 套件 53 例（含任务树扁平化/owner 路径/事件刷新）；typecheck:changed、lint:changed、rules:check 通过。
- 已知环境问题（非本次改动）：`osa board::tests` 3 例在缺少 rust/osa/config.yaml 的机器上因 setup 读根配置失败，为既有问题。

### 进度（2026-12-24 深夜 · SA 体验迭代 R0–R3 收束）

- 排期文档 `2026-12-24-sa-ux-backlog.md` 的全部项目已勾选（R0 工具调用有效性 → R3 运营与信任）；本轮补齐 R2.3 任务编号链接（6ca73c6f9）、R3.6 成员画像（decb7091b 数据面 + acb1b9b7d 展示）、R3.5 任务板归档与周报导出（acb1b9b7d）。
- 任务编号链接：消息 Markdown 正文里独立成词的 task-1~task-9999 渲染为 `.msg-task-ref` 徽标，点击派发 `osa-open-team-board`（detail.taskId）；任务板展开并滚动到对应卡片。代码/行内代码/已有链接内的编号不处理。
- 成员画像：`team.stats` 按成员汇总「已完成/进行中/待认领」（子代理归到根成员）+ 最近 3 条任务；任务板顶部「成员画像」卡片显示三态计数、完成率（已完成/全部任务）与最近任务。
- 任务板归档与周报：`TeamTask` 加 `completedAt`/`archivedAt`；`team.archive` 归档已完成任务（默认快照/列表隐藏，`includeArchived` 可取，归档任务不可再改）；`team.report` 按本地周区间生成 Markdown（概览/成员产出/本周完成/本周新建/仍未完成）；头部加归档与导出周报图标按钮，周报经 Blob 下载。
- 测试：OSA Jest 10 套件 66 例；main team 12 套件 106 例 + osaIdeBridge 15 例；typecheck:changed、lint:changed、rules:check 通过。待办：全部功能完成后统一 996day 隔离实例实机验收。

### 996day 实机验收记录（2026-12-24）

- 环境：隔离 userData（复制自 996day 缓存，独立端口 18770/CDP 19774/userData sav3），共享工作区指向临时目录；真实 996day 网关（deepseek-v4.1-flash 路由）。
- 通过链路（全部经真实页面输入框发消息、真实模型决策，未指定任何工具名）：
  1. 调度员把需求拆成 3 个顶层任务写入群任务板（task-1 后端登录 → member-2、task-2 H5 页 → member-1、task-3 联调验收 → member-1，含依赖）；revision CAS 认领流转正常（r1→r2）。
  2. 成员认领任务后经 IDE 委派在共享工作区真实产出：`h5/index.html`（手机 viewport、标题/内容/提交按钮、提交成功提示、aria-live）与 `server/index.js`+`package.json`（零依赖 Node http、CORS、可配端口）。
  3. 登录接口实机双向验证：demo/demo1234 → HTTP 200 + token；错误密码 → HTTP 401 + 错误 JSON。
  4. 调度员巡检：识别「进行中停滞」「依赖阻塞」异常并发出只读巡检提醒；lead 收到后自主给成员发催办留言——「巡检只提醒、调度员自行决定催办」完整闭环。
  5. 右侧栏只读任务板：群设置面板新增「团队任务」标签（仅 team_enabled 群显示），树形卡片显示状态徽标、编号、标题、revision、owner、依赖、相对活动时间与刷新按钮；任务事件经 IPC 订阅自动刷新；明暗两套主题实机截图核对（暗色经设置面板真实切换验证）。
- 实机发现并当场修复的缺陷（各有独立提交）：
  1. 巡检被长 IDE 委派的群调度锁卡死（last_run 冻结 40 分钟）→ 巡检提醒改经 `groups::wake` 异步排队，不再持锁等待（007bb4dbf）。
  2. 巡检告警文本带「已 N 秒未更新」逐轮增长导致去重失效、每分钟重复打扰 lead → 改稳定指纹（类型+任务编号）去重，升级才再提醒（1017d7c5c）。
  3. 成员按任务板目录名传 workspace 被 `ide_delegate` 误拦（提示列的是目录名、匹配只认路径）→ 匹配同时接受目录名（1b9add312）。
  4. DSH 会话继承 `ELECTRON_RUN_AS_NODE=1` 导致调试实例 electron 以纯 Node 模式启动即崩 → `scripts/start-debug.mjs` 显式清除该变量。
- 未走完的部分（如实记录）：task-1/task-2 的 complete 与 task-3 联调收尾未落到任务板——收尾阶段 SA 侧 996day 网关返回「今日 token 预算已用完」，成员无法继续执行验证轮次；h5 与登录接口本身已由本会话实机验证可用（见上）。
- 清理：调试实例、osa-server、vite、成员遗留的登录服务进程已全部停止；隔离 userData 与验收工作区已删除（node_modules/.cache 下少量日志文件被 DSH 会话句柄占用暂锁，内容为无敏感信息的运行日志，句柄释放后可删）。

### 996day 实机验收记录（2026-12-25 凌晨 · R0–R3 收束轮）

- 环境：996day 缓存 profile 镜像为隔离 userData（`node_modules/.cache/yuna-debug-userdata-sav3`，验收后已删）；PORT=18770 / CDP=19774 / Inspector=19775；团队共享工作区经群设置改为临时目录 `node_modules/.cache/sa-accept-ws-1225`（验收后已删）；vite 走 `pnpm start:debug`（默认/主窗口会话），Electron 手工直启并显式设置 `NODE_ENV=development`（本机 electronmon 未拉起 Electron；缺 NODE_ENV 时窗口为 chrome-error）。
- 真实模型链路（全部经页面输入框/按钮操作）：
  1. 群「996团队验收」发消息请调度员建两张卡；第一轮 lead 派生了两条后台登记任务（#5 连续重复同一工具调用而失败，#6 待确认），该轮没有建出任务。向 lead 澄清「不要派生后台任务，直接用团队任务能力建卡」后，lead 用团队工具建出 task-1「团队验收·文案」（member-1 / 成员B）与 task-2「团队验收·校对」（member-2 / 成员C，依赖 task-1）；任务板 0→2 项，巡检与快照文案随之更新。
  2. 群内 @成员B 让其认领并完成 task-1（只走流程不写文案）：真实模型完成 claim→complete，任务板出现 ✓ task-1，画像中 member-1 完成率 0%→100%。
  3. 消息里的 `task-1/task-2` 共渲染 6 个 `.msg-task-ref` 徽标：任务板已开时点 task-2 → 卡片 is-open、aria-expanded=true 并展示详情；切到「群聊」tab（任务板卸载）后点 task-1 → 自动切回「团队任务」并展开 task-1。
  4. 成员画像顶部卡片显示 member-1（成员B）100%（完成 1 · 进行中 0 · 待认领 0 · 最近 task-1…已完成）/ member-2（成员C）0%（待认领 1 · 最近 task-2…待认领）。
  5. 点「归档已完成任务」→ 提示「已归档 1 个已完成任务」，任务板只剩 task-2；sa-group_4.json 中 task-1 带 archivedAt（revision 4），画像仍按历史统计。
  6. 点「导出本周周报」→ 下载 `team-weekly-2026-12-21.md`；内容核对：# 团队周报 · 2026-12-21 ~ 2026-12-28、概览（本周完成 1 / 本周新建 2 / 当前待认领 1）、成员产出表（member-1 1/1/1 100%）、本周完成含已归档 task-1、本周新建 2 条、仍未完成 task-2。
- 实机发现并当场修复：
  1. 只改群共享工作区会把团队开关打回关闭（`server.rs` 拿 JSON 布尔当整数取 → enabled=false；DB team_enabled 1→0、团队任务 tab 消失）→ 新增 team::enabled_from_patch（显式布尔优先，缺省/null 沿用 py::truthy 当前值），加回归用例；重编 osa-server 后重开实例，经 UI 两次只改工作区并读库确认 team_enabled 保持 1。提交 72dcf7f70。
  2. 启动：手工直启 Electron 必须设 NODE_ENV=development（否则窗口 chrome-error）；electronmon 在本次环境不拉起 Electron（沿用 vite + 手工 electron 的兜底）；osa-server 运行中会锁住 cargo 想替换的 exe → 先删进程树再 `cargo build -p osa`。
- 测试：Rust `cargo test -p osa -- --test-threads=1 team routines worker audit` 31 passed；Jest OSA 10 套件 66 例、main team 12 套件 106 例、osaIdeBridge 15 例全过；typecheck:changed / lint:changed / rules:check 通过。
- 清理：验收实例 electron 进程树、vite、osa-server、browser-relay 原生宿主已停；CDP 端口 19774 / Inspector 19775 / PORT 18770 已释放；隔离 userData 副本、验收工作区与临时脚本/日志已删。测试期间未触碰其他 worktree 的 electron 实例。
- 未覆盖：审批拒绝/恢复、网络失败、超长输入等破坏性场景本轮未重跑（前序轮已有单测/部分实机）；本轮聚焦 R2.3 / R3.5 / R3.6 新面与团队开关回归。

### 996day 实机验收记录（2026-12-25 上午 · 复验轮）

- 环境：996day profile 再镜像为隔离 userData `node_modules/.cache/yuna-debug-userdata-sav4`（验收后已删）；PORT=18771 / CDP=19776 / Inspector=19777；群共享工作区经群设置改为临时目录 `node_modules/.cache/sa-accept-ws-1225b`（验收后已删）；vite 走 `pnpm start:debug`，Electron 手工直启（NODE_ENV=development）。注意：手工直启必须等 vite 日志出现 `built in`（主进程产物构建完成）后再拉起 Electron；本次首启因端口刚监听就启动 Electron，窗口停在 about:blank（title Yuna、URL 空），等构建完成后重启即正常。
- 复验结果（真实模型，页面输入框/按钮操作）：
  1. 只改群共享工作区后团队开关保持勾选，DB team_enabled=1，Team Core workspace 同步为临时目录（72dcf7f70 修复在实机生效）。
  2. 首条消息明确「直接建卡、不派生后台任务」后，lead 单轮用团队工具建出 task-1「验收·文案：80字新年活动文案」（member-1/成员B）与 task-2「验收·校对：校对新年文案错别字并给修改意见」（member-2/成员C，依赖 task-1），回复里带出任务编号。
  3. 消息任务编号渲染出 4 个 `.msg-task-ref` 徽标；从「群聊」tab 点 task-2 → 任务板挂载并展开 task-2（aria-expanded=true）；切回「群聊」卸载任务板后点 task-1 → 自动切到「团队任务」并展开 task-1。
  4. @成员B 认领并完成任务（真实模型 claim→complete）→ 画像显示 member-1（成员B）100% / member-2（成员C）0%，最近任务行正确；详情区显示创建者/创建时间/写范围。
  5. 点「归档已完成任务」→ 提示「已归档 1 个已完成任务」，任务板只剩 task-2，归档按钮随无已完成任务而禁用；sa-group_4.json 中 task-1 archivedAt=true、revision 4。
  6. 点「导出本周周报」→ 下载 `team-weekly-2026-12-21.md`；内容核对：概览（本周完成 1 / 本周新建 2 / 当前待认领 1）、成员产出表、本周完成含已归档 task-1、本周新建 2 条、仍未完成 task-2。
  7. 边界：点已归档 task-1 的徽标 → 任务板节点 1→1、无 alert、不渲染 task-1（静默忽略）；空输入回车 → `.msg` 8→8、不发送、输入框仍可见。
  8. 重启（结束 Electron 后重拉、重新从桌面图标打开 SA、进入群）：团队任务 tab 仍展示 task-2（共 1 项），task-1 仍隐藏，画像 100% / 0% 与最近任务不变 → 持久化与重启恢复通过。
- 本轮未发现新的代码缺陷；上述启动时序（等 `built in` 再拉 Electron）已记入实机操作注意。
- 清理：验收 electron/vite/osa-server 进程树已停，18771/19776/19777 端口已释放；临时脚本、日志、sav4 userData 与验收工作区已删（另有旧 sav3 残目录一并清理）。

### 996day 实机验收记录（2026-12-25 上午 · 群聊定时任务补验轮）

- 环境：996day profile 再镜像为隔离 userData `node_modules/.cache/yuna-debug-userdata-sav5`（验收后已删）；PORT=18771 / CDP=19776 / Inspector=19777；群共享工作区经群设置改为临时目录 `node_modules/.cache/sa-routine-ws-20261225`（验收后已删）；vite 走 `pnpm start:debug`，Electron 手工直启（NODE_ENV=development）。两个定时任务都经右栏「定时」页的真实 UI 新建，触发设为 1–2 分钟后的 `once`，等到调度器 `tick` 真正到点触发（`source=schedule`），不是点「测试」按钮。
- 直接执行模式（`验收·定时直跑`，结果发到群「996团队验收」，不勾「交调度员安排」）：09:03 调度器触发 → `routine_runs`：`source=schedule` / `status=done` / `task_id=4` / `detail=定时直跑验收通过`；群里出现后台任务卡「Yuna 的后台任务 #4」（1 步）、结果「定时直跑验收通过」与终态记录「[定时] 验收·定时直跑 完成：定时直跑验收通过」。
- 议程模式（`验收·定时议程`，同群 + 勾选「交调度员安排」）：09:06 调度器触发 → `source=schedule` / `status=delivered` / `task_id=null` / `agenda_chat_id=4`，不派后台任务（群里没有新任务卡，Team Core 任务板仍 0 项）；lead 在群里回复「议程验收收到（AG-2-2）」。
- 锚点：议程文本末尾带「（议程编号 AG-2-2）」，lead 回复里带回 `AG-2-2`（prompt 引导生效）；本轮 lead 没有拆卡，「拆任务时自动携带锚点」仍未验证，与 R2.2 注记一致。
- 实机发现并修复：议程模式 `fire()` 的 delivered 分支没有释放 `RUNNING` 占位 → 运行记录已 delivered，右栏列表却一直显示「运行中」，下一次触发会被 `is_running` 跳过。修复：新增 `settle()` 统一「落终态 + 释放 `RUNNING`」，议程失败 / 议程送达 / on_done 共用；`fire_agenda_wakes_lead_and_records` 补断言（`!is_running(rid)`、`list_for` 的 `running=false`）。重编 osa-server 并重启实例后，09:16 经「测试」按钮连点两次：第一次后列表为「上次 09:16 议程已送达」而非「运行中」，第二次无报错并新增 delivered 记录（run 3、4），群里收到两条 lead 回复（AG-2-3 / AG-2-4）。
- 测试：`cargo test -p osa -- --test-threads=1 team routines worker audit` 31 passed（含新增断言）；本次只改 Rust routine 逻辑，未重跑前端测试。
- 清理：验收 electron/vite/osa-server 进程树已停，18771/19776/19777 端口已释放；sav5 userData、临时工作区与临时脚本/截图已删；未触碰其他 worktree 实例。
