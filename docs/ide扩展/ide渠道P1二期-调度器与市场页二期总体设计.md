# ide 渠道 P1 二期 + 调度器一期 + 市场页二期 总体设计

> 状态：设计定稿（2026-11-03 用户逐节确认），待 C1 开工（进 Idea 工作流，OneBotAdapter 批次 1 单独开 change）
> 上游文档：
> - `docs/ide扩展/ide机器人渠道统一-旧Channels页面迁移与QQ渠道dsh继承规划.md`（渠道 P0/P1 权威规划，本文档承接其 P1 部分）
> - `docs/ide扩展/ide自主任务调度器-刷站日报落地设计.md`（调度器设计定稿，本文档承接其一期全量）
> - `docs/ide扩展/ide生态市场-设置市场页统一安装与CDP验收设计.md`（市场页一期已落地，本文档承接其二期三候选）

## 一、二期范围（2026-11-03 用户拍板）

| 板块 | 范围 | 说明 |
|---|---|---|
| 渠道 P1 全量 | OneBotAdapter 批次 1/2/3 + 模式 A 增强 + 风险门槛 + 本地 STT/TTS + 平台裁剪 + 测试准备 | 决策 #6 的 P1 全部内容，批次 2/3 不再「按需」而是一次做完 |
| 调度器一期全量 | 知乎+B站热榜日报 + 设置页「自主任务」UI 区块 + 渠道主动推送集成 | 含原列二期的 UI 区块，汇报走「线程+渠道推送」完整形态 |
| 市场页二期 | 精选分类大卡区 + 规则/命令本地类型 + 源图标 URL | 三候选全纳入 |
| 渠道测试准备 | 文档指引 + 面板配置向导 | 真实凭据仍需用户提供（QQ 小号 / Telegram token） |

明确不做（YAGNI）：
- 调度器正文级阅读/登录态/cookie 注入（原二期范围）
- 市场页远程运营索引源（用内置静态索引替代）
- 语音 TTS/生图外联云服务（本地引擎优先，见 C2 回退方案）
- 跨工作区调度（等真实需求出现后立项）

## 二、交付组织（方案 A，用户拍板）

```
C1 渠道P1-1：OneBot批次1 + 风险门槛 + 测试准备（NapCat闭环基线）
C2 渠道P1-2：模式A增强 + 批次2（语音/只读/防撤回，本地STT/TTS）
C3 调度器一期：知乎+B站+UI + 渠道主动推送（依赖C1主动发送）
C4 渠道P1-3：批次3（群管/玩法/省token）+ Slack/Discord裁剪收尾
C5 市场页二期（独立线，可与C2-C4并行）
```

- 串行主线 C1→C2→C3→C4，市场页 C5 并行
- 每个 change 独立验收提交（决策 #6：OneBotAdapter 批次 1 单独开 change）
- 渠道推送集成点在 C3 一次成型；平台裁剪统一在 C4 收尾（用户拍板，不等批次 1 验证）

## 三、C1：渠道P1-1（OneBot 批次1 + 风险门槛 + 测试准备）

### 3.1 架构落点

```
src/main/utils/nodeServer/server/channels/
├── qq/
│   ├── QqAdapter.ts          （现有：模式A，C1 不动）
│   ├── OneBotAdapter.ts      （新增：模式B，实现 ChannelAdapter 抽象）
│   ├── onebot/
│   │   ├── onebotProtocol.ts     （v11 协议编解码：action 调用/事件/回包）
│   │   ├── OneBotWsServer.ts     （反向 WS 服务端，127.0.0.1:6700 可配端口）
│   │   ├── onebotMessageSplit.ts （超长分段：1700字默认，代码块/表格感知切分）
│   │   ├── onebotForwardParser.ts（合并转发展开纯核心：兼容 content/message 段数组 + sender 字符串/对象；50 条/4000 字）
│   │   ├── onebotForwardFetch.ts （按 forward 段 id 调 get_forward_msg 拉取；失败降级提示，不静默丢）
│   │   └── onebotRiskGate.ts     （riskAcknowledged 标记持久化）
│   └── onebot.types.ts
```

### 3.2 批次 1 能力清单

