// info 会话存储核心：JSONL 为权威存储 + 快照迁移/回退（P3.1）
// info 目录约定 <root>/<workspaceKey>/<threadId>.jsonl；首次把快照消息线性补 parentId 链落盘
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

import {
  type BranchSummaryEntry,
  type BudgetTrimEntry,
  type CompactionEntry,
  type CustomEntry,
  type CustomMessageEntry,
  type MessageEntry,
  type ResetBoundaryEntry,
  type SessionEntry,
  inferLeaf,
} from './sessionEntriesCore';
import {
  type ContextNotesPayload,
  CONTEXT_NOTES_TYPE,
  resolveCurrentSegmentId,
} from './contextNotesCore';
import { refBlocksFromParts, type MessageContentBlock } from './sessionMessageBlocksCore';
import {
  appendEntriesGuarded,
  appendSessionEntriesView,
  buildSessionEntriesView,
  isSessionPersistLegacyMode,
  iterateSessionEntriesView,
  materializeSessionEntriesView,
  readEntriesCachedView,
  type ParsedSessionHeader,
  readEntriesCached,
  type SessionEntriesView,
  rewriteSessionFileMigrated,
  SESSION_FILE_VERSION,
  writeSessionFile,
  writeSessionFileWithPersisted,
  type SessionFileSnapshot,
} from './sessionJsonlCore';
import { loadValidatedSessionEntries } from './sessionMigrationCore';
import { resolveContinuationForThread } from './sessionContinuationStore';
import { aiLogger } from '../../../logger';
import { stowSessionColdEntries } from './sessionColdStowCore';

// info 迁移/回退使用的消息最小形状（含渲染层附加字段，保证历史回放保真）
export interface SessionStoreMessage {
  // info 消息 id（迁移时作为 entry id）
  id: string;
  // info 角色
  role: string;
  // info 正文
  content: string;
  // info 终态标记
  status?: string;
  // info 本轮思考纯文本（历史折叠块数据源；旧数据缺省）
  thinking?: string;
  // info 结构化附加字段（图片/文件引用等）
  parts?: unknown[];
  // info 结构化内容块（可选；旧消息无此字段，读取端按 parts 回退）
  blocks?: MessageContentBlock[];
  // info 旁注元数据
  meta?: unknown;
  // info 轮次用量锚
  usage?: unknown;
  // info 是否在渲染层展示（false=仅注入模型上下文的隐藏通知；缺省展示）
  display?: boolean;
}

// info 线程元数据（header 与目录归属数据源）
export interface SessionThreadMeta {
  // info 工作区键（目录归属）
  workspaceKey: string;
  // info 会话标题
  title: string;
  // info 创建时间
  createdAt: number;
}

// info 存储消息 entry（在 message 基础上保留渲染层附加字段；blocks 继承自 MessageEntry）
export interface StoredMessageEntry extends MessageEntry {
  // info 本轮思考纯文本
  thinking?: string;
  // info 结构化附加字段
  parts?: unknown[];
  // info 旁注元数据
  meta?: unknown;
  // info 轮次用量锚
  usage?: unknown;
  // info 是否在渲染层展示（false=仅注入模型上下文的隐藏通知；缺省展示）
  display?: boolean;
  // info 旧会话完整消息原文（仅历史数据携带；新写入不再双写）
  raw?: unknown;
}

// info 加载结果
export interface SessionLoadResult {
  // info 消息序列（当前分支）
  messages: SessionStoreMessage[];
  // info entry 序列（磁盘全量）
  entries: SessionEntry[];
  // info 数据来源：jsonl=磁盘权威 / snapshot=快照回退
  source: 'jsonl' | 'snapshot';
}

// info 路径段清洗（Windows 非法字符归一 + 空值占位）
export function sanitizeSegment(value: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || '_';
}

// info 续写副本路由表（源会话文件 → 最新续写副本；进程内解析一次后读写同口径）
const continuationFileByBase = new Map<string, string>();

// info 会话基础文件路径（<root>/<workspaceKey>/<threadId>.jsonl，不含续写路由）
export function baseSessionFilePath(input: {
  // info 会话存储根
  root: string;
  // info 工作区键
  workspaceKey: string;
  // info 线程 id
  threadId: string;
}): string {
  return path.join(input.root, sanitizeSegment(input.workspaceKey), `${sanitizeSegment(input.threadId)}.jsonl`);
}

// info 会话文件路径（基础路径命中续写路由时返回最新副本，保证读写落到同一文件）
export function sessionFilePath(input: {
  // info 会话存储根
  root: string;
  // info 工作区键
  workspaceKey: string;
  // info 线程 id
  threadId: string;
}): string {
  const base = baseSessionFilePath(input);
  return continuationFileByBase.get(base) ?? base;
}

// info 登记续写副本路由（装载解析后调用；同一基础路径只登记一次）
export function registerSessionContinuation(baseFile: string, continuationFile: string): void {
  if (path.resolve(baseFile) === path.resolve(continuationFile)) {
    return;
  }
  continuationFileByBase.set(baseFile, continuationFile);
}

