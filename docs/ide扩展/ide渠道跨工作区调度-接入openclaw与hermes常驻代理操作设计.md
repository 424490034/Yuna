# IDE 渠道跨工作区调度 — 接入 openclaw / hermes 常驻代理操作设计

> 日期：2026-11-02
> 状态：设计定稿，待排期（一期随渠道统一规划 P0；二期依赖外部网关实施，进 Idea 工作流）
> 上游文档：
> - `docs/ide扩展/ide机器人渠道统一-旧Channels页面迁移与QQ渠道dsh继承规划.md`（渠道宿主：UI 统一 / QQ 双模式 / 验收体系）
> - `docs/ide-agent-external-gateway/solution.md`（外部智能体网关：MCP + Skill 双形态，已定稿含 tasks 草案）
> - `docs/ide扩展/ide自主任务调度器-刷站日报落地设计.md`（IDE 内核自主轮，主动推送承接方）

---

## 一、背景与问题定位

渠道机器人（QQ / 微信 / Telegram 等）收到的是**任务式消息**，理想形态是一个能「看到所有工作区、把任务分发到任意工作区会话、汇总结果回报」的常驻调度入口。但现状是：

1. ide 内核 chat 虽在主进程执行（`chatRpc.ts` 的 `dispatchChatRpcAction`），但**会话按工作区隔离**——前端触发 chat 的前提是有工作区并在其下配置会话；
2. 渠道现有落点（`ChannelTurnRunner` → 每 peer 持久线程绑定）是**静态单工作区绑定**（bot 配置的 `defaultWorkspaceRoot` / `workspaceRoots`，缺省落 `userData/yuna-channel-workspaces/<binding>` 沙箱），bot 无法跨项目干活；
3. 自研 openclaw 式「常驻总代理」（方案 B）代价评估为**大**：常驻 agent 生命周期管理 + dispatcher 工具集 + 与 ide chat 会话体系衔接 + 审批门嵌套 + 双倍 token 耗费 + 长期维护，约为复用方案的 2~3 倍工作量，且大部分是基础设施而非业务价值。

**结论：自研常驻总代理永久搁置，改走「复用用户已安装的常驻 agent 运行时」路线**——openclaw / hermes 本来就是后台常驻 agent，只要 yuna 把「操作所有工作区会话」的能力以 MCP 暴露（`ide-agent-external-gateway` 方案已定稿），它们就是现成的调度者。

## 二、目标架构：调度后端双形态

```
                        ┌─────────────────────────────────────────┐
IM 消息 → 渠道适配器 → 渠道调度层（新增 dispatchBackend 选择）        │
                        │                                         │
        ┌───────────────┴────────────────┐                        │
        ▼ 内置（builtin，默认）            ▼ 外部（external，进阶）   │
  ChannelTurnRunner               openclaw / hermes（用户已装，常驻）│
  静态绑定工作区                    │ 调 yuna-ide-agent MCP          │
  按轮无头执行                      │  workspace_get / thread_list    │
        │                          │  chat_send / chat_status        │
        │                          │  chat_gate_respond（门回执）     │
        │                          ▼                                │
        │                ide-agent-external-gateway（/agent-api）    │
        │                          │ 隐藏 openclaw-editor surface     │
        │                          ▼                                │
        └────────────► ide 内核各工作区会话（按 thread 隔离）          │
                                        │                           │
                                   回复取回 → 渠道适配器 → 回发 IM    │
                        └─────────────────────────────────────────┘
```

| 后端 | 语义 | 适用场景 | 依赖 |
|---|---|---|---|
| **builtin（默认）** | 静态绑定工作区，按轮无头执行 | 简单对话、单项目助手、一期基线 | 无（现有链路） |
| **external（进阶）** | 消息转发给 openclaw / hermes 常驻代理，由其经 MCP 派发任意工作区会话并汇总回报 | 跨项目任务分发、「帮我在 A 跑测试并把结果写进 B」类指令 | `ide-agent-external-gateway` 已实施 + 用户已安装 openclaw / hermes |

## 三、与既有方案的衔接关系

