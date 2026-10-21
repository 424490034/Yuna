# 上下文压缩与历史可恢复性 — 审计结论与修复设计

- 日期：2026-10-21
- 范围：yuna IDE 会话链路（`src/main/utils/aiRuntime/ide/**`）、feature agent 链路（`src/main/utils/aiRuntime/core/**`）、渲染层（`src/renderer/packages/ide/src/features/yuna/**`）
- 参考语义来源：`D:/code/oh-my-pi` 的 compaction / session 实现

---

## 0.1 已确认决策（Sir 2026-10-21）

| # | 决策点 | 结论 |
|---|---|---|
| 1 | 显示开关 | **不做开关。**「折叠压缩前历史」本身就是 bug —— 用户本来就该看到全部对话记录。UI 恒用全量 transcript |
| 2 | 搜索 | 按参考实现搬运，搜索覆盖全量 entries |
| 3 | `history://current/full` | 按参考实现搬运，改为真全量 |
| 4 | feature agent | 按参考实现搬运语义：非破坏（打标不删行、topic id 不变） |
| 5 | 落地顺序 | 按参考实现的提交序列：先统一落盘（append compaction entry），再重建上下文，最后 UI 出口 |

### 0.2 搬运边界（必须先说清）

两库架构不同，**代码无法 1:1 照抄，但机制语义可完全对齐**：

| | omp | yuna | 搬运结论 |
|---|---|---|---|
| 会话存储 | JSONL + `SessionEntry[]` 内存权威 + `#recordEntry` | JSONL + `sessionEntriesCore` / `sessionStoreCore` | **形状已等价**（`parentId` 链 + 判别联合 + append-only），已有 `appendCompactionEntry`，补齐即可 |
| 压缩落盘 | `appendCompaction()` 只追加，`#commitCompactionEntry` 统一提交 | 三条路径只有一条写了 entry | **搬运语义**：统一提交序列 |
| 视图派生 | `buildSessionContext` 三模式（transcript / collapsed / model） | 只有 `deriveCurrentView`（折叠） | **搬运语义**：新增 `deriveTranscriptView` |
| feature agent | JSONL `SessionManager` | SQLite（Topic + `parentId` + `isActiveBranch` 树） | **后端不同，代码不可照抄**；但 `setActiveBranch` 已是 `getBranch` 的 SQL 等价，搬运「追加标记行 + 活跃分支过滤」语义 |

因此本文档的「搬运」= **机制语义对齐到参考实现**，而非文件级复制。

---

## 0. 一句话结论

**是。当前压缩链路会改写「落库历史」，压缩区间原文在 UI 上彻底消失，且没有任何入口能看回来。**

但原因与流传说法不同：yuna 的**存储层其实已经是正确的 append-only 设计**（`CompactionEntry` + `firstKeptEntryId` 都在，原文确实还在磁盘 JSONL 里）。问题出在**三条压缩写路径没有全部走同一套落盘语义**，以及**读路径全部只投影「折叠后的当前视图」**，导致：

1. 压缩效果在重启后被 `hydrateSnapshotFromJsonl` 反向覆盖（上下文重新膨胀）；
2. 摘要消息被当作普通消息重复写进 JSONL（重启后 UI 出现两张压缩卡、模型上下文里摘要重复）；
3. budget 裁剪在重启后被还原（被裁掉的工具结果原文全部回来）；
4. feature agent 链路是**物理删除**（SQLite 真删），且删除后 topic id 漂移，历史直接读不出来。

---

## 1. 现状数据流（已逐行核对）

### 1.1 存储层：已经是 append-only，且原文保留 ✅

| 组件 | 位置 | 事实 |
|---|---|---|
| `SessionEntry` 判别联合 | `src/main/utils/aiRuntime/ide/session/sessionEntriesCore.ts:119-131` | 已含 `CompactionEntry`（`summary` + `firstKeptEntryId` + `tokensBefore`）、`BranchSummaryEntry`、`ResetBoundaryEntry` |
| JSONL 读写 | `session/sessionJsonlCore.ts:96-125` | `appendEntries` 仅追加，写失败回滚长度；`readEntries` 坏行容忍、尾行 torn 丢弃 |
| 追加压缩标记 | `session/sessionStoreCore.ts:253-281` | `appendCompactionEntry` 注释即写明「非破坏：不裁剪历史」 |
| 快照镜像 | `session/sessionStoreCore.ts:338-376` | `syncSnapshotToJsonl` 按 id 去重追加，幂等 |

