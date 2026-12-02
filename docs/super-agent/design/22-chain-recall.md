# 22 链式召回与上下文组织

> 覆盖 solution.md：8.4 Inline & Spill 与链式召回、6.5 Main Session 记忆
> 原型依据：`proto:src/app/resources.ts`、`proto:src/app/cards.ts`

## 1. 采用什么设计

**上下文窗口当 Cache 管理：卡片只给 ID + 摘要（Inline），全文留在窗口外按需读取（Spill）；每次读取的结果又内联下一跳 ID，形成链式召回。**

```
模型当前上下文
  ┌────────────────────────────────┐
  │ 工单卡片：                      │
  │   id: T-001                    │
  │   标题: 修复登录按钮样式         │
  │   阶段: working                │
  │   trigger: #trg-88  ← 下一跳   │
  │   threads: #th-12, #th-19 ←    │
  └────────────────────────────────┘
              │ 模型调 orchestrator_read
              ▼
  ┌────────────────────────────────┐
  │ ticket/T-001 的完整内容          │
  │   + 内联它关联的 decision id     │  ← 又一批下一跳
  │   + 内联 assignment id 列表      │
  └────────────────────────────────┘
```

## 2. 采用什么方案

### 2.1 原型实测的截断数值

| 位置 | 上限 | 出处 |
|---|---|---|
| 文本预览（通用） | **160 字符** | `proto:src/app/cards.ts#L8` |
| Input 文本预览 | `INPUT_TEXT` 常量 | `#L45` |
| Report 摘要预览 | **100 字符** | `#L50` |
| 卡片内关联工单 | **最多 8 个** | `#L95` |
| 分页大小 | `size` 参数控制 | `#L53`、`#L89` |

```ts
/** 压平空白并截断到 160 字符 */
export function preview(text: string): string {
  return text.replace(/\s+/g, ' ').slice(0, 160)
}
```

出处：`proto:src/app/cards.ts#L8`。

### 2.2 资源命名规范（链式召回的骨架）

原型定义了约 20 个资源路径，形成一张引用图：

| 资源 | 内容 | Executor 可读 |
|---|---|---|
| `tickets` | 工单卡片，最新优先 | 否 |
| `triggers` | Trigger 卡片 + 去向 | 否 |
| `threads` | 已订阅 Thread + 标签 + 当前评估 + 轮询错误 | 否 |
| `thread/<key>` | 单个 Thread：标签、链接、工单、最新 Decision、Trigger | **是** |
| `decisions` / `decision/<id>` | Decision 及审计 | 否 |
| `ticket/<id>` | 工单卡片 + Trigger + Decision + Thread + 派工 + Input | **是** |
| `ticket/<id>/assignment[s]` | 派工文本 / 派工列表 | **是** |
| `ticket/<id>/inputs` | Input 列表 | **是** |
| `ticket/<id>/result` | 最新报告 | **是** |
| `ticket/<id>/transcript` | Executor 会话消息 | **是** |
| `ticket/<id>/message/<n>` | 单条消息 | **是** |
| `trigger/<id>` | Trigger 文本 + 去向 + 被回复消息 + 相邻消息 | **是** |
| `settings` / `settings/<block>` | 设置 | 否 |
| `prompts` / `prompts/<rev>` | 提示词版本 | 部分是 |

出处：`proto:src/app/resources.ts#L24-L50`。

**命名规律**：`<类型>/<id>[/<子资源>[/<子 id>]]`。每一层都可独立召回。

### 2.3 两阶段注入：卡片 → 全文

```
阶段一（自动注入）：
  候选卡片 = trigger 摘要 + thread 标签 + 相关工单 id（≤8 个）
  → steer 进 Main Session

阶段二（按需召回）：
  模型调 orchestrator_read('ticket/T-001')
  → 返回工单卡片 + 内联 decision id / assignment id
  → 模型再调 orchestrator_read('ticket/T-001/assignments')
```

**关键**：阶段一不含任何全文，只有 ID 与摘要；阶段二的每次返回都**再内联下一批 ID**。

### 2.4 分页防止单次溢出

```ts
export function newestPage<T, L>(items: readonly T[], offset: number, size: number,
  line: (item: T) => L, next: string) { ... }

export function textPage(resource: string, text: string, offset: number, limit: number) { ... }
```

出处：`proto:src/app/cards.ts#L53`、`#L89`。

长文本（如 transcript）按 `offset` + `limit` 分页，每次只返回一页。

### 2.5 Thread 上下文读取（局部性利用）

```ts
interface ContextPart {
  messages: ContextMessage[];
  next?: string;
  body: Record<string, unknown>;
  status?: string;
}

type ContextPartName = 'thread' | 'root' | 'parent';
```