// info 查询续写副本路由（诊断与测试用）
export function readSessionContinuationTarget(baseFile: string): string | undefined {
  return continuationFileByBase.get(baseFile);
}

// info 单一映射：存储消息 → 存储消息 entry（迁移补链与镜像追加共用，字段映射只维护这一处）
export function storedEntryFromMessage(input: {
  // info 待落库消息
  message: SessionStoreMessage;
  // info 消息缺 id 时的兜底 entry id
  fallbackId: string;
  // info 父 entry id（根为 null）
  parentId: string | null;
  // info 时间戳
  timestamp: number;
}): StoredMessageEntry {
  const message = input.message;
  // info 引用块优先取消息自带 blocks；缺省时由附件引用 parts 派生（引用同一结构，不复制大负载）
  const blocks = message.blocks ?? refBlocksFromParts(message.parts) ?? undefined;
  return {
    id: message.id || input.fallbackId,
    parentId: input.parentId,
    timestamp: input.timestamp,
    kind: 'message',
    role: message.role as MessageEntry['role'],
    content: message.content,
    ...(message.status ? { status: message.status } : {}),
    // info 思考文本随消息落库，供历史折叠块还原
    ...(message.thinking ? { thinking: message.thinking } : {}),
    ...(message.parts ? { parts: message.parts } : {}),
    ...(blocks ? { blocks } : {}),
    ...(message.meta !== undefined ? { meta: message.meta } : {}),
    ...(message.usage !== undefined ? { usage: message.usage } : {}),
    ...(message.display === false ? { display: false } : {}),
  };
}

// info 快照消息 → 线性 parentId 链 entries（时间戳按基准 + 序号递增）
export function buildEntriesFromMessages(
  messages: readonly SessionStoreMessage[],
  baseTimestamp: number,
): SessionEntry[] {
  const entries: SessionEntry[] = [];
  let prevId: string | null = null;
  messages.forEach((message, index) => {
    // info 兜底 id 与既有迁移口径一致（mig-<序号>）
    const id = message.id || `mig-${index}`;
    entries.push(
      storedEntryFromMessage({ message, fallbackId: id, parentId: prevId, timestamp: baseTimestamp + index }),
    );
    prevId = id;
  });
  return entries;
}

// info 单条 message/custom_message entry → 存储消息（优先还原原文，保附加字段无损）
export function entryToStoreMessage(entry: MessageEntry | CustomMessageEntry): SessionStoreMessage {
  const stored = entry as StoredMessageEntry;
  // info 无损还原：raw 存在时直接返回完整消息原文（含渲染层附加字段）
  if (stored.raw && typeof stored.raw === 'object' && !Array.isArray(stored.raw)) {
    const raw = stored.raw as SessionStoreMessage;
    // info blocks 补全：旧 raw 镜像早于 blocks 字段时由 entry 层补齐（round-trip 不丢块）；两者并存以 raw 为准
    return !raw.blocks && stored.blocks ? { ...raw, blocks: stored.blocks } : raw;
  }
  return {
    id: entry.id,
    role: entry.role,
    content: entry.content,
    ...(('status' in entry && typeof entry.status === 'string') ? { status: entry.status } : {}),
    ...(stored.thinking ? { thinking: stored.thinking } : {}),
    ...(stored.parts ? { parts: stored.parts } : {}),
    ...(stored.blocks ? { blocks: stored.blocks } : {}),
    ...(stored.meta !== undefined ? { meta: stored.meta } : {}),
    ...(stored.usage ? { usage: stored.usage } : {}),
    ...(stored.display === false ? { display: false } : {}),
  };
}

// info 回退重挂副本 id 前缀（rea-<原 entry id>；与原 entry 区分防镜像同步误判）
const REMOUNT_ID_PREFIX = 'rea-';

/**
 * 构建回退重挂消息副本（sibling 工具结果 → 新 id 存储消息）
 *
 * @param entry 待重挂 entry
 * @returns 新 id 副本；非工具消息 entry 返回 null
 */
export function buildRewindRemountMessage(entry: SessionEntry): SessionStoreMessage | null {
  if (entry.kind !== 'message' || entry.role !== 'tool') {
    return null;
  }
  // info 投影复用 entryToStoreMessage 单一映射（含 blocks/附加字段），仅覆盖重挂 id 前缀
  const stored = entryToStoreMessage(entry);
  return {
    // info 新 id（rea-<原 id>）：与原 entry 区分，镜像同步按 id 去重不会重复追加
    ...stored,
    id: `${REMOUNT_ID_PREFIX}${entry.id}`,
  };
}

/**
 * 回退 sibling 重挂：把同批工具结果副本按链追加到分支点之后（新分支保留已完成工作）
 *
 * @param input 重挂输入
 * @returns 追加数量与末条副本 id（零追加时为 null）
 */
