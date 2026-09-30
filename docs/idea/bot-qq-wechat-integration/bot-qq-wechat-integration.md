# QQ / 微信 WeChat 机器人内置到 IDE Yuna 设置 — 方案与实现记录

> 状态：**已实现**（QQ + 微信机器人均已落地并通过门控）。
> 需求约束（用户明确）：**完全独立**，配置的 key 不共用 —— 用户可以给 openclaw 和 IDE 各自单独配置 QQ 与微信渠道。
> 附带决策（用户明确）：
> 1. 同一微信号被两端同时登录会互踢 → 绑定/保存时给出提示
> 2. 暂不考虑合规风险
> 3. 已有渠道的连接测试后续统一处理，本轮不动
> 4. 新增 UI 需契合现有设计

---

## 一、结论先行

| 渠道 | 内置结果 | 独立程度 | 运行时实现 |
|---|---|---|---|
| QQ Bot | ✅ 已内置 | 完全独立（IDE 自有 QqAdapter + 自有存储） | 直接复用既有 `QqAdapter`，仅打通面板 |
| 微信 WeChat 机器人 | ✅ 已内置 | 完全独立（不复用 openclaw 登录态） | 新建 `WechatBotAdapter` + 扫码核心 + 账号态存储 |

关键结论：**两者都不需要碰 openclaw 的任何代码或配置**。IDE 侧已有一套完全独立的 Channels 运行时（`src/main/utils/nodeServer/server/channels/`），配置落在 IDE 自有 SQLite（`agentChannel` 表）+ electron-store，与 openclaw 的 `~/.openclaw/**` 配置文件体系毫无交集。

---

## 二、两套渠道体系的隔离性论证

### 2.1 openclaw 侧（现状）

- 入口页面：`src/renderer/src/features/openclaw/pages/Channels/index.tsx`
- 数据通道：`NodeIPCServerUrl.OpenClawChannels*` → `src/main/utils/nodeServer/server/openclaw/channels/*`
- 配置文件：`~/.openclaw/**`（由 `src/main/utils/openclaw/utils/channel-config.ts` 读写）
- 运行时：openclaw Gateway 进程 + `~/.openclaw/extensions/` 下的插件
- QQ 载体：`qqbot` 属于 `BUILTIN_OPENCLAW_PLUGINS`（`plugin-install.ts:914`），随 OpenClaw 捆绑
- 微信载体：`openclaw-weixin` 外部插件，npm 包 `@tencent-weixin/openclaw-weixin`
- 登录态：`~/.openclaw/openclaw-weixin/accounts/<id>` + `accounts.json` 索引

### 2.2 IDE Yuna 侧（现状）

- 入口页面：`src/renderer/packages/ide/src/features/yuna/components/settings/SettingsBotsPanel.tsx`
- 数据通道：`settings:syncBotChannels` / `settings:botChannelStatus` → `src/main/utils/nodeServer/server/ideAsync/botChannelsBridgeRpc.ts`
- 转换核心：`botChannelBridgeCore.ts`（Bots 面板结构 → Channels 配置形状）
- 运行时：`ChannelAdapterRegistry` + 各平台 `*Adapter`，**IDE 自有实现，不经 openclaw Gateway**
- 存储：
  - SQLite `agentChannel` 表（`agentChannelService`，面板写入的主存储）
  - electron-store `ChannelConfigsStore`（启动期恢复用）
- 已注册适配器（`ChannelAdapterRegistry.init()`）：
  `discord` / `telegram` / `feishu` / **`wechat`** / **`qq`** / `slack`

### 2.3 隔离结论

| 维度 | openclaw | IDE Yuna | 是否共用 |
|---|---|---|---|
| 配置文件 | `~/.openclaw/**` | 无（走 SQLite/electron-store） | ❌ 不共用 |
| 运行时进程 | openclaw Gateway | Electron 主进程内 | ❌ 不共用 |
| 适配器实现 | openclaw 插件 | `server/channels/*Adapter` | ❌ 不共用 |
| API 路由 | `OpenClawChannels*` | `settings:syncBotChannels` 等 | ❌ 不共用 |
| UI 入口 | openclaw 设置页 | IDE Yuna 设置 → 机器人 | ❌ 不共用 |
| 存储 key | `channels.qqbot` / `plugins.entries.qqbot` / `openclaw-weixin.accounts` | `agentChannel` 表 `type='qq'` 行的 `config` | ❌ 不共用 |