| 既有方案 | 本设计中的角色 |
|---|---|
| `ide-agent-external-gateway/solution.md` | **上游能力提供方**：MCP 工具契约（workspace_get / thread_list / thread_messages / chat_send / chat_status / chat_gate_respond）、/agent-api 鉴权、隐藏 surface、事件外发通道全部由其落地；本设计是它的消费方之一 |
| `ide自主任务调度器-刷站日报落地设计.md` | **主动推送合流点**：调度器产出的自主任务经「调度层」分发（builtin 推渠道 / external 交 openclaw 派发），补齐渠道主动消息能力 |
| `ide机器人渠道统一-旧Channels页面迁移与QQ渠道dsh继承规划.md` | **渠道宿主**：一期真实闭环（其 3.6 / 8.3）是本设计 builtin 路线的验收基线；QQ 双模式（官方 / OneBot）与本设计的调度后端正交（两种 QQ 接入形态都可选择任一调度后端） |

## 四、分期操作计划

### 一期（随渠道统一 P0，不含本设计新代码）

- 不依赖外部网关。以 builtin 无头轮完成渠道真实闭环（渠道规划文档 3.6 / 8.3 硬门槛：至少一个渠道真实凭据端到端）。
- 真实测试同时验证落脚点四件套（无头轮 / 线程绑定 / 工作区沙箱 / 虚拟窗口身份）在真实场景成立，暴露的缺陷必须修复。

### 二期 A：实施 ide-agent-external-gateway

- 按其 `openspec/changes/ide-agent-external-gateway/tasks.md`（Phase 0~7）执行，走 Idea 工作流。
- 验收以其 AC-1~AC-8 为准（含超 2 万字符完整正文、隐藏窗口关闭即中止）。
- **本设计不重复其范围**，只消费其产物：/agent-api MCP 端点 + 隐藏 surface + 事件外发通道。

### 二期 B：渠道调度后端接入（本设计的实现主体）

1. **配置扩展**：渠道配置（`bot_meta`）新增 `dispatchBackend: 'builtin' | 'external'`（默认 `builtin`）；`external` 下可配置目标运行时（openclaw / hermes，自动探测已安装者）。
2. **转发桥**：external 模式下，ChannelTurnRunner 不再直接 `chat:send`，改将整理后的消息转发给目标运行时（openclaw 经 gateway 的会话 followup 语义；hermes 经其接入点），并携带 peer 上下文（channelType / chatId / 发送者）。
3. **会话映射**：peer ↔ 外部会话映射复用 `ChannelThreadBindingStore` 的持久化范式（新增 external 侧会话 id 字段），重启恢复。
4. **结果回传泵**：订阅外部会话轮次完成事件（external gateway 的事件外发通道）→ `thread_messages` 取末条 assistant 正文（权威，非 WS 流）→ 渠道适配器发送。轮询退避 + 事件辅助（solution.md §8.2 口径）。
5. **门回执**：外部轮次的工具审批经 `chat_gate_respond` 转回 IM（复用渠道规划 P1 模式 A 的「审批卡片转发」语义；模式 B OneBot 可用内联按钮）。
6. **UX**：机器人配置卡新增「调度后端」选择；选 external 时检测目标运行时——未安装则提示并给出安装指引，允许回落 builtin；隐藏窗口关闭导致外部会话中止时，渠道侧收到通知并回发一条说明消息。
7. **降级**：external 运行时不在线 / 转发失败 → 明确回执 IM（不静默），并按配置回落 builtin 或等待。

### 三期（可选）：与自主调度器合流

- 调度器自主轮产出（日报 / 任务结果）→ 调度层分发：builtin 直接推渠道；external 交 openclaw 派发多步任务 → 渠道回报。补齐渠道主动消息与多步任务能力。

## 五、渠道侧模块设计（二期 B 明细）

| 模块 | 位置 | 职责 | 形态 |
|---|---|---|---|
| `botDispatchCore` | `nodeServer/server/channels/` | 调度后端解析纯核心：读 `dispatchBackend`、探测目标运行时、路由决策；无 IO 可单测 | 纯函数核心 |
| `externalDispatchBridge` | `nodeServer/server/channels/` | openclaw / hermes 转发桥：消息整形、peer 上下文注入、外部会话 followup | 适配器层 |
| peer 会话映射扩展 | `channels/threads/`（复用 `ChannelThreadBindingStore`） | 绑定结构新增 external 会话 id 与运行时类型字段；持久化与恢复语义不变 | 存储扩展 |
| `replyPump` | `nodeServer/server/channels/` | 结果回传泵：订阅外部轮次完成 → 取权威正文 → 出站发送（复用 `OutboundChunkCollector` 分段） | 服务 |
| 门回执桥 | `nodeServer/server/channels/` | 外部工具审批 ↔ IM 卡片（文案按钮 / OneBot 内联按钮）双向转换 | 服务 |
| 配置卡扩展 | `SettingsBotsPanel` | 「调度后端」选择、运行时探测提示、降级说明；沿用 `--void-*` 主题与 Modal 挂载规则 | 渲染层 |