export async function appendRewindRemounts(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 链式追加起点（branch entry id）
  parentId: string | null;
  // info 待重挂的同批工具结果 entry
  entries: readonly SessionEntry[];
}): Promise<{ appended: number; lastParentId: string | null }> {
  if (input.entries.length === 0) {
    return { appended: 0, lastParentId: null };
  }
  // info 幂等保护：已存在同 id 副本时跳过，防重复回退产生重复 entry
  const file = sessionFilePath({ root: input.root, workspaceKey: input.meta.workspaceKey, threadId: input.threadId });
  const seen = new Set((await readSessionEntries(file)).map((entry) => entry.id));
  let parentId = input.parentId;
  let appended = 0;
  for (const entry of input.entries) {
    const message = buildRewindRemountMessage(entry);
    if (!message || seen.has(message.id)) {
      continue;
    }
    const result = await appendMessageEntry({
      root: input.root,
      meta: input.meta,
      threadId: input.threadId,
      message,
      parentId,
    });
    if (!result.ok) {
      // info 追加失败即止：重挂属增强语义，失败不阻断回退主流程
      break;
    }
    seen.add(message.id);
    parentId = result.id;
    appended += 1;
  }
  return { appended, lastParentId: appended > 0 ? parentId : null };
}

// info 判定压缩提示卡（compaction/budget 的派生投影，非历史消息）
// info 卡片正文已由 compaction entry 的 summary 承载，落盘会与之重复出现
export function isCompactionNoticeMessage(message: Pick<SessionStoreMessage, 'meta'>): boolean {
  const meta = message.meta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return false;
  }
  const compaction = (meta as { compaction?: unknown }).compaction;
  return compaction !== null && compaction !== undefined;
}

// info entry 序列 → 存储消息序列（仅 message/custom_message，保留附加字段）
function entriesToStoreMessages(entries: readonly SessionEntry[]): SessionStoreMessage[] {
  const out: SessionStoreMessage[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'message' && entry.kind !== 'custom_message') {
      continue;
    }
    out.push(entryToStoreMessage(entry));
  }
  return out;
}

// info 迁移时间基准（缺省当前时间；测试可注入）
function resolveBaseTimestamp(now: (() => number) | undefined, count: number): number {
  const base = now ? now() : Date.now();
  return base - count;
}