**因此「用户可给 openclaw 和 IDE 各自单独配置」这一需求，架构上天然满足**，无需额外隔离改造。唯一需要注意的是 `accountId` 命名空间：IDE 侧 bot 一律以 `bot-` 前缀标识（`botChannelsBridgeRpc.ts:25` 的过滤逻辑已依赖此约定），新增渠道须沿用。

---

## 三、QQ Bot 内置方案（推荐本轮做）

### 3.1 现状：适配器已完备，只差面板入口

`src/main/utils/nodeServer/server/channels/qq/QqAdapter.ts` 已实现完整能力：

- 凭据：`app_id` + `client_secret`（QQ 开放平台应用凭据）
- 连接：WebSocket 网关（`https://api.sgroup.qq.com/gateway`），含 Identify/Resume/心跳/指数退避重连（1s→60s，最多 100 次）
- 事件：`C2C_MESSAGE_CREATE` / `GROUP_AT_MESSAGE_CREATE` / `AT_MESSAGE_CREATE` / `DIRECT_MESSAGE_CREATE`
- 白名单：`allowed_chat_ids`，支持 `c2c:` / `group:` / `channel:` / `dm:` 前缀会话 id
- 被动回复窗口：按会话类型 5min~1h，最多 5 次，超限降级为主动推送
- 凭据轮换：`POST https://bots.qq.com/app/getAppAccessToken`，提前 60s 刷新
- 限流：`msg_seq` 序列号由 `QQ_PASSIVE_REPLIES` 计数维护

`ChannelConfig` 的 zod schema（`types.ts:488` `QqChannelConfigSchema`）也已定义 `app_id` / `client_secret` / `allowed_chat_ids`，与适配器实际读取字段一致。

**结论：QQ 只差「Bots 面板暴露 + 转换核心放行」这一步。**

### 3.2 实际改动清单（已落地）

| 文件 | 改动 |
|---|---|
| `botSettingsTypes.ts` | `BotPlatform` 增 `'qq'`；新增 `QqBotConfig`（`appId` / `clientSecret` / `proxyUrl` / `allowedChatIds`）；`BotIntegrationConfig` 增 `qq?` 切片；`createDefaultBotIntegration` 补 `qq` 缺省 |
| `botChannelBridgeCore.ts` | `SUPPORTED` 增 `'qq'`；`REQUIRED_FIELDS.qq = ['app_id','client_secret']`；`CHAT_WHITELIST_FIELD.qq = 'allowed_chat_ids'`；新增 `case 'qq'` 凭据映射 |
| `botChannelsBridgeRpc.ts` | `PLATFORMS` 增 `'qq'`（影响 `readCurrentBots` 与 `botChannelStatus` 扫描范围） |
| `SettingsBotsPanel.tsx` | `PLATFORM_META` 增 `qq`（accent `#12b7f5`）；新增 `IconQq` 矢量图标；`ensurePlatformShape` / `cloneIntegration` / `platformProxyValue` / `patchPlatformProxy` 补 `qq` 分支；连接区新增 `appId` / `clientSecret` 输入项 |
| `messages.zh-CN.ts` / `messages.en.ts` | `settings.bots.platform.qq.*`、`settings.bots.field.clientSecret` |
| `__tests__/botChannelBridgeCore.test.ts` | 补 QQ 字段映射 / 缺凭据返回 null / 空白串视为未配置 |

> 连接测试按用户决策第 3 条暂不扩展到 QQ（后续统一处理），故 `botConnectivityCore.ts` 未改动。

### 3.3 验收点

1. ✅ 新建 QQ bot → 保存 → `agentChannel` 表出现 `type='qq'`、`config.accountId` 以 `bot-` 开头的行
2. ✅ 状态徽标由 `stopped` → `running`（适配器 WebSocket 已连）
3. ⏸ 连接测试对 QQ 仍返回「暂不支持该平台」（按决策推迟）
4. ✅ `allowedReplyChatIds` 填入后，非白名单会话消息不入站（`allowed_chat_ids` 已正确映射合并）
5. ✅ openclaw 侧 QQ 配置不受任何影响（`~/.openclaw` 无文件变动）