**结论：JSONL 里原文一直都在，压缩不会删盘上数据。**

### 1.2 折叠视图：只有一种，且所有读路径都用它 ❌

`session/sessionContextCore.ts:69-107` `deriveCurrentView(entries)`：
- 遇 `compaction` entry → 只保留 `firstKeptEntryId` 及其后的尾部，被折叠区间从视图里剔除；
- 遇 `branch_summary` → 保留到分叉点；
- 遇 `reset_boundary` → 清空之前全部。

**没有「全量视图 / transcript 模式」这一档** —— 这是与参考实现最大的语义差。参考实现里 transcript 模式默认保留全部 path entry，压缩点渲染为分隔线（`packages/coding-agent/src/session/session-context.ts:423-463`）。

### 1.3 三条压缩写路径（关键差异在此）

| # | 路径 | 入口 | 改写落库快照 | 写 compaction entry | 结果 |
|---|---|---|---|---|---|
| W1 | 轮内自动压缩（summary / fallback） | `chatRpc.ts:3399-3510` `onCompactedHistory` | ✅ `next.messages[threadId] = rewritten` | ✅ `persistCompactionEntry`（`chatRpc.ts:3509`） | 折叠生效，但摘要被重复落盘（见 D2） |
| W2 | budget 级裁剪 | `chatRpc.ts:3404-3446` | ✅ 原位替换工具结果正文 + 插入 budget 卡 | ❌ 无 | 裁剪重启后被还原（见 D3） |
| W3 | 强制 `/compact` + 溢出恢复 + 轮末压缩 | `chatRpc.ts:3750-3876` `runCompactionForThread`（被 `onOverflowRecovery` `chatRpc.ts:3547`、`schedulePostTurnCompaction` `chatRpc.ts:3552` 共用） | ✅ `next.messages[threadId] = rewritten` | ❌ **无** | **压缩重启后失效（见 D1）** |
| W4 | feature agent 压缩 | `core/sessionManager.ts:452-533` `compact()` | ✅ 物理删除 + 重建 | — | **真删 + topic id 漂移（见 D4）** |

### 1.4 读路径：全部只给「折叠后当前视图」 ❌

| 读路径 | 位置 | 数据源 | 压缩区间原文可见？ |
|---|---|---|---|
| `threads:messages`（UI 渲染） | `chatRpc.ts:4539-4560` | `snapshot.messages[threadId]` | ❌ |
| `threads:searchHistory` | `chatRpc.ts:4562-4576` | `searchSessionHistory(..., snapshot.messages, ...)` | ❌ 连搜索都搜不到 |
| `history://<threadId>` | `chat/ideHistoryUrlCore.ts:221-233` | `historyProvider.getMessages()` = 快照 | ❌ |
| `history://current/full` | `chat/ideHistoryUrlCore.ts:170-189` | `getCachedSessionEntries` → `formatCurrentBranchFullHistory` → `deriveCurrentView` | ❌ 名字叫「全量」实为折叠视图 |
| `loadSessionMessagesReadOnly` | `session/sessionLoaderCore.ts:56-65` | `deriveCurrentView` | ❌ |

渲染层确认：`components/panel/AgentChatPanel.tsx:1757-1765` 遇到 `meta.compaction` 渲染 `CompactionNoticeCard`；`CompactionNoticeCard.tsx`（全 73 行）只渲染摘要正文 + 徽标 + 展开/收起，**没有「查看压缩前原文」入口**。

---

## 2. 缺陷清单（全部已对照源码核实）

### D1｜`/compact` 路径不写 compaction entry → 压缩在重启后失效，上下文重新膨胀 🔴 P0

