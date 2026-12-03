# R5-06 会话/存储 schema 与数据迁移兼容性

- 上游（只读）：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`），目标 `v19.4.0`（`b28a3d93`）。
- 下游：`D:\code\me\yuan-platform`，分支 `vite`，worker 锁 `19.2.1`。
- 说明：`v19.4.1`（`4d358eb9`）已存在但未发布，本次不使用。
- 本文只读分析，未修改任何业务代码，未提交，未对上游执行 `bun install`。

## 1. 结论摘要

1. **上游会话文件 JSONL 的 schema 版本没有变化**：`CURRENT_SESSION_VERSION` 在 `v19.2.1` 与 `v19.4.0` 都是 `3`，迁移阶梯（v1→v2→v3）逐字未改。
2. **上游 19.2.1→19.4.0 的会话 schema 变化全部是「可选字段新增」**：`SessionHeader.inheritedThroughEntryId?` / `forkBaseline?`、`SessionInitEntry.parentToolCallId?`、兜底补全记录的 `CompletionRecord.offered?`、`Usage.aiu?` / `Usage.aiuMissing?`；没有新增顶层 entry `type`，没有删除/重命名字段，没有改必填字段类型。
3. **压缩/分支条目是类型搬迁而非 schema 变更**：`CompactionEntry` / `BranchSummaryEntry` 的字段原样移到 `packages/agent/src/compaction/entries.ts`，字段集合与 19.2.1 的 `session-entries.ts` 完全一致。
4. **snapcompact 归档基本不变**：`Archive` 的 `text/textHead/textTail/withoutThinking` 在 19.2.1 就已存在；`Frame.font` 只是从受限联合变为 `string` 且仍可选，`Frame.variant` 仍在，旧版「legacy 帧」判定（`font===undefined && variant===undefined`）不会被误触发。
5. **兼容性判定：双向基本安全**。19.2.1 产生的 v3 会话文件，19.4.0 可直接读取；19.4.0 写出的 v3 文件回退 19.2.1 也不会导致读取崩溃（多余可选字段被忽略、未知 `customType` 被忽略），但会丢失 19.4.0 新增特性状态（fork 计费基线、AIU 用量、定时 prompt、工具审批等）。
6. **派生库有增量迁移**：`stats` 包新增 `messages.aiu_nano` 列与 `tool_approvals` 表（`ALTER TABLE ... ADD COLUMN`，可空/默认值），`ROLLUP_VERSION` 3→4；均为可重建的派生库，非权威数据。
7. **下游 `yuna-sessions` 会话格式是独立分叉（`kind` 判别 + 数字时间戳 + header `v=1`），不是上游 v3（`type` + ISO 时间戳）格式**。因此本轮上游会话 schema 变更对下游自有会话 JSONL 无直接破坏；下游仅通过 `@oh-my-pi/snapcompact`（工具 worker 帧）间接共享上游压缩产物，该部分格式兼容。

## 2. 证据与命令

### 2.1 定位上游会话/存储实现

命令：

```pwsh
git -C D:\code\oh-my-pi ls-tree -r --name-only v19.2.1 -- packages/coding-agent/src/session
git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- packages/coding-agent/src/session packages/agent/src/compaction packages/snapcompact/src packages/stats/src packages/mnemopi/src
```

关键实现文件：`packages/coding-agent/src/session/session-entries.ts`（entry/header 类型与版本常量）、`session-migrations.ts`（版本迁移）、`session-loader.ts`（JSONL 容错解析）、`session-storage.ts`（文件存储/租约）、`session-context.ts`（压缩恢复与上下文重建）、`session-metadata.ts`（未改）、`checkpoint-entries.ts`（未改）、`turn-persistence.ts`（未改）、`history-storage.ts`、`packages/agent/src/compaction/entries.ts`、`packages/snapcompact/src/snapcompact.ts`、`packages/stats/src/db.ts`、`packages/mnemopi/src/core/beam/schema.ts`。

上游落盘位置（`packages/utils/src/dirs.ts:1078`）：

```
/** Get the sessions directory (~/.omp/agent/sessions). */
export function getSessionsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "sessions", "data");
}
```

blob 存储 `~/.omp/agent/blobs`（`dirs.ts:1083`），统计库由 `getStatsDbPath()`（`agent-storage.ts` 引用）。

### 2.2 版本常量与迁移未变

```pwsh
git -C D:\code\oh-my-pi grep -n "CURRENT_SESSION_VERSION" v19.2.1 -- packages/coding-agent/src/session/session-entries.ts
git -C D:\code\oh-my-pi grep -n "CURRENT_SESSION_VERSION" v19.4.0 -- packages/coding-agent/src/session/session-entries.ts
```

摘录（两版一致，仅行号不同）：

```
v19.2.1:packages/coding-agent/src/session/session-entries.ts:17:export const CURRENT_SESSION_VERSION = 3;
v19.4.0:packages/coding-agent/src/session/session-entries.ts:22:export const CURRENT_SESSION_VERSION = 3;
```

`session-migrations.ts` 无 diff（两版完全相同），核心摘录（`session-migrations.ts:64-75`）：

```ts
export function migrateToCurrentVersion(entries: FileEntry[]): boolean {
	const header = entries.find(e => e.type === "session") as SessionHeader | undefined;
	const version = header?.version ?? 1;
	const hasNonHeaderEntries = entries.some(e => e.type !== "session");
	const unindexed =
		hasNonHeaderEntries && entries.every(e => e.type === "session" || typeof e.id !== "string" || e.id.length === 0);
	if (version >= CURRENT_SESSION_VERSION && !unindexed) return false;
	if (version < 2 || unindexed) migrateV1ToV2(entries);
	if (version < 3) migrateV2ToV3(entries);
	else if (header) header.version = CURRENT_SESSION_VERSION;
	return true;
}
```

### 2.3 会话文件读取容错（未知条目/坏行不崩）

`session-loader.ts:161` 使用 `parseJsonlLenient`，坏记录只计数；未知 entry `type` 在 `buildSessionContext` 的分支链中不匹配即被忽略（`session-context.ts` 仅对已知 `entry.type` 做分支）。摘录（`session-loader.ts:155-172`）：

```ts
export function parseSessionContent(content: string): SessionLoadResult {
	const { body, slot } = splitTitleSlot(content);
	let malformedRecords = 0;
	const entries = parseJsonlLenient<RawFileEntry>(body, {
		onMalformedRecord: () => {
			malformedRecords++;
		},
	}) as FileEntry[];
	applyTitleSlot(entries[0], slot);
	return {
		entries,
		titleSlot: slot,
		malformedRecords,
		sourceSize: Buffer.byteLength(content, "utf8"),
		invalidHeader: entries.length > 0 ? !isValidSessionHeader(entries[0]) : malformedRecords > 0,
	};
}
```

### 2.4 未改动文件（证明无 schema 变动）

```pwsh
git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- `
  packages/coding-agent/src/session/session-index.ts `
  packages/coding-agent/src/session/sql-session-storage.ts `
  packages/coding-agent/src/session/session-metadata.ts `
  packages/coding-agent/src/session/checkpoint-entries.ts `
  packages/coding-agent/src/session/artifacts.ts `
  packages/coding-agent/src/session/turn-persistence.ts `
  packages/coding-agent/src/session/model-usage-journal.ts
```

