# 38 数据库迁移

> 覆盖：schema 版本管理、单事务迁移、失败定位
> 原型依据：`proto:src/app/migration.ts`

## 1. 采用什么设计

**schema 版本号 + 单事务迁移 + 逐记录错误定位；过老的库直接拒绝并要求换 stateDir。**

```ts
export const SCHEMA_VERSION = 11
export const OLDEST_SCHEMA = 10

export const tooOld = (version: number): string =>
  `Orchestrator database schema ${version} predates schema ${OLDEST_SCHEMA},
   which this version cannot migrate; start with a new state directory`
```

出处：`proto:src/app/migration.ts#L20-L25`。

## 2. 采用什么方案

### 2.1 版本窗口（只支持相邻版本）

| 常量 | 值 | 含义 |
|---|---|---|
| `SCHEMA_VERSION` | 11 | 当前构建写入的版本 |
| `OLDEST_SCHEMA` | 10 | 能**直接**迁移的最老版本 |

**行为**：

| 库版本 | 结果 |
|---|---|
| = 11 | 直接打开 |
| = 10 | 迁移到 11 |
| < 10 | **拒绝**，提示换 stateDir |

**为什么只支持相邻一版**：维护多条迁移链的成本随版本数增长。只支持相邻后：

- 每次发版只需写一条迁移
- 老库的迁移路径是「逐版本升级」（若用户跨越多个版本，需先升中间版本）

**代价**：跨多版本的用户需要逐步升级。原型的取舍是「接受这个代价，换实现简单」。

### 2.2 单事务 + 逐记录错误定位

```ts
/** Runs one migration step, prefixing any thrown error with the name of the record that failed. */
function step<T>(record: string, work: () => T): T {
  try { return work() }
  catch (error) {
    throw new Error(`${record}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

export function migrateTo11(store: Store): void {
  step('the settings', () => { migrateSettingsRecords(store) })
  step('the prompt versions', () => { migratePrompts(store) })
  ...
  for (const row of store.db.prepare('SELECT id, value FROM ticket').all()) {
    step(`ticket ${String(row.id)}`, () => { store.tickets.save(ticketOf(...)) })
  }
  ...
}
```

出处：`proto:src/app/migration.ts#L31-L50`。

**两个要点**：

| 要点 | 作用 |
|---|---|
| 整个迁移一个事务 | 要么全成功，要么全回滚，不留半迁移状态 |
| 每步包 `step()` | 失败时能精确告知「是哪个 ticket / 哪条 decision 迁移失败」 |

**为什么错误定位重要**：迁移失败是最难排查的故障。如果只报「迁移失败」，用户和开发者都不知道从哪下手；报出 `ticket T-042: ...` 就能直接定位那条数据。

### 2.3 迁移内容分类

| 类别 | 迁移什么 |
|---|---|
| **设置** | settings 记录的形状升级 |
| **提示词版本** | PromptVersion 形状升级 |
| **派生状态** | `answer-ready:*` → 组装为 answers Map |
| **工单** | `ticketOf(...)` 逐条重写 |
| **决策** | 只处理含 `mandate` 对象的记录 |
| **触发器/Thread** | 形状升级 |
| **Effect 行** | payload 形状升级 |

出处：`proto:src/app/migration.ts#L36-L60`。

### 2.4 迁移中的「派生重建」

```ts
const answers = new Map<string, string[]>()
for (const name of store.keys('answer-ready:')) {
  const [, ticketId, triggerId] = name.split(':')
  if (store.get(name) === true && ticketId && triggerId)
    answers.set(ticketId, [...answers.get(ticketId) ?? [], triggerId])
}
const human = (triggerId: string) => store.triggers.get(triggerId)?.human === true
const closed = (number: number) => pullEnd(store.get<unknown>(`github-ended:${number}`))
```

出处：`proto:src/app/migration.ts#L39-L45`。

**含义**：旧 schema 用松散的 KV 键（`answer-ready:<ticket>:<trigger>`）记录「哪些答案已就绪」。新 schema 要求把它组装成结构化 Map，再写入工单。

**为什么需要**：旧版把「是否已答复」拆散在多个 KV 键里；新版要求它是工单上的结构化字段。迁移时要把散落的信息聚合起来。

### 2.5 启动时的迁移时机

```
Runtime 构造：
  1. lockSync(stateDir)
  2. 打开 Store
  3. 读 schema 版本
  4. 若 = OLDEST_SCHEMA → migrate（单事务）
  5. 若 < OLDEST_SCHEMA → 抛错（tooOld）
  6. 继续构造各组件
```

出处：`proto:src/app/runtime.ts#L87-L95`（构造顺序）。

**关键**：迁移在**打开 Store 之后、构造组件之前**。这样所有组件看到的都是新 schema。

## 3. 为什么这样设计

### 3.1 为什么单事务

如果迁移分多个事务：

```
事务 1：迁移 settings ✅
事务 2：迁移 tickets ❌ 失败
→ 结果：settings 已是新 schema，tickets 还是旧 schema → 两边不兼容 → 系统无法启动
```

单事务后：任何一步失败，整体回滚，库保持旧版可用（可以用旧版程序继续跑）。

### 3.2 为什么拒绝过老的库

如果支持从任意版本迁移：

- 需要维护 N 条迁移链
- 每条链都要测试
- 老版本的数据形状可能已经无法理解

拒绝 + 提示换 stateDir 是更诚实的选择：明确告诉用户「这个库太老，无法自动升级」。

**代价**：用户会丢失历史。但原型定位是「研究原型」，接受这个代价。

### 3.3 为什么逐记录包 step

见 2.2。核心：迁移失败时的可诊断性。

### 3.4 为什么不自动备份

原型的做法是「单事务 + 拒绝过老」，**不做自动备份**。

**理由**：部署文档明确要求 `Back it up before upgrades`（`proto:docs/006-deployment.md` 的 `stateDir` 行）。备份责任交给运维，而不是程序自动做（自动备份会占空间、需要清理策略）。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 无半迁移 | 单事务保证原子性 |
| 可诊断 | 逐记录错误定位 |
| 语义清晰 | 拒绝过老库而非静默出问题 |
| 读者不需兼容 | 迁移后所有组件只见新形状 |
| 迁移可测 | 纯函数 + 可构造旧数据测试 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| schema 版本号 | 有 `SESSION_FILE_VERSION` | **新增** 领域库 `SCHEMA_VERSION` |
| 单事务迁移 | 无（JSONL 无事务） | **新增**（依赖 15-store 的 SQLite） |
| 逐记录错误定位 | 无 | **新增** `step()` 包装 |
| 拒绝过老库 | 无 | **新增** |
| 派生重建 | 无 | **新增** |

**Yuna 现状**：`sessionJsonlCore.ts` 有 `SESSION_FILE_VERSION = 1` 与 header 版本迁移，但没有多版本迁移链。领域库需要独立的版本管理。

**关键提醒**：Yuna 的会话消息（JSONL）与领域状态（SQLite）是两套存储，**各有各的版本号**，不能共用一个。迁移时必须分别处理。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 版本窗口 | 只支持相邻 | 任意版本 | 避免维护 N 条迁移链 |
| 迁移原子性 | 单事务 | 分步提交 | 避免半迁移不可用 |
| 过老库处理 | 拒绝 + 换目录 | 尝试迁移 | 数据形状可能已不可理解 |
| 错误信息 | 逐记录定位 | 只报「失败」 | 迁移失败最难排查 |
| 自动备份 | 不做 | 自动备份 | 责任交给运维，避免占空间 |