- 位置：`chatRpc.ts:3750-3876`，`writeSnapshot(next)` 在 `chatRpc.ts:3867`，之后直接 `return { compacted: true, noticeText }`（`chatRpc.ts:3870`），**全程没有 `persistCompactionEntry`**。
- 机制：
  1. `/compact` 把快照改写为 `[摘要卡, ...尾部]`，JSONL 里旧消息仍在（会话过程中已镜像），但**没有 compaction 标记**；
  2. 重启后 `hydrateSnapshotFromJsonl`（`chatRpc.ts:965-997`）读 JSONL → `deriveCurrentView`（无 compaction entry → 不折叠）→ 得到**完整未压缩历史 + 摘要卡**；
  3. 超集判定（`chatRpc.ts:984`）：`current`（摘要卡 + 尾部）每个 id 都能在 JSONL 视图里找到 → `superset = true` → `snapshot.messages[threadId] = jsonlMessages`；
  4. 结果：**压缩被撤销，上下文体积反弹**，`/compact` 白做。溢出恢复（`chatRpc.ts:3547`）与轮末压缩（`chatRpc.ts:3552`）走同一条路，同样失效。
- 影响：用户手动压缩后重启，界面又变回压缩前的样子，且模型上下文重新超限 → 触发新一轮压缩 → 反复。

### D2｜摘要消息被当作普通消息重复落盘 → 重启后两张压缩卡 + 摘要重复入模 🔴 P0

- 位置：`chatRpc.ts:3507`（`writeSnapshot(next)`）早于 `chatRpc.ts:3509`（`persistCompactionEntry`）。
- 机制：
  1. `writeSnapshot` → `mirrorChangedThreadsToJsonl`（`chatRpc.ts:945-955`）→ `appendSessionEntry`（`chatRpc.ts:708-717`）→ `syncSnapshotToJsonl(改写后的列表)`；
  2. 改写后的首条是摘要卡，id 由 `createId('assistant')` 新生成（`chat/compactCommandCore.ts:134-145`），**JSONL 里不存在该 id** → 被当作普通 `message` entry 追加（`sessionStoreCore.ts:308-336`）；
  3. 随后 `appendCompactionEntry` 的 `parentId` 取「当前末条 entry id」= 摘要卡 entry；
  4. `deriveCurrentView` 折叠时 `kept = items.slice(idx)`，摘要卡落在保留尾部**末尾**；
  5. 最终视图 = `[压缩卡(来自 compaction entry), ...保留尾部, 摘要卡(普通消息)]` → **UI 出现第二张压缩卡，模型上下文里摘要出现两次**。
- 附注：`enqueueJsonlWrite`（`chatRpc.ts:673-681`）是按线程串行 FIFO，写入顺序确定，问题必然复现。

### D3｜budget 裁剪无标记 → 重启后被裁掉的工具结果原文全部回来 🔴 P0

- 位置：`chatRpc.ts:3404-3446`。
- 机制：
  1. budget 路径**原位**替换工具结果正文（`chatRpc.ts:3414` `merged[change.index] = { ...message, content: change.to }`），消息 id 不变；
  2. 快照里插一张 budget 卡（`chatRpc.ts:3429-3436`，新 id）；
  3. **没有写任何 compaction / trim entry**；
  4. JSONL 里因按 id 去重，原文始终是完整正文（这点是好的）；
  5. 但重启后 `hydrateSnapshotFromJsonl` 的 JSONL 视图 = 完整原文历史，超集判定通过 → 快照被替换 → **裁剪被撤销，工具输出全部回到上下文**。
- 附带：`compactCommandCore.ts:24` 的注释与 `CompactionNoticeCard.tsx:23-32` 的徽标文案都写明 budget 级「原文已丢弃 / 不可逆」，与实际「JSONL 里原文还在、且重启后还会回来」两头都不对。

### D4｜feature agent 压缩 = 物理删除 + topic id 漂移 🔴 P0（数据真丢 + 历史直接读不出来）