输出为空 => 上述文件（会话索引库、SQL 会话存储、会话元数据、检查点条目、工件、回合持久化、用量日志）在 19.2.1→19.4.0 之间无任何改动。`session-migrations.ts` 同样无 diff。

## 3. schema 变化明细

### 3.1 SessionHeader 新增可选字段（`session-entries.ts`）

```pwsh
git -C D:\code\oh-my-pi diff v19.2.1 v19.4.0 -- packages/coding-agent/src/session/session-entries.ts
```

摘录（`session-entries.ts:106-123`，19.4.0）：

```ts
	/**
	 * Last entry a fork copied from its parent with the inherited spend reset (`forkFrom` with
	 * `resetInheritedCost`). Model calls at or before it, in file order, are the parent's: billing
	 * readers that see both transcripts leave them to the parent. Kept by sessions derived from the fork.
	 */
	inheritedThroughEntryId?: string;
	/** Spend this session already held when it was forked: its counters start from zero above it. */
	forkBaseline?: SessionSpend;
}

/** A session's spend as the status line bills it: its own calls, its subagent tree's, and their AI credits. */
export interface SessionSpend {
	own: number;
	subagents: number;
	aiu?: AiuTotals;
}
```

- 均为 `?` 可选，旧版读取忽略多余字段；旧文件没有这些字段，新版按 `undefined` 处理。