## 六、验收

### 一期

- 渠道规划文档 8.1（CDP 验收）+ 8.3（真实链路硬门槛）全量通过，builtin 路线。

### 二期新增：external 调度者链路验收

| 步骤 | 操作 | 断言 |
|---|---|---|
| 1 | 面板将某 bot 调度后端切为 external | 运行时探测提示正确（已装/未装两分支） |
| 2 | IM 发「列出我的工作区」 | 回复含 IDE 全部工作区清单（经 `workspace_get`） |
| 3 | IM 发「在 <项目A> 跑 <任务> 并把结果整理给我」 | openclaw/hermes 经 `chat_send` 在项目 A 会话执行；IDE 内对应线程可见该轮次 |
| 4 | 触发工具审批门 | IM 收到审批卡片；回复选择后任务继续（`chat_gate_respond` 回执闭环） |
| 5 | 任务完成 | IM 收到权威正文（非截断流）；分段正确 |
| 6 | 关闭隐藏窗口 | 外部会话中止 + IM 收到中止说明（不裸奔宿主） |
| 7 | 停掉 openclaw/hermes | IM 收到明确失败回执；按配置回落 builtin 或等待 |
| 8 | 重启应用 | peer 会话映射恢复；IM 继续对话上下文连续 |

### 压测补充

- 轮询风暴防护：external 轮次密集时段退避轮询不打爆 /agent-api。
- 超时语义：外部轮次超时的 IM 侧回执与渠道规划 `CHANNEL_TURN_TIMEOUT` 语义对齐。

## 七、风险与对策

| 风险 | 等级 | 对策 |
|---|---|---|
| 上游方案（external gateway）未实施，二期 B 被阻塞 | 高 | 严格分二期：一期 builtin 独立交付，不依赖上游；二期 A 单独排期 |
| 外部轮次结果不完整 / 只拿到流片段 | 高 | 强制 `thread_messages` Node API 为正文源，WS 仅作过程信号（solution.md 硬约束沿用） |
| peer ↔ 外部会话映射漂移（外部会话被 /new 重置） | 中 | 映射校验 + 失配时重建并回执；TTL/LRU 沿用绑定存储语义 |
| 门回执丢失导致任务挂死 | 高 | 成对交付 + 超时回执（solution.md §11 边界沿用）；IM 侧提供「取消任务」命令 |
| 双运行时 token 成本（openclaw 调度轮 + 工作区执行轮） | 中 | external 定位为进阶功能默认关闭；文档标注成本特征 |
| 隐藏窗口身份污染 | 高 | 完全复用 solution.md §6.5 核对清单与实机验收，不另起炉灶 |
| openclaw / hermes 版本演进破坏对接 | 中 | 转发桥按 MCP 标准接口对接（不耦合各运行时内部）；探测与降级兜底 |

---

## 八、渠道连接层归属查证（2026-11-02）

> 衍生问题：接入外部常驻代理后，「渠道开发」是否还有必要？结论：**自研范围大幅收窄，但不归零**。以下为逐渠道查证结果。

### 8.1 OpenClaw 渠道能力（官方 + 本项目已集成）

