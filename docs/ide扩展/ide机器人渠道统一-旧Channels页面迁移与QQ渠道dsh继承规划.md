# IDE 机器人渠道统一 — 旧 Channels 页面迁移与 QQ 渠道 dsh 继承规划

> 日期：2026-11-02
> 状态：调研与设计定稿；**全部关键决策已拍板（见第六节决策记录）**。P0（UI 统一 + 九页面删除 + 内置 MCP 无效项清理，其中媒体生成 / Prompts / 智能体三页面连同专属后端整体下线）已确认范围、待启动；P1（QQ 双模式继承）确认进 Idea 工作流、时间另定；平台裁剪（留 QQ/微信/飞书/Telegram）待 P1 批次 1 验证后执行
> 结论一句话：机器人后端（`nodeServer/server/channels`）是全链路活的真实底座，予以保留；前端收敛为 yuna 设置面板一套 UI；旧 AI 窗口「渠道」页功能迁移后整体删除；媒体生成 / Prompts / 智能体三页面已无实用价值，连同专属后端整体下线；QQ 渠道按「官方平台 + OneBot 桥接」双模式继承 dsh-qqbot 体系。

---

## 一、背景与问题定位

设置 → 执行与安全 → 机器人（`SettingsBotsPanel`）当前存在三个问题：

1. **平台过多**：telegram / slack / discord / feishu / qq / wechat 六平台并列，均无实战流量验证，「没有一个真正用起来」。
2. **前端两套 UI 并存**：旧 AI 窗口有一整套「渠道」页（`src/renderer/src/features/ai/pages/Channels/`），与 yuna 机器人面板读写**同一数据源**（`settings.bots.integrations` + `settings:syncBotChannels`），双 UI 是历史包袱。
3. **配置体验差**：手填凭据、无扫码引导、无自检命令，导致渠道从未被真实跑通。

### 现状链路验证（后端不是死代码）

| 链路 | 证据 |
|---|---|
| 启动即恢复 | `nodeServer/utils/backgroundInit.ts` → `channelAdapterRegistry.init()` |
| 面板同步 | `yuna/hooks/useSettingsPersistence.ts` → `settings:syncBotChannels` → `server/ideAsync/botChannelsBridgeRpc.ts` → `ChannelAdapterRegistry` 实时 connect/disconnect |
| 状态徽标 | `yuna/hooks/useBotChannelStatus.ts` → `settings:botChannelStatus`（读运行时心跳，非假数据） |
| 消息闭环 | adapter → ingress/去重/归一 → `ChannelTurnRunner`（白名单+附件）→ aiRuntime `chat:send` → 事件桥流式回发 |
| Agent 工具 | ~~`aiRuntime/mcp/builtins/agentTools`~~ **已证伪（2026-11-02 复核）**：该模块从未注册进 `BUILTIN_SERVER_DEFS`、无生产 import，渠道管理 action（add_channel 等）从未生效；挂载生效的是 `builtin.autonomy-tools`（autonomyTools，cron/notify/config）。死代码随 5.3 清理 |
| 公网 Webhook | `publicRouter/channels/basics.ts`（discord / telegram / feishu 回调入口） |
| 测试覆盖 | channels 目录 15+ 测试文件（TurnRunner / Ingress / 安全 / 微信 QR 等） |

### 与 openclaw 内核渠道的边界（本次不动）

项目存在两套**零耦合**渠道体系。openclaw 内核渠道走 gateway RPC（`ipcRenderer/openclaw/channels.ts` → `channels.status` / `config.patch`），载体是 `@openclaw/discord`、`@tencent-connect/openclaw-qqbot`、`@larksuite/openclaw-lark`、`@tencent-weixin/openclaw-weixin` 插件，前端是 `features/openclaw/pages/Channels`。openclaw 目录**零引用** `nodeServer/server/channels`。本次清理不触碰 B 体系，`@openclaw/*` 等依赖包一律不动。

### 旧页面功能盘点（迁移取舍依据）

| 旧页面能力 | 实现真实性 | yuna 面板现状 | 处置 |
|---|---|---|---|
| 平台分组 + 多账号列表 | 真实（数据源同 settings.bots.integrations） | 已有（integrations 数组支持同平台多实例） | 面板为准 |
| 平台编辑表单 | 真实但字段弱于面板（面板多权限档位 / Agent / 模型绑定 / 提示词 / skills） | 已有且更强 | 不迁移，废弃 |
| 连接 / 断开 / 删除 | 真实 | 已有（sync 生命周期） | 面板为准 |
| **渠道日志**（`ChannelLogModal` → `ChannelsLogs` RPC） | **真实可用**（后端 `ChannelLogBuffer`） | **缺失** | **迁移**：面板新增日志入口 |
| 微信扫码登录 | 后端真实（`wechatBotRpc`：二维码渲染 / 绑定状态 / 账号存储），但旧页弹窗接的是占位事件 | 缺失（手填 token） | 迁移真实链路：面板接 `wechatBotRpc` |
| 飞书「扫码」弹窗 | **占位假码**（`api.qrserver.com` 拼模拟 URL，监听无源 IPC 事件） | 缺失 | 废弃不迁移；飞书授权走已有 `feishuRpc` OAuth（真实） |

### DSH 生态渠道插件盘点（继承来源）

DSH（DeepSeek Harness，DeepSeek 开源 agent 框架，everything-is-a-plugin）插件生态 1700+，渠道方向经过大量用户验证的有：

- **@tencent-connect/dsh-qqbot**（腾讯官方维护，MIT）：QQ 私聊/群聊接入；端内 QQ 扫码绑定（二维码页 + 凭据自动写入 + 插件热重载）；access 白名单（c2c/group 三档 open / allowlist / disabled）；流式输出（私聊）；富媒体理解 + 视觉理解 + 附件发送（路径白名单）；内置斜杠命令（`/new` `/compact` `/model` `/preset` `/stop` `/bot-ping` `/bot-status` `/bot-help`）；被动回复 msgid 缓存 + 限流 + 回复窗口管理；会话路由（sessionKey 确定性派生、重启恢复、闲置回收）；`ask_user_question` 内联按钮、approval 审批按钮。
- **xmanrui/dsh-im**（约 2.9k stars）：单插件管 8 渠道（飞书/微信/钉钉/企业微信/QQ/TG/Discord/WhatsApp），扫码或凭据接入，凭据单向提交不回传，渠道间 RPC/凭据/连接监督/会话映射隔离。
- 社区 dsh-wechat（iLink bot 桥接）、dsh-plugin-im-bridge 等可作参考。

**关键约束**：DSH 插件跑在 cordis 宿主上（host/client 两半），无法直接安装进本项目。继承方式 = **移植设计与协议实现**（license 均为 MIT，无版权障碍）。此前 feedScroll / videoVision 已按「移植设计、不搬宿主」路线落成 builtin MCP（见 `docs/ide扩展/ide自主任务调度器-刷站日报落地设计.md`），路线已验证可行。

---

## 二、目标与非目标

### 目标（P0，本期）