### 3.2 SessionInitEntry 新增可选字段（`session-entries.ts:418-420`）

```ts
	/**
	 * Id of the parent's `task` call that spawned this subagent. `omp --restore` reads it to tell
	 * which of the parent's cut-off calls continue as restored background jobs. Absent on older files.
	 */
	parentToolCallId?: string;
```

### 3.3 压缩/分支条目：类型搬迁，字段不变

`CompactionEntry` / `BranchSummaryEntry` 从 `session-entries.ts` 改为 `extends` 核心包类型：

```pwsh
git -C D:\code\oh-my-pi show v19.4.0:packages/agent/src/compaction/entries.ts
```

摘录（`packages/agent/src/compaction/entries.ts:34-62`）：

```ts
export interface CompactionEntry<T = unknown> extends SessionEntryBase {
	type: "compaction";
	summary: string;
	shortSummary?: string;
	firstKeptEntryId: string;
	tokensBefore: number;
	/** Last entry covered by native replay; later entries may precede the compaction record. */
	providerReplayThroughEntryId?: string;
	details?: T;
	preserveData?: Record<string, unknown>;
	fromExtension?: boolean;
	warning?: string;
}

export interface BranchSummaryEntry<T = unknown> extends SessionEntryBase {
	type: "branch_summary";
	fromId: string;
	summary: string;
	details?: T;
	fromExtension?: boolean;
}
```

对比 19.2.1 原定义，字段集合一致（注释/措辞差异），**无字段增删/类型变化**。

### 3.4 Usage / CompletionRecord 新增可选字段

`Usage` 结构（`packages/catalog/src/types.ts:284-300`，19.4.0，19.2.1 无 `aiu`）：

```ts
	aiu?: {
		/** Server-reported `total_nano_aiu` (1 AIU = 1e9 nano-AIU). */
		nano: number;
		nanoByType?: { input?: number; cacheRead?: number; cacheWrite?: number; output?: number };
	};
	/**
	 * Set when the model declares a billing frame (`reports-aiu`) and the call finished without one.
	 */
	aiuMissing?: boolean;
```

`CompletionRecord.offered?: boolean`（`session-entries.ts` diff，可选，仅 composer 预测用）。`Usage` 嵌在 assistant message entry 内，旧版读取忽略未知字段。

### 3.5 UsageStatistics 新增必填聚合字段（运行期计算，非落盘权威）

`session-entries.ts:522-538`（19.4.0）：

```ts
export interface UsageStatistics {
	...
	/** Server-reported AI credits (nano-AIU) of this session's own calls: assistant messages and `model_usage`. */
	aiuNano: number;
	/** Own calls whose model declares a billing frame that never arrived; positive makes `aiuNano` a lower bound. */
	aiuUnknownCalls: number;
}
```

该结构由 `SessionManager` 在内存中从 entry 重新聚合（`session-manager.ts:425-439` 的 `emptyUsageStatistics()` 置零、`:740-741` 累加），不从文件反序列化，故不是落盘兼容点。

### 3.6 派生库：stats.db

```pwsh
git -C D:\code\oh-my-pi diff v19.2.1 v19.4.0 -- packages/stats/src/db.ts
```

摘录（`packages/stats/src/db.ts:447-461`、`:508-514`、`packages/stats/src/rollup.ts:60`）：

```sql
CREATE TABLE IF NOT EXISTS tool_approvals (
	session_file TEXT NOT NULL,
	tool_call_id TEXT NOT NULL,
	parent_tool_call_id TEXT,
	...
	PRIMARY KEY (session_file, tool_call_id)
) WITHOUT ROWID;
```

```ts
// Server-reported Copilot AI credits (nano-AIU). NULL means unknown, never zero.
if (!messageColumns.some(column => column.name === "aiu_nano")) {
	db.run("ALTER TABLE messages ADD COLUMN aiu_nano REAL");
}
```