// info 迁移：JSONL 缺失时把快照消息线性补链写入（幂等，已存在直接返回）
export async function migrateSnapshotToJsonl(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 快照消息
  messages: readonly SessionStoreMessage[];
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ migrated: boolean; file: string }> {
  const file = sessionFilePath({ root: input.root, workspaceKey: input.meta.workspaceKey, threadId: input.threadId });
  try {
    await fs.access(file);
    return { migrated: false, file };
  } catch {
    // info 文件缺失：执行迁移
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const entries = buildEntriesFromMessages(input.messages, resolveBaseTimestamp(input.now, input.messages.length));
  const persisted = await writeSessionFileWithPersisted(
    file,
    {
      threadId: input.threadId,
      workspaceKey: input.meta.workspaceKey,
      title: input.meta.title,
      createdAt: input.meta.createdAt,
    },
    entries,
  );
  // info 迁移后登记校验缓存与线程缓存：后续追加直接命内存，不再全量读盘
  // info 校验缓存必须与 JSONL 原始缓存解耦（否则追加会双写同一条目）
  const baseline = await fs.stat(file);
  primeValidatedEntriesCache(file, [...(persisted as unknown as SessionEntry[])], {
    sizeBytes: baseline.size,
    updatedAt: baseline.mtimeMs,
  });
  cacheThreadSessionEntries(input.threadId, entries);
  return { migrated: true, file };
}

// info 迁移后回写：旧版会话装载即升级 header 至当前版本（原子替换；无 header 旧文件跳过防覆盖首行）
async function maybeRewriteMigratedSession(input: {
  // info 会话文件路径
  file: string;
  // info 装载解析出的 header
  header: ParsedSessionHeader;
  // info 装载读取时的体积基线
  expectedSize: number;
  // info 迁移后的完整 entry 序列
  entries: readonly SessionEntry[];
}): Promise<void> {
  // info 当前/前向版本不回写；无 header 旧文件（首行非 header）禁止回写覆盖
  if (input.header.version >= SESSION_FILE_VERSION || input.header.threadId === '') {
    return;
  }
  const rewritten = await rewriteSessionFileMigrated({
    file: input.file,
    expectedSize: input.expectedSize,
    meta: {
      threadId: input.header.threadId,
      workspaceKey: input.header.workspaceKey,
      title: input.header.title,
      createdAt: input.header.createdAt,
    },
    entries: input.entries,
  });
  if (rewritten) {
    aiLogger.info(
      `[ide-agent] 会话版本迁移回写完成: thread=${input.header.threadId}, v${input.header.version}→v${SESSION_FILE_VERSION}`,
    );
  }
}

// info 加载：JSONL 优先，缺失/损坏回退快照
export async function loadSession(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 快照回退消息
  snapshotMessages?: readonly SessionStoreMessage[];
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<SessionLoadResult> {
  const baseFile = baseSessionFilePath({
    root: input.root,
    workspaceKey: input.meta.workspaceKey,
    threadId: input.threadId,
  });
  // info 续写链解析：源线程被移动到新文件后，装载与后续写入都跟随最新副本
  let file = sessionFilePath({
    root: input.root,
    workspaceKey: input.meta.workspaceKey,
    threadId: input.threadId,
  });
  if (path.resolve(file) === path.resolve(baseFile)) {
    const continuation = await resolveContinuationForThread({
      directory: path.dirname(baseFile),
      baseFile,
      threadId: input.threadId,
    });
    if (continuation) {
      registerSessionContinuation(baseFile, continuation.file);
      file = continuation.file;
      aiLogger.info(
        `[ide-agent] 会话续写链跟随: thread=${input.threadId}, copies=${continuation.chain.length}`,
      );
    }
  }
  try {
    const read = await readEntriesCached(file);
    // info 装载管线：先版本迁移再载荷校验（旧版会话随后回写当前版本 header）
    const pipeline = loadValidatedSessionEntries({ headerVersion: read.header.version, rawEntries: read.entries });
    primeValidatedEntriesCache(file, pipeline.entries, {
      sizeBytes: read.sizeBytes,
      updatedAt: read.updatedAt,
    });
    // info 装载后把上下文之外消息的大字段外置，读取透明回载
    stowSessionColdEntries({ sessionFile: file, entries: pipeline.entries });
    await maybeRewriteMigratedSession({ file, header: read.header, expectedSize: read.sizeBytes, entries: pipeline.entries });
    return { messages: entriesToStoreMessages(pipeline.entries), entries: pipeline.entries, source: 'jsonl' };
  } catch {
    // info 磁盘缺失/损坏：回退内存快照
    const snapshot = input.snapshotMessages ?? [];
    return {
      messages: [...snapshot],
      entries: buildEntriesFromMessages(snapshot, resolveBaseTimestamp(input.now, snapshot.length)),
      source: 'snapshot',
    };
  }
}

// info 生成 entry id（短随机后缀，前缀标注种类）
function makeEntryId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

// info 确保会话文件存在（缺失时写入 header；历史完整性由调用方先行迁移保证）
async function ensureSessionFile(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
}): Promise<string> {
  const file = sessionFilePath({ root: input.root, workspaceKey: input.meta.workspaceKey, threadId: input.threadId });
  try {
    await fs.access(file);
  } catch {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeSessionFile(
      file,
      {
        threadId: input.threadId,
        workspaceKey: input.meta.workspaceKey,
        title: input.meta.title,
        createdAt: input.meta.createdAt,
      },
      [],
    );
    // info 新建文件后登记空校验缓存：首次追加无需再全量读盘
    const baseline = await fs.stat(file);
    primeValidatedEntriesCache(file, [], { sizeBytes: baseline.size, updatedAt: baseline.mtimeMs });
  }
  return file;
}

// info 进程级校验后 entries 缓存项（文件 → 已迁移/校验条目 + 体积/mtime 基线）
interface ValidatedEntriesCacheEntry {
  // info 校验后的分块条目视图
  view: SessionEntriesView<SessionEntry>;
  // info 文件体积基线
  sizeBytes: number;
  // info 文件修改时间基线
  updatedAt: number;
}

// info 按解析后绝对路径索引的校验后 entries 缓存（热写路径父节点解析/去重数据源）
const validatedEntriesCache = new Map<string, ValidatedEntriesCacheEntry>();

// info 缓存键归一化
function validatedCacheKey(file: string): string {
  return path.resolve(file);
}

/**
 * 读取 entries 与读取时文件快照（缓存优先；并发写校验基准：条数/体积/mtime）。
 * 文件未变时直接复用内存条目，避免每次追加重复全量读盘与载荷校验。
 * @param file 会话文件路径
 * @returns 校验后条目与写入快照
 */
async function readEntriesWithSizeView(
  file: string,
): Promise<{ view: SessionEntriesView<SessionEntry>; snapshot: SessionFileSnapshot }> {
  const read = await readEntriesCachedView(file);
  const key = validatedCacheKey(file);
  const cached = validatedEntriesCache.get(key);
  if (
    !isSessionPersistLegacyMode() &&
    cached &&
    cached.sizeBytes === read.sizeBytes &&
    cached.updatedAt === read.updatedAt
  ) {
    return {
      view: cached.view,
      snapshot: { version: read.view.length, sizeBytes: read.sizeBytes, updatedAt: read.updatedAt },
    };
  }
  const entries = loadValidatedSessionEntries({
    headerVersion: read.header.version,
    rawEntries: materializeSessionEntriesView(read.view),
  }).entries;
  const view = buildSessionEntriesView(entries);
  if (!isSessionPersistLegacyMode()) {
    validatedEntriesCache.set(key, {
      view,
      sizeBytes: read.sizeBytes,
      updatedAt: read.updatedAt,
    });
  }
  return {
    view,
    // info 版本按原始行数计（与 appendEntriesGuarded 的当前快照同口径）
    snapshot: { version: read.view.length, sizeBytes: read.sizeBytes, updatedAt: read.updatedAt },
  };
}

// info 需要完整条目数组的旧调用面（装载/重写/复杂分支）
async function readEntriesWithSize(
  file: string,
): Promise<{ entries: SessionEntry[]; snapshot: SessionFileSnapshot }> {
  const { view, snapshot } = await readEntriesWithSizeView(file);
  return { entries: materializeSessionEntriesView(view), snapshot };
}

// info 直接登记校验后条目（迁移/装载写路径调用，省一次全量读）
function primeValidatedEntriesCache(
  file: string,
  entries: SessionEntry[],
  baseline: { sizeBytes: number; updatedAt: number },
): void {
  if (isSessionPersistLegacyMode()) {
    return;
  }
  validatedEntriesCache.set(validatedCacheKey(file), {
    view: buildSessionEntriesView(entries),
    sizeBytes: baseline.sizeBytes,
    updatedAt: baseline.updatedAt,
  });
}

// info 追加成功后增量更新校验缓存（基线一致时只追加末块，避免每次复制整表）
function rememberAppendedEntries(input: {
  // info 会话文件路径
  file: string;
  // info 追加前读取的分块视图
  baseView: SessionEntriesView<SessionEntry>;
  // info 实际追加的条目
  appended: SessionEntry[];
  // info 写入后体积
  length: number;
  // info 写入后修改时间
  updatedAt?: number;
}): void {
  if (isSessionPersistLegacyMode() || input.appended.length === 0) {
    return;
  }
  const key = validatedCacheKey(input.file);
  const cached = validatedEntriesCache.get(key);
  if (cached && cached.view.head === input.baseView.head && cached.view.length === input.baseView.length) {
    cached.view = appendSessionEntriesView(cached.view, input.appended);
    cached.sizeBytes = input.length;
    if (input.updatedAt !== undefined) {
      cached.updatedAt = input.updatedAt;
    }
    return;
  }
  validatedEntriesCache.set(key, {
    view: appendSessionEntriesView(input.baseView, input.appended),
    sizeBytes: input.length,
    updatedAt: input.updatedAt ?? Date.now(),
  });
}

// info 读取会话文件 entries（缺失/损坏返回空数组；装载管线：迁移 + 载荷校验；缓存优先）
export async function readSessionEntries(file: string): Promise<SessionEntry[]> {
  try {
    const { view } = await readEntriesWithSizeView(file);
    // info 读取端独立展开，调用方可自由处理，不污染缓存分块
    return materializeSessionEntriesView(view);
  } catch {
    return [];
  }
}

// info 进程级线程 entries 内存缓存（history://current/full 同步数据源）
const sessionEntriesCache = new Map<string, SessionEntriesView<SessionEntry>>();

// info 刷新线程 entries 内存缓存（写路径调用；供同步读取器消费）
export function cacheThreadSessionEntries(threadId: string, entries: readonly SessionEntry[]): void {
  sessionEntriesCache.set(threadId, buildSessionEntriesView(entries));
}

// info 增量追加线程 entries 缓存（基线与当前缓存匹配时只复制末块，失配时从基线重建）
export function appendCachedSessionEntries(
  threadId: string,
  baseView: SessionEntriesView<SessionEntry>,
  appended: readonly SessionEntry[],
): void {
  if (appended.length === 0) {
    return;
  }
  const current = sessionEntriesCache.get(threadId);
  if (
    current &&
    current.head === baseView.head &&
    current.length === baseView.length &&
    current.lastId === baseView.lastId
  ) {
    sessionEntriesCache.set(threadId, appendSessionEntriesView(current, appended));
    return;
  }
  sessionEntriesCache.set(threadId, appendSessionEntriesView(baseView, appended));
}

// info 同步读取线程 entries 缓存（未写入过返回 undefined；读取端按需展开为数组）
export function getCachedSessionEntries(threadId: string): readonly SessionEntry[] | undefined {
  const cached = sessionEntriesCache.get(threadId);
  return cached ? materializeSessionEntriesView(cached) : undefined;
}

// info 丢弃线程 entries 内存缓存（空闲维护轻量清理；下次读取按需从 JSONL 重建，不触碰落盘写链）
export function pruneCachedSessionEntries(threadId: string): boolean {
  return sessionEntriesCache.delete(threadId);
}

// info 追加压缩 entry（非破坏：不裁剪历史；parentId 缺省指向当前末条 entry）
export async function appendCompactionEntry(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 压缩摘要文本
  summary: string;
  // info 首个保留 entry id
  firstKeptEntryId: string;
  // info 压缩前 token 数
  tokensBefore: number;
  // info 压缩后 token 估算（可缺省）
  tokensAfter?: number;
  // info 死路告警（可缺省）
  warning?: string;
  // info 压缩来源（可缺省）
  method?: 'summary' | 'fallback';
  // info 压缩线路（native / local-summary，可缺省）
  line?: 'native' | 'local-summary';
  // info 原生压缩签名块（可缺省）
  signature?: string;
  // info 压缩时工具集修订号（可缺省）
  toolsRevision?: string;
  // info 压缩产物归属 provider（可缺省；跨 provider 回放判定维度）
  provider?: string;
  // info 压缩产物适配器协议（可缺省；provider 绑定载荷判定维度）
  apiProtocol?: string;
  // info provider 报告用量（可缺省）
  usage?: { inputTokens?: number; outputTokens?: number };
  // info 显式父 entry id（缺省取当前末条）
  parentId?: string | null;
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; ok: boolean } = { id: '', parentId: null, ok: false };
  // info 并发追加冲突时重读一次，按最新末条重定父节点
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view: entryView, snapshot } = await readEntriesWithSizeView(file);
    // info 末条非压缩卡 entry：卡片是 compaction entry 的投影，压缩标记挂在其上会让卡片留在活动分支上重复渲染
    let lastReal: SessionEntry | undefined;
    for (const candidate of entryView) {
      if (!(candidate.kind === 'message' && isCompactionNoticeMessage(candidate as { meta?: unknown }))) {
        lastReal = candidate;
      }
    }
    const parentId = input.parentId ?? (lastReal ? lastReal.id : null);
    const entry: CompactionEntry = {
      id: makeEntryId('cmp'),
      parentId,
      timestamp: input.now ? input.now() : Date.now(),
      kind: 'compaction',
      summary: input.summary,
      firstKeptEntryId: input.firstKeptEntryId,
      tokensBefore: input.tokensBefore,
      ...(input.tokensAfter !== undefined ? { tokensAfter: input.tokensAfter } : {}),
      ...(input.warning ? { warning: input.warning } : {}),
      ...(input.method ? { method: input.method } : {}),
      ...(input.line ? { line: input.line } : {}),
      ...(input.signature ? { signature: input.signature } : {}),
      ...(input.toolsRevision ? { toolsRevision: input.toolsRevision } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.apiProtocol ? { apiProtocol: input.apiProtocol } : {}),
      ...(input.usage ? { usage: input.usage } : {}),
    };
    fallback = { id: entry.id, parentId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（compaction）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, entryView, [entry]);
    rememberAppendedEntries({
      file,
      baseView: entryView,
      appended: [entry],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    // info 压缩后把被压缩覆盖的消息大字段外置，读取透明回载（视图直接遍历，不展开完整历史）
    const nextEntriesView = appendSessionEntriesView(entryView, [entry]);
    stowSessionColdEntries({ sessionFile: file, entries: nextEntriesView });
    return { id: entry.id, parentId, ok: result.ok };
  }
  return fallback;
}