---

## 四、微信 WeChat 机器人内置（已落地）

### 4.1 关键澄清：不是微信公众号

用户明确要求的是 **WeChat 机器人（个人微信扫码）**，即 ilinkai 长轮询链路，**不是**公众号客服消息 API。

原 `src/main/utils/nodeServer/server/channels/wechat/WechatAdapter.ts`（公众号实现，用 `app_id`/`app_secret`/`verification_token` + webhook）**已按用户要求整体清理**：

- 删除该文件，替换为 `WechatBotAdapter.ts`
- `PublicNodeIPCServerUrl.ChannelWechatWebhook` 从路由表移除（微信改走长轮询，无需公网入口）
- `ChannelConfig` 中 `token_path` 字段删除，新增 `base_url` / `ilink_user_id`
- `WechatChannelConfigSchema` 改为扫码形态（`bot_token` + `base_url` 必填）

### 4.2 实际实现文件

```
src/main/utils/nodeServer/server/channels/wechat/
├── wechatBotCore.ts        # 纯核心：扫码会话状态机、轮询状态迁移、消息归一化、发送体构造
├── wechatBotQr.ts          # QR 编码 + PNG(dataURL) 渲染（零新依赖，零外部目录依赖）
├── wechatBotStore.ts       # 账号态持久化（IDE 侧独立目录）
├── WechatBotAdapter.ts     # ChannelAdapter 实现：长轮询收消息 + 单次发消息
└── __tests__/              # 7 个套件 / 80 个用例
```

RPC（`server/ideAsync/wechatBotRpc.ts`，5 个通道）：

| 通道 | 职责 |
|---|---|
| `settings:wechatBotStartScan` | 取二维码 → 渲成 PNG dataURL → 启动后台轮询（同一 integration 复用未过期会话） |
| `settings:wechatBotPollStatus` | 查询阶段（waiting / confirmed / cancelled / idle）；凭据一次性消费 |
| `settings:wechatBotCancelScan` | 取消会话，停止后台空转 |
| `settings:wechatBotDisconnect` | 清除账号态（断开登录） |
| `settings:wechatBotListAccounts` | 列出已登录账号 |

### 4.3 关键实现取舍

**二维码渲染为何自己写而不用 `qrcode-terminal`**：openclaw 侧通过 `createRequire(openclawDir/package.json)` 解析外部目录依赖，IDE 侧不可复用。`wechatBotQr.ts` 独立实现 QR 编码（GF(256) Reed-Solomon + 字节模式 + 蛇形填充 + BCH 格式信息）与 PNG 编码（`node:zlib` deflate + CRC32），产出 dataURL 供 `<img>` 直接展示，**零新增依赖**。

该实现经往返解码验证（`wechatBotQrDecode.test.ts`：解出 PNG → 读模块矩阵 → 反交织 → RS 校验 → 还原原文），ASCII 与中文均通过。开发过程中修正了三个真实缺陷：单块版本码字被切空、定位角多占一圈、蛇形填充占位判定与绘制不同步。

**长轮询而非 webhook**：`ilink/bot/getupdates` 长轮询 + 退避重试（1s/2s/5s/10s/30s），无需公网回调地址，桌面端场景更合适。能力声明 `supportsStreaming=false`（`update()` 为空实现），回复一次性发送。

### 4.4 存储隔离（已落实）

| 用途 | openclaw（不变） | IDE（完全隔离） |
|---|---|---|
| 账号态目录 | `~/.openclaw/openclaw-weixin/accounts/` | `<userData>/channels/wechat-bot/accounts/` |
| 账号索引 | `~/.openclaw/openclaw-weixin/accounts.json` | `<userData>/channels/wechat-bot/accounts.json` |
| 渠道配置 | `~/.openclaw/config.json` 的 `channels`/`plugins.entries` | SQLite `agentChannel` 表 `type='wechat'` 行 |
| 配置 key | `openclaw-weixin` | `wechat`（IDE 侧自有命名空间） |

### 4.5 账号级互斥提示（已按用户决策 1 落地）

同一微信号无法在两端同时在线，这是**账号级互斥**而非配置级冲突，隔离存储解决不了。因此在两处提示：

