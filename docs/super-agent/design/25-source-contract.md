# 25 Source 接口契约

> 覆盖 solution.md：3.6 渠道与外部接入、5.3 Source 模块
> 原型依据：`proto:src/sources/kind.ts`、`proto:src/sources/host.ts`、`proto:docs/008-cookbook.md`

## 1. 采用什么设计

**Source = 一个 kind（可复用实现）+ 一个 instance（一次配置）。kind 声明配置 schema、UI 字段、策略分片、渠道适配、Thread 上下文读取五件事。**

```
SourceKind<C>
  ├── 身份：kind / title / description
  ├── 配置：schema（zod）+ fields（UI 表单）
  ├── 事实：facts（只读展示）
  ├── 健康：health（健康项声明）
  ├── 策略：policy（白名单 + admission 行 + 可选的成员同步）
  ├── 渠道：channel（allowed / send / link）
  ├── 上下文：threadContext（读取周边消息）
  ├── 环境：environment（注册执行变量）
  └── 轮询：poll（读位置推进）
```

出处：`proto:src/sources/kind.ts`、`proto:docs/007-architecture.md#Sources`。

## 2. 采用什么方案

### 2.1 核心接口（照录）

```ts
export interface SourceKind<C> {
  /** 唯一标识 */
  kind: string;
  /** 显示名（双语） */
  title: Localized;
  /** 描述（双语） */
  description: Localized;
  /** 配置校验 */
  schema: z.ZodType<C>;
  /** UI 表单字段 */
  fields: FieldSpec[];
  /** 派生事实（只读展示） */
  facts?: (config: C, ...) => ...;
  /** 健康项声明 */
  health?: ...;
  /** 策略分片（可选） */
  policy?: SourcePolicyPart<P>;
  /** 渠道适配（可选） */
  channel?: SourceChannel<C>;
  /** Thread 上下文读取（可选） */
  threadContext?: ThreadContext<C>;
  /** 执行环境变量（可选） */
  environment?: ...;
  /** 显示名刷新（可选） */
  refreshLabels?: ...;
  /** 搜索（可选） */
  find?: ...;
}
```

出处：`proto:src/sources/kind.ts`。

### 2.2 配置字段类型（五种）

```ts
export type FieldSpec =
  | FieldBase & { type: 'switch' }
  | FieldBase & { type: 'select'; options: { value: string; label: Localized }[] }
  | FieldBase & { type: 'number'; min: number; max: number }
  | FieldBase & { type: 'text'; pattern?: string; readonly?: boolean; choose?: Localized }
  | FieldBase & { type: 'fact'; settings?: 'deployment' }
  | FieldBase & { type: 'rows'; columns: [...] }
```

出处：`proto:src/sources/kind.ts#L16-L22`。

**`advanced?: true`** 标记：折叠到卡片的「Advanced」区域（如轮询间隔这类少改的项）。

**为什么只有五种**：够用且不失控。复杂结构用 `rows`（记录列表，按第一列做键）。

### 2.3 渠道适配三方法

```ts
export interface SourceChannel<C> {
  /** 是否还能向该地址回复；无此方法则全部允许 */
  allowed?(address: Record<string, string>, config: C): boolean;

  /** 按 ID 幂等发送；目标会话不再接收时返回 'gone' */
  send(host: Pick<SourceContext, 'commands'>, message: OutboundMessage): Promise<'sent' | 'gone'>;

  /** 返回地址的 URL 与标签 */
  link(address: Record<string, string>, links: ChannelLinks): ChannelLink;
}
```

出处：`proto:src/sources/kind.ts#L46-L56`。

**`send` 的三个返回值语义**（关键）：

| 返回 | 含义 | Outbox 行为 |
|---|---|---|
| `'sent'` | 成功 | 结算回执 |
| `'gone'` | 会话已永久不可达 | **丢弃**消息，记 `channelGone` |
| `throw` | 暂时失败 | 退避重试 |

**幂等要求**（`proto:docs/008-cookbook.md#Idempotent sends`）：