| 能力 | 设计要点 |
|---|---|
| 反向 WS 服务端 | 监听 `127.0.0.1:6700`（面板端口限制 1024-65535 + accessToken Bearer 校验）；同机单实例托管，仅 `EADDRINUSE` 走指数退避重试，非法端口等错误立即失败 |
| 白名单两道门 | `allowUsers` / `allowGroups` 空即全拒（fail-closed）；群聊默认仅 @ 触发（`replyOnlyWhenMentioned`，含纯文本 @ 别名 `mentionAliases`），私聊直答 |
| 会话映射 | 每群/每私聊一条常驻线程（复用 `ChannelThreadService`），宿主重启续接同会话 |
| 文本收发 | 出站由 `ChannelAdapter.splitOutboundMessage` 委托 OneBot 结构感知切分（1700 字上限，代码块/表格不切断）；合并转发先调 `get_forward_msg` 拉取并展开（兼容 `messages[].message` 段数组 + `sender` 对象，50 条/4000 字上限），失败降级为「[合并转发消息读取失败]」提示并记 warn；纯转发消息不再丢弃 |
| 媒体收发 | 收：仅 image 段 URL 透传为 image part（不落盘）；file 段当前不解析。发：仅文本，不支持 `qq_send_image` / `qq_send_file` |
| 命令集 | 当前真实命令仅 `/help /new /compact /whoami`（`ChannelCommandCore`）；群聊 @ 机器人或 `mentionAliases` 前缀后的斜杠命令会先剥离前导 mention/别名再识别 |
| 去重与限流 | message_id 去重（对齐 Deduplicator）；`message_id` 缺失的消息丢弃并记 warn；出站限流 + 写动作全局闸门（20/分、500/天）+ 审计日志 |

### 3.3 安全与运维语义（贯穿三批，C1 先落基座）

- 角色 fail-closed：`owner`/`admin`/`guest`，认不出一律按 guest，不静默提权；写文件与 shell 仅超管
- 当前批次 `resolveRoles` 已实现但未接线，面板不展示 `ownerIds`/`adminIds`（旧配置解析保留），角色权限在 C2 接入
- 全链路 trace（`qq-trace.jsonl` + 渠道日志面板可见）
- 凭据/密钥只写本地配置，日志与诊断包脱敏（QQ 号掩码、正文脱敏）

### 3.4 风险确认门槛（全局一次确认，2026-11-03 拍板）

- QQ 配置卡默认呈现模式 A（官方平台）；「进阶功能（OneBot 桥接）」默认收起
- 点击启用 → 风险确认弹框（Modal 挂当前窗口容器 `getYunaRootPopupContainer()`）：明示第三方协议与封号风险 +「我已知晓并接受」
- 确认后主进程侧持久化 `riskAcknowledged: true`；二次进入不再弹框；设置内提供重置入口
- **全局标记**：一次确认开放全部进阶功能域（桥接/群管/玩法/省 token），C4 批次 3 复用同一标记

### 3.5 测试准备交付物

| 交付物 | 形态 |
|---|---|
| NapCat 环境指引 | `docs/渠道测试/NapCat环境搭建指引.md`（下载/扫码/反向 WS 指向 127.0.0.1:6700） |
| Telegram token 指引 | `docs/渠道测试/TelegramBotToken获取指引.md` |
| 测试步骤清单 | `docs/渠道测试/渠道真实闭环测试清单.md`（对齐渠道文档 8.3 七步断言表） |
| 面板配置向导 | OneBot 桥接卡内嵌步骤指引（下载 NapCat→扫码→配置反向 WS→校验 token）+ 测试清单链接；Telegram bot 卡内嵌 token 获取步骤 |
| 协议冒烟脚本 | `tools/onebot-mock/`（OneBot v11 mock 客户端，验收/压测用，不入 src/） |

### 3.6 前置验证与测试策略

- 动手前：本地起最小 OneBot v11 mock WS 客户端做协议冒烟（文档 4.3 要求）
- TDD：`onebotProtocol` / `onebotMessageSplit` / `onebotForwardParser` 纯函数；`OneBotWsServer` mock WS 集成测试（接入/重连/token 失败/端口占用接管）
- CDP 实机（渠道文档 8.1 P1 追加路径）：进阶门槛弹框流 + 桥接卡在线/离线状态 + 白名单编辑