- 位置：`core/sessionManager.ts:456-533`。
- 机制：
  1. `core/sessionManager.ts:492-494` → `backend.deleteTopic(conversationId)`；
  2. `core/session/SqliteBackend.ts:326-333` → 事务内 `trx(MESSAGE_TABLE).where({ topicId }).del()` + `trx(TOPIC_TABLE).where({ id: topicId }).del()` → **真删**；
  3. `core/sessionManager.ts:496-504` → `backend.createTopic({...})`，而 `createTopic` 的入参类型是 `Omit<Topic, 'id' | 'createdAt' | 'updatedAt'>`（`core/session/PersistenceBackend.ts:10-14`），`SqliteBackend.createTopic` 内部 `const id = this.generateId()`（`SqliteBackend.ts:254`）→ **topic 换了新 id**；
  4. `core/sessionManager.ts:506-514` → 消息却按 **旧 `conversationId`** 写入 → 消息行指向一个已不存在的 topic；
  5. 之后 `getTopic(conversationId)` 返回 null → `getMessages` / `getMessagesFull` 因 featureType 校验直接返回空数组（`core/sessionManager.ts:85-91`、`:107-112`）→ **压缩后该 feature 会话历史读出来是空的**；同时 `listTopics` 里多出一条 id 不对的孤儿 topic。
- 触发点：`agents/createFeatureAgent.ts:809-847`，当活跃分支消息数 ≥ `(maxTurns ?? DEFAULT_SESSION_TURNS) * 2` 时**自动**触发。
- 影响：AI Agent 面板的长会话历史被抹掉且不可恢复；这是与 IDE 链路并存的第二条压缩链，必须一并修。

### D5｜`history://current/full` 名不副实 🔴 P1

- 位置：`chat/ideHistoryUrlCore.ts:38-50` `formatCurrentBranchFullHistory` → `deriveCurrentView(branch)` → 折叠。
- 「当前分支全量」实际是「当前分支折叠视图」。受 `experimentalContextManagement` 门禁（`ideChatService.ts:8651`），调用面窄（AI 自用 URL），改动风险低。

### D6｜折叠边界找不到时静默失效 🟡 P1

- 位置：`session/sessionContextCore.ts:79-81`：`const idx = items.findIndex(...); const kept = idx >= 0 ? items.slice(idx) : items;` —— `firstKeptEntryId` 找不到时**保留全部**，压缩静默不生效。
- 与 D2 叠加后果：若 `retainedFrom` 恰好落在上一轮的摘要卡上（卡片 id 不在 JSONL），`firstKeptEntryId` 指向一个不存在的 entry → 重启后折叠彻底失效，且无任何日志。

### D7｜压缩卡片缺少边界标识 🟡 P1

- `CompactionNoticeMeta`（`chat/compactCommandCore.ts:20-47`）只有 `level / compressedCount / keptCount / freedTokens / at / anchoredTaskCallIds / deadEndWarning`，**没有任何指向 compaction entry 的 id**。
- 后果：UI 即便想做「查看压缩前原文」，也无法定位到具体边界。

### D8｜压缩元数据未随 entry 持久化 🟢 P2

- `deadEndWarning` / `freedTokens` / `anchoredTaskCallIds` 只存在快照里；`CompactionEntry`（`sessionEntriesCore.ts:51-60`）只有 `summary / firstKeptEntryId / tokensBefore`。
- 参考实现的 `CompactionEntry` 额外带 `tokensAfter / method / preserveData / warning`（`packages/coding-agent/src/session/session-entries.ts:133-157`）。

### D9｜`compressedCount / keptCount` 口径偏差 🟢 P2

- `session/sessionContextCore.ts:81-83`：`dropped = items.length - kept.length`，把摘要卡算进了「保留」侧，导致卡片上「压缩 N 条 / 保留 M 条」与实际差 1。

---

## 3. 目标语义

把「存储真值 / 模型上下文视图 / 展示视图」三层彻底分开，并保证一条不变式：

> **不变式 I**：`snapshot.messages[threadId]`（模型上下文投影）≡ `deriveCurrentView(jsonlEntries).messages`（按消息 id 序列等价）
>
> **不变式 II**：JSONL 中被压缩的原文**永不删除**；任何视图都能从 JSONL 还原出压缩前全文。
>
> **不变式 III**：UI 渲染源 ≡ `deriveTranscriptView(jsonlEntries)`（全量，含压缩点分隔线），**默认不折叠**。

三层定义（对应参考实现的 `buildDisplaySessionContext` / `buildTranscriptSessionContext`）：