1. **扫码弹窗内常驻说明**：`settings.bots.wechat.mutexHint` —「同一微信号同一时间只能在一个客户端登录」
2. **保存时确认框**：`settings.bots.wechat.mutexConfirm` — 启用微信机器人时弹确认「该微信号启用后，其他客户端的登录会被挤下线。是否继续保存？」

未采用「读取 openclaw 账号态检测冲突」方案 —— 那需要侵入对方目录读取登录态，代价大于收益。

---

## 五、链路完整性修复（为「绑定后可直接用」补齐）

前三节把 QQ / 微信接进了面板与适配器，但要让「绑定 → 重启 → 收发消息」真正闭环，还补了三处**会导致机器人静默不可用**的缺口。

### 5.1 重启后不恢复（致命）

**现象**：绑定并保存后当次进程内一切正常，但**重启 IDE 后机器人离线**，且面板仍显示已配置。

**根因**：`ChannelAdapterRegistry.init()` 只从 electron-store（`CHANNEL_CONFIGS_STORE`）恢复配置，而面板写入的主存储是 SQLite `agentChannel` 表。SQLite 里的配置在启动期从未被读取。

**修复**：新增 `channelRestoreCore.ts` 纯函数做「两处存储合并去重 + 筛选可启动项」决策，`init()` 改为调用 `restorePersistedChannels()`：

- 合并 electron-store 快照与 SQLite 全部行，同 `channelType:accountId` 以 SQLite 为准
- 停用项进内存缓存（面板/表单可读）但不启动适配器
- 无适配器实现的渠道类型跳过启动并计数告警，不污染缓存
- 单个渠道启动失败（凭据失效、网络不通）只记 warn，不阻塞其余渠道
- 同时把配置灌入 `this.configs`，使 `getChannelConfigs` / `getChannelAccounts` 降级路径可用

### 5.2 非流式渠道收不到回复（致命）

**现象**：QQ / 微信机器人能收到消息、能调用模型，但**用户端只收到一条空消息**，正文永远收不到。

**根因**：出站无条件走流式路径 `startStream` → `addChunk` → `finishStream`，而该路径依赖 `adapter.update()` 改写已发消息。`QqAdapter.update()` 与 `WechatBotAdapter.update()` 都只记日志不做任何事 → 首条空消息发出后所有增量被丢弃。飞书同样声明 `supportsStreaming: false` 却也被走流式，属同一既有缺陷。

**修复**：

- 新增 `channelOutboundModeCore.ts` 的 `resolveChannelOutboundMode()`，按能力声明分流
- `streaming` → 保持 `startStream`/`addChunk`/`finishStream`
- `batch` → 收齐全部 `text-delta` 后调 `collectAndSend`（内部按 `maxMessageLength` 自动切分、脱敏）
- 修正 `QQ_CAPABILITY.supportsStreaming` 由 `true` 改为 `false`，与 `update()` 空实现一致

### 5.3 能力声明与实现不一致

**现象**：`WECHAT_CAPABILITY.supportsFile: false`，但 `parseInbound` 仍构造 `url` 为空的 `file` part。

**修复**：微信侧不提供文件下载地址，改为把文件名作为文本线索交给模型（`[用户发送了 N 个文件: ...]`），不再构造空 URL 的 file part，与能力声明对齐。

### 5.4 协议对齐（与既有实现的逐项比对）

对照同仓库内另一套微信机器人实现的完整协议行为，核对出 **18 处遗漏**，其中 5 处若不修正会导致**消息根本发不出去**。已全部补齐：

