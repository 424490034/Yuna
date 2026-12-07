# 53 · Harness 移植 open-super-agent UI 并接入 IDE 内核

> 状态：设计评审中（待用户确认后进入实施）
> 前置：50/51/52（harness 对话视图与门卡）、17/18（面板架构与视觉）、20/21（Yuna 前后端映射）
> 参考仓库：`D:\code\open-super-agent`（OSA，MIT）、`D:\code\dsh-superagent-prototype`（原型设计权威）
> 本文取代此前 53 草案（讨论前置/拆解统筹），按「UI 照搬 OSA + 内核复用 IDE + 专家团作角色」重定。

---

## 一、已确认决策

| # | 决策 | 结论 |
|---|---|---|
| 1 | 移植范围 | **A 全量照搬**，按 IDE 已有能力裁剪 |
| 2 | 电脑面板 | **保留实时画面**（desktopCapturer，不用截图轮询） |
| 3 | Routines / Events 面板 | **保留** |
| 4 | Observe 观测页 | **保留** |
| 5 | 双引擎主从 | **分层**：superagent 管工单（跨工作区），IDE team 管单工单内多专家协作 |
| 6 | 侧栏对话列表 | **一工单 = 一对话** |

---

## 二、功能覆盖与操作一致性总览

### 2.1 一致性分级定义

| 级别 | 定义 | 用户可感知差异 |
|---|---|---|
| **A 一致** | 移植后功能与操作完全相同 | 无 |
| **B 等价** | 入口或数据源不同，操作路径与结果相同 | 无（或仅文案差异） |
| **C 不同** | 功能保留，但操作方式或语义有实质差异 | 需要用户适应 / 需要新增后端能力 |
| **D 不移植** | 该功能在本产品形态下无意义或不适用 | 功能缺失（用户需知悉） |

### 2.2 覆盖统计（共 96 项功能点）

| 级别 | 数量 | 占比 |
|---|---|---|
| A 一致 | 36 | 37% |
| B 等价 | 21 | 22% |
| **C 不同** | **21** | **22%** |
| D 不移植 | 18 | 19% |

**结论**：约 59% 的功能操作完全一致或等价；**22% 会「看起来像、用起来不一样」**，这 21 项是本设计的核心工作量来源（见 §四 差距清单）。原本 7 项不确定项已在 §4.3 全部核实定论，无遗留待定。

---

## 三、逐项功能对照表

### 3.1 Bot 与对话（25 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 1 | 多个 Bot（名字/头像/人设/各自对话） | B | 专家（内置目录）+ 一工单对话 | 角色来源改为 team 目录，交互一致 |
| 2 | 流式输出 + 思考折叠 | A | 复用 ChatMarkdown / LiveTail | 52 号已完成 |
| 3 | 头像上传 / AI 生成头像 | C | 只保留上传；AI 生成不移植 | 无画图能力 |
| 4 | 讨论串（对某条消息回复旁开） | B | 工单内追加消息 | 数据源改为工单会话 |
| 5 | 讨论串未读提醒（底部浮条 + 顶部列表） | C | **需新增未读追踪** | superagent 无未读概念 |
| 6 | 群聊 2–6 Bot、`@谁谁答`、`@所有人` | C | 多工单协作视图；`@` 语义重定义 | 无「多个 Bot 同处一个对话」概念 |
| 7 | Bot 间交接（一个查完交给另一个） | B | team handoff | team 已有 |
| 8 | 需确认的操作只在各自私聊出现 | A | gate 卡落在对应工单对话 | 51 号已完成 |
| 9 | Bot 之间私信 | D | — | 超纲 |
| 10 | 主 Bot 管理 Bot（增删改查 + 弹卡） | D | — | 专家目录内置，不支持运行时增删 |
| 11 | 后台任务（派给 Worker 接着聊） | A | 工单即任务 | — |
| 12 | 任务右栏看每一步 | A | Tasks 面板 | 接会话 blocks |
| 13 | Heavy 模式（多 Worker 各做互审） | B | team 多专家并行 | team 已有 |
| 14 | 任务能对话（补一句/纠正/追问） | A | answer / note 语义 | — |
| 15 | 任务停下来问（卡 + 选项 + 不回答） | A | gate ask | 51 号已完成 |
| 16 | 重试 / 从停下处接着做 | A | ticket retry / retryTicket | — |
| 17 | 服务重启后接着做 | A | recovery / restart | — |
| 18 | 模型临时出错自动重试 | A | IDE 既有重试 | — |
| 19 | 每 Bot 记忆 + 共享用户事实 + 项目记忆 | B | IDE memory 两级（global/project）+ 五类语义（user/feedback/project/reference/session） | 已核实：结构具备，语义更细 |
| 20 | 记忆截止日 / 置顶 | **C** | **IDE 无 until / pinned 字段，需新增** | 已核实：memory 类型无该两字段 |
| 21 | 记忆每日整理 + 撤销 | A | memoryConsolidation | — |
| 22 | 新话题（历史不带上） | B | IDE 上下文压缩 | 交互形式不同 |
| 23 | 记忆按意思检索 | A | findRelevantMemories | — |
| 24 | 中英双语 | A | IDE i18n | — |
| 25 | 明暗主题 | A | `--void-*` 令牌 | — |