```ts
const ROLLUP_VERSION = "4"; // 19.2.1 为 "3"
```

stats.db 由会话 JSONL 解析重建，迁移为增量列/表，旧库可直接升级；重建亦不丢权威数据。

### 3.7 mnemopi BEAM 库

`packages/mnemopi/src/core/beam/schema.ts` 仅有触发器管理改为 `replaceTrigger`（避免每次打开写锁），表结构、FTS 表、`memoria_facts` 未变；`packages/mnemopi/src/db.ts` 只改事务辅助函数，无 schema 变化。

## 4. 兼容性判定（向前/向后）

| 方向 | 结论 | 依据 |
| --- | --- | --- |
| 19.2.1 会话文件 → 19.4.0 读取 | **可读** | 版本同为 3；迁移阶梯未变；新字段均可选；`parseJsonlLenient` 容错坏行；未知 `type` 被忽略 |
| 19.4.0 会话文件 → 19.2.1 读取 | **可读，功能降级** | 无版本号提升、无新顶层 `type`；新增字段均为可选 JSON 属性，旧版反序列化忽略；新 `customType`（如 `scheduled_prompts`、`tool_execution_start`、`session_exit`、`provider_refusal`、`restored_subagents`）被旧版忽略，仅丢失对应新特性状态 |
| 19.4.0 fork 计费去重 | 回退时可能重复计费 | `inheritedThroughEntryId` / `forkBaseline` 为新增语义，19.2.1 不识别，父子 fork 的 spend 可能被各算一次（显示层问题，非数据损坏） |
| snapcompact 归档 | **双向可读** | `Archive` 字段 19.2.1 已存在；`Frame.font` 仍可选；新帧保留 `variant`，不会误判 legacy |

**有无 migration 代码**：有，但仅覆盖历史 v1→v2→v3（`session-migrations.ts:14`、`:44`），本次 19.2.1→19.4.0 未触发任何迁移（版本相同）。19.4.0 无需对 19.2.1 文件做结构迁移。

## 5. 压缩/检查点影响

### 5.1 压缩条目格式

- `CompactionEntry` 字段未变（见 3.3）。19.4.0 `session-context.ts` 重构了 `retainedStart` 计算（`session-context.ts:590-610`），但保留对旧语义 `firstKeptEntryId` 的分支：`firstKeptIdx >= 0 ? firstKeptIdx : ...`，旧文件正常回放。
- 19.4.0 对 Anthropic native compaction 仍写 `firstKeptEntryId: ""` + `providerReplayThroughEntryId`（该模式 19.2.1 已存在并处理），非新增破坏点。
- `session-stats.ts` 仅把 `anchorIndex + 1` 改为 `usageTailStart(activeMessages, anchorIndex)`，属用量尾部锚点修正，不写文件结构。

### 5.2 snapcompact 压缩产物（`preserveData["snapcompact"]`）

```pwsh
git -C D:\code\oh-my-pi grep -n "PRESERVE_KEY\|export interface Frame\|export interface Archive" v19.4.0 -- packages/snapcompact/src/snapcompact.ts
```

摘录（`snapcompact.ts:596`、`:603-645`、`:627-650`）：

```ts
export const PRESERVE_KEY = "snapcompact";

export interface Frame {
	data: string;
	...
	/** Font label on frames written by the old bundled-font renderer. */
	font?: string;
	/** Shape ink metadata (absent on legacy frames, which used `sent`). */
	variant?: Shape["variant"];
	lineRepeat?: number;
	columns?: number;
	stopwordDim?: boolean;
	detail?: ImageContent["detail"];
}

export interface Archive {
	frames: Frame[];
	totalChars: number;
	truncatedChars: number;
	text?: string;
	textHead?: string;
	textTail?: string;
	withoutThinking?: ArchiveView;
}
```

