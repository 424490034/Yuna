# 15 Store 存储

> 覆盖 solution.md：6.4 订阅表、14.2 索引库选型
> 原型依据：`proto:src/app/store.ts`、`proto:docs/007-architecture.md#Store`

## 1. 采用什么设计

**一个 SQLite 数据库承载全部领域状态与副作用队列，配一个目录锁防并发。**

```
<stateDir>/
  ├── orchestrator.sqlite     单库：全部领域表 + effect + kv
  ├── .lock                    目录锁（proper-lockfile, stale 30s）
  ├── worker-bin/              命令 shim
  ├── work/                    工单工作目录
  └── (agent git 配置)
```

## 2. 采用什么方案

### 2.1 接口按用途分组（照录原型）

| 组 | 内容 |
|---|---|
| **领域仓储** | `atomic`（事务）、`triggers` / `threads` / `tickets` / `decisions`（各有 `get` / `save` / 列表查询） |
| **索引工作集** | `threads.active()`、`tickets.open()`、`tickets.active()`、`read.subscribedThreads` |
| **读查询** | `read` 服务视图、工具与 Source 轮询（`threadTriggers`、`triggerStats`、`search`、`droppedReplies`）；**永不写** |
| **Source 元数据** | `threads.describe` / `threads.patchMeta`（更新 Source 拥有的 Thread 元数据） |
| **设置** | `settings` / `saveSettings` / `blockRevision` / `settingsHistory` |
| **Outbox 回执** | `replyStatus` / `receipts`（只由 Outbox 写） |
| **类型化 KV** | `get` / `set` / `delete` / `keys` |

出处：`proto:docs/007-architecture.md#Store`。

### 2.2 `afterCommit` 语义

```ts
afterCommit(action)  // 只在事务提交后执行，回滚后绝不执行
```

出处：`proto:docs/007-architecture.md#Store`。

用途：`DshExecutor.stop` 走这条路（见 10-executor.md），保证回滚的结束不误停 worker。

### 2.3 迁移

```ts
// 启动时按 schema 版本迁移；schema 11 转换旧记录
```

出处：`proto:docs/007-architecture.md#Store`。

**为什么用 schema 版本而非增量迁移链**：单实例部署，无并发迁移需求，版本号足够。

## 3. 为什么这样设计（为什么用 SQLite）

### 3.1 需要事务

Engine 全同步 + 单事务改聚合（见 07-engine.md）。JSONL 文件无法提供这种原子性。

### 3.2 需要索引查询

面板要按阶段筛工单、按 Thread 查 Trigger、按文本搜索。文件系统做不到高效筛选。

### 3.3 单实例下 SQLite 足够

原型的判断依据：

- 单团队、单机器
- 工单量在数百到数千
- 读多写少（读：面板轮询、Source 轮询；写：命令）

WAL 模式下 SQLite 完全够用。

### 3.4 为什么不用 Postgres 等

引入独立数据库服务会破坏「单实例一键部署」这个前提。原型的目标是「装完就能跑」。

## 4. Yuna 的选型结论（已确认）

solution.md 14.2 已确定：**复用项目已有的 `node:sqlite` + FTS5 基建，不引入新依赖。**

已在 Yuna 验证的现成能力（`sessionTranscriptIndexDb.ts`）：

| 能力 | 出处 |
|---|---|
| `node:sqlite` 的 `DatabaseSync`（Node 内置，无原生编译负担） | `sessionTranscriptIndexDb.ts#L13` |
| WAL + `busy_timeout=5000` 并发调优 | `#L34-L36` |
| FTS5 全文检索（含损坏探测与降级） | `sessionTranscriptIndexFts.ts` |
| 跨进程文件锁（占用即返回 busy） | `tryAcquireTranscriptIndexLock` |
| 损坏隔离备份 + 定期修复/清理/压缩 | `sessionTranscriptIndexMaintenance.ts` |

**结论**：订阅表、工单表等全部领域表都可用同一套基建，无需独立服务。

## 5. 关于 CRDT 方案的调研结论（补充记录）

调研了三个开源方案：