> A send may fail after the remote service received it, so retries must not duplicate messages. Use `message.id` as an idempotency key.

### 2.4 Thread 上下文读取

```ts
export interface ThreadContext<C> {
  /** Trigger 自身消息在该 Thread 中的 ID */
  messageId(trigger: Trigger): string;

  /** 读一页：thread（首页）/ root（话题根）/ parent（被回复的消息） */
  read(commands: Commands, trigger: Trigger, part: ContextPartName,
       cursor: string | undefined, config: C): Promise<ContextPart>;

  /** 从消息文本提取图片 key */
  image?(...): ...;
}

export interface ContextPart {
  messages: ContextMessage[];
  next?: string | undefined;
  body: Record<string, unknown>;
  status?: string;
}

export interface ContextMessage {
  id: string;
  from: string;
  at: string;
  text: string;
  bot?: true;           // 非人发送者
  deleted?: true;
  reply_to?: string;
  url?: string;
  path?: string;
  line?: number;
}
```

出处：`proto:src/sources/kind.ts#L57-L70`。

**为什么 `bot?: true`**：assessment 需要知道「这条消息是否来自机器人」。机器人消息永远不会单独构成 explicit 授权。

### 2.5 策略分片（Source 的 Policy 部分）

```ts
export interface SourcePolicyPart<P> {
  /** 校验本 Source 的策略部分（含 allowed 白名单） */
  schema: z.ZodType<P>;
  /** 策略部分的表单字段；第一个是 allowed */
  fields: FieldSpec[];
  /** 描述什么算「寻址到 Agent」 */
  explicit: Localized;
  /** 未列出的人/机器人的回退显示名 */
  unnamed?: { person: Localized; bot: Localized };
  /** 该配置下的接收范围行（对应 admission 表的行） */
  rows?(config: Record<string, unknown>): AdmissionRowView[];
  /** 可选的外部名册同步（如群成员） */
  sync?: {
    label: Localized;
    ready(part: P): boolean;
    run(host: SourceHost, part: P, signal: AbortSignal): Promise<P>;
  };
}
```

出处：`proto:src/sources/kind.ts#L28-L41`。

**`rows()` 的作用**：告诉面板「这个 Source 有哪些接收范围」，从而决定 admission 表显示哪些行。

**`sync` 的作用**：从外部拉取成员名单，自动填充 allowed 列表。

### 2.6 SourceContext：Source 能做什么

```ts
// 原型注释描述的 SourceContext 能力
interface SourceContext {
  // 部署与命令
  deployment; commands;
  // setup 就绪
  ready(); configured(); problem();
  // 配置
  config;
  // 核心操作
  receive(trigger);           // 投递 Trigger
  atomic();                   // 事务
  state;                      // 类型化 KV
  // 读取
  threads.*; tickets.*; triggers.*;
  // 写入（受限于 Engine 的角色接口）
  notify();                   // 经 Outbox 发通知
  report();                   // 上报健康
  // Thread 绑定（只能通过这两个写工单）
  tickets.bindThread(); tickets.threadClosed();
}
```

出处：`proto:docs/007-architecture.md#Sources`。

**关键约束**：Source **只能**通过 `bindThread` 与 `threadClosed` 改工单，两者都调 Engine。Source 不能直接改工单的其它字段。

### 2.7 健康项认领

```ts
// 注册时认领健康项；重复认领被拒
// sync: 前缀为保留名
Registration claims health entries on HealthBoard;
duplicate claims and reserved `sync:` names are refused.
```

出处：`proto:docs/007-architecture.md#Sources`。

**为什么拒绝重复认领**：两个 Source 同时报同一个健康项，会互相覆盖，无法判断是谁的问题。

## 3. 为什么这样设计

### 3.1 为什么 Source 自己维护读位置

如果核心维护读位置：

- 核心需要理解每种 Source 的游标语义（时间戳？序号？消息 id？）
- Source 重启时游标恢复要跨层协调

让 Source 自己维护，核心只需知道「这条 Trigger 是新的还是重复的」（靠幂等 id）。