// info 追加预算裁剪 entry（追加式：按实际变更记录新正文，原消息条目保留）
export async function appendBudgetTrimEntry(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 变更列表（entry id → 新正文）
  changes: ReadonlyArray<{ entryId: string; content: string }>;
  // info 显式父 entry id（缺省取当前末条）
  parentId?: string | null;
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; ok: boolean } = { id: '', parentId: null, ok: false };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const parentId = input.parentId ?? view.lastId;
    const entry: BudgetTrimEntry = {
      id: makeEntryId('btrim'),
      parentId,
      timestamp: input.now ? input.now() : Date.now(),
      kind: 'budget_trim',
      changes: input.changes.map((change) => ({ entryId: change.entryId, content: change.content })),
    };
    fallback = { id: entry.id, parentId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（budget_trim）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, view, [entry]);
    rememberAppendedEntries({
      file,
      baseView: view,
      appended: [entry],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { id: entry.id, parentId, ok: result.ok };
  }
  return fallback;
}

// info 追加分叉 entry（branch_summary 挂 fromEntryId；后续新消息 parentId 指向本 entry）
export async function appendBranchEntry(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 分叉起点 entry id（null=从根分叉）
  fromEntryId: string | null;
  // info 分叉摘要文本
  summary?: string;
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; ok: boolean } = { id: '', parentId: null, ok: false };
  // info 并发分叉写入同样做快照校验；冲突时重读后重试
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const entry: BranchSummaryEntry = {
      id: makeEntryId('br'),
      parentId: input.fromEntryId,
      timestamp: input.now ? input.now() : Date.now(),
      kind: 'branch_summary',
      summary: input.summary ?? '',
    };
    fallback = { id: entry.id, parentId: input.fromEntryId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（branch_summary）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    if (result.ok) {
      // info 先复制线程视图（remember 会原地追加缓存数组），再增量登记校验缓存
      appendCachedSessionEntries(input.threadId, view, [entry]);
      rememberAppendedEntries({
        file,
        baseView: view,
        appended: [entry],
        length: result.length,
        updatedAt: result.updatedAt,
      });
    }
    return { id: entry.id, parentId: input.fromEntryId, ok: result.ok };
  }
  return fallback;
}