| 层 | 内容 | 用途 |
|---|---|---|
| L0 存储真值 | JSONL entry 序列（append-only，含 compaction / trim 标记） | 唯一权威，磁盘持久 |
| L1 折叠视图 | `deriveCurrentView(entries)`：压缩点折叠为摘要卡 | **仅模型上下文**（token 必须收缩，这不是 bug） |
| L2 全量视图 | `deriveTranscriptView(entries)`：不折叠，压缩点渲染为分隔线 | **UI 恒用**、导出、搜索 |

> 关键：**L1 折叠只服务于模型上下文，绝不服务于 UI**。用户说的「折叠本身就是 bug」指的是把 L1 投影直接喂给 `threads:messages`（`chatRpc.ts:4551`）这个现状。

---

## 4. 修复方案

### S1 存储层统一（必做，与 S2/S3 独立）

**S1.1 压缩卡不再作为普通消息落盘**（修 D2）

- 改 `session/sessionStoreCore.ts:338-376` `syncSnapshotToJsonl`：跳过带 `meta.compaction` 的消息（它们是 compaction entry 的派生投影，不是历史）。
- 改 `session/sessionStoreCore.ts:253-281` `appendCompactionEntry`：`parentId` 取「末条**非压缩卡** entry」。
- 副作用（正向）：`hydrateSnapshotFromJsonl` 的超集判定会因「快照卡 id 不在 JSONL」而**不再覆盖快照**，D1 / D3 的「重启后被还原」随之缓解；但仍需 S1.2 才能真正持久化折叠语义。

**S1.2 三条压缩路径统一写 compaction entry**（修 D1）

- `chatRpc.ts:3750-3876` `runCompactionForThread`：在 `writeSnapshot(next)` 之后补 `persistCompactionEntry(threadId, prevPersisted, retainedFrom, summaryText, beforeTokens)`，签名与 `chatRpc.ts:3509` 一致。
- `firstKeptEntryId` 解析必须**跳过压缩卡**：取 `retainedFrom` 及其后第一条「非压缩卡且存在于 JSONL entry 集合」的消息 id；找不到则**放弃本次折叠**并记日志（不再写出无效 entry）。
- `chatRpc.ts:3404-3446` budget 路径：改为写 **`budget_trim` entry**（见 S1.3），不再依赖快照原位改写作为唯一真值。

**S1.3 新增 `budget_trim` entry 类型**（修 D3）

```ts
// session/sessionEntriesCore.ts
export interface BudgetTrimEntry extends EntryBase {
  kind: 'budget_trim';
  /** 被裁剪项：目标消息 entry id → 原文 / 占位正文 */
  trims: Array<{ entryId: string; original: string; placeholder: string }>;
}
```

- `deriveCurrentView` 投影消息时按最新的 `budget_trim` 命中替换为 `placeholder` → 折叠视图 = 裁剪后视图（满足不变式 I）。
- 全量视图可选择呈现 `original`（满足不变式 II）。
- 写路径：`chatRpc.ts:3404-3446` 在 `writeSnapshot(next)` 之后 `appendBudgetTrimEntry(...)`。

**S1.4 `deriveCurrentView` 边界健壮化**（修 D6、D9）

- `firstKeptEntryId` 未命中时：折叠到 compaction entry 自身所在位置（而非保留全部），并记 warn 日志。
- `compressedCount` / `keptCount` 口径按「真实被折叠的消息条数」统计，排除摘要卡。

**S1.5 feature agent 链路改「标记不删除」**（修 D4）

- `core/session/SqliteBackend.ts` 消息表新增两列（走既有 knex `columns:` 迁移机制，见 `SqliteBackend.ts:149-193`）：
  - `compactedAt INTEGER NULL` —— 被压缩覆盖的消息打标，**行不删**；
  - `kind TEXT NULL` —— `'message' | 'compaction_summary'`，标记摘要行。
- `core/session/sessionManager.ts:456-533` `compact()` 改为：
  1. **不调 `deleteTopic`、不 `createTopic`**（topic id 必须保持不变）；
  2. 被压缩段的消息 `UPDATE ... SET compactedAt = now`；
  3. 摘要以 `kind='compaction_summary'` 的普通行插入（保留 topicId / parentId 链）；
  4. 保留段原样保留。