- **官方渠道**（docs.openclaw.ai）：Telegram（核心自带）、iMessage、Discord、Slack、WhatsApp、Matrix、Microsoft Teams、IRC、Google Chat、**QQ Bot**（官方 qqbot 插件 / @tencent-connect/openclaw-qqbot，C2C + 群@ + 频道）、Signal、Zalo；群组规则在 Discord / iMessage / Matrix / Teams / QQ Bot / Signal / Slack / Telegram / WhatsApp / Zalo 统一生效。
- **本项目已集成的渠道插件**（`openclaw/utils/plugin-install.ts`，即 B 体系）：内置 qqbot / discord / telegram（OpenClaw 3.22+ bundled）+ 外装 `@larksuite/openclaw-lark`（飞书）、`@tencent-weixin/openclaw-weixin`（微信）。
- **OneBot v11（QQ 个人号）**：官方无；社区存在 `constansino/openclaw_qq`（OneBot v11 反向 WS，NapCat / Lagrange，wsUrl + accessToken + requireMention + admins + allowedGroups）与 codeclaw 等，**成熟度未验证**。

### 8.2 Hermes（NousResearch hermes-agent）渠道能力

- **Messaging Gateway**（单常驻进程，文档明确）：Telegram、Discord、Slack、WhatsApp、Signal、SMS、Email、Home Assistant、Mattermost、Matrix、钉钉、飞书/Lark、企业微信、**微信（Weixin）**、iMessage（BlueBubbles）、**QQ（QQ Bot 官方接口）**、腾讯元宝、Microsoft Teams、LINE、ntfy、浏览器、任意 OpenAI 兼容前端（API server）。
- Gateway 内建会话管理与 **cron 定时任务**、语音消息——常驻语义完整。
- **OneBot v11：未见**。
- 本项目对 hermes 的现有集成形态为 CodeCli 的 `hermes-agent`（pipx，Python 编码代理 + Web Dashboard + ACP），messaging gateway 属同一包的能力。

### 8.3 渠道归属矩阵（查证结论）

| 渠道 | OpenClaw | Hermes | yuna 自研现状 | 归属建议 |
|---|---|---|---|---|
| Telegram | ✅ 内置 | ✅ | ✅ telegraf（未实战） | 一期自研跑真实闭环（已定）；长期可切外部 |
| QQ 官方平台 | ✅ 内置插件 | ✅ | ✅ 手写 ws（未实战） | 自研模式 A 增强价值下调——优先评估直接用 openclaw 渠道插件（安装管理基建已存在） |
| **QQ OneBot 个人号** | ⚠️ 社区 openclaw_qq / codeclaw（未验证） | ❌ | ❌（P1 模式 B 计划） | **P1 模式 B 动工前先试用社区 openclaw_qq**：NapCat + openclaw 常驻下白嫖能力，不满足（成熟度/可控性/深度定制）再自研 OneBotAdapter |
| 微信 | ✅ 插件 | ✅ Weixin | ✅ iLink 长轮询 | 一期自研（私聊基线，扫码链路已具备）；长期观察外部成熟度 |
| 飞书 | ✅ 插件 | ✅ | ✅ lark SDK | 一期自研可选；openclaw 插件现成 |
| Discord / Slack | ✅ | ✅ | ✅ | 决策 #1 已砍，不再投入 |
| 主动消息 / 群管 / 玩法 | ✅（gateway 常驻 + 群组规则） | ✅（cron） | ❌ | P3 路线（外部渠道）天然补齐 |

### 8.4 修正后的结论

1. **官方协议类渠道的连接层，openclaw + hermes 已全覆盖**——自研适配器的长期定位收窄为「builtin 轻量基线 + 外部不可用时的兜底」，不再追求每个平台自研对标。
2. **OneBot 个人号是唯一仍需自研评估的形态**，但动作顺序改为：先低成本试用社区 openclaw_qq（NapCat + openclaw 常驻）→ 能力/成熟度不达标 → 再立 P1 模式 B（OneBotAdapter）。dsh-qq-onebot-bridge 的语义清单（白名单 fail-closed、写动作闸门、媒体落盘等）转为自研时的设计输入与社区插件的评估清单。
3. **yuna 真正不可替代的自研部分**：external gateway 本身（把 IDE 全工作区会话暴露为 MCP）+ 渠道侧 bot_meta / 无头门 / 真实测试体系——这是「渠道 ↔ IDE」的语义粘合层，任何外部渠道都替代不了。
4. P3 路线（openclaw 渠道 + MCP）的接入基建**已部分存在**：B 体系的插件安装管理（plugin-install.ts）即渠道插件的安装/升级通道；剩余缺口是把 openclaw 渠道状态纳管进 yuna 面板与 bot_meta 语义打通（独立小立项，维持决策 #8 现状不动为前提）。