/**
 * 追加分支笔记条目：custom 载荷记录正文与写入时上下文段，parentId 缺省取当前分支叶。
 * @param input 存储根、线程元数据、线程 id、笔记正文
 * @returns 新条目 id、父条目 id、所属段 id 与写入结果
 */
export async function appendContextNotesEntry(input: {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
  /** 笔记正文 */
  text: string;
  /** 显式父条目 id（缺省取当前分支叶） */
  parentId?: string | null;
  /** 时间戳注入（测试用） */
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; segmentId: string; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; segmentId: string; ok: boolean } = {
    id: '',
    parentId: null,
    segmentId: '',
    ok: false,
  };
  // info 追加冲突时重读一次，避免父节点漂移到其他分支
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view: entryView, snapshot } = await readEntriesWithSizeView(file);
    const parentId = input.parentId ?? inferLeaf(entryView) ?? null;
    const segmentId = resolveCurrentSegmentId(entryView);
    const data: ContextNotesPayload = {
      type: CONTEXT_NOTES_TYPE,
      version: 1,
      text: input.text,
      segmentId,
    };
    const entry: CustomEntry = {
      id: makeEntryId('note'),
      parentId,
      timestamp: input.now ? input.now() : Date.now(),
      kind: 'custom',
      data,
    };
    fallback = { id: entry.id, parentId, segmentId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（context_notes）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, entryView, [entry]);
    rememberAppendedEntries({
      file,
      baseView: entryView,
      appended: [entry],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { id: entry.id, parentId, segmentId, ok: result.ok };
  }
  return fallback;
}