出处：`proto:docs/001-domain.md` 的 Source 行：`Holds its read position and its own bot identity`。

### 3.2 为什么过滤在 Source 内部

Source 最了解「什么算噪音」：

- GitHub：不是通知、不是订阅的 Issue/PR、机器人自己的消息
- Feishu：不在监听范围的群、非 @ 的消息（视配置）

把这些判定放在 Source 内，核心只做领域级过滤（Policy 的 listening 范围）。

### 3.3 为什么渠道要幂等

发送可能「远端已收到但本地超时」。如果重试不幂等，用户会收到重复消息。

用 `message.id` 作为幂等键，让 Source 自己实现（Feishu 接受幂等键、GitHub 存隐藏标记）。

### 3.4 为什么有 `threadContext` 而不只是 `read`

`threadContext` 返回的是**结构化的周边消息**（含 reply_to、相邻消息），供 assessment 使用。

相比通用 `read`（读全文），它提供的是「按局部性裁剪过的上下文」，与 22-chain-recall.md 的 Inline 策略配套。

### 3.5 为什么 `rows()` 是函数而非静态

接收范围依赖配置。例如 Feishu 的群列表是可变的：

```ts
rows(config) {
  return config.chats.map(chat => ({
    id: chat.id,
    label: chat.name,
    cells: { listedUnaddressed: true, unlistedAddressed: true, unlistedUnaddressed: chat.listen === 'all' },
  }))
}
```

配置改了，行就变。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 扩展点清晰 | 九个可选字段，按需实现 |
| 配置自描述 | schema + fields 驱动 UI，无需手写表单 |
| 策略可扩展 | 每个 Source 有自己的白名单与 admission 行 |
| 权限不越界 | 只能通过两个方法改工单 |
| 幂等强制 | send 契约要求 |
| 健康不冲突 | 认领机制拒绝重复 |

## 5. 新增一个 Source 的完整步骤

参考 `proto:docs/008-cookbook.md`：

```
1. 映射事件到领域
   Trigger / Thread / Actor / Channel 地址 / 接收范围
   ← 稳定映射必须先定，id 会持久化

2. 定义配置
   schema（zod）+ fields（五种类型）+ facts + health

3. 实现策略分片
   allowed + rows() + explicit 描述 + 可选 sync

4. 实现渠道
   allowed() + send()（幂等）+ link()

5. 实现 Thread 上下文
   messageId() + read(thread/root/parent)

6. 实现轮询
   读位置推进（先存完再推进）
   cursorAt(started) 减 5 秒容忍迟到的远端写入
```

出处：`proto:docs/008-cookbook.md`。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `SourceKind` 接口 | 渠道适配器（telegram/feishu/wechat/qq/onebot） | **改造**：适配为 SourceKind |
| `schema` + `fields` 驱动 UI | 渠道配置各有自己的表单 | **改造**：统一为字段描述驱动 |
| 策略分片 | `onebotApprovalRoles` 等零散 | **收敛**为 SourcePolicyPart |
| 渠道 send 幂等 | 部分实现 | **补全** |
| `threadContext` | 无 | **新增** |
| 读位置 | 渠道有内部游标 | **改造**：暴露为统一契约 |
| 健康项认领 | 无 | **新增** |

**Yuna 的改造难点**：现有六个渠道适配器各有一套配置与生命周期。改造建议：

1. **先做一个**（推荐 Feishu，因为原型有完整实现可参照）
2. 验证 SourceKind 契约是否够用
3. 再铺开到其余五个

**不建议**：一次性改全部六个渠道。风险太高，且契约可能需调整。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 读位置归属 | Source 自己维护 | 核心统一维护 | 游标语义各源不同 |
| 过滤位置 | Source 内部 + 领域级 | 全在核心 | 核心不懂各源噪音特征 |
| 渠道幂等 | 强制要求 | 可选 | 不幂等会重复发消息 |
| 工单写入 | 只开放两个方法 | 全开放 | 防止 Source 越界 |
| Source 改造顺序 | 先一个再铺开 | 一次全改 | 契约需验证 |