- 19.2.1 的 `Archive` 同样含 `text/textHead/textTail/withoutThinking`（`snapcompact.ts:682`、`:688`）。
- 代码显式兼容「无 `text` 的旧归档」：`snapcompact.ts:2611` 注释「An archive persisted without `text` (written before the text-first layout)」。
- 旧版「legacy 帧」判定 `hasLegacySnapcompactFrames`（`session-context.ts:58`）只看 `font===undefined && variant===undefined`；19.4.0 新帧保留 `variant`，不会被误判。

### 5.3 检查点

`checkpoint-entries.ts`、`turn-persistence.ts`、`session-metadata.ts`、`artifacts.ts` 无 diff，检查点/工件格式本轮未变。

## 6. 下游迁移与回滚方案

### 6.1 下游落盘位置（grep 结果）

| 数据 | 路径 | 证据 |
| --- | --- | --- |
| IDE 聊天会话 JSONL | `<userData>/yuna-sessions/<workspaceKey>/<threadId>.jsonl` | `chatStartupPreheatWiring.ts:20,41`；`ideChatService.ts:8013` |
| 子代理转录 | `<userData>/subagent_transcripts/` | `ideChatService.ts:2333-2341` |
| 会话 blob 存储 | `<userData>/yuna-sessions/blobs` | `blobRegistryCore.ts:33,99` |
| 转录检索索引库 | `<userData>/session-index/transcripts.db` | `sessionTranscriptIndexCore.ts:56-57` |
| 会话打包归档 | `yuna-session-pack`（magic/version/schema 均 1） | `sessionPackConstants.ts:10,13,16` |
| 工具审批 | 会话内 `custom` entry（非独立库） | `toolApprovalRecordsStore.ts` 头部；`toolApprovalRecordsCore.ts` |

### 6.2 下游会话 schema（与上游 v3 不同）

`sessionJsonlCore.ts:25-28`、`:70-83`、`:96-107`：

```ts
export const SESSION_HEADER_SLOT_BYTES = 256;
// info 会话文件当前 schema 版本（header v 字段；0/缺省=旧版会话）
export const SESSION_FILE_VERSION = 1;

export interface SessionHeaderMeta {
  threadId: string;
  workspaceKey: string;
  title: string;
  createdAt: number;
  continuationOf?: string;
  forkedFrom?: SessionHeaderForkOrigin;
}

export interface SessionEntryBase {
  id: string;
  parentId?: string | null;
  timestamp: number;   // 数字毫秒
  kind: string;        // 判别字段为 kind（上游为 type）
  [key: string]: unknown;
}
```

- 下游用 `kind` 判别 + 数字时间戳 + header `v=1`；上游用 `type` 判别 + ISO 字符串时间戳 + `version=3`。
- 下游 `sessionEntriesCore.ts:377-392` 的 `migrateLegacySessionEntry` 仅在 `headerVersion < 1` 时把 `type`→`kind`、ISO 时间戳→数字；`sessionMigrationCore.ts:30-33` 版本门控。上游 v3 文件（`v=3`）不会走该迁移，条目会因缺 `kind` 被丢弃（见 `isSessionEntry` `sessionEntriesCore.ts:420`）。**但这只影响「跨格式喂入」，正常流程不成立**：下游不读取 `~/.omp/agent/sessions` 的 v3 文件。

### 6.3 迁移方案

1. **上游 OMP 运行时（写 `~/.omp/agent/sessions`）**
   - 升级前备份整个 `~/.omp/agent/sessions` 与 `~/.omp/agent/blobs`（含 `index.sqlite` 类派生库，若有）。
   - 因版本号仍为 3、迁移阶梯未变、字段均可选，**升级无需数据迁移**；19.4.0 直接读取旧文件。
   - 回滚安全：19.2.1 读取 19.4.0 文件不会崩溃；建议回滚前同样备份，若在意 fork 计费/审批/定时 prompt 状态丢失，回滚后以备份覆盖。
2. **下游 `yuna-sessions`**
   - 本轮上游会话 schema 变更不触及下游格式，**无需迁移**；保持 `SESSION_FILE_VERSION=1` 不变。
   - 如需采纳上游新语义（AIU 用量、工具审批、fork 计费基线），按「可选字段 + 版本门控」增量落地：新 entry 字段一律可选；需要行为切换时把 `SESSION_FILE_VERSION` 升到 `2`，并在 `sessionMigrationCore.ts` 增加 `headerVersion < 2` 阶梯，同时保留对 v1 的回读。