1. 前端只维护一套 UI：**yuna 设置 → 执行与安全 → 机器人**。
2. 旧 AI 窗口「渠道」页独有且真实的能力（渠道日志、微信真实扫码链路）迁入面板。
3. 旧页面代码、路由注册、导航入口整体删除；仅旧页面使用的后端路由族随后清点删除。
4. 媒体生成 / Prompts / 智能体三页面连同专属后端整体下线（引用排查与清点见第五节）。

### 非目标

1. 不动 openclaw 内核渠道体系（B 体系）及其 npm 依赖。
2. 不动 `nodeServer/server/channels` 后端核心（registry / adapters / TurnRunner / 安全 / 线程 / 日志缓冲）。
3. 本期不裁剪平台、不改 QQ 协议实现（P1 单独立项）。

---

## 三、P0 实施方案：UI 统一与旧页面删除

### 3.1 功能迁移映射

| 迁移项 | 落点（yuna 面板） | 复用后端 |
|---|---|---|
| 渠道日志查看 | `SettingsBotsPanel` 每个机器人卡片增加「日志」入口 → 弹窗/抽屉展示 | `ChannelsLogs` 路由 + `ChannelLogBuffer`（原样复用） |
| 微信扫码登录 | 微信平台编辑卡增加「扫码登录」入口 → 二维码弹窗（轮询绑定状态，成功后回填 token/baseUrl/botId） | `wechatBotRpc`（`renderQrPngDataUrl` / `wechatBotStore`，原样复用） |

UI 约束（强制）：弹窗一律挂载当前窗口容器（`getContainer` 到 yuna 容器 id，禁挂 `document.body`）；样式遵循 yuna 主题共享类与 `--void-*` 令牌；请求期间按钮/触发元素加 loading。

### 3.2 删除清单（前端）

```
src/renderer/src/features/ai/pages/Channels/            ← 整目录（含 __tests__）
src/renderer/src/features/ai/apis/channel.ts            ← 仅旧页面引用，随删
src/renderer/src/features/ai/pages/index.tsx            ← 移除 AiKeys.Channels 注册
src/renderer/src/features/ai/consts/tabs.ts             ← 移除「渠道」tab 与导航项
src/renderer/src/features/ai/components/SidebarMenu.tsx ← 移除 Channels 图标映射
```

连带清理：`ChannelAttachmentFetcher` 等后端模块**不在删除范围**（channels 核心保留）。`features/ai/apis/channel.ts` 删除前需复核一次全仓引用（当前仅 `ai/pages/Channels/*` 引用）。

### 3.3 后端路由清点（迁移完成后）

`nodeServer/router/ai/channels.ts` 的路由族逐个核对引用：

- **保留**：`ChannelsLogs`（新日志入口复用）。
- **候选删除**（仅旧页面使用）：`ChannelsList / ChannelsAccounts / ChannelsConfig / ChannelsDelete / ChannelsForm / ChannelsBinding / ChannelsClearBinding / ChannelsTypes / ChannelsConnect / ChannelsDisconnect`。删除前 grep 全仓确认无 agentTools / 面板 / mock 引用；有引用的保留并在文档登记原因。
- `settings:syncBotChannels / settings:botChannelStatus` 桥接、`publicRouter` webhook、`agentTools`、`channelAdapterRegistry.init()` 全部保留。

### 3.4 实施步骤

1. 面板新增日志入口 + 弹窗（复用 `ChannelsLogs`），微信扫码入口 + 弹窗（复用 `wechatBotRpc`）。
2. 实机验证两项新能力可用。
3. 删除旧页面目录、注册项、导航项、`features/ai/apis/channel.ts`。
4. 后端路由清点删除（按 3.3 结论）。
5. 媒体生成 / Prompts / 智能体三功能下线：按 5.1 前端清单 + 5.2 后端清点执行（与步骤 3~4 可同批实施）。
6. 内置 MCP 无效项清理：死代码删除 + 三个外部依赖型注册项移除 + video-vision / feed-scroll 补卡片，按 5.3 清单执行（含存量 seed 行清理）。
7. 全量校验：typecheck + eslint（改动文件）+ 相关 jest 套件 + `pnpm run rules:check`。
8. **渠道真实测试（一期硬门槛，见 3.6 / 8.3）**。

### 3.5 验证清单

- [ ] 面板创建/启用/停用 bot → 状态徽标随运行时变化（sync 链路回归）。
- [ ] 日志弹窗能拉到对应渠道日志（含无日志空态）。
- [ ] 微信扫码：二维码渲染 → 绑定成功回填凭据 → 保存后适配器可连接。
- [ ] 旧 AI 窗口侧边栏不再出现「渠道」入口，其余 tab 正常。
- [ ] typecheck / eslint / 相关测试 / rules:check 全绿。
- [ ] 删除后全仓 grep 无 `ai/pages/Channels` 残留引用。
- [ ] **真实闭环：至少一个渠道在 IDE 内完成真实消息端到端（见 3.6，不通过则一期不验收）**。

### 3.6 渠道真实测试（一期硬门槛）

目标：把渠道在 IDE 里**真实用起来**——用真实凭据、真实 IM 客户端完成端到端闭环，验证「IM 消息 → adapter → ChannelTurnRunner → ide 内核 chat → 回发 IM」全链路在真实环境下可用。

**真实闭环定义（一条即达标）**：

1. 真实 IM 客户端（手机/桌面官方客户端）发送一条消息给 bot；
2. IDE 内渠道线程出现该消息（渠道日志 + 线程可见）；
3. agent 产生回复（走 ide chat 链路，无头门/权限门正常生效）；
4. 回复发回真实 IM 客户端可见；
5. 全程状态徽标 running、无未解释的 error。

**渠道优先级（按真实凭据获取成本）**：

| 顺序 | 渠道 | 凭据获取 | 一期定位 |
|---|---|---|---|
| 1 | **Telegram** | @BotFather 即时创建 bot 拿 token，零审核 | **首选**：一期真实闭环在此跑通 |
| 2 | **微信** | 面板扫码登录（`wechatBotRpc`，真实链路已具备） | 次选：同时验收本期新增的扫码入口 |
| 3 | **飞书** | 飞书开放平台建企业自建应用（长连接模式），需企业管理员 | 有条件则测 |
| 4 | **QQ（模式 A）** | 需 QQ 开放平台注册 + 机器人审核，周期最长 | 有现成凭据则测；否则留 P1 验收 |

**要求**：

- 测试中发现的协议/链路缺陷**必须修复**（禁止以「链路是通的」糊弄，消息真实收发为准）；
- 真实测试产物（截图：IM 端收发对话、IDE 渠道线程、状态徽标、渠道日志）归档验证报告；
- 其余未测渠道如实记录原因（凭据不可得等），不虚构通过。

---

## 四、P1 规划：QQ 渠道双模式继承（方向已确认，待排期）

> 2026-11-02 用户确认：QQ 渠道继承 dsh-qqbot 体系，且不仅要覆盖官方平台 bot 的私聊 + 群 @，还要覆盖
> `zaofan-make/dsh-qqbot`（官方平台增强版）与 `zfqxuz/dsh-qq-onebot-bridge`（OneBot 桥接）一类的能力。