### 3.2 需求看板（14 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 26 | 四列看板（待办/进行中/等你处理/已完成） | B | ticket stage 派生映射 | 列来源不同，视觉一致 |
| 27 | 已取消折叠在下方 | B | 同左 | — |
| 28 | 卡片归项目 + 编号（`OPC-12`） | **C** | **需新增 project + 编号** | superagent 无项目、无编号 |
| 29 | 自己建卡（标题/描述/项目/交给谁/放待办或马上开始） | **C** | **需新增手动建单入口** | 原型「只有 Eval 能建单」，架构冲突 |
| 30 | 「在这之后开始」（依赖其他卡） | **C** | **需新增 ticket 依赖** | superagent 无依赖语义 |
| 31 | 拖拽（待办→进行中、任意→已完成） | **C** | 仅支持「开始 / 标记完成 / 取消」按钮 | stage 是派生的，不能自由拖 |
| 32 | 按项目/时间筛选 | B | 同左 | — |
| 33 | 搜编号/标题/描述 | **C** | **需新增看板搜索** | 现有 search 只覆盖 trigger/ticket |
| 34 | 归档 / 从归档拿回 | **C** | **需新增归档字段** | superagent 无归档 |
| 35 | 卡片页（描述/原话/问题/交付结果/背后任务） | B | ticket 详情 | 字段映射 |
| 36 | 对话里交代的事自动建卡 | A | accept 建 ticket | — |
| 37 | 消息开头写编号（`OPC-12 加上英国`） | **C** | **需新增编号解析** | 依赖 #28 |
| 38 | 合并两张卡 / 取消卡 | D | — | 超纲 |
| 39 | 项目记忆 | B | — | — |

### 3.3 电脑（7 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 40 | 共用一台电脑，多任务并行，每任务一窗口 | B | IDE browser 多窗口 | — |
| 41 | CDP 直接控制（按元素操作、读页面文字） | A | IDE browser（33,510 行） | — |
| 42 | 实时看屏幕 + 随时接手/交还 | **C** | desktopCapturer 实时流（非 VNC） | 画面源不同，交互一致 |
| 43 | 三种电脑（本机 / Docker / 云电脑） | **C** | IDE 本机后端；Docker/云不移植 | 后端种类减少 |
| 44 | 派任务到你的 Mac | D | — | 超纲 |
| 45 | 首次用屏幕先问、动鼠标就停 | A | controlGate | — |
| 46 | 上传/写文件/点「发送」先问 | A | IDE approval 规则 | — |