3. **派生库（下游 `transcripts.db`）**
   - 已是版本化派生库（`TRANSCRIPT_ARCHIVE_INDEX_VERSION=1`，`sessionTranscriptIndexTypes.ts:16`）；可随时重建，升级不需迁移。
4. **snapcompact（下游工具 worker 动态导入 `@oh-my-pi/snapcompact`）**
   - 归档格式双向兼容，升级后读取旧帧/旧归档安全；无需迁移。
5. **双读/回滚**
   - 会话 JSONL：写前 `expectedSize/mtime` 快照校验（`sessionJsonlCore.ts` 的 `appendEntriesGuarded`、`rewriteSessionFileMigrated`），并发冲突即放弃重试，天然支持「保留旧文件 + 新版本重写」双读过渡。
   - 建议保留升级前 `yuna-sessions` 的整目录快照，回滚时整目录还原，规避任何字段级不兼容。

### 6.4 备份与版本字段建议

- 备份：`~/.omp/agent/sessions`、`~/.omp/agent/blobs`（上游）；`<userData>/yuna-sessions`、`<userData>/session-index`（下游）。
- 版本字段：上游以 `SessionHeader.version=3` 为准（不变）；下游以 header `v=1` 与 `SESSION_PACK_VERSION/SCHEMA_VERSION=1` 为准。任何采纳上游新特性导致形状变化时，必须递增下游 `SESSION_FILE_VERSION` 并补迁移阶梯，禁止原地改字段语义。

## 7. 风险与待决

已确认风险：

1. **回退丢特性状态（非损坏）**：19.4.0 写出的 `scheduled_prompts`、`tool_execution_start`、`session_exit`、`provider_refusal`、`restored_subagents` 等新 `customType`，19.2.1 读取时忽略；对应特性状态在旧版不可见/不生效。
2. **fork 计费重复**：19.2.1 不识别 `inheritedThroughEntryId` / `forkBaseline`，父子 fork 的展示成本可能重复累计。
3. **派生库回退**：stats.db 回退到 19.2.1 时，`tool_approvals` 表与 `aiu_nano` 列被旧版忽略（SQLite 容忍多余列/表），但旧版不会写入新字段；派生库可重建，无权威数据风险。

待决（本范围未能确认，需相关轮次/负责人确认）：

1. 下游是否在 R5 中同时升级**内置 OMP 运行时**（写 `~/.omp/agent/sessions`），及其版本来源/打包方式（`codeCliAcp.ts` 仅设置 `OMP_LOG_LEVEL` 等环境变量，未在本文件确认内置版本）。
2. 下游是否存在把上游 v3 会话文件导入 `yuna-sessions` 的隐藏路径（grep 仅见 Claude/Codex 外部导入，未见 OMP v3 导入；如后续新增需按 6.2 的版本门控处理）。
3. 是否需要在展示层兼容 fork 计费去重（否则回退/旧版读新文件会有重复成本显示）。
4. `v19.4.1` 已在仓库但未发布，本轮按要求排除；若后续采用需重新核对是否引入 schema 变更。

## 8. 结论

- 上游 `v19.2.1 → v19.4.0` 的会话/存储 schema **未发生破坏性变更**：会话 JSONL 版本仍为 3，迁移阶梯未改，所有变化均为可选字段新增或类型搬迁。
- **向前兼容成立**：19.2.1 会话文件可被 19.4.0 直接读取。
- **向后兼容成立（有功能降级）**：19.4.0 文件可被 19.2.1 读取，不会崩溃；仅丢失 fork 计费基线、AIU、定时 prompt、工具审批等新特性状态。
- **压缩/检查点**：`CompactionEntry`/`BranchSummaryEntry` 字段不变，snapcompact 归档双向兼容，检查点相关文件未改。
- **下游**：`yuna-sessions` 为独立 `kind`+`v=1` 格式，与上游 v3 互不读取；本轮上游变更对下游自有会话无直接迁移要求。迁移工作的重点应放在「若采纳上游新语义则按可选字段+版本门控增量落地」，以及升级前的目录级备份与回滚演练。