## 四、C2：渠道P1-2（模式A增强 + 批次2）

### 4.1 模式 A 增强（QqAdapter）

| 能力 | 设计要点 |
|---|---|
| QQ 扫码绑定 | 面板「扫码接入」→ QQBot v2 官方扫码流程（二维码渲染/状态机/凭据写 bot_meta），复用 `wechatBotRpc` 范式 |
| access 白名单三档 | c2c / group（open / allowlist / disabled）映射 `allowedReplyChatIds/UserIds` |
| 斜杠命令 | `/new /compact /model /stop /bot-status /bot-ping /bot-help` |
| 被动回复增强 | msgid 缓存 + 限流 + 回复窗口管理、markdown 感知切分 |
| 审批/提问卡片 | approval / ask_user_question 转发 QQ，复用渠道审批门语义 |

（省 token 唤醒在官方平台仅 guild 场景成立，群/C2C 等价能力归批次 3，C2 不实现）

### 4.2 批次 2 能力域（全部成组开关，默认关）

| 能力域 | 设计要点 | 默认态 |
|---|---|---|
| 语音收 | 引用语音/私聊语音 → 本地 STT → 文字进轮次，音频不出本机 | 关 |
| 语音回 | TTS 本地引擎，评测后定选型 | 关 |
| 只读查询 | 成员名单/群资料/荣誉/公告/精华/群文件列表与下载（只发私聊）/图片 OCR | 关 |
| 历史归档 | 按天归档 `qq-history/`，过期入回收站 + 关键词检索（激活 C1 `/找` 命令真实能力） | 归档开/检索命令关 |
| 治理 | 消息防撤回、刷屏治理、敏感词过滤、工作日安静时段 | 成组开关，默认关 |

### 4.3 本地 STT/TTS 集成

```
channels/qq/onebot/
├── onebotStt.ts   （STT 抽象 + 引擎适配）
└── onebotTts.ts   （TTS 抽象 + 引擎适配）
```

- C2 开工时先做本地方案评测（whisper.cpp 类：Windows 构建/模型体积/内存占用），结论写入 C2 Design Doc
- 回退方案（需回本设计确认）：STT 用 whisper.cpp；TTS 缓做
- 引擎二进制与模型**不入仓不入包**，指引文档给下载路径，运行时检测缺失即提示
- 语音功能面板独立开关，与桥接卡集成

### 4.4 前置验证与测试策略

- QQ 扫码端点可用性最小脚本验证（渠道文档风险表要求）；失败则扫码绑定降级为手动填 appid/secret
- TDD：白名单三档映射/斜杠命令/被动回复窗口管理/归档检索；站点适配器容错
- CDP 实机：扫码状态机、白名单三档、语音开关、归档检索

## 五、C3：调度器一期（知乎+B站+UI+渠道推送）

### 5.1 架构总览

```
主进程 nodeServer server/scheduler/
├── schedulerCore.ts        （调度核心：任务注册/触发计算/轮次编排）
├── schedulerStore.ts       （SQLite：任务定义/运行历史/最近结果）
├── siteHandlers/
│   ├── zhihuHot.ts         （知乎热榜速览：标题+摘要+热度+模型点评）
│   └── bilibiliHot.ts      （B站热榜速览）
└── reportComposer.ts       （日报组装：站点数据→模型点评→线程汇报+渠道推送）

渲染侧 yuna 设置页：
└── features/yuna/components/settings/scheduler/  （自主任务 UI 区块）
```

### 5.2 核心设计点