出处：`proto:src/sources/kind.ts#L62-L63`。

| 部分 | 含义 | 局部性依据 |
|---|---|---|
| `thread` | 该 Thread 的消息（分页） | 同一讨论 |
| `root` | 话题根消息 | 起源 |
| `parent` | 被回复的那条 | 直接因果 |

**为什么是这三个**：τemporal 与 causal 局部性的两个方向——「同一串的近期消息」与「直接前驱」。

### 2.6 文本缓存

```ts
// Runtime 内持有
private readonly sourceLinks = new TextCache(200_000)
```

出处：`proto:src/app/runtime.ts#L77`。

200KB 的文本缓存，避免反复解析同一来源的链接。

## 3. 为什么这样设计

### 3.1 为什么要「少注入」

文章原文：

> 注入过多会挤占窗口、稀释模型注意力，注入过少又会迫使模型反复调用工具读取，增加执行步数。**浪费上下文窗口，就是浪费模型的智能。**

原型的取舍明显偏向「少注入」：卡片只有 ID + 160 字摘要，宁可让模型多调一次 `orchestrator_read`。

**为什么偏向少**：Main Session 每轮要处理多个候选，每个候选的上下文都会累积。如果每个候选都带全文，3 个候选就可能撑爆窗口。

### 3.2 为什么每次返回要内联下一跳 ID

这是链式召回的核心机制。如果返回内容不含 ID，模型就无法继续深入，必须重新从头搜索。

内联 ID 后，模型可以：

```
当前消息 → 所属 Thread → 该 Thread 的工单 → 该工单关联的另一个评审 Thread
```

逐跳展开，每跳只需一次工具调用。

### 3.3 为什么 160 字这个量级

160 字约等于：

- 一条 IM 消息的典型长度
- 一个 GitHub 评论的开头一句半
- 一个工单标题 + 一句描述

足够让模型判断「这条是否相关」，不足以让它误以为已经掌握全文。

### 3.4 为什么关联工单限 8 个

如果一张工单关联了 30 个工单，全部内联会占满上下文。限 8 个后：

- 上下文可控
- 超出部分可通过 `tickets` 资源另行召回

### 3.5 为什么用资源路径而非扁平参数

`ticket/<id>/transcript` 这种路径表达了三层关系（工单 → 子资源 → 具体项）。相比 `get_transcript(ticketId)` 这类扁平接口：

- 路径本身就是引用图的一部分
- 模型看到路径就知道还能往下走
- 新增子资源不影响已有调用

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 窗口不爆 | 卡片只占少量 token |
| 召回精准 | 按需读取，不读无关内容 |
| 可逐跳深入 | 每次返回内联下一跳 |
| 长内容可读 | 分页机制 |
| 局部性利用 | thread/root/parent 三向 |
| 缓存复用 | 文本缓存 200KB |

## 5. 与 solution.md 的一致性

solution.md 8.4 描述的三个操作，在原型中的对应：

| solution.md | 原型实现 |
|---|---|
| Inline：近期可能用到的信息直接内联 | 卡片内联 ID + 160 字摘要 + 关联工单（≤8） |
| Spill：超预算内容留窗口外，只留引用 | `orchestrator_read` 按需读取，长文本分页 |
| 链式召回：每次召回内联下一跳 ID | 资源路径体系 + 每层返回下一跳 ID |

**完全一致**，且原型的实现比文章描述更具体（给出了具体数值与资源清单）。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 资源路径体系 | 有 `resource://` 协议（见 project_memory） | **复用**，扩展为工单/Thread/Trigger 路径 |
| 卡片截断（160/100） | 有工具输出截断（50KB/3000 行） | **新增** 卡片级截断（更小的阈值） |
| 分页召回 | 无 | **新增** |
| thread/root/parent 上下文 | 无 | **新增** |
| 文本缓存 | 无 | **新增** |
| orchestrator_read 工具 | 有 `read_file` 等 | **新增** 领域资源读取工具 |

**Yuna 已有优势**：项目已有 `artifact://` 与 `skill://` 协议，且记忆中有「工具输出超过 50KB/3000 行时存至 artifact:// 可回读路径」的机制。这与 Spill 思想同源，只需把阈值体系分层（卡片 160 字 / 工具输出 50KB）。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 注入量 | 少（ID + 摘要） | 多（带全文） | 多候选会撑爆窗口 |
| 摘要长度 | 160 字 | 更长 | 足够判断相关性即可 |
| 关联内联 | 限 8 个 | 全部 | 上下文可控 |
| 召回方式 | 资源路径 | 扁平接口 | 路径本身即引用图 |
| 长文本 | 分页 | 截断后丢弃 | 模型可能需要完整内容 |