### 3.4 搜索与读网页（6 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 47 | 默认免费服务（Exa / 直接抓取） | B | IDE 已有 `web__search` / `web__fetch`，走 webSearchService 多 provider 链 | 已核实：`WebSearchTool.ts` 有 failures 兜底语义 |
| 48 | 多家轮换 + 配方配置 + 设置页 | **C** | IDE 有 provider 链但无「配方」配置页 | 已核实：链存在，设置 UI 需新做 |
| 49 | 只搜最近几天 | **C** | **IDE search 入参只有 query，无时间过滤** | 已核实：`webSearchInputSchema` 仅 query |
| 50 | 不用的网站黑名单 | **C** | **IDE 无站点黑名单** | 已核实：无匹配实现 |
| 51 | 搜 X / Reddit / 小红书帖子 | D | — | 超纲 |
| 52 | `/近期动态` 技能 | D | — | 依赖 #51 |

### 3.5 应用、技能、模板（11 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 53 | 应用市场 40 个（登录/token 连接） | **C** | IDE MCP 生态（入口不同） | 清单格式不同 |
| 54 | 聊天里 `@应用名` 指定 | **C** | IDE MCP 工具调用方式不同 | — |
| 55 | 应用自带界面（MCP Apps） | **C** | IDE 有 `mcp://<resource-uri>` 资源读取（ideMcpUrlCore），但无「工具自带 UI 并在结果下渲染」 | 已核实：有资源无 app UI 宿主 |
| 56 | 技能 `/名字` 调用 | A | IDE skills | — |
| 57 | 让 Bot 把做法存成技能 | A | IDE 已有 `manage_skill` 工具（create/update/delete） | 已核实：manageSkillTool.ts |
| 58 | 演示一遍（录制操作生成技能） | D | — | 超纲 |
| 59 | 技能导出/分享/导入 `SKILL.md` | A | skillPackageImport | — |
| 60 | 技能自动取用（不用记名字） | A | IDE skills | — |
| 61 | 技能带脚本和参考资料 | A | skillPackage | — |
| 62 | 技能市场 | D | — | 超纲 |
| 63 | Bot 模板 | B | 专家即模板 | — |

### 3.6 资料库与多媒体（9 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 64 | 文档共同编写 + 评论 + 历史版本 + 分享 | D | IDE docs 存在但不移植 | 面板裁剪 |
| 65 | 每 Bot 资料库（页面/文件/图/链接） | D | — | 随 #64 裁剪 |
| 66 | 小应用（applet） | D | — | 超纲 |
| 67 | 附件（图片缩略图 / 文件卡） | A | IDE 附件 | — |
| 68 | 模型能看图 | A | IDE 多模态 | — |
| 69 | Bot 把截图/表格发进对话 | A | IDE 工具产物 | — |
| 70 | 画图 | D | — | 无画图后端 |
| 71 | 生成视频 | D | — | 无视频后端 |
| 72 | 链接卡片自动展开 | D | — | 超纲 |

### 3.7 定时任务与事件（8 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 73 | 每 Bot 定时任务（一次/每天/每周/每月/间隔） | **C** | 映射 superagent source 轮询 + IDE goals | 调度器需适配 |
| 74 | 事件来源 20+ 种（GitHub/订阅源/网页变化/邮件…） | **C** | superagent Source 现有 GitHub/Feishu | 来源数量大幅减少 |
| 75 | 每个事件独立 webhook 地址 | **C** | 需新增 | superagent 无 webhook |
| 76 | 关键词过滤 + 便宜模型判断 | A | gate + assessment | — |
| 77 | 多条合成一次处理 | A | 批处理 | — |
| 78 | 暂停/恢复/测试/最近 20 次记录 | B | 需映射运行记录 | — |
| 79 | 对话里建定时任务（「每天 9 点……」） | B | orchestrator 工具 | 需新增工具 |
| 80 | 主 Bot 管所有 Bot 的定时任务 | D | — | 无多 Bot |

### 3.8 安全、费用、部署（11 项）