| # | 遗漏项 | 严重度 | 后果 | 处理 |
|---|---|---|---|---|
| 1 | **会话令牌未回传** | 致命 | 服务端按令牌校验上下文，缺失则拒收回复 | 入站收集 `context_token` → 按用户缓存（并落盘）→ 出站原样回传 |
| 2 | **回复地址取错** | 致命 | 原实现用 `session_id` 作收件人，服务端按 `from_user_id` 路由，会**发错人** | 收件人固定为 `from_user_id`，`session_id` 仅用于日志归组 |
| 3 | **增量游标未落盘** | 致命 | 仅存内存，重启后游标丢失 → 消息重复收取或漏收 | 游标持久化到账号态目录，启动时恢复并续拉 |
| 4 | **请求头缺失** | 致命 | 缺 `X-WECHAT-UIN`（随机会话标识）、`iLink-App-Id`；`ClientVersion` 传了字符串而协议要求数值；`base_info` 传空对象 | 补齐全部请求头，`base_info` 含 `channel_version` + `bot_agent` |
| 5 | **发送体缺完成态** | 致命 | 缺 `message_state=FINISH` 与 `run_id`，服务端视为未完成不投递 | 补齐两个字段，并按需携带令牌与运行标识 |
| 6 | 令牌失效无处理 | 高 | 错误码 `-14` 时无脑重试，持续触发风控 | 识别 `-14` → 清空游标 → 冷却 1 小时，期间零请求 |
| 7 | 仅判 `ret` 未判 `errcode` | 高 | 服务端错误走 `errcode` 字段时被漏判为成功 | `ret` 与 `errcode` 任一非 0 均判失败 |
| 8 | 连续失败无退避 | 高 | 服务端异常时高频空转 | 连续 3 次失败转 30s 长退避，平时 2s 短重试 |
| 9 | 长轮询超时硬编码 | 中 | 服务端建议值被忽略，可能过早或过晚重连 | 采纳 `longpolling_timeout_ms`，并加 120s 上限保护 |
| 10 | 无上线/下线通知 | 中 | 服务端不知道本端状态，多实例并存时状态混乱 | 启停时调用 `msg/notifystart` / `msg/notifystop` |
| 11 | 语音被整条丢弃 | 中 | 语音含服务端转写文本，原实现直接忽略导致「发语音不回复」 | 优先采用 `voice_item.text` 作正文，无转写时给线索 |
| 12 | 引用消息未解析 | 中 | 用户引用提问时模型看不到被引用内容 | 解析 `ref_msg.title` 并前置为上下文 |
| 13 | 媒体 URL 不可用 | 中 | CDN 内容为密文，原实现把 URL 直传模型 → 必然读取失败 | 能力声明改为不支持图片/文件，改为输出可读线索 |
| 14 | 无输入状态提示 | 低 | 回复期间对端看不到「正在输入」 | 拉取 `typing_ticket` 并发送/取消输入状态 |
| 15 | 停机不中断在途轮询 | 低 | 停止后仍需等满长轮询超时 | 停机时中止控制器 + 独立超时通知下线 |
| 16 | 令牌仅在内存 | 低 | 重启后历史会话无法回复 | 会话令牌与账号态一并落盘 |
| 17 | 账号删除残留附属文件 | 低 | 游标/令牌文件成为孤儿 | 删除账号时一并清理 |
| 18 | 错误分类缺失 | 低 | 网络故障与业务故障混为一谈 | 按超时/DNS/TCP/TLS 分类记录，便于定位 |
| 19 | **取码请求方法错误** | 致命 | `get_bot_qrcode` 是 **POST** 且必须带 `local_token_list` 请求体，原实现用无体 GET，服务端可能直接拒绝 | 改为 POST + 上报本机最近 10 个令牌 |
| 20 | **4 种扫码状态未处理** | 致命 | `scaned_but_redirect`（IDC 重定向）、`need_verifycode`（手机配对码）、`verify_code_blocked`、`binded_redirect`（已绑定本实例）全部落空 → 登录流程卡死或误判失败 | 全部接入状态机与面板交互 |
| 21 | 状态轮询缺 `verify_code` 参数 | 高 | 服务端要求配对数字时无法提交 | 地址构造支持该参数 + 新增 `wechatBotSubmitVerifyCode` 通道 |
| 22 | 轮询异常会中断登录 | 中 | 网关偶发 5xx 时我方抛错导致会话中断，用户需重新扫码 | 网络异常与超时一律按「仍在等待」处理 |

> 第 19~22 项是第二轮深挖才发现的 —— 首轮我读的文件不够（漏了 `login-qr.ts` / `monitor.ts` / `send.ts`），
> 导致「协议已对齐」的结论过早。**扫码登录是整个微信链路的第一道门，此前它本身是坏的。**

**未实现（明确降级而非假装支持）**：