### 4.0 双模式定位

| | **模式 A：官方平台 bot**（现有 QqAdapter 增强） | **模式 B：OneBot 桥接**（新增 OneBotAdapter） |
|---|---|---|
| 蓝本 | `tencent-connect/dsh-qqbot` + `zaofan-make/dsh-qqbot` | `zfqxuz/dsh-qq-onebot-bridge` v0.7.5（MIT，衍生自 cheesehaqi 上游） |
| 接入方式 | QQ 开放平台 QQBot v2 WebSocket（appid+secret / 扫码绑定） | OneBot v11 **反向 WebSocket**：yuna 起本地 WS 服务端（默认 `127.0.0.1:6700`），用户自备协议端（NapCat 为主验证目标，LLOneBot / Lagrange 理论可用）扫码登录 QQ 小号 |
| 合规性 | 腾讯官方接口，合规 | 第三方协议实现，与《QQ 软件许可协议》相悖，**有封号风险**（UI 必须明示，建议小号） |
| 能力上限 | 受开放平台 bot 权限模型约束（见下方「模式 A 不可实现清单」） | 接近个人号全量能力（协议端能力范围内） |
| 架构落点 | 增强 `channels/qq/QqAdapter.ts` | 新增 `channels/qq/OneBotAdapter.ts`，实现同一 `ChannelAdapter` 抽象，复用 TurnRunner / ingress / security / threads 底座 |

**模式 A 不可实现清单（= 模式 B 的核心增量价值）**：

1. **主动消息**——官方 bot 无事件则无回复窗口（被动回复 5 分钟/msgid 一次性），无法主动推送日报、提醒、播报
2. **群管操作**——禁言/踢人/公告/精华/名片/头衔/入群审批，开放平台 API 不提供
3. **未 @ 的群消息**——官方 bot 收不到群内非 @ 消息，无法做「价值评分唤醒」「气氛组」「群聊上下文积累」
4. **语音收发**——官方 bot 无语音消息 API（收不到语音、发不出语音）
5. **历史消息读取与归档**——官方 bot 无法拉取群历史，`/找`、防撤回、活跃统计不可实现
6. **戳一戳 / 表情回应 / 表情包管理**——无对应 API
7. **markdown 完整渲染**——官方 bot markdown 受模板与审核限制，代码块/表格支持不完整

模式 B 相应全部可行（协议端为个人号客户端协议），但语音回复（TTS）与生图后端需自备，OCR/相册/群打卡依赖 NapCat 专有接口（换协议端实现不可用）。

### 4.1 模式 B（OneBotAdapter）核心设计——P1 主体

按 dsh-qq-onebot-bridge 的成熟语义移植，能力分三批：

**批次 1（可用基线，P1 验收项）**

| 能力 | 设计要点 |
|---|---|
| 反向 WS 服务端 | 监听 `127.0.0.1:6700`（可配端口 + accessToken Bearer 校验）；同机单实例托管，端口占用时重试并自动接管 |
| 白名单两道门 | `allowUsers` / `allowGroups` **空即全拒**（fail-closed）；群聊默认仅 @ 触发（`replyOnlyWhenMentioned`，含纯文本 @ 别名 `mentionAliases`），私聊直答 |
| 会话映射 | 每群 / 每私聊一条常驻线程（`sessionMode: chat` 按群 / `user` 按人），复用 `ChannelThreadService`；宿主重启续接同会话 |
| 文本收发 | 超长回复分段（默认 1700 字，代码块/表格感知切分）；合并转发消息展开为正文（默认上限 50 条 / 4000 字）交给模型 |
| 媒体收发 | 收：图片落盘交视觉工具（`qq-images/`）、文件落盘交模型（`qq-files/`，小文本附 4KB 预览，超限只回执）；发：`qq_send_image` / `qq_send_file`（路径白名单内，默认仅管理员） |
| 命令集 | `/help /new /status /health /summary /撤回` 落 `ChannelCommandCore`；`/找 <关键词>` 检索归档 |
| 去重与限流 | message_id 去重（已有 Deduplicator 对齐）；出站限流 + 写动作全局闸门（20/分、500/天）+ 审计日志 |

**批次 2（运营与媒体增强）**

- 语音：转文字（引用语音 / 私聊语音 → 本地 STT，音频不出本机）、语音回复与生图（TTS / 生图后端自备，功能默认关）
- 只读查询：成员名单与详情、群资料/荣誉/公告/精华、群文件列表与下载（只发私聊）、图片 OCR、历史消息按天归档（`qq-history/`，过期入回收站）+ 关键词检索
- 消息防撤回、刷屏治理、敏感词过滤、工作日安静时段（成组开关，默认关）

**批次 3（群管与玩法，全部默认关）**

- 群管：`/mute /unmute /kick /clear /公告 /精华 /名片 /头衔 /设管理 /撤管理`（kick 二次确认；写操作要求机器人群管理员身份）
- 运营玩法：签到/积分/运势抽签/骰子/成语接龙/投票/群待办/活跃榜、定时提醒（含每日/每周/工作日重复）、定时播报（RSS/天气）、入站 webhook、入群审批、日报
- 省 token 唤醒：对全量群消息做价值评分，低价值消息仅入上下文缓冲不触发轮次（zaofan-make 语义在个人号全量消息流下的落点）
- agent 工具集：`qq_recall / qq_member_info / qq_recent_history / qq_search_history / qq_react / qq_face_list / qq_face_send`（按角色注册，guest 只读）

**安全与运维语义（贯穿三批）**

- 角色 fail-closed：`owner`/`admin`/`guest`，认不出的角色一律按 guest，不静默提权；写文件与 shell 仅超管
- 全链路 trace 事件（`qq-trace.jsonl` + 渠道日志面板可见）、录制 → 离线回放 → 事件注入的调试链（dry-run 默认开）
- 凭据/密钥只写本地配置，日志与诊断包脱敏（QQ 号掩码、正文脱敏）

**面板交互（进阶功能门槛）**：

- QQ 平台配置卡默认呈现**模式 A（官方平台）**；模式 B（OneBot 桥接）以「进阶功能」入口存在，默认收起/未开放
- 用户点击启用 OneBot（或从群管理等进阶能力入口进入）→ **风险确认弹框**（Modal，挂载当前窗口容器）：明示「第三方协议实现与《QQ 软件许可协议》相悖，账号有限制登录/冻结/封禁风险，同设备/IP 账号可能被波及，务必使用小号，风险自负」+ 「我已知晓并接受」确认按钮
- 确认后开放 OneBot 配置（端口/token/白名单/二维码登录），选择记入本地配置（后续不再重复弹框；主进程侧保留 `riskAcknowledged` 标记，重置入口在设置内）
- 桥接卡运行时展示：协议端在线/离线状态、白名单编辑、二维码/登录状态透传

### 4.2 模式 A（官方平台增强）——对齐 zaofan-make/dsh-qqbot 亮点