| # | OSA 功能 | 级别 | 移植后操作 | 说明 |
|---|---|---|---|---|
| 81 | 先问再做（允许一次/拒绝/总是允许） | A | IDE approval | — |
| 82 | 保险库（密钥加密不入聊天） | A | IDE credentials | — |
| 83 | 费用按角色/任务/天统计 | A | IDE stats | — |
| 84 | 每日预算 | A | IDE cost gate | — |
| 85 | 观测页全量指标 + CSV 导出 | B | IDE stats 有 token/缓存读写/费用/按模型按 provider 按用途 | 已核实：`CostDashboardRow` 含 cacheRead/cacheWrite；TTFB 与按工具统计需确认补充 |
| 86 | Watchdog（取消卡住/死循环/超预算） | A | superagent watchdog | — |
| 87 | 登录密码（`OSA_PASSWORD`） | D | — | Electron 窗口自身隔离 |
| 88 | 网页端（电脑 + 手机浏览器） | D | — | 只做桌面窗口 |
| 89 | macOS 桌面 App | D | — | 宿主即 IDE |
| 90 | iPhone App | D | — | 超纲 |
| 91 | 聊天软件 5 个（Telegram/飞书/钉钉/企微/Discord） | B | superagent Source：飞书 + GitHub | 渠道减少 |
| 92 | 推送通知 | D | — | 超纲 |
| 93 | 模型自选（多家/测试/单价自动获取） | A | IDE 模型目录 | — |
| 94 | 中英双语 | A | IDE i18n | — |
| 95 | 明暗主题 | A | `--void-*` | — |
| 96 | 备份与迁移（加密导出） | D | — | 超纲 |

---

## 四、21 项「操作不一致」的差距清单

这 21 项是「搬过来后用户会发现不一样」的地方，按实现难度排序。

### 4.1 必须新增后端能力（8 项，约 12–14 人日）

| # | 差距 | 影响 | 实现方案 | 人日 |
|---|---|---|---|---|
| 28 | 无项目概念、无编号 | 看板无法按项目分组，不能 `OPC-12` 引用 | ticket 新增 `projectId` + 项目表（名称/前缀/序号/简介/目录）；编号 = 前缀-N | 3 |
| 29 | 只能 Eval 建单 | 用户无法手动建卡 | 新增 `manualAccept`：人不经 Eval 直接建 ticket，Mandate 记 `basis: 'manual'`（需在 002 授权文档登记例外） | 2.5 |
| 30 | 无卡间依赖 | 「在这之后开始」不可用 | ticket 新增 `dependsOn: string[]`；调度器在所有依赖 ended 后才 launch | 2.5 |
| 34 | 无归档 | 做完的卡不能收起 | ticket 新增 `archivedAt`；看板默认过滤 | 1 |
| 5 | 无未读追踪 | 讨论串新回复不提醒 | 新增 `threadSeenAt`（按工单+消息）；或前端本地 lastReadAt | 1.5 |
| 33 | 看板无搜索 | 找不到卡 | 扩展现有 `read.search` 覆盖 ticket 标题/描述/编号 | 1 |
| 37 | 无编号解析 | 消息里写编号不生效 | `POST triggers/human` 前置解析 `PREFIX-\d+`，命中则走 attach 而非新建 | 1 |
| 75 | 无 webhook 地址 | 外部系统无法推送事件 | 新增 `POST /webhook/:sourceId/:token`，转成 Trigger | 1.5 |

### 4.2 语义映射（7 项，约 7–9 人日）

| # | 差距 | 说明 | 方案 | 人日 |
|---|---|---|---|---|
| 6 | 群聊 `@Bot` | 无「多 Bot 同处一对话」 | 群聊 = 同一需求派生的 ticket 组；`@专家` = 指定该工单的 team lead 角色 | 2 |
| 31 | 拖拽列 | stage 派生不可自由拖 | 只保留三种手动动作（开始/标记完成/取消），按钮形态替代拖拽并给出文案说明 | 1.5 |
| 42 | 实时画面 | VNC → desktopCapturer | 视觉保留，底层换流；失败降级截图并明确提示 | 2 |
| 43 | 电脑种类 | 3 种 → 1 种 | 设置页只显示「本机」，Docker/云选项隐藏 | 0.5 |
| 53/54/55 | 应用市场 | 40 个清单 → MCP | 应用页改为「MCP 服务器」列表；`@` 补全覆盖 MCP 工具 | 1.5 |
| 73/74/78 | 定时任务与事件 | OSA 调度器 vs superagent source | Routines 面板接 source 轮询；Events 面板接 source 实例；来源种类如实展示现有（GitHub/飞书/网页） | 2 |
| 3/22 | 头像生成 / 新话题 | 无画图；上下文压缩形态不同 | 头像只保留上传；「新话题」按钮改为触发 IDE 压缩 | 0.5 |