- 读路径分层：
  - `listMessages(topicId)`（模型上下文，`core/sessionManager.ts:93`）→ 默认过滤 `compactedAt IS NULL`；
  - `getMessagesFull`（`core/sessionManager.ts:103-116`，前端历史加载）→ 追加 `includeCompacted` 开关，默认含原文。

### S2 读路径出口（修 D5、给用户「看回来」的能力）

**S2.1 新增全量视图派生** `deriveTranscriptView(entries, opts)`

- 位置：`session/sessionContextCore.ts`（与 `deriveCurrentView` 同文件，纯函数）。
- 行为：不折叠压缩区间；压缩点产出一个「分隔线」条目（携带 `entryId / level / compressedCount / keptCount / tokensBefore / at / summary`）；`reset_boundary` 同样保留为分隔线；`opts.includeOriginals` 控制工具结果用原文还是占位。

**S2.2 `threads:messages` 改为返回全量 transcript（UI 恒用，无开关）**（修 D2 的 UI 侧、落实「折叠是 bug」）

- 位置：`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts:4539-4560`。
- 现状：`messages: snapshot.messages[threadId]`（L1 折叠投影）→ 用户看不到压缩前原文。
- 改为：`messages: deriveTranscriptView(cachedEntries).messages`（L2 全量，压缩点为分隔线卡）。
- 数据源：`getCachedSessionEntries(threadId)`（`session/sessionStoreCore.ts:249-251`），缓存缺失时回退读磁盘 JSONL（`readSessionEntries`）。
- **模型上下文不变**：仍走 `snapshot.messages[threadId]`（L1 折叠），仅 `threads:messages` 这个 UI 出口改用 L2。

**S2.2b 新增 `threads:transcript`（只读抽屉数据源）**

- 入参：`{ threadId, includeOriginals?: boolean }`；出参：带分隔线元数据的全量条目。
- 与 S2.2 的区别：`threads:messages` 给的是投影消息数组（渲染层直接消费），`threads:transcript` 额外携带分隔线结构化元数据（供抽屉内精确渲染「以下 N 条已被压缩」）。

**S2.3 修正 `history://current/full` 语义**（D5）

- `chat/ideHistoryUrlCore.ts:38-50` `formatCurrentBranchFullHistory` 改用 `deriveTranscriptView`，输出「压缩分隔线」块，标题改为「当前分支全量（含压缩前原文）」。
- 折叠视图另开 `history://current/compacted`（走 `deriveCurrentView`），保持「AI 也能拿到折叠上下文」的原有能力。

### S3 UI 出口：压缩卡可查看压缩前原文

**S3.1 压缩元数据携带边界 id**（修 D7）

- `CompactionNoticeMeta` 增加 `boundaryEntryId?: string`（compaction entry id）与 `entryId?: string`（budget trim entry id）。
- `persistCompactionEntry` / `appendBudgetTrimEntry` 返回 entry id，回填到快照里的压缩卡 meta（`chatRpc.ts:3451-3476`、`3421-3428`）。

**S3.2 压缩卡增加「查看压缩前原文」入口**

- `src/renderer/packages/ide/src/features/yuna/components/panel/CompactionNoticeCard.tsx`：标题行右侧加按钮 → 触发只读抽屉/弹层，拉 `threads:transcript` 渲染该边界之前的原文时间线。
- 抽屉组件新建：`components/panel/CompactionTranscriptDrawer.tsx`（单文件 ≤ 250 行；样式走 styled-components，颜色/字号/字重取 `src/renderer/src/styles/{Color,FontSize,FontWeight}.ts`）。
- Modal 挂载按 `AGENTS.md` 规则：`getContainer={document.getElementById(containerId)}`。

**S3.3 渲染层不重建列表，只做只读时间线**

- 抽屉内渲染 `threads:transcript` 返回的 `message` 条目（复用现有用户/助手消息气泡组件），不接入 `useThreads` 的消息状态，避免污染会话上下文。

### S4 搜索覆盖压缩前原文（可选，默认开）

