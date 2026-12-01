# 48 多信道交互规范

> 覆盖文章 4.2 节「多信道交互」。
> 此前散落在 [13-sessions-prompts.md](13-sessions-prompts.md) 的 Communication 段与 [09-outbox.md](09-outbox.md) 的长度限制，本篇统一讲清「按信道定制输出」的机制。
> 原型依据：`proto:prompts/team/communication.md`、`proto:prompts/replies.md`、`proto:src/app/outbox.ts`

## 1. 采用什么设计

**双层架构已把「冗长推理」隔离在 Worker 内部；在此之上，每条对外消息按信道类型匹配信息密度——IM 低打扰、异步信道高密度——而规范由提示词声明、由代码守卫兜底。**

```
Worker 推理 + 工具调用
   │  （不出 Worker）
   ▼
Main Session / Outbox 决定对外发什么
   │
   ├─ IM 信道（Feishu / QQ / …）
   │    轻量、低打扰、≤100 词、只问直接问题、只给简短结论
   │
   └─ 异步信道（GitHub PR / Issue / 邮件 / 文档）
        结构化、高密度：背景 / 改动 / 验证 完整写
```

出处：文章 4.2 节。

**文章的两条原则**：

| 信道 | 侧重 | 文章给出的硬规定 |
|---|---|---|
| IM 等即时通讯 | 低打扰的轻量沟通，「像人类同事一样只在需要决策或验收时发通知」 | 单次回复不超过 100 词 |
| GitHub、邮件、文档 | 结构化、高信息密度的异步交付 | PR 按项目规范写完整背景、改动说明、验证结果 |

## 2. 采用什么方案

### 2.1 信道类型枚举

```ts
type ChannelKind = 'im' | 'async'   // 异步信道

interface Channel {
  kind: ChannelKind
  /** Source 自己声明；一个 Source 可有多种 Channel（如 GitHub 的 PR 评论 vs PR 描述） */
  maxWords?: number
}
```

| Source | Channel | kind |
|---|---|---|
| Feishu 群消息 | 群消息 | `im` |
| Feishu 话题 | 话题回复 | `im` |
| GitHub PR | PR 评论 | `im`（评论是对话） |
| GitHub PR | PR 描述（body） | `async` |
| GitHub Issue | Issue 正文 / 评论 | `async` / `im` |
| IDE 对话面板 | 会话消息 | `im` |

**关键判断**：「PR 评论」是 `im` 而「PR 描述」是 `async`。同一 Source 的不同 Channel 密度不同——评论是对话，描述是交付物。

### 2.2 100 词上限的实现（代码守卫）

原型 `proto:prompts/replies.md` 的约束由 Outbox 在发送前检查：

```ts
// Outbox 发送前
const limit = channel.maxWords ?? (channel.kind === 'im' ? 100 : undefined)
if (limit && countWords(text) > limit) {
  // 不是截断（截断会丢意思），而是打回让 Main Session 重写
  return { refused: `reply exceeds ${limit} words for ${channel.kind}` }
}
```

**为什么打回而非截断**：截断可能把「结论」截掉只留「背景」。打回让模型重新组织，是一次额外推理但保证语义完整。

**词数计算**：英文按空白分词；中文按字符数 / 1.5 折算（一个中文字约 1.5 个英文词的信息量）。原型用 `text.split(/\s+/).length`，Yuna 需扩展中文支持。

出处：`proto:src/app/outbox.ts`（发送前校验）、`proto:prompts/replies.md`（IM 简短规则）。

### 2.3 三类消息的信道规则

| 消息类型 | 目的 | IM | 异步信道 |
|---|---|---|---|
| **确认（ack）** | 告诉人「已接单」 | 必须，一句话 | 必须，可附范围说明 |
| **提问（human_action）** | 需要人决策 | **只问直接问题**，一个问题 | 可附背景 |
| **结果（ready）** | 交付 | 简短结论 + 链接 | 完整交付物 |
| **进展（progress）** | — | **不发** | **不发** |
| **blocked / failed** | 需要人修 | 简短说阻碍 | 可附失败输出 |

**「进展不发」是硬规则**：文章「像人类同事一样只在需要决策或验收时发通知」。进展信息留在工单上，面板可看。

### 2.4 异步信道的交付结构

GitHub PR 描述的固定结构（原型 `proto:prompts/team/delivery.md`）：

```markdown
## 背景
<问题是什么、从哪个 Trigger 来>

## 改动
<做了什么、为什么这样做>

## 验证
<跑了哪些测试、结果>

---
This is by an automated agent, not a human.
```

**末尾声明是原型默认要求**（`proto:docs/004-prompts.md` 的 Communication 段）：

> 每条 GitHub 消息的开头声明（默认「This is by an automated agent, not a human」）

**为什么**：让评审者一眼知道这是 Agent 产出，调整评审预期。

### 2.5 规范的声明位置：团队段 Communication

原型把信道规范放在提示词的三个团队段之一（[13-sessions-prompts.md](13-sessions-prompts.md) 第 5 节）：