### 4.3 已核实结论（原 7 项待定，已全部定论）

| # | 项 | 核实结果 | 归属 | 追加人日 |
|---|---|---|---|---|
| 19 | 记忆分层 | IDE 有 global/project 两级 + user/feedback/project/reference/session 五类语义 | **B 等价** | 0 |
| 20 | 记忆 until / pinned | **无该两字段** | **C 需新增** | 1.5 |
| 47 | 网页搜索/读页 | 有 `web__search` / `web__fetch`，走 webSearchService 多 provider 链并带 failures 兜底 | **B 等价** | 0 |
| 48 | 多 provider 配方设置页 | provider 链已有，配置 UI 无 | **C 需新增** | 1.5 |
| 49 | 时间范围过滤 | `webSearchInputSchema` 仅 query | **C 需新增** | 1 |
| 50 | 站点黑名单 | 无实现 | **C 需新增** | 1 |
| 55 | MCP Apps 界面 | 有 `mcp://` 资源读取，无「工具自带 UI 渲染在结果下」 | **C 需新增** | 2.5 |
| 57 | Bot 存技能 | 有 `manage_skill`（create/update/delete） | **A 一致** | 0 |
| 85 | 观测指标 | `CostDashboardRow` 含 cacheRead/cacheWrite/按模型/provider/用途；TTFB 与按工具维度需补 | **B 等价** | 1 |

**核实后修订统计**：A 36 项 / B 21 项 / C 21 项 / D 18 项（原 34/20/22/20）。
其中原 7 项待定拆为：4 项升 A/B（零成本）、5 项落 C（合计追加 8.5 人日）。

---

## 五、不移植清单（18 项，用户需知悉）

以下功能在移植后**不存在**，需在交付说明与设置页「关于」中列明，避免用户以为坏了：

| 类别 | 缺失项 |
|---|---|
| 多端 | 网页端、iPhone App、推送通知、登录密码 |
| 多媒体 | 画图、生成视频、链接卡片展开、小应用 |
| 文档 | 共同编写文档、每 Bot 资料库、分享链接 |
| 多机 | 派任务到你的 Mac |
| 市场 | 应用市场 40 个清单、技能市场、演示录技能、Bot 模板分享 |
| 社交搜索 | X / Reddit / 小红书帖子搜索、`/近期动态` |
| 多 Bot 治理 | Bot 间私信、主 Bot 管理 Bot、多 Bot 定时任务统管、卡合并 |
| 运维 | 备份与迁移加密导出 |

> 共 18 项（上表逐项编号见 §三 标 D 的条目）。全部在设置页「关于 → 未移植功能」中列明。

---

## 六、总体架构

```
┌───────────────────────────────────────────────────────────────┐
│ harness 窗口（渲染层）                                          │
│  OSA-Ui 外壳：Sidebar / Chat / Composer / Thread / 右栏 / Board │
│  主题层：OSA 语义变量 → IDE --void-* 令牌                        │
└───────────────────────────┬───────────────────────────────────┘
                            │ superagentChannel（新，统一适配层）
        ┌───────────────────┴────────────────────┐
        │                                        │
┌───────▼─────────────────┐            ┌─────────▼──────────────┐
│ nodeServer /api/ai/     │            │ IDE chat IPC           │
│   superagent/*（既有27  │            │  会话消息 / 流式订阅     │
│  + 新增 18 路由）        │            │  （对话渲染复用）        │
└───────┬─────────────────┘            └─────────┬──────────────┘
        │                                        │
┌───────▼────────────────────────────────────────▼──────────────┐
│ 分层编排                                                        │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ 工单层：superagent engine（17,412 行，小改）               │  │
│  │ Trigger → Eval → Ticket(Mandate) → Assignment            │  │
│  │ 一工单 = 一 worker 线程 = 一 worktree                      │  │
│  │ 新增：project / dependsOn / archivedAt / manual basis      │  │
│  └──────────────────────────┬───────────────────────────────┘  │
│  ┌──────────────────────────▼───────────────────────────────┐  │
│  │ 协作层：IDE team（5,732 行，复用）                         │  │
│  │ startTeamTurn({ threadId, yunaWinId, workspaceRoot })     │  │
│  │ DAG / 阶段机 / discuss(只读讨论) / deliver(交付)            │  │
│  └──────────────────────────┬───────────────────────────────┘  │
└─────────────────────────────┼──────────────────────────────────┘
        ┌─────────────────────┼─────────────────────┐
┌───────▼────────┐  ┌─────────▼────────┐  ┌────────▼─────────┐
│worktree 每工单  │  │ computer/browser │  │ memory/skills    │
│3,815 行（复用） │  │47,476 行（复用）  │  │9,403 行（复用）   │
└────────────────┘  └──────────────────┘  └──────────────────┘
```