- `chat/sessionSearchCore.ts` + `chatRpc.ts:4562-4576`：搜索源从 `snapshot.messages` 扩展为「JSONL 全量 entries」，命中项标注所属线程 + 是否位于压缩区间内。
- 风险：搜索结果量上升、跨线程命中变多 → 需分页/限流（现 limit 默认 20）。

### S5 不做显示开关（按 Sir 决策）

**不做** `display.collapseCompactedHistory` 开关。理由（Sir 原话）：「用户本来就应该可以参考所有对话记录，折叠本身就是bug」。

因此：
- UI 数据源恒为 L2 全量视图（S2.2 已把 `threads:messages` 切到 transcript）；
- 不新增设置项、不动设置面板；
- 参考实现里的开关语义在这里退化为「恒定 transcript + 恒定不折叠」，即 `buildSessionContext({ transcript: true, collapseCompactedHistory: false })` 的等价物。

> 注：参考实现的默认值是 `true`（折叠），本方案按 Sir 决策取反 —— 这是唯一的有意偏离，其余全部对齐参考实现语义。

### S6 测试（jest，TDD）

| 用例 | 文件 | 断言 |
|---|---|---|
| 压缩卡不入 JSONL | `session/__tests__/sessionStoreCore.test.ts` | `syncSnapshotToJsonl` 跳过 `meta.compaction` 消息 |
| compaction entry 不删原文 | 同上 | 追加压缩 entry 后 `readSessionEntries` 仍能读到全部原文 entry |
| 折叠视图正确 | `session/__tests__/sessionContextCore.test.ts` | 折叠后 = `[摘要卡, ...尾部]`；`firstKeptEntryId` 未命中时按边界折叠而非全保留 |
| 全量视图不折叠 | 同上 | `deriveTranscriptView` 返回压缩前全部消息 + 分隔线 |
| budget trim 可还原 | 同上 | 折叠视图用占位；`includeOriginals` 用原文 |
| `/compact` 落盘压缩 entry | `chat/__tests__/compactCommandCore.test.ts` 或新增 `chatRpc` 级测试 | 压缩后 JSONL 含 compaction entry，且 `deriveCurrentView` 结果 == 快照消息序列（不变式 I） |
| 压缩后重启不被还原 | 同上 | 模拟 `hydrateSnapshotFromJsonl` 后视图仍折叠 |
| feature agent 压缩不删数据 | `core/session/__tests__/` | 压缩后原行仍在（`compactedAt` 有值），`listMessages` 默认过滤、`includeCompacted` 可取回 |
| feature agent topic id 不变 | 同上 | 压缩前后 `getTopic(id).id` 相同，消息可读 |

---

## 5. 改动文件清单

| 文件 | 改动 |
|---|---|
| `src/main/utils/aiRuntime/ide/session/sessionEntriesCore.ts` | 新增 `BudgetTrimEntry` |
| `src/main/utils/aiRuntime/ide/session/sessionStoreCore.ts` | `syncSnapshotToJsonl` 跳过压缩卡；新增 `appendBudgetTrimEntry`；`appendCompactionEntry` parentId 取非卡片末条 |
| `src/main/utils/aiRuntime/ide/session/sessionContextCore.ts` | 新增 `deriveTranscriptView`；`deriveCurrentView` 边界健壮化 + 计数口径修正 |
| `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | `runCompactionForThread` 补 `persistCompactionEntry`；budget 路径补 `appendBudgetTrimEntry`；压缩卡 meta 回填 boundary id；新增 `threads:transcript` 分支；`threads:searchHistory` 搜索源扩展 |
| `src/main/utils/aiRuntime/ide/chat/compactCommandCore.ts` | `CompactionNoticeMeta` 增加 `boundaryEntryId` / `entryId`；`firstKeptEntryId` 解析跳过压缩卡 |
| `src/main/utils/aiRuntime/ide/chat/ideHistoryUrlCore.ts` | `history://current/full` 改真全量；新增 `history://current/compacted` |
| `src/main/utils/aiRuntime/ide/chat/sessionSearchCore.ts` | 搜索源扩展到全量 entries |
| `src/main/utils/aiRuntime/core/session/SqliteBackend.ts` | 消息表新增 `compactedAt` / `kind` 列（knex `columns` 迁移）；新增 `markCompacted` / `listMessages(includeCompacted)` |
| `src/main/utils/aiRuntime/core/session/PersistenceBackend.ts` + `MemoryBackend.ts` | 接口同步：`markCompacted` / `listMessages` 过滤参数 |
| `src/main/utils/aiRuntime/core/sessionManager.ts` | `compact()` 改标记不删除、topic id 不变；`getMessagesFull` 支持 `includeCompacted` |
| `src/renderer/.../panel/CompactionNoticeCard.tsx` | 增加「查看压缩前原文」入口 |
| `src/renderer/.../panel/CompactionTranscriptDrawer.tsx`（新增） | 只读原文时间线 |
| `src/renderer/.../types/threadTypes.ts` | `ChatCompactionMeta` 增 `boundaryEntryId` / `entryId` |