```markdown
<!-- prompts/team/communication.md -->

## 何时给人发消息
- 只在需要决策或验收时
- 普通进展不发

## IM 消息
- 单次不超过 100 词
- 只问直接问题
- 给简短结论

## GitHub 消息
- 开头声明「This is by an automated agent, not a human」
- PR 描述按 背景/改动/验证 结构
- 评审评论逐条回应

## 评审机器人
- 列出哪些账号是自动评审（如 codecov-bot），它们的评论不当作人的反馈
```

**为什么放团队段而不是内置**：不同团队的信道习惯不同（有的群允许长消息，有的 PR 要附截图）。团队可覆盖。

**代码守卫与提示词的分工**：

| 层 | 负责什么 | 例子 |
|---|---|---|
| 提示词（Communication 段） | 风格、语气、结构 | 「只问直接问题」「PR 分三段」 |
| 代码守卫（Outbox） | 硬上限 | 100 词、必带声明 |

提示词管「怎么写好」，代码管「不能超」。

### 2.6 回复目的决定路由（reply purpose）

原型 `orchestrator_reply` 工具按 `purpose` 分流：

| purpose | 去哪 |
|---|---|
| `acknowledge` | 发起 Trigger 所在 Channel |
| `answer` | `question_for_trigger_id` 指向的 Channel |
| `result` | 工单的主 Channel（通常是发起 Trigger 的） |
| `ask` | 同 answer |

**跨信道禁止**：提问必须在提问者发言的那个 Channel 回答，**不能**在 IM 问、去 GitHub 答。

出处：`proto:src/app/tools/executor.ts` 的 `orchestrator_report` 描述。

## 3. 为什么这样设计

### 3.1 为什么不让 Worker 直接对外说话

文章 2.2 节：「Worker 不会直接与人类交互，其推理过程和工具调用不会直接输出到外部信道……避免多个会话各自回复带来的混乱」。

如果 Worker 直接发言：

- 三个 Worker 在同一群各说各的，人分不清谁是谁
- Worker 的推理冗长，IM 里刷屏
- 无法统一执行 100 词上限

Main Session / Outbox 统一出口后，所有对外消息过同一套规范。

### 3.2 为什么 IM 是 100 词

文章：「我们验证过的一条简单有效的硬性规定是单次回复不超过 100 词」。

100 词约等于：一条手机屏幕不滚动就能读完的消息。超过这个长度，人在群里就会「稍后再看」，而「稍后」往往等于「不看」。

### 3.3 为什么 PR 评论是 IM 而 PR 描述是异步

| 维度 | PR 评论 | PR 描述 |
|---|---|---|
| 阅读场景 | 评审中即时看 | 打开 PR 时通读 |
| 期待 | 对话式、针对某一行 | 完整交代 |
| 长度容忍 | 低 | 高 |

混用会出现：PR 描述只有一句话（评审者看不懂为什么改），或评论写 500 字（刷屏）。

### 3.4 为什么进展不发

「像人类同事一样」——同事不会每 5 分钟在群里说「我还在改第 3 个文件」。

进展在工单上，面板可查。人想知道时去看，不想知道时不被打扰。

### 3.5 为什么超限打回而非截断

见 2.2。截断丢结论；打回让模型重新组织，是一次额外推理但语义完整。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 不刷屏 | Worker 推理不出 Worker |
| IM 可读 | 100 词上限 |
| 交付完整 | PR 结构化 |
| 身份透明 | 自动声明 |
| 团队可调 | Communication 段可覆盖 |
| 硬上限可靠 | 代码守卫 |

## 5. Yuna 落点

| 文章/原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| ChannelKind 枚举 | 渠道适配器有类型 | **新增** `im` / `async` 二分 |
| 100 词上限（含中文） | 无 | **新增**：Outbox 发送前校验 |
| 超限打回 | 无 | **新增** |
| 进展不发 | 现有渠道会推送进展 | **改造**：只推 ack / answer / result / blocked |
| PR 描述结构 | 无 | **新增**（提示词 Communication 段） |
| 自动声明 | 无 | **新增** |
| reply purpose 路由 | 无 | **新增** |
| 跨信道禁止 | 无 | **新增**（错误码 `crossChannel`） |

**Yuna 现状提醒**：project_memory 记录渠道有「分段推送 / 整段推送」策略。新方案的分段推送应与 100 词上限协调——分段推送是「一条长消息拆几条发」，仍受总长限制。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 对外出口 | 统一经 Main Session / Outbox | Worker 直接发言 | 避免混乱，统一规范 |
| IM 上限 | 100 词 | 无限制 | 文章验证过的硬规定 |
| 超限处理 | 打回重写 | 截断 | 截断丢结论 |
| 词数计算 | 英文分词 + 中文折算 | 只数空白 | 中英混排 |
| PR 评论分类 | IM | 异步 | 评论是对话 |
| 进展 | 不发 | 发 | 像人类同事 |
| 规范位置 | 团队段可覆盖 | 内置固定 | 团队习惯不同 |