**分层语义**

- 用户提一个大需求 → orchestrator 判定 → 生成 N 个工单（各自 worktree）
- 每个工单的 worker 轮次由 **IDE team** 承担：team lead 拆成多专家任务（DAG）并行，汇总后 `orchestrator_report ready`
- superagent 的 Assignment/Report/Subscription 语义不变；team 只是 worker 的**内部实现方式**

---

## 七、UI 移植清单

### 7.1 保留（移植）

| OSA 模块 | 行数 | 落地方式 |
|---|---|---|
| Chat.tsx | 1,031 | 消息流/讨论串/任务卡/结果卡；裁 image/video/applet |
| Composer.tsx | 221 | 接 HarnessComposer 的 @ 上下文与技能 chip |
| Sidebar.tsx | 149 | 工单列表（状态点 + 未读） |
| Thread.tsx | ~250 | 讨论串 → 工单内消息注入 |
| Tasks.tsx | 322 | 任务过程右栏 |
| Board 三件套 + board.ts | 932 | Need ↔ Ticket |
| Memories.tsx | 251 | 接 IDE memory |
| Routines.tsx | 453 | 接 source 轮询 / goals |
| Events.tsx | 269 | 接 source 实例 |
| Observe.tsx | 531 | 接 IDE stats |
| Settings + ModelSettings + settingsKit | 1,076 | 接 IDE 设置域 |
| BotEditor / BotLibrary | 304 | Bot = 专家 |
| Groups.tsx | 149 | 群聊 = 多工单协作视图 |
| Computer.tsx | 531 | 视觉保留，底层 desktopCapturer |
| BotStatus / PanelTabs / Dialog / cards / icons / Markdown / i18n | ~700 | 通用件 |

### 7.2 裁剪（不移植，约 2,962 行）

Market 416 / Channels 242 / Docs + DocHistory 465 / Library 267 / Media 202 / Onboarding 300 / Embeds·Applet·Templates·UpdateBar·AvatarTools 570 / Backup·swipe·desktop·mcpapp·novnc·keys 500

### 7.3 重写

| 文件 | 原行数 | 原因 |
|---|---|---|
| store.ts | 606 | REST + WS → superagentChannel + 轮询（保留 state 字段名） |
| types.ts | 241 | OSA 类型 → superagent DTO |
| styles.css | 1,467 | 令牌换 `--void-*`；类名加 `sa-` 前缀 |
| board.css / page.css / memories.css / icons.css | ~280 | 同上 |

### 7.4 主题令牌映射