---

## 6. 风险与执行顺序

| 阶段 | 内容 | 风险 |
|---|---|---|
| 阶段 1 | S1.1 / S1.2 / S1.4 / S1.5（存储层统一 + feature agent 修复） | 中：改动写路径，但不改 UI 契约；需回归「压缩后模型上下文变短」这一核心不变量 |
| 阶段 2 | S1.3 + S2.1 / S2.2 / S2.3（budget trim entry + 全量视图 + RPC） | 低：纯新增读路径 |
| 阶段 3 | S3.1 / S3.2 / S3.3（UI 出口） | 低：新增组件 |
| 阶段 4（可选） | S4 搜索扩展 / S5 显示开关 | 中：搜索结果规模与设置面板联动 |

**不可回滚项注意**：S1.5 之前 feature agent 的历史已经被物理删除，**存量已被删的数据无法找回**；修复只能防止今后再删。若需要找回历史，只能从 SQLite 备份或 `ai_persistent_message_store` 的 WAL/备份中恢复。

---

## 7. 决策已闭环

五个决策点已在 0.1 节确认，无待定项。落地顺序按参考实现的压缩提交序列（`#commitCompactionEntry`：append entry → 取全量 entries → 重建上下文 → `replaceMessages`）映射为：

1. **阶段 1（S1 存储层统一）**：三条压缩路径统一写 compaction entry + `budget_trim` entry + feature agent 非破坏化。根治 D1/D2/D3/D4。
2. **阶段 2（S2 读路径）**：新增 `deriveTranscriptView`、`threads:messages` 切全量、`threads:transcript`、`history://current/full` 改真全量、搜索覆盖全量 entries。根治 D5/D7，并给用户「看回来」的出口。
3. **阶段 3（S3 UI）**：压缩卡边界 id + 分隔线渲染 + 只读抽屉。

每阶段均带 jest 回归（见 S6）。

**阶段 1 的存量限制**：feature agent 链路在修复前已被物理删除的历史**无法找回**；修复只保证此后不再删。

---

## 附：参考实现（`D:/code/oh-my-pi`）的关键事实摘录

- `packages/agent/src/compaction/entries.ts:34-54` / `packages/coding-agent/src/session/session-entries.ts:133-157`：`CompactionEntry` = `summary + firstKeptEntryId + tokensBefore (+ tokensAfter / method / preserveData / warning)`。
- `packages/coding-agent/src/session/session-manager.ts:3541-3571` `appendCompaction()` → `#recordEntry(entry)`：**只追加，原 entry 一条不删**。
- `packages/coding-agent/src/session/session-context.ts:423-463`：`transcript && !collapseCompactedHistory` → **全部 path entry 按时间序内联渲染，压缩点作为分隔线**；`transcript && collapseCompactedHistory` → 折叠（live TUI）；非 transcript → 折叠（模型上下文）。
- `packages/coding-agent/src/modes/settings.ts:707-718`：`display.collapseCompacted`（boolean，默认 `true`）——「Collapse pre-compaction history behind the summary divider on the live transcript; disable to keep the full transcript inline with dividers at each compaction point」。
- `packages/agent/src/compaction/entries.ts:122-130` `ResetBoundaryEntry` 注释：「The full pre-reset history stays on disk for transcript export.」