| 决策点 | 定案 |
|---|---|
| 触发方式 | cron 式定时（每日固定时刻）+ 手动立即执行 |
| 执行环境 | 复用渠道四件套无头执行底座（无头轮 `chat:send`、独立沙箱工作区、无头工具门），一期纯只读，`preauthorizedTools` 恒空，`channelHeadlessGateCore` strict 档 |
| 内容边界 | 热榜速览级（标题+摘要+热度数据+模型点评）；正文级/登录态/cookie 注入不做 |
| 线程汇报 | 日报写入指定 IDE 线程（默认新建「自主任务日报」线程） |
| 渠道推送 | 日报完成后经 `ChannelAdapter` 出站接口主动推送到已连接渠道的指定 peer；**群聊推送仅 OneBot 桥接可用**（官方平台 bot 无主动消息能力）；推送失败不影响日报落线程（结果单独记录） |
| UI 区块 | 设置页「自主任务」：任务列表/新建（站点多选+时刻+推送目标）/启停/最近结果/手动执行（loading 强制） |

### 5.3 推送目标约束

- 下拉仅列运行中渠道 bot 的 peer；目标 peer 失效时任务仍执行、仅线程汇报，UI 标注推送失败原因

### 5.4 测试策略

- TDD：`schedulerCore` 触发计算 / `reportComposer` 组装 / 站点适配器（HTTP mock：正常/超时/反爬 403 降级）
- E2E：CDP 驱动设置页手动执行 → 断言线程收到日报 + mock 渠道 peer 收到推送

### 5.5 实施记录（2026-11-03）

**已拍板细节**：

- 触发形态：每任务每日 1-3 个时刻（多时刻列表），每日上限即时刻数量。
- 日报线程：每任务首次执行时自动新建专用线程（标题「自主任务日报」），threadId 持久化复用。
- 桌面通知：纳入完成/失败通知，点击聚焦日报线程。

**落地文件**：

- 主进程：`src/main/utils/nodeServer/server/scheduler/`
  - `schedulerTypes.ts` / `schedulerCore.ts`（纯核）
  - `schedulerStore.ts`（SQLite 任务表，`StoreStorageKey.SchedulerTaskStore`）
  - `siteHandlers/{hotListFetch,zhihuHot,bilibiliHot,index}.ts`
  - `reportComposer.ts` / `schedulerTurnRunner.ts` / `schedulerChannelPush.ts`
  - `schedulerServiceCore.ts` / `schedulerServiceDeps.ts` / `schedulerTaskExecutor.ts` / `schedulerConstants.ts` / `IdeSchedulerService.ts`
  - `schedulerRpc.ts` + `router/ai/scheduler.ts`（6 个 POST 接口）
- 启动接线：`backgroundInit.initScheduler` 并入 `nodeServer/index.ts` 并行初始化。
- 渲染侧：`features/yuna/components/settings/scheduler/`（列表卡片/编辑弹窗/请求 Hook/展示派生）+ 导航 id `scheduler` + 中英 i18n + `index.css` 的 `ref-scheduler-*` 类。

**实现取舍**：

- 不新增 cron 依赖：30 秒心跳 + 每日时刻计算（`schedulerCore`），应用需保持运行。
- 站点数据由主进程直接拉取后注入提示词，无头轮不调用 feedScroll 工具；无头门拒绝全部工具调用（比 strict 更严格），交互门一律自动拒绝。
- 跨天补跑按触发点所属日期记账，不占用当日额度；超时先中止底层轮次再清理策略。
- 推送走运行中 `ChannelAdapter.send`，固定 `bypassQuietHours` + `suppressVoice`，推送失败独立记录。
- 新建任务以创建时间为 `lastRunAt`，避免创建当天立即补跑历史时刻；启动补跑每任务最多一次。

**遗留**：

- 站点接口为免登录公开端点，反爬策略变化时仅降级该源（已测 403/超时降级）。
- 调度器运行依赖应用在线；应用关闭期间的多次错过只补最近一次。
- 日报内容质量依赖默认模型与提示词，后续可增加任务级模型选择。

## 六、C4：渠道P1-3（批次3 + 平台裁剪收尾）

### 6.1 批次 3 能力域（全部默认关）

| 能力域 | 内容 |
|---|---|
| 群管命令 | `/mute /unmute /kick /clear /公告 /精华 /名片 /头衔 /设管理 /撤管理`（kick 二次确认；写操作要求机器人群管理员身份） |
| 运营玩法 | 签到/积分/运势抽签/骰子/成语接龙/投票/群待办/活跃榜/定时提醒/定时播报（RSS/天气）/入站 webhook/入群审批/日报 |
| 省 token 唤醒 | 全量群消息价值评分，低价值消息仅入上下文缓冲不触发轮次 |
| agent 工具集 | `qq_recall / qq_member_info / qq_recent_history / qq_search_history / qq_react / qq_face_list / qq_face_send`（按角色注册，guest 只读） |