| 方案 | 特点 |
|---|---|
| [cr-sqlite](https://github.com/vlcn-io/cr-sqlite) | SQLite 扩展，CRDT 多主复制 |
| [replic-sqlite](https://www.npmjs.com/package/replic-sqlite) | 行级 CRDT，无 leader |
| [sqlite-remote-sync](https://www.npmjs.com/package/sqlite-remote-sync) | LWW + HLC，离线优先 |

**不采用的理由**：

| 维度 | 本方案 | CRDT 方案 |
|---|---|---|
| 数据特征 | 订阅关系是**派生状态**，可从 Store 重建 | 用户数据不可重建，必须无损合并 |
| 冲突场景 | **罕见**（订阅由 Engine 单点写入） | 高频（多端并行写） |
| 复杂度 | 低 | 高（HLC / 向量时钟 / 墓碑） |

**未来扩展路径**：若真出现「多 host 各自写订阅」，优先评估 `cr-sqlite`——它是 SQLite 扩展而非独立服务，与现有基建兼容，迁移成本可控。

## 6. 表结构（Yuna 落地建议）

```sql
-- 订阅表（对应 solution.md 6.4）
CREATE TABLE subscription (
  thread_key TEXT NOT NULL,
  ticket_id  TEXT NOT NULL,
  own        INTEGER NOT NULL DEFAULT 0,
  context    INTEGER NOT NULL DEFAULT 0,
  at         INTEGER NOT NULL,
  node_id    TEXT NOT NULL DEFAULT 'local',   -- 首期单值，为多主机留钩
  PRIMARY KEY (thread_key, ticket_id)
);
CREATE INDEX idx_sub_by_ticket ON subscription(ticket_id);
CREATE INDEX idx_sub_by_thread ON subscription(thread_key);

-- 工单表
CREATE TABLE ticket (
  id          TEXT PRIMARY KEY,
  origin_json TEXT NOT NULL,
  mandate_json TEXT NOT NULL,
  execution_json TEXT,
  follows_json TEXT,
  inputs_json TEXT,
  latest_report_json TEXT,
  delivery_json TEXT,
  ended_json  TEXT,
  worker_session_id TEXT,
  node_id     TEXT NOT NULL DEFAULT 'local',
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_ticket_open ON ticket(ended_json) WHERE ended_json IS NULL;
CREATE INDEX idx_ticket_updated ON ticket(updated_at DESC);

-- Trigger 表（幂等靠 id）
CREATE TABLE trigger_row (
  id         TEXT PRIMARY KEY,
  threads_json TEXT NOT NULL,
  at         TEXT NOT NULL,
  human      INTEGER,
  addressed  TEXT,
  meta_json  TEXT,
  disposition_json TEXT,
  node_id    TEXT NOT NULL DEFAULT 'local'
);

-- Thread 表
CREATE TABLE thread_row (
  key         TEXT PRIMARY KEY,
  last_at     TEXT,
  correlated_json TEXT,
  context_json TEXT,
  expired     INTEGER DEFAULT 0,
  meta_json   TEXT,
  node_id     TEXT NOT NULL DEFAULT 'local'
);

-- Effect 表（对应 08-effects.md）
CREATE TABLE effect (
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  generation INTEGER NOT NULL DEFAULT 0,
  attempts   INTEGER NOT NULL DEFAULT 0,
  due        INTEGER NOT NULL,
  error      TEXT DEFAULT '',
  since      TEXT,
  PRIMARY KEY (kind, key)
);
CREATE INDEX idx_effect_due ON effect(due, seq);

-- Outbox 回执
CREATE TABLE reply_receipt (
  id           TEXT PRIMARY KEY,
  ticket_id    TEXT,
  conversation TEXT NOT NULL,
  purpose      TEXT NOT NULL,
  status       TEXT NOT NULL,
  attempts     INTEGER DEFAULT 0,
  error        TEXT,
  at           INTEGER NOT NULL
);
CREATE INDEX idx_receipt_waiting ON reply_receipt(status, at);

-- KV
CREATE TABLE kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

**`node_id` 列的用意**：首期恒为 `'local'`。多主机扩展时只需加分区过滤，不需改表结构（对应 solution.md 14.1 的留钩策略）。

## 7. 数据库与现有 JSONL 的分工

| 数据 | 存储 | 理由 |
|---|---|---|
| Trigger / Thread / Ticket / Decision / Assignment | **SQLite** | 需要事务与索引查询 |
| Effect / Outbox 回执 | **SQLite** | 需要事务与顺序 |
| 会话消息历史（对话内容） | **JSONL**（保持现状） | 追加写、可分支、体积大，不需要事务 |
| 会话转录索引 | **SQLite**（已有） | 全文检索 |

**关键**：工单状态在 SQLite，对话内容在 JSONL，通过 `workerSessionId` 关联。这与原型一致——原型的 Session 由 DSH 管理，Engine 只管工单。

## 8. 有何好处

| 好处 | 体现 |
|---|---|
| 事务原子性 | Engine 单事务改聚合 |
| 查询高效 | 面板筛选、Source 轮询 |
| 零运维 | 单文件，无独立服务 |
| 部署简单 | 装完即跑 |
| 崩溃安全 | WAL + 目录锁 |
| 复用现有基建 | Yuna 已有 node:sqlite + FTS5 |

## 9. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 单 SQLite 库 | 有 `sessionTranscriptIndex`（仅索引） | **扩展**：新增领域表与 effect 表 |
| 目录锁 | 有 `tryAcquireTranscriptIndexLock` | **复用**思路，加 `stateDir` 级锁 |
| `afterCommit` | 无 | **新增** |
| 领域仓储接口 | 无 | **新增** |
| schema 迁移 | 有 `SESSION_FILE_VERSION` | **新增** 领域库迁移 |
| Source 元数据 patch | 无 | **新增** |

## 10. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 存储引擎 | SQLite | 文件 / Postgres | 事务 + 索引 + 零运维 |
| 多主复制 | 不需要 | CRDT | 订阅是派生状态，单写者无冲突 |
| 会话历史 | 继续 JSONL | 也迁 SQLite | 追加写即可，无需事务 |
| 多主机预留 | `node_id` 列 | 现在就做分区 | 首期单实例，留钩即可 |