| OSA | IDE | 说明 |
|---|---|---|
| `--bg` | `--void-bg-0` | 页面底 |
| `--bg2` / `--card` | `--void-bg-1` | 卡片底 |
| `--bg3` | `--void-bg-2` | 浮层底 |
| `--line` / `--line2` | `--void-border-soft` / `--void-border` | 边线 |
| `--fg` / `--fg2` / `--fg3` | `--void-fg-0` / `--void-fg-1` / `--void-fg-3` | 三级文字 |
| `--acc` / `--acc-fg` | `--void-accent` / `--void-accent-fg` | 主色 |
| `--warn` / `--bad` / `--good` | `--void-status-warning` / `-danger` / `-success` | 状态 |
| `--link` | `--void-accent` | 链接 |
| `--fs-1..8` | `--void-font-size-xs/sm/md/lg` | 八档收敛四档 |
| `--r-xs..xl` | `--void-radius-xs/sm/md/lg` | 圆角 |
| `--hover` / `--ring` | `--void-hover` / `--void-focus-ring` | 交互态 |

明暗由 IDE `data-color-scheme` 驱动，OSA 的 `data-theme` 移除。

---

## 八、专属调用渠道

### 8.1 分层

```
UI 组件（OSA 移植）
    ↓ 只调 useSaQuery / useSaAction（形态同 useSuperAgentPoll）
superagentChannel（新增，渲染层）
    ├─ 路由调用 → superAgentClient（既有 27）+ 新增 18
    ├─ 会话流订阅 → shell.subscribeChat（threadId 过滤）
    └─ 轮询调度 → 1s（对话）/ 5s（看板）/ 隐藏 6s 退避
```

**约束**：组件内不直接发请求，全部经 channel 保证可替换与可测。

### 8.2 新增路由（18 个）

| 路由 | 用途 |
|---|---|
| `GET chats` | 侧栏工单列表（状态 + 未读） |
| `GET chats/:ticketId/messages` | 单工单对话消息 |
| `POST chats/:ticketId/send` | 向工单注入用户消息 |
| `POST chats/:ticketId/seen` | 标记已读（#5） |
| `GET board/projects` / `POST board/projects` | 项目列表与创建（#28） |
| `GET board/needs` | 卡片列表（stage → 列） |
| `GET board/needs/:id` | 卡片详情 |
| `POST board/needs` | 手动建卡（#29） |
| `POST board/needs/:id` | 改标题/描述/项目/依赖/归档（#30 #34） |
| `GET tasks/:ticketId/steps` | 任务过程 |
| `GET approvals` / `POST approvals/:id` | 待确认列表与响应 |
| `GET observe/summary` | 观测汇总 |
| `GET routines` / `POST routines` | 定时任务 |
| `GET events` / `POST events` | 事件订阅 |
| `POST webhook/:sourceId/:token` | 外部事件入口（#75） |

### 8.3 一工单=一对话的映射

| OSA | superagent |
|---|---|
| Chat（私聊） | Ticket |
| Chat（群聊） | 同一需求派生的一组 Ticket |
| Message（user/assistant/task） | 工单会话消息 |
| Task | 该工单的一次 team 轮次 |
| TaskStep | 会话 live blocks 展开项 |
| Approval | gate 卡 |
| Need | Ticket 本身 |
| Project | ticket `projectId` |
| Bot | 专家（team 内置目录） |
| Routine | source 轮询 |
| Event | source 实例 |

---

## 九、复用 IDE 能力的接线点

### 9.1 工单内协作：team 接管 worker 轮次

```ts
startTeamTurn({
  yunaWinId: 'superagent-worker',
  threadId: sendThreadId,
  text,
  settings: teamSettingsOf(ticket),
  workspaceRoot: directory,     // 工单 worktree
  onFinish: (finalText) => { /* orchestrator_report ready */ },
});
```

- 未启用专家团的工单继续走原单轮路径（向后兼容）
- team `discuss` 覆盖需求讨论，`deliver` 覆盖实现
- 跨工作区仍由 superagent 多工单承担

### 9.2 电脑面板：desktopCapturer 实时流

```
Computer.tsx（保留视觉）
  → nodeServer recorderFull/getDesktopCapturerSource（既有）
  → getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId } } })
  → <video> 实时渲染
操作注入：IDE computer/input*（含 controlGate 安全门）
```

- 复用先例：`renderer/src/features/recorderFull/index.tsx` 已验证
- 「接手」= 切人工输入，走 `controlGate` 既有逻辑
- 每工单独立窗口 = Electron BrowserWindow

### 9.3 工作区隔离