/**
 * 追加通用 custom 条目（调用方把类型标识写入 data.type）
 * @param input 存储根、线程元数据、线程 id、载荷、显式父条目 id
 * @returns 新条目 id、父条目 id 与写入结果
 */
export async function appendCustomEntry(input: {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
  /** 条目载荷 */
  data: unknown;
  /** 显式父条目 id（缺省取当前末条） */
  parentId?: string | null;
  /** 时间戳注入（测试用） */
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; ok: boolean } = {
    id: '',
    parentId: null,
    ok: false,
  };
  // info 追加冲突时重读一次，按最新末条重定父节点
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const parentId = input.parentId ?? view.lastId;
    const entry: CustomEntry = {
      id: makeEntryId('cst'),
      parentId,
      timestamp: input.now ? input.now() : Date.now(),
      kind: 'custom',
      data: input.data,
    };
    fallback = { id: entry.id, parentId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（custom）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, view, [entry]);
    rememberAppendedEntries({
      file,
      baseView: view,
      appended: [entry],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { id: entry.id, parentId, ok: result.ok };
  }
  return fallback;
}

/**
 * 追加新上下文段边界：先写旧段归档摘要（branch_summary），再写 reset_boundary。
 * 后续消息挂到 reset_boundary 之后，重新读取时旧段被边界遮蔽，归档摘要仍留在全量记录中。
 * @param input 存储根、线程元数据、线程 id、归档摘要
 * @returns 归档条目 id、边界条目 id 与写入结果
 */
export async function appendNewContextBoundary(input: {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
  /** 旧段归档摘要 */
  summary: string;
  /** 时间戳注入（测试用） */
  now?: () => number;
}): Promise<{ branchEntryId: string; resetEntryId: string; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback = { branchEntryId: '', resetEntryId: '', ok: false };
  // info 两条边界条目一次受控追加，防止只写入摘要或只写入边界的半完成状态
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const stamp = input.now ? input.now() : Date.now();
    const parentId = view.lastId;
    const branch: BranchSummaryEntry = {
      id: makeEntryId('br'),
      parentId,
      timestamp: stamp,
      kind: 'branch_summary',
      summary: input.summary,
    };
    const reset: ResetBoundaryEntry = {
      id: makeEntryId('rb'),
      parentId: branch.id,
      timestamp: stamp + 1,
      kind: 'reset_boundary',
    };
    fallback = { branchEntryId: branch.id, resetEntryId: reset.id, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [branch, reset], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（reset_boundary）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, view, [branch, reset]);
    rememberAppendedEntries({
      file,
      baseView: view,
      appended: [branch, reset],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { branchEntryId: branch.id, resetEntryId: reset.id, ok: result.ok };
  }
  return fallback;
}

// info 追加用户消息 entry（分叉重发用；parentId 缺省指向本 entry 之前末条）
export async function appendMessageEntry(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 待追加消息
  message: SessionStoreMessage;
  // info 显式父 entry id（缺省取当前末条）
  parentId?: string | null;
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ id: string; parentId: string | null; ok: boolean }> {
  const file = await ensureSessionFile(input);
  let fallback: { id: string; parentId: string | null; ok: boolean } = { id: '', parentId: null, ok: false };
  // info 并发追加冲突时重读一次，按最新末条重定父节点
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const parentId = input.parentId ?? view.lastId;
    // info 字段映射走 storedEntryFromMessage 单一出口（与迁移补链同构，blocks 随行落库）
    const entry = storedEntryFromMessage({
      message: input.message,
      fallbackId: input.message.id || makeEntryId('msg'),
      parentId,
      timestamp: input.now ? input.now() : Date.now(),
    });
    fallback = { id: entry.id, parentId, ok: false };
    const result = await appendEntriesGuarded({ file, entries: [entry], expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（message）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    appendCachedSessionEntries(input.threadId, view, [entry]);
    rememberAppendedEntries({
      file,
      baseView: view,
      appended: [entry],
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { id: entry.id, parentId, ok: result.ok };
  }
  return fallback;
}

// info 统一镜像：把线程当前消息追加缺失部分到 JSONL（按 id 去重，append-only，幂等）
export async function syncSnapshotToJsonl(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 线程当前消息（权威渲染视图）
  messages: readonly SessionStoreMessage[];
  // info 时间基准注入（测试用）
  now?: () => number;
}): Promise<{ appended: number }> {
  const file = await ensureSessionFile(input);
  // info 冲突重试：整批缺失消息一次追加，冲突时按最新末条重建父链
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // info 缓存优先：镜像去重与父节点解析直接复用内存条目，避免每次同步全量读盘
    const { view, snapshot } = await readEntriesWithSizeView(file);
    const seen = new Set<string>();
    for (const entry of iterateSessionEntriesView(view)) {
      seen.add(entry.id);
    }
    let parentId: string | null = view.lastId;
    const pending: SessionEntry[] = [];
    const appendedIds: string[] = [];
    for (const message of input.messages) {
      if (!message.id || seen.has(message.id)) {
        continue;
      }
      // info 压缩提示卡不落盘：其内容已由 compaction entry 承载，落盘会与派生视图重复
      if (isCompactionNoticeMessage(message)) {
        continue;
      }
      // info 字段映射走 storedEntryFromMessage 单一出口（与逐条追加同构）
      const entry = storedEntryFromMessage({
        message,
        fallbackId: message.id,
        parentId,
        timestamp: input.now ? input.now() : Date.now(),
      });
      pending.push(entry);
      appendedIds.push(message.id);
      seen.add(message.id);
      parentId = entry.id;
    }
    if (pending.length === 0) {
      return { appended: 0 };
    }
    const result = await appendEntriesGuarded({ file, entries: pending, expected: snapshot });
    if (result.conflict) {
      aiLogger.warn(
        `[ide-agent] 会话写入冲突（snapshot sync）: thread=${input.threadId}, reason=${result.check?.reason ?? 'snapshot-unreadable'}，重读后重试`,
      );
      continue;
    }
    if (!result.ok) {
      return { appended: 0 };
    }
    // info 先复制线程视图（remember 会原地追加缓存数组），再增量登记校验缓存
    appendCachedSessionEntries(input.threadId, view, pending);
    rememberAppendedEntries({
      file,
      baseView: view,
      appended: pending,
      length: result.length,
      updatedAt: result.updatedAt,
    });
    return { appended: appendedIds.length };
  }
  return { appended: 0 };
}

/**
 * 从会话 JSONL 移除指定消息 entry（子条目重挂到被删条目父节点，保持链不断裂）。
 * 用于移除语音讨论 Brief 卡片消息，避免重启装载后复活。
 */
export async function removeMessageEntry(input: {
  // info 会话存储根
  root: string;
  // info 线程元数据
  meta: SessionThreadMeta;
  // info 线程 id
  threadId: string;
  // info 待移除消息 id
  messageId: string;
}): Promise<{ ok: boolean; removed: boolean }> {
  const file = await ensureSessionFile(input);
  // info 冲突重试：文件体积基线变化时重读一次再整卷重写
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { entries, snapshot } = await readEntriesWithSize(file);
    const target = entries.find((entry) => entry.id === input.messageId);
    if (!target) {
      return { ok: true, removed: false };
    }
    const parentId = target.parentId ?? null;
    const next = entries
      .filter((entry) => entry.id !== input.messageId)
      .map((entry) =>
        entry.parentId === input.messageId ? { ...entry, parentId } : entry,
      ) as SessionEntry[];
    const rewritten = await rewriteSessionFileMigrated({
      file,
      expectedSize: snapshot.sizeBytes,
      meta: {
        threadId: input.threadId,
        workspaceKey: input.meta.workspaceKey,
        title: input.meta.title,
        createdAt: input.meta.createdAt,
      },
      entries: next,
    });
    if (!rewritten) {
      continue;
    }
    const baseline = await fs.stat(file);
    primeValidatedEntriesCache(file, next, {
      sizeBytes: baseline.size,
      updatedAt: baseline.mtimeMs,
    });
    cacheThreadSessionEntries(input.threadId, next);
    return { ok: true, removed: true };
  }
  return { ok: false, removed: false };
}