### 6.2 统一门槛与开关矩阵

- 风险标记复用 C1 `riskAcknowledged`（全局一次确认）
- OneBot 桥接卡内开关矩阵：群管域/玩法域/省 token 域三个成组开关 + 域内子项开关，全部子项默认关
- 定时提醒/播报复用 C3 `schedulerCore`（注册渠道侧触发类型，不新建调度设施）

### 6.3 平台裁剪（收尾统一裁）

- 删 Slack / Discord 渠道前后端 + `discord.js` 等依赖统一清理 `package.json`（不做中间态半卸载）
- 删除前全仓 grep 证据 + typecheck 兜底；面板平台清单收敛为 QQ/微信/飞书/Telegram

### 6.4 测试策略

- TDD：群管命令权限/玩法状态机/省 token 评分纯函数/schedulerCore 触发复用
- CDP 实机：四平台面板、批次 3 开关矩阵交互、明暗主题
- 裁剪后全量校验（typecheck/lint/jest/rules:check）

### 6.5 实施记录（2026-11-04）

**落地范围**：

- 群管命令：`/mute /unmute /kick /clear /公告 /精华 /名片 /头衔 /设管理 /撤管理`，kick 60 秒二次确认，群管命令豁免 @ 门禁；默认全部关闭。
- 运营玩法：签到/积分/运势/骰子/接龙/投票/待办/活跃榜/提醒/广播/webhook/入群审批/日报；状态按账号写入 `userData/channels/onebot-operations/<account>.json`。
- 省 token：低价值群消息进入缓冲，命中 @、回复、私聊、命令、提问或价值阈值时才唤醒模型，并携带近期缓冲上下文。
- agent 工具集：`qq_recall / qq_member_info / qq_recent_history / qq_search_history / qq_react / qq_face_list / qq_face_send`，默认 guest 只读，member 及以上开放写工具。
- 平台裁剪：删除 Slack/Discord 适配器、能力、schema、工厂、面板与 webhook 路由；面板平台收敛为 QQ/微信/飞书/Telegram。

**关键文件**：

- 后端：`channels/qq/onebot/onebotGroupAdminCore.ts`、`onebotGroupAdminCommands.ts`、`onebotFeatureGateCore.ts`、`onebotAgentTools.ts`、`onebotWakeCore.ts`、`onebotOperationsCore.ts`、`onebotOperationsStore.ts`、`onebotOperationsCommands.ts`、`onebotReminderBridge.ts`、`onebotJoinApproval.ts`、`onebotWebhook.ts`
- 路由：`consts/router.ts` 新增 `OnebotWebhook`，`router/ai/channels.ts` 注册 `onebotWebhook`
- 面板：`bots/OneBotFeatureFields.tsx` 接入 `OneBotConfigFields.tsx`，中英 i18n 与 `botSettingsTypes.ts` 同步扩展

**实现取舍**：

- 功能门默认全关，面板逐项开启；`parseOneBotConfig` 负责缺省值与非法值归一。
- 广播仅超管/管理员可用，目标为 allowGroups 与 allowUsers；webhook 必须配置令牌且会话格式为 group:/private:。
- 提醒复用 `schedulerCore.nextOccurrence` 计算下一次触发时间，应用关闭期间不补发。

**验证**：

- 新增/更新单测覆盖群管、玩法、省 token、agent 工具、提醒、审批、webhook、面板映射；typecheck/lint/rules 通过。
- CDP 实机核对通过：模式 B 下渲染「群管命令 / 运营玩法 / 省 token 唤醒 / Agent 工具集」四组卡片，开关默认全关，勾选后状态即时更新，Agent 工具角色默认「访客」。

## 七、C5：市场页二期（并行线）

### 7.1 三候选落地