- 每工单 worktree：`worktree/taskWorktreeLifecycle.ts`（3,815 行）的 `prepare({ taskId, mainRoot })`
- 项目 = worktree 命名空间

---

## 十、实施阶段

| 阶段 | 内容 | 人日 | 验收标准 |
|---|---|---|---|
| **P0 契约与骨架** | 18 路由契约 + 类型映射 + 空壳外壳（能力核实已完成，见 §4.3） | 4–5 | 路由可调通；typecheck 通过；空壳可渲染 |
| **P1 主题与通用件** | 令牌映射 + 4 个 css 重写 + Markdown/Dialog/cards/icons | 5–6 | 明暗双主题截图核对通过 |
| **P2 核心对话** | Sidebar + Chat + Composer + Thread + 未读 | 8–9 | 发消息/流式/历史/未读全通；一工单=一对话成立 |
| **P3 看板与后端补齐** | Board + project/编号/dependsOn/archive/manual + 搜索 + 编号解析 | 10–12 | 手动建卡、依赖启动、归档、编号引用全部可用 |
| **P4 面板群** | Tasks + Memories（含 until/pinned）+ Routines + Events + Observe（含 TTFB）+ Settings + webhook + 搜索配置/时间过滤/黑名单 | 12–14 | 七块面板数据真实、无假进度 |
| **P5 电脑与专家团** | Computer 实时流 + MCP Apps 宿主 + team 接管 worker | 9–10 | 实时画面可用；工具自带 UI 可渲染；工单可由多专家协作完成 |
| **P6 验证收口** | 单测 + typecheck/eslint/rules:check + 双主题实机 + IDE 回归 | 6–8 | 全绿；IDE 主面板零回归 |

**合计 54–64 人日**（单人约 11–13 周；3 人并行约 6–7 周）
关键路径：P0 → P2 → P3 → P5；P1 必须与 P2 并行。
增量来源：21 项 C 级差距的实际开发（§4.1 八项后端 + §4.2 七项映射 + §4.3 五项新核实）。

---

## 十一、风险与边界

| 风险 | 影响 | 应对 |
|---|---|---|
| #29 手动建单违反原型「只有 Eval 建单」 | 破坏授权模型 | 作为显式例外登记：`basis: 'manual'`，Mandate 记录操作人，不进 Eval 统计 |
| #31 拖拽列不可用 | 用户习惯差异 | 按钮替代 + 首次使用时文案说明；不做假拖拽 |
| store.ts 重写偏离 | 行为与 OSA 不一致 | 保留 state 字段名，只换数据源；逐面板比对 |
| Chat.tsx 裁剪回归 | 消息渲染异常 | 裁剪后为每种保留类型补渲染用例 |
| 双引擎状态不一致 | 工单状态与 team 阶段矛盾 | 单向：team 阶段只作工单内部明细，stage 只由 superagent 派生 |
| desktopCapturer 平台差异 | Linux/Wayland 取源失败 | 降级截图轮询并明确提示，不伪造 |
| 27 路由契约冻结 | 新增需走契约流程 | 新增路由单独分组，不改既有 |
| 移植代码版权 | OSA 为 MIT | 文件头保留 MIT 声明；注释按本仓规范重写 |
| IDE 回归 | 共享组件改动影响主面板 | 只增不改；改动前确认影响范围 |
| 18 项功能缺失 | 用户误以为故障 | 设置页「关于」列出未移植项 |
---

## 十二、与既有设计文档的关系

- **50 号**（harness 对话视图）：UI 形态被本文替换，数据通道思路保留
- **51 号**（门卡复用）：gate 卡随 OSA 视觉重画，语义不变
- **52 号**（对话对齐主会话）：流式/操作栏能力保留，渲染层换 OSA Chat
- **17/18 号**（面板架构/视觉）：改为引用 OSA 形态 + IDE 令牌，控制台六页保留在「诊断」入口
- **002 授权文档**：新增 `basis: 'manual'` 例外（#29），需在 002 登记
- **原型（dsh）**：领域概念不变，仅在 worker 内部引入 team