| 能力 | 设计要点 |
|---|---|
| QQ 扫码绑定 | 面板「扫码接入」→ QQBot v2 官方扫码流程（二维码渲染/状态机/凭据写 bot_meta），复用 `wechatBotRpc` 范式 |
| access 白名单 | c2c / group 三档（open / allowlist / disabled）映射到 `allowedReplyChatIds/UserIds` |
| 斜杠命令 | `/new /compact /model /stop /bot-status /bot-ping /bot-help` |
| 被动回复增强 | msgid 缓存 + 限流 + 回复窗口管理、markdown 感知切分（`QQ_PASSIVE_REPLY_TTL` 雏形对齐 dsh-qqbot 语义） |
| 省 token 唤醒 | 群聊价值评分后才唤醒 agent（zaofan-make 亮点）。**适用范围备注**：官方群聊/C2C 场景收不到未 @ 消息，此能力仅在频道（guild, `PUBLIC_GUILD_MESSAGES` intent）场景成立；群/C2C 场景的等价能力转移至模式 B 批次 3（对全量群消息做价值评分） |
| 审批/提问卡片 | approval / ask_user_question 转发到 QQ（zaofan-make 的远程办公场景），复用渠道审批门语义 |

### 4.3 P1 实施顺序

1. **OneBotAdapter 批次 1** → 真机（NapCat + QQ 小号）跑通「反向 WS 接入 → 白名单 → 会话 → 收发 → 命令」闭环，作为 P1 验收基线
2. 模式 A 扫码绑定 + 白名单 + 命令（官方平台合规线并行）
3. 批次 2 / 4.2 增强按需排期；批次 3 默认关，按用户需求逐个启用

前置验证（动手前）：本地起最小 OneBot v11 mock WS 客户端对 `OneBotAdapter` 做协议冒烟；真实 NapCat 连调在功能骨架完成后进行。

### 4.4 渠道落脚点评估——是否需要优先开发 openclaw/hermes 式常驻运行时（2026-11-02 追问）

**问题**：ide 内核只有对话型触发，缺少 openclaw/hermes 式「后台常驻 + 集中调配所有工作区」能力，渠道是否没有落脚点、是否要优先开发？

**结论：不需要优先另起炉灶。渠道落脚点已存在且是专门设计的**，真实测试（3.6/8.3）验证其成立性后再决定是否补能力，避免过度设计。

**已存在的落脚点（四件套，全部为渠道专设）**：

| 能力 | 位置 | 说明 |
|---|---|---|
| 无头轮执行 | `channels/ChannelTurnRunner.ts` → `chat:send` | chat:send 在主进程 nodeServer 内分发（`dispatchChatRpcAction`），**不依赖真实渲染窗口存活**；`yunaWinId` 仅作身份与事件路由作用域 |
| 每 peer 常驻线程绑定 | `channels/threads/channelThreadCore.ts` + `ChannelThreadBindingStore`（SQLite 持久化） | `channelType:accountId:externalChatId → threadId`，30 天 TTL + LRU 淘汰，重启恢复；会话连续性由线程上下文承载 |
| 独立工作区沙箱 | `resolveChannelWorkspaceRoot` | 顺序：bot 配置 defaultWorkspaceRoot → workspaceRoots 首项 → `userData/yuna-channel-workspaces/<binding>` 沙箱；**明确禁止回落 IDE 当前工作区** |
| 无头工具门 + 虚拟窗口身份 | `channelHeadlessGateCore`（strict/readonly_auto/permissive 三档）+ 虚拟 `channel-win:<type>:<accountId>` | bot_meta 的权限档位/人设/技能/白名单/模型经 `botRuntimeCore` 解析为运行时档案 |

**与 openclaw/hermes 的真实差距（不否认，但各有承接）**：

1. **自主触发缺失**——渠道轮次只能由 IM 消息触发；openclaw 有 cron/heartbeat。→ 已有承接：《ide自主任务调度器》设计（`docs/ide扩展/ide自主任务调度器-刷站日报落地设计.md`）给 IDE 内核补自主轮，上线后「调度器产内容 + 渠道推送」组合即具备 openclaw 式主动能力（也正好补齐模式 A 主动消息缺口）
2. **无常驻 agent 实例**——当前是「持久线程上下文 + 按轮无头执行」，非常驻内存态 agent；对 IM 对话场景线程持久化语义等价，闲置回收（openclau idle-evictor 语义）可在 P1 批次 3 按需补
3. **跨工作区集中调配缺失**——当前 per-bot workspaceRoots 静态绑定 + 沙箱隔离；无「一个 bot 自由切换/并行多项目」能力。→ 一期用静态绑定够用；真实测试若证明不够（用户需要一个 bot 跨项目干活），再评估多工作区调度，不预先建设

**开发顺序结论**：

1. 先跑 P0 真实测试（3.6/8.3）——它同时验证落脚点四件套在无 UI 真实场景是否成立（模型供应商解析、身份作用域等潜在隐藏依赖会被真实流量暴露）
2. 调度器立项落地后与渠道组合（被动响应 + 主动推送双能力）
3. 「跨工作区调配」仅在真实需求出现后立项；不作为渠道前置依赖


---

## 五、扩展清理：旧 AI 窗口其余遗留页面

「乐享AI」（AIAGENT 桌面应用，`features/ai`）仍可达。以下页面经全仓引用排查，**均无任何外部引用**（无 `features/ai` 之外 import，无其他窗口入口），逐个结论：

| 页面 | 外部引用 | yuna 等价物 | 结论 |
|---|---|---|---|
| `pages/Channels`（渠道） | 无 | 有（机器人面板，能力更强） | 删除（见第三节） |
| `pages/TraceSettings`（设置：联网搜索 + 文档处理） | 无 | **联网搜索 tab 与 yuna 工具面板的内置工具卡完全重复**（同一 `WebSearchGetConfig/SaveConfig` 后端，见 `yuna/components/settings/tools/BuiltinToolsCardList.tsx`）；文档处理 tab 是 `FileProcessor` 目录的唯一挂载点（该目录未注册任何独立 tab） | 删除页面；`FileProcessor` 目录连带删除 |
| `pages/FeatureSettings`（Features 开关） | 无（仅自测） | 无；后端 `aiRuntime/core/featureSettings` 被 streamChat 管线（15 个内置 Feature）真实消费，但默认全开、flags 为空时行为等同——删 UI 不改变运行行为，仅失去手动关闭入口 | 删除 |
| `pages/Gateway`（网关） | 无（仅自测） | 无；但它是后端 API 网关（`initApiGateway` 启动 ApiKeyManager / ModelAliasResolver，真实运行）的**唯一管理 UI** | 页面可删；网关后端保留（决策 #3） |
| `pages/Translate`（翻译） | 无 | 无（独立工具页，含历史记录） | 整体下线（决策 #4） |
| `components/ai/AIMedia`（媒体生成，挂载于 `AiKeys.Media`，主侧边栏第一项） | 无（仅 `pages/index.tsx` 注册；`apis/ai/media/*`、`MediaTaskBubble`、`AIMediaSession` 全部内部闭环） | 无（yuna 无媒体生成面板） | **页面 + 前端 API + 专属后端整体下线**（清点见 5.2） |
| `pages/PromptManager`（Prompts） | 无（仅 `pages/index.tsx` 注册；`apis/aiRuntime/prompt.ts` 仅此页面引用） | 有但**不同源**：yuna 提示词面板（`SettingsPromptPanel`）走独立 `promptCatalog` 体系（`settingsActionsRpc` 的 `promptCatalog:*` + `builtinPromptCatalog`），渠道 bot 的 systemPrompt 是 bot 配置自由文本字段——与旧 `/prompt/*` 存储零耦合 | **页面 + 前端 API + 专属后端整体下线**（清点见 5.2；存量 prompt 数据不迁移） |
| `pages/AgentManager`（智能体） | 无（仅 `pages/index.tsx` 注册） | 有且**数据源已切换**：页面数据源本就是 `settings.agent.subagents`（`yunaAgentSettingsClient` 读写 yuna settings）；yuna 聊天与渠道 bot「Agent 绑定」消费的是 `aiRuntime/ide/subagents` **运行时**（非 RPC 路由） | **页面 + `/ai/subagent/*` RPC 路由族下线**（清点见 5.2）；子智能体运行时保留 |