- **媒体解密链路**（CDN 下载 + AES-128-ECB 解密 + 语音 silk 转码 + 媒体出站上传）：涉及约 8 个模块与密钥协商，��码量远超本次范围。当前把图片/视频/文件/语音统一转为**可读文本线索**交给模型，并在能力声明中标注不支持，**不投递不可用 URL**。
- **斜杠命令**（`/xxx` 直通指令）：原实现的命令表与本项目模型体系无对应关系，未引入。
- **markdown 增量过滤**：本项目出站统一走 `sanitizeChannelOutput` 脱敏 + 长度切分，不复用其流式 markdown 过滤器。

### 5.5 端到端链路（现状）

```
面板填写/扫码
  → botChannelBridgeCore.botToChannelConfig（字段映射 + 必填校验）
  → channels.channelConfig（写 SQLite agentChannel 表）
  → channels.channelConnect → startChannel → adapter.start（真实连接）
  → 入站：adapter.emitInbound → registry inboundHandler
        → botRuntimeCore 解析 bot_meta（人设/技能/白名单/工作目录）
        → SystemAiAgent.streamChat（绑定模型 + 绑定 Agent + 权限档位）
        → outboundChunkCollector 按能力分流发送
重启
  → channelAdapterRegistry.init → restorePersistedChannels → 自动重连
```

### 5.5 验证

| 层 | 套件 | 覆盖 |
|---|---|---|
| 字段映射 | `botChannelBridgeCore.test.ts` | 六平台映射、必填缺失、空白串 |
| 启动契约 | `botChannelStartupContract.test.ts` | 转换结果含适配器 `start()` 所读全部字段、白名单字段名一致、能力声明一致 |
| 启动期恢复 | `channelRestoreCore.test.ts` | SQLite 覆盖快照、停用不启动、未注册类型跳过、agentId 列优先、脏数据剔除 |
| 出站模式 | `channelOutboundModeCore.test.ts` | 能力→模式决策、`update()` 空实现渠道必须声明非流式 |
| 消息归一化 | `wechatBotCore.test.ts` | 文本/图片/文件线索、过滤自身消息、无内容不入站 |
| 二维码可扫 | `wechatBotQr*.test.ts` | 往返解码还原原文（含中文）、PNG 结构、占位范围 |

---

## 六、交付状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 一 | 修复 `bot_meta` 死数据 + `agentId` 语义错配 + 入站配置来源缺陷 + Agent 绑定与档位复用 | ✅ |
| 二 | QQ Bot 内置 | ✅ |
| 三 | 微信 WeChat 机器人内置（扫码 + 长轮询 + 独立账号态 + 互斥提示） | ✅ |
| 四 | 链路完整性（重启恢复 / 非流式出站 / 能力声明一致 / 契约测试） | ✅ |

门控结果（过滤并行在途的 `chatContextCore.ts`）：

```
tsgo -p tsconfig.main.json      → 零错误
tsgo -p tsconfig.renderer.json  → 零错误
pnpm run rules:check             → 我的文件零违规
jest（channels + ideAsync + ide/chat 相关）→ 16 套件 / 214 用例通过
eslint                          → 零问题
```

> 已知无关项：
> - `chatContextCore.ts` 为并行在途的大重写（1521 插入/30 删除），其语法错误与 22 处注释溯源违规不属于本轮改动
> - `workspaceFsRootKey.test.ts` 存在并行串扰偶发失败，单独跑 31/31 全过

---

## 七、附：仍待处理的其他半成品点

以下三点未改（超出范围），记录备查：

| 问题 | 位置 | 影响 |
|---|---|---|
| 连接测试仅支持飞书 | `botConnectivityCore.ts:110` | telegram/slack/discord/qq/wechat 一律返回「暂不支持」，但面板对这些平台都渲染了测试按钮（用户已确认后续统一处理） |
| 非 Bot 渠道的 `bot_meta` 无消费者 | `resolveChannelBotProfile` 仅在入站路径调用 | 手动创建的渠道（`accountId` 不带 `bot-` 前缀）即使塞了元数据也不会生效 |
| 飞书 `userAccessToken` 无人消费 | `bot_meta.feishuOAuth` | 面板做了 OAuth + 静默续签，但运行时无任何工具读取该 token（`ai/tools` 下无 feishu 工具），续签链路目前是空转 |