| 候选 | 设计要点 |
|---|---|
| 精选分类大卡区 | 数据源为内置静态索引（bundled JSON 随版本发布，无网络依赖）；UI 用一期预留的页头与 chips 之间插槽位；卡片沿用 `--void-*` 令牌与共享类，明暗双主题核对 |
| 规则/命令本地类型 | 先定义打包格式规范（见 7.2）；市场页新增「本地」类型筛选与远程四源并列；本地类型不参与远程源搜索 |
| 源图标 URL | 有 URL 渲染 `<img>`，无 URL 或加载失败回退类型首字符圆形徽章（现有兜底） |

### 7.2 打包格式规范（规则/命令统一）

```
my-rule/
├── manifest.json     （名称/描述/版本/类型: rule|command/入口文件名）
└── 入口文件
```

- manifest.json 必填字段校验失败则不纳入列表
- 本地目录沿用规则/命令现有存储目录（具体路径在 C5 Design Doc 确认）
- manifest 解析/校验纯函数 TDD（字段缺失/类型错误/入口文件不存在）

### 7.3 测试策略

- 精选索引渲染与图标回退组件测试
- CDP 实机：大卡区渲染、本地类型列表、图标显示与回退、明暗主题

### 7.4 实施记录（2026-11-03）

**已拍板细节**：

- 精选大卡：各 tab 内、chips 上方渲染；数据为渲染侧静态 JSON（`market/featuredIndex.json`）随包发布，点击「查看」经系统浏览器打开详情链接。
- 本地类型：市场页新增「本地」tab，与技能/MCP/插件并列；数据来自现有规则/命令存储（扁平 `.yuna/rules`、`.yuna/commands`），仅本地筛选，不参与远程源搜索。
- 源图标：市场卡片支持 `iconUrl`，加载失败回退名称首字符圆形徽章。

**落地文件**：

- `market/featuredIndex.json` + `marketFeaturedCore.ts` + `MarketFeaturedSection.tsx`
- `marketLocalCore.ts` + `MarketLocalTab.tsx`
- `MarketGridCard.tsx`（`iconUrl` + 失败回退）
- `MarketPanel.tsx`（第四 tab、本地数据入参、页头按钮在本地 tab 隐藏）
- `SettingsPage.tsx` 透传 `agentCustomization.rules/commands`

**实现取舍与遗留**：

- manifest.json 打包格式已在 7.2 定义；本期按用户决策优先兼容扁平文件，含 manifest 的子目录扫描列为后续增强（不引入孤儿解析器）。
- 精选索引为人工维护的静态内容，新增条目需发版；后续可改为远程索引 + 本地缓存。
- 插件市场当前无稳定图标字段，插件卡片继续使用首字符徽章兜底。

## 八、全量校验与验收基线（贯穿）

- 子代理只做增量检查（改动文件 eslint + 自有 jest）；统筹方最后统一执行全量 typecheck / lint / jest / rules:check
- 真实闭环测试（渠道文档 8.3）在 C1 交付后即可启动：NapCat + QQ 小号（首选基线）/ Telegram token
- 每个 change 独立验收：TDD + CDP 实机路径 + 明暗主题核对

## 九、决策记录（2026-11-03）

| # | 事项 | 决策 |
|---|---|---|
| 1 | 批次 2/3 范围 | 全量批次 1/2/3 一次做完，不再按需排期 |
| 2 | 市场页二期 | 三候选全纳入 |
| 3 | 调度器 | 一期全量纳入（知乎+B站+UI） |
| 4 | 渠道测试准备 | 文档+面板向导双形态 |
| 5 | 平台裁剪时机 | 二期收尾统一裁（C4），不等批次 1 验证 |
| 6 | 风险弹框粒度 | 全局一次确认（riskAcknowledged 全局标记） |
| 7 | STT/TTS | 接本地引擎；评测结论入 C2 Design Doc；TTS 回退方案需回本设计确认 |
| 8 | 精选数据源 | 内置静态索引（bundled JSON） |
| 9 | 调度器汇报 | 线程+渠道推送完整形态 |
| 10 | 交付组织 | 方案 A：C1→C2→C3→C4 串行主线 + C5 并行，多 change 独立验收提交 |