### 5.1 扩展删除清单（前端）

```
src/renderer/src/features/ai/pages/TraceSettings/       ← 整目录（含 __tests__）
src/renderer/src/features/ai/pages/FileProcessor/       ← 整目录（仅 TraceSettings 引用；KnowledgeBase 的 FileProcessorSection 为本地同名文件，无依赖）
src/renderer/src/features/ai/pages/FeatureSettings/     ← 整目录（含 __tests__）
src/renderer/src/features/ai/pages/Gateway/             ← 整目录（含 __tests__、GatewayStyles）
src/renderer/src/features/ai/pages/Translate/           ← 整目录（含 __tests__）
src/renderer/src/components/ai/AIMedia/                 ← 整目录（媒体生成页面，主侧边栏第一项；MediaTaskBubble 等组件无外部复用）
src/renderer/src/apis/ai/media/                         ← 整目录（image / video / music 三组前端 API 封装，仅 AIMedia 引用）
src/renderer/src/features/ai/pages/PromptManager/       ← 整目录（含 __tests__）
src/renderer/src/features/ai/pages/AgentManager/        ← 整目录（含 __tests__；AgentChatContent 已切 yuna 原生消息，随页面一并删除）
src/renderer/src/apis/aiRuntime/prompt.ts               ← 仅 PromptManager 引用，随删
src/renderer/src/apis/aiRuntime/subagent.ts             ← generate / available-tools 仅 AgentManager 引用，list 等 CRUD 已无前端消费方（openclaw 监控页走独立 `/openclaw/subagents/*`），随删
src/renderer/src/features/ai/pages/index.tsx            ← 移除对应 AiKeys 注册（含 AIMedia import）
src/renderer/src/features/ai/consts/tabs.ts             ← 移除 Media / PromptManager / AgentManager 及其余五个目标 key；剩余 SkillManager / McpManager / LocalModel 平铺进 AiTabOptions（主侧边栏五项：CodeCli / 知识库 / Skills / MCP / 本地模型）；AiSettingTabOptions 与 AiSettingKeys 整体删除（引用面封闭：仅 SidebarMenu 消费）
src/renderer/src/features/ai/components/SidebarMenu.tsx ← 移除对应图标映射；Skills / MCP / 本地模型三项平铺进主菜单（沿用原图标 ApiApp / Api / LaptopComputer），设置 icon + Popover 整套机制随空弹层一并移除（AiSettingTabOptions / AiSettingKeys 消费、SettingMenu* 样式、settingsOpen / settingsActive / handleSettingSelect、settingContent）
src/renderer/src/features/ai/yunaPanel/__tests__/messageMapping.test.ts ← 「旧内核适配器共用 helper」用例的 files 列表移除 AgentChatContent.tsx 一行（文件随 AgentManager 删除）
```

候选连带清理（删除后按引用清点）：`apis/aiRuntime/webSearch.ts`、`apis/aiRuntime/featureSettings.ts`（旧页面专属 API 封装；yuna 使用独立的 `yuna/apis/builtinTools`）。后端 `server/ai/feature` 路由与 `aiRuntime/core/featureSettings` **保留**（运行时消费中）。

### 5.2 三功能专属后端清点（媒体生成 / Prompts / 智能体）

> 清点口径同 3.3：删除前逐项 grep 全仓确认无其余消费方，有引用的保留并登记原因。

**媒体生成（image / video / music 三族同构）**

| 层 | 路径 | 处置 |
|---|---|---|
| RPC handler | `nodeServer/server/ai/media/{image,video,music}/`（42 个文件：activeKey / conversation / message / task CRUD） | 删除 |
| 存储 | `nodeServer/store/ai/media/`（base + image / video / music）+ `src/main/consts/index.ts` 的 4 个 `AI_MEDIA_*_STORE` key | 删除（存量会话/任务数据不迁移） |
| 类型 | `nodeServer/types/ai/media.ts` | 删除 |
| 路由注册 | `nodeServer/consts/router.ts` 的 39 个 `AIMediaImage* / AIMediaVideo* / AIMediaMusic*` 枚举 + `nodeServer/router/ai/basics.ts` 对应注册 | 删除 |
| 清点项 | `nodeServer/consts/router.ts` 的 `/ai/{image,video,audio}/enhancePrompt` 三路由（生成前 prompt 增强） | 删除媒体族时 grep 核对：无其他消费方则随删，有引用则保留登记 |

**Prompts（旧 `/prompt/*` 存储体系）**

| 层 | 路径 | 处置 |
|---|---|---|
| RPC handler | `nodeServer/server/ai/prompt.ts` + `server/ai/__tests__/promptSync.test.ts` | 删除 |
| 路由 | `nodeServer/router/ai/prompt.ts` + `nodeServer/consts/router.ts` 的 `PromptList / Detail / Create / Update / Delete` 五枚举 | 删除 |
| 存储 | `nodeServer/store/ai/promptStore.ts` + `src/main/consts/index.ts` 的 `PromptStore` key | 删除（存量 prompt 数据不迁移） |
| **保留（易混淆项）** | yuna 提示词面板的 `promptCatalog` 体系（`settingsActionsRpc` 的 `promptCatalog:*`、`aiRuntime/ide/prompts/builtinPromptCatalog` + `promptCatalogStore` + `idePromptSyncCore`） | **保留**——与旧 `/prompt/*` 是两套零耦合体系，yuna 提示词面板与 IDE 工具提示词覆盖全靠它 |

**智能体（旧 `/ai/subagent/*` RPC 族）**

| 层 | 路径 | 处置 |
|---|---|---|
| 路由注册 | `nodeServer/router/ai/subagent.ts` + `nodeServer/consts/router.ts` 的 `SubagentList / Create / Update / Delete / ToggleBuiltin / UpdateBuiltin / Generate / AvailableTools / StreamEvents` 九枚举 | 删除 |
| RPC handler | `nodeServer/server/ai/subagent/`（list / create / update / delete / toggleBuiltin / updateBuiltin / generate / availableTools / streamEvents / subagentChat，`publishStreamEvent` 仅族内闭环） | 删除 |
| **保留（运行时，非 RPC）** | `aiRuntime/ide/subagents/`（subagentProfileCore / delegationCore / diskScan 等）与 `aiRuntime/agents/subagents/types`——yuna 聊天 delegation、渠道 bot「Agent 绑定」（`settings:listBotAgents`）消费的是**运行时定义池**，读 `settings.agent.subagents`，不经上述 RPC | **保留**，删除时严禁波及 |

### 5.3 内置 MCP 无效项清理（2026-11-02 追加排查与拍板）

> 排查口径：`BUILTIN_SERVER_DEFS`（defaults.ts）17 个注册项 + 2 个未注册目录，逐一核对注册状态、生产 import 引用面、默认配置可用性、yuna 面板卡片覆盖（`yuna/hooks/builtinToolCards.ts` 的 `BUILTIN_TOOL_CARDS`）。完整有效 12 个（sequentialthinking / fetch / memory / filesystem / skills / python(Pyodide) / browser / workspace-memory / yuna-tools / autonomy-tools / cli-tools 默认启动 + github 按需），其余四项处置如下（已拍板，待实施）：

**A. 删除死代码模块（从未挂载，全仓无生产 import）**

| 模块 | 证据 | 清理范围 |
|---|---|---|
| `aiRuntime/mcp/builtins/agentTools/`（约 1100 行） | 不在 `BUILTIN_SERVER_DEFS`；`createAgentToolsServer` 仅被自身 `__tests__` 引用；cron/notify/config 三工具已被 autonomyTools（`builtin.autonomy-tools`）取代 | 整目录含测试 |
| `aiRuntime/mcp/builtins/agentMemory/`（370+ 行） | 不在 `BUILTIN_SERVER_DEFS`；`createAgentMemoryServer` 无生产引用；子代理记忆活实现为 `aiRuntime/ide/subagents/agentMemoryCore`（ideChatService 消费中，严禁波及） | 整目录含测试 |

**B. 移除三个「外部依赖型」注册项（brave-search / dify-knowledge / didi-mcp）**

| builtinId | 移除理由 |
|---|---|
| `builtin.brave-search` | `autoStart=true` 但 `BRAVE_API_KEY` 默认空——无 key 时照常启动、自动批准名单照常注册，调用全部 isError；功能与 `builtin.builtin-tools` 的 `web_search`（默认可用）重复；其 npx 模板包 `@modelcontextprotocol/server-brave-search` 已被官方仓库归档废弃。移除后搜索能力由 yuna-tools + fetch 承接，无缺口 |
| `builtin.dify-knowledge` | 依赖用户自建 Dify 实例（DIFY_KEY + API_HOST），按需但无真实使用场景，先移除（恢复成本低：defaults/seed/builtinSettings 四处还原即可） |
| `builtin.didi-mcp` | 依赖滴滴开放平台 key，远程端点 `mcp.didichuxing.com` 可达性未实测，先移除（同上可还原） |

每个注册项的移除面一致（四处 + 存量 seed 行）：

```
src/main/utils/aiRuntime/mcp/builtins/defaults.ts      ← 移除对应 BUILTIN_SERVER_DEFS 条目
src/main/utils/aiRuntime/mcp/builtins/seed.ts          ← 移除对应 BUILTIN_SEED 行
src/main/utils/aiRuntime/mcp/builtins/builtinSettings.ts ← 移除 braveSearch / difyKnowledge / didiMcp 配置段（类型 + 默认值）
src/renderer/packages/ide/src/features/yuna/hooks/builtinToolCards.ts ← 移除对应三张卡片
src/renderer/packages/ide/src/features/yuna/types/mcpTypes.ts ← 移除 brave-search 的 npx 推荐模板（dify / didi 若有模板一并清点）
server 实现（braveSearch/ difyKnowledge/ didiMcp/ 三个目录）← 整目录删除
```

**存量 seed 行处理（强制）**：`ensureBuiltinServers`（`nodeServer/store/ai/mcp.ts`）幂等 seed 已把这三个 server 行写进既有用户库；仅删 seed 会让列表残留三个不可用条目。实施时需在 `ensureBuiltinServers` 内补「废弃 builtin 行清理」（按 serverId 前缀 `builtin.brave-search` / `builtin.dify-knowledge` / `builtin.didi-mcp` 移除），或在迁移脚本中一次性清除。

**C. 补齐 video-vision / feed-scroll 的 yuna 面板卡片**

- 两者实现真实、`autoStart=false` 按需启用，但 `BUILTIN_TOOL_CARDS` 缺卡片，启用入口只剩旧窗口 MCP 面板。
- 在 `builtinToolCards.ts` 追加两张卡（displayName / description 对齐 defaults.ts；`autoStart: false`；`enableSwitch: true` 对齐 github 卡片范式）。是否需要 apiKey 类 configFields 由两者实现决定（均无外部 key，预计 `configFields: []`）。

**D. 验证口径（随 P0 全量校验同批执行）**

- [ ] 删除后全仓 grep 无 `builtins/agentTools` / `builtins/agentMemory` / `braveSearch` / `difyKnowledge` / `didiMcp` 残留引用；typecheck + eslint（改动文件）+ 相关 jest 套件全绿。
- [ ] 启动后 MCP 面板不再出现 brave-search / dify-knowledge / didi-mcp 三个条目（含存量库升级场景）。
- [ ] yuna 工具面板出现「视频理解」「内容聚合」两张卡，启用后工具正常挂载（`video_probe` / `feed_history` 可调用）。
- [ ] yuna-tools 的 `web_search` / fetch 回归正常（搜索能力无缺口确认）。

---

## 六、决策记录（2026-11-02 用户拍板）

| # | 事项 | 决策 |
|---|---|---|
| 1 | 平台裁剪范围 | **保留 QQ + 微信 + 飞书 + Telegram，砍 Slack / Discord**（含 `discord.js` 等依赖联动清理）；执行时机：P1 OneBot 批次 1 闭环验证后 |
| 2 | P0 删除九页面 | **确认删除**（Channels / TraceSettings / FileProcessor / FeatureSettings / Gateway / Translate + 媒体生成 / Prompts / 智能体），**暂不启动开发**，启动时间另定；后三者按决策 #10 连同专属后端整体下线 |
| 3 | Gateway 网关后端 | **保留**。查证结论：本地 API 网关（`aiRuntime/gateway`，默认端口 23333，OpenAI/Anthropic/Gemini 多协议 + 双套 key 鉴权）是 harness/CLI 方向的**必需基础设施**——CodeCli 的 CLI 工具（含 DeepSeek Harness / dsh、claude、codex 等）经「网关虚拟 provider」以本地网关为 baseUrl 接入应用内模型供应商（`cliVirtualProviders.ts`：启用时后端将 baseUrl/apiKey 指向本地网关，真实 key 不落盘）。只删旧管理页，无功能损失 |
| 4 | Translate 翻译 | **整体下线**（删除页面，不迁移不保留） |
| 5 | OneBot 合规风险 | **做成「进阶功能」**：默认启用模式 A（官方平台）；模式 B（OneBot 桥接）默认不开放，用户尝试启用（含群管理等进阶能力入口）时**弹框明示第三方协议与封号风险**，确认后方可开放（交互见 4.1 面板设计） |
| 6 | P1 进 Idea 工作流 | **进入，但不是现在**（启动时间另定，届时 OneBotAdapter 批次 1 单独开 change） |
| 7 | 微信渠道范围 | **验收基线 = 与用户私聊聊天**（微信适配器只需保障私聊链路稳定可用，暂无群聊/其他需求） |
| 8 | openclaw 内核渠道 | **维持现状**（`@openclaw/*` 四依赖 + `features/openclaw/pages/Channels` 零改动） |
| 9 | 一期验收硬门槛 | **渠道必须真实用起来**：P0 除 UI 统一外，必须完成至少一个渠道的**真实凭据端到端闭环**（真实 IM 客户端发消息 → IDE 渠道线程 → agent 回复 → 发回 IM），见 3.6 与 8.3 |
| 10 | 媒体生成 / Prompts / 智能体 | **整体下线**（2026-11-02 追加拍板：已没啥用了）：三页面 + 前端 API 封装 + 专属后端（`server/ai/media` RPC 族、旧 `/prompt/*` 存储族、旧 `/ai/subagent/*` RPC 族）一并删除，存量数据不迁移；**边界**：yuna 的 `promptCatalog` 提示词体系、子智能体运行时（`aiRuntime/ide/subagents`，渠道 bot Agent 绑定与 yuna delegation 在用）保留不动（清点见 5.2） |
| 11 | 旧窗口剩余页面布局 | **平铺主侧边栏**（2026-11-02 追加拍板）：九页面删除后，剩余 Skills / MCP / 本地模型三项与知识库一样平铺进主侧边栏（图标 + Tooltip，沿用原 IconMap），不再收进设置 Popover；设置 icon 与 `AiSettingTabOptions` / `AiSettingKeys` 随空弹层整体移除 |
| 12 | 内置 MCP 无效项 | **四项拍板**（2026-11-02 追加拍板，先入文档后实施）：① 删除死代码 `builtins/agentTools` / `builtins/agentMemory`（从未挂载）；② 移除 `builtin.brave-search`（无 key 即废 + 与 yuna-tools 重复）；③ 补齐 `builtin.video-vision` / `builtin.feed-scroll` 的 yuna 面板卡片；④ `builtin.dify-knowledge` / `builtin.didi-mcp` 先移除（外部依赖型，可低成本还原）。存量 seed 行必须随升级清理。排查与清单见 5.3 |

---

## 七、风险与对策

| 风险 | 对策 |
|---|---|
| 旧页面存在未发现的隐式引用（类型 / 路由字符串） | 删除前全仓 grep `ai/pages/Channels`、`features/ai/apis/channel`、`NodeIPCServerUrl.Channels`、`components/ai/AIMedia`、`apis/aiRuntime/prompt`、`apis/aiRuntime/subagent`、`NodeIPCServerUrl.AIMedia`、`NodeIPCServerUrl.Prompt`、`NodeIPCServerUrl.Subagent` 及扩展页面对应路径；typecheck 兜底 |
| 扩展删除误伤保留功能 | `AiKeys` 枚举中 CodeCli / KnowledgeBase / SkillManager / McpManager / LocalModel **保留不动**（旧窗口主 tab 仍在用）；仅移除八个目标 key（含 Media / PromptManager / AgentManager） |
| 旧 `/prompt/*` 与 yuna `promptCatalog` 两套提示词体系易混淆误删 | 删除范围以 5.2 清单为准：仅删 `/prompt/*` 五路由 + `promptStore`；`promptCatalog:*`、`builtinPromptCatalog`、`promptCatalogStore`、`idePromptSyncCore` 为 yuna 提示词面板与 IDE 工具提示词覆盖的活链路，严禁触碰 |
| 智能体删除误伤子智能体运行时 | `/ai/subagent/*` RPC 族（页面专属）与 `aiRuntime/ide/subagents` 运行时（yuna delegation / 渠道 bot Agent 绑定消费）分属两层，仅删 RPC 层；删除后回归验证 yuna 聊天子代理委派与面板「Agent 绑定」下拉正常 |
| TraceSettings 删除后联网搜索配置失去旧入口 | yuna 工具面板内置工具卡覆盖同一配置源，无需迁移；实机核对 yuna 侧读写正常 |
| 日志 / 扫码弹窗跨窗口挂载错位 | 强制 `getContainer` 到当前窗口容器，明暗两主题实机核对 |
| 后端路由删除误伤 agentTools / webhook | 删除以 grep 证据为准，逐路由登记；拿不准的保留并记录 |
| QQ 扫码流程依赖开放平台侧变化 | P1 实施前先以最小脚本验证扫码端点可用性，再动面板 |
| 依赖包（ws / telegraf / discord.js / lark SDK）与平台裁剪联动 | 裁剪拍板后统一清理 `package.json`，不做中间态半卸载 |

---

## 八、验收与压测方案

> 原则：**模拟真实用户操作**。用户不会指定用什么工具——实施者按「最贴近真实用户路径」自选手段，CDP 驱动真实 UI 为验收主口径，协议层 mock 压测为辅；纯单测通过不算验收通过。

### 8.1 真实 CDP 实机验收（P0 / P1 通用口径）

**启动方式**（package.json 既有脚本）：

| 命令 | CDP 端口 | Node Inspector | 用途 |
|---|---|---|---|
| `pnpm start:debug` | 9222 | 9229 | 通用调试（宿主 + 默认首屏） |
| `pnpm start:debug:ide` | 9223 | 9230 | ide yuna 调试（本验收默认用这个） |

连接方式自选（chrome://inspect、Playwright `connectOverCDP`、Puppeteer、裸 CDP 脚本均可），**以 driving 真实窗口内点击流为准**：

**P0 验收路径（模拟用户点击流）**

1. 打开 yuna 窗口 → 设置 → 执行与安全 → 机器人：面板渲染正常。
2. 新建 QQ 机器人 → 填凭据 → 保存：面板触发 `settings:syncBotChannels`，状态徽标由 unknown → running/error（可用假凭据验证 error 态与 errorSummary 展示）。
3. 开关启停已有 bot：徽标状态随 connect/disconnect 变化（CDP Network 域捕获两次 sync 调用及响应）。
4. 日志弹窗：打开日志入口 → `ChannelsLogs` 拉取有内容 / 空态两分支；弹窗 DOM 挂载在当前窗口容器内（断言 `containerId` 容器为祖先，非 `document.body`）。
5. 微信扫码入口：二维码渲染（`wechatBotRpc` 真链路）、状态轮询、取消路径。
6. 旧窗口回归：打开「乐享AI」→ 主侧边栏平铺五项「CodeCli / 知识库 / Skills / MCP / 本地模型」均可正常打开；「媒体生成 / Prompts / 智能体」与「渠道 / 网关 / Features / 设置 / 翻译」不再出现；底部设置 icon 及其弹层已移除。
7. 主进程侧佐证：Node Inspector（9230）或渠道日志中确认 adapter connect/disconnect 生命周期日志。

**断言口径**：DOM 结构断言用 CDP `Runtime.evaluate`；RPC 调用断言用 CDP `Network` 域；生命周期佐证用 Inspector/渠道日志。全部步骤产出截图 + 请求响应摘录，归档到验证报告。

**P1 追加路径**（OneBot 批次 1 完成后）：
- 进阶门槛：QQ 配置卡默认模式 A → 点击「进阶功能（OneBot 桥接）」→ 风险确认弹框出现 → 确认后才进入配置（取消则停留模式 A）；二次进入不再弹框（`riskAcknowledged` 已记录）
- 桥接链路：配置端口/token → 启动 → 状态显示协议端在线/离线切换 → 白名单编辑保存

### 8.2 压测方案

**A. 协议层压测（渠道后端，不经 UI）**

用 Node `ws` 脚本模拟协议端（OneBot v11 mock 客户端扮 NapCat；QQ 官方平台 mock 按 op10 hello / op0 dispatch / 心跳帧序模拟），反向接入被测适配器：

| 场景 | 注入方式 | 通过标准 |
|---|---|---|
| 多会话并发 | N 群 × M msg/s 持续 ≥10 分钟（如 20×5） | 无消息丢失/重复；投递延迟 P50/P95 记录在案 |
| 超长文本 | 单条 >1700 字 | 分段正确、代码块/表格不切断 |
| 合并转发 | 50 节点 / 4000 字上限 | 展开完整，超限截断有明确说明 |
| 媒体洪峰 | 连续图片/文件（含超限用例） | 落盘成功、路径入上下文、超限只回执 |
| 去重风暴 | 同 message_id 重放 | 仅处理一次 |
| 写动作闸门 | >20 次/分、>500 次/天 | 越限拒绝并留审计，零误放行 |
| 白名单外 | 非白名单 user/group 消息 | 全拒，trace 带中文原因 |
| 长稳 | 24h 低流量持续 | RSS 回落无泄漏；重连/接管路径各触发一次 |

**B. UI 压测（CDP 驱动，模拟用户）**

- 机器人列表 50+ 条目：滚动流畅度、状态徽标批量刷新不卡渲染帧。
- 日志弹窗万行文本：滚动不掉帧、内存不翻倍。
- 设置页连续保存 20 次：sync RPC 无积压、无重复弹窗。

**C. 指标与产物**

- 指标：消息→轮次投递延迟 P50/P95/P99、回复端到端延迟、RSS 内存曲线、闸门/限流触发准确率。
- 产物：延迟分布、内存曲线截图、trace 片段、失败用例注入帧——统一归档验证报告。压测脚本放非交付目录（`tools/` 或临时目录），不入 `src/`。

### 8.3 真实链路验收（一期硬门槛，与 3.6 对应）

CDP 验收（8.1）验证 UI 与生命周期接线；压测（8.2）验证容量与稳定性；**本节验证真实世界可用性**——三者缺一不可，一期验收以 8.3 通过为最终门槛。

**执行方式**：`pnpm start:debug:ide`（CDP 9223 / Inspector 9230）起真实 IDE，配真实凭据，用真实 IM 客户端（手机官方客户端）操作：

| 步骤 | 操作 | 断言 |
|---|---|---|
| 1 | 面板配置真实凭据并启用（Telegram token / 微信扫码） | 徽标 running；Inspector 可见 adapter connect 成功 |
| 2 | 手机 IM 客户端给 bot 发文本 | IDE 渠道线程出现消息；渠道日志有 ingress 记录 |
| 3 | 等待 agent 回复 | 回复出现在手机 IM 客户端；无头门/权限门按策略生效 |
| 4 | 发送图片/文件（渠道能力范围内） | 附件摄取进轮次；回复正常 |
| 5 | 发送渠道命令（`/help`、`/new`） | 命令生效，行为符合 ChannelCommandCore 语义 |
| 6 | 断网 → 恢复 | 适配器重连，恢复后消息可收发 |
| 7 | 面板停用 bot | 手机端消息不再回复；徽标 stopped |

**产物归档**：IM 端对话截图（收发两侧）、IDE 渠道线程截图、徽标与渠道日志截图、断网恢复时间线。测试中暴露的缺陷登记清单并全部修复后复测。

**渠道覆盖要求**：一期至少 1 个渠道全步骤通过（首选 Telegram，次选微信）；未测渠道在验证报告记录凭据获取障碍，顺延至 P1。

---

## 九、参考项目清单（供其他机器实施后查证源码）

| 项目 | GitHub 地址 | 在本设计中的角色 |
|---|---|---|
| DeepSeek Harness（DSH） | https://github.com/deepseek-ai/deepseek-harness | 渠道插件生态的宿主框架（everything-is-a-plugin） |
| dsh-qqbot（腾讯官方） | https://github.com/tencent-connect/dsh-qqbot | 模式 A 主蓝本：扫码绑定 / access 白名单 / 斜杠命令 / 被动回复 msgid 缓存 |
| dsh-qqbot（社区增强） | https://github.com/zaofan-make/dsh-qqbot | 模式 A 增强：群聊价值评分唤醒 / 审批与提问卡片 / 表情包入库 / 多人格轮班 |
| dsh-qq-onebot-bridge | https://github.com/zfqxuz/dsh-qq-onebot-bridge | 模式 B 主蓝本：OneBot v11 反向 WS 桥接（v0.7.5，MIT；衍生自 cheesehaqi/dsh-qq-onebot-bridge 上游 v0.6.3） |
| dsh-im | https://github.com/xmanrui/dsh-im | 8 渠道统一管理范式：扫码/凭据双入口、凭据单向提交不回传 |
| awesome-dsh-plugin | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin | DSH 插件生态索引（1700+，后续选型入口） |
| dsh-market | https://github.com/dsh-market/dsh-market | DSH 插件市场目录（分类检索） |
| dsh-plugin-auto-vision | https://github.com/L666-JN/dsh-plugin-auto-vision | 参考插件：图片轮视觉模型自动切换（本地快照 `d:\code\temp\dsh-plugin-auto-vision-master`） |
| dsh-feed-scroll | https://github.com/ChencLi819/dsh-feed-scroll | 参考插件：11 源内容聚合 / 计划任务心跳 / 会话保活（本地快照 `d:\code\temp\dsh-feed-scroll-main`） |
| dsh-video-vision | https://github.com/Destinhue/dsh-video-vision | 参考插件：视频理解工具链 storyboard/outline/read（本地快照 `d:\code\temp\dsh-video-vision-main`） |
| OneBot v11 规范 | https://github.com/botuniverse/onebot-11 | 模式 B 协议规范（事件 / API / 反向 WS） |
| NapCat | https://github.com/NapNeko/NapCatQQ | 模式 B 主要验证的协议端（QQ → OneBot v11），LLOneBot / Lagrange 为理论兼容 |

> 本地快照说明：`d:\code\temp` 下三个插件为 zip 下载（无 `.git`），上表 GitHub 地址即其源仓库；实施机器如需查证代码，以上游仓库为准。
