// info JSONL 会话存储读写核心：header 定宽首行 + append-only entry 行
// info 写失败回滚长度；尾行 torn 丢弃；读路径坏行容忍
// info 热写路径走进程内 entries 缓存（stat 体积/mtime 校验），避免每次追加全量读盘
import { appendChunkedList, iterateChunkedList, type ChunkedList } from '@deepseek-ai/dsh-chunked-list';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  checkSessionWrite,
  type SessionWriteCheck,
} from './sessionWriteGuardCore';
// info 落库前置处理（WS-AB AB5）：超长裁剪 + 签名块保留 + 图片载荷 blob 外置（门控缺省关闭）
import { prepareEntriesForPersistence } from './sessionPersistTrimCore';
// info 落盘序列化容错：抛错 getter 降级投影，单条失败不阻断同批其余 entry
import { stringifySessionEntry } from './sessionEntrySerializeCore';
// info 整卷重写按瞬态读取外置字段：序列化后不把历史拉回内存
import { readColdTransiently } from './sessionColdStoreCore';
// info 持久化可观测告警：前置处理失败与 header 损坏均降级并告警
import {
  describeErrorReason,
  warnDamagedSessionHeader,
  warnPrepareEntriesFailure,
} from './sessionPersistenceWarnCore';
// info 全量重写相位标记：整份会话文件序列化归入 session.rewrite
import { SESSION_REWRITE_PHASE, withLoopPhase } from '../chat/compactionPhaseCore';

// info header title slot 定宽字节数
export const SESSION_HEADER_SLOT_BYTES = 256;

// info 会话文件当前 schema 版本（header v 字段；0/缺省=旧版会话）
export const SESSION_FILE_VERSION = 1;

// info 旧路径回退开关（值为 1/true/on 时禁用缓存，恢复每次全量读盘）
export const SESSION_PERSIST_LEGACY_ENV = 'YUNA_SESSION_PERSIST_LEGACY';

/**
 * 是否回退旧持久化路径（全量读盘）。
 * @param env 环境变量读取源（测试可注入）
 * @returns true=旧路径
 */
export function isSessionPersistLegacyMode(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env[SESSION_PERSIST_LEGACY_ENV]?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes';
}

// info 全量读盘次数（诊断/测试用：证明热写路径不再重复读全文）
let fullReadInvocationCount = 0;

/**
 * 读取全量读盘次数（诊断用）。
 * @returns 自进程启动或上次重置以来的全量读次数
 */
export function readSessionFullReadCount(): number {
  return fullReadInvocationCount;
}

/** 重置全量读盘计数（诊断/测试用） */
export function resetSessionFullReadCount(): void {
  fullReadInvocationCount = 0;
}

// info 会话 header 的分叉来源元数据（父会话 id + 分支锚点 entry id）
export interface SessionHeaderForkOrigin {
  // info 来源会话 id（父指针）
  sessionId: string;
  // info 来源会话中的分支锚点 entry id
  entryId: string;
}

// info 会话花费基线（fork 时父会话已累计花费快照；own=主链、subagents=子代理）
export interface SessionSpend {
  // info 主链花费
  own: number;
  // info 子代理花费
  subagents: number;
  // info AI credits 纳额度（缺失=未知，不与 0 混算）
  aiuNano?: number;
}

// info 会话 header 元数据
export interface SessionHeaderMeta {
  // info 线程 id
  threadId: string;
  // info 工作区键
  workspaceKey: string;
  // info 标题
  title: string;
  // info 创建时间
  createdAt: number;
  // info 续写来源线程 id（本文件续写该会话时为非空；普通会话缺省）
  continuationOf?: string;
  // info 分叉来源（本会话由来源会话锚点分叉创建；普通会话缺省）
  forkedFrom?: SessionHeaderForkOrigin;
  // info 继承前缀的最后一条 entry id（分叉复制自父会话，统计去重父前缀用）
  inheritedThroughEntryId?: string;
  // info 分叉时父会话花费基线（本会话花费从 0 起算；旧 fork 缺省）
  forkBaseline?: SessionSpend;
}

// info 解析后的 header（含定宽原文与去尾空白标题）
export interface ParsedSessionHeader extends SessionHeaderMeta {
  // info 定宽 title slot 原文（含 padding）
  rawTitle?: string;
  // info 会话文件 schema 版本（缺省 0=旧版）
  version: number;
  // info header 是否损坏（损坏时降级为空元信息，读路径继续加载 entry）
  damaged?: boolean;
}

// info entry 基类（判别联合在 sessionEntriesCore 细化）
export interface SessionEntryBase {
  // info entry id
  id: string;
  // info 父 entry id（根为 null/undefined）
  parentId?: string | null;
  // info 时间戳
  timestamp: number;
  // info entry 种类
  kind: string;
  // info 其余载荷
  [key: string]: unknown;
}

// info 标题定宽（UTF-8 截断到码点边界 + 空格补齐到定宽字节）
function padTitle(title: string): string {
  const bytes = Buffer.from(title, 'utf-8');
  let slice = bytes.subarray(0, SESSION_HEADER_SLOT_BYTES);
  while (slice.length > 0) {
    const decoded = slice.toString('utf-8');
    if (Buffer.byteLength(decoded, 'utf-8') === slice.length) {
      break;
    }
    slice = slice.subarray(0, slice.length - 1);
  }
  const decoded = slice.toString('utf-8');
  const pad = SESSION_HEADER_SLOT_BYTES - Buffer.byteLength(decoded, 'utf-8');
  return decoded + ' '.repeat(Math.max(0, pad));
}

// info 编码 header 行（JSON + 定宽 title slot；含尾随换行；带当前 schema 版本）
export function encodeHeaderLine(meta: SessionHeaderMeta): string {
  const payload = {
    v: SESSION_FILE_VERSION,
    threadId: meta.threadId,
    workspaceKey: meta.workspaceKey,
    createdAt: meta.createdAt,
    title: padTitle(meta.title),
    // info 续写关联仅在显式续写时写入，普通会话 header 保持既有字节形状
    ...(meta.continuationOf ? { continuationOf: meta.continuationOf } : {}),
    // info 分叉来源仅在 fork 创建时写入，普通会话 header 保持既有字节形状
    ...(meta.forkedFrom ? { forkedFrom: meta.forkedFrom } : {}),
    // info 继承前缀与花费基线仅在显式提供时写入，旧会话 header 保持既有字节形状
    ...(meta.inheritedThroughEntryId
      ? { inheritedThroughEntryId: meta.inheritedThroughEntryId }
      : {}),
    ...(meta.forkBaseline ? { forkBaseline: meta.forkBaseline } : {}),
  };
  return `${JSON.stringify(payload)}\n`;
}

// info 解析分叉来源（非对象/缺字段一律降级为未分叉，不阻断 header 其它字段）
function parseForkOrigin(value: unknown): SessionHeaderForkOrigin | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as { sessionId?: unknown; entryId?: unknown };
  const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : '';
  const entryId = typeof record.entryId === 'string' ? record.entryId.trim() : '';
  if (!sessionId || !entryId) {
    return undefined;
  }
  return { sessionId, entryId };
}

// info 解析花费基线（非对象/必填字段非法一律降级为未提供，不阻断 header 其它字段）
function parseSessionSpend(value: unknown): SessionSpend | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as { own?: unknown; subagents?: unknown; aiuNano?: unknown };
  const own = readNonNegativeNumber(record.own);
  const subagents = readNonNegativeNumber(record.subagents);
  if (own === undefined || subagents === undefined) {
    return undefined;
  }
  const aiuNano = readNonNegativeNumber(record.aiuNano);
  return aiuNano === undefined ? { own, subagents } : { own, subagents, aiuNano };
}

// info 读取非负有限数（非法返回 undefined）
function readNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

// info 构造降级 header（损坏时版本 0、空线程 id，带 damaged 标记）
function degradedHeader(): ParsedSessionHeader {
  return {
    version: 0,
    threadId: '',
    workspaceKey: '',
    createdAt: 0,
    title: '',
    rawTitle: '',
    damaged: true,
  };
}

// info 安全解析 header 行（损坏不抛错；正常时行为与原解析一致）
export function parseHeaderLineSafe(line: string): ParsedSessionHeader {
  let raw: unknown;
  try {
    raw = JSON.parse(line.trim());
  } catch {
    return degradedHeader();
  }
  // info 非对象首行不构成 header：按损坏降级
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return degradedHeader();
  }
  const parsed = raw as {
    v?: unknown;
    threadId?: unknown;
    workspaceKey?: unknown;
    createdAt?: unknown;
    title?: unknown;
    continuationOf?: unknown;
    forkedFrom?: unknown;
    inheritedThroughEntryId?: unknown;
    forkBaseline?: unknown;
  };
  const rawTitle = typeof parsed.title === 'string' ? parsed.title : '';
  const version =
    typeof parsed.v === 'number' && Number.isInteger(parsed.v) && parsed.v >= 0 ? parsed.v : 0;
  const continuationOf =
    typeof parsed.continuationOf === 'string' && parsed.continuationOf.length > 0
      ? parsed.continuationOf
      : undefined;
  const forkedFrom = parseForkOrigin(parsed.forkedFrom);
  const inheritedThroughEntryId =
    typeof parsed.inheritedThroughEntryId === 'string' && parsed.inheritedThroughEntryId.length > 0
      ? parsed.inheritedThroughEntryId
      : undefined;
  const forkBaseline = parseSessionSpend(parsed.forkBaseline);
  return {
    version,
    threadId: typeof parsed.threadId === 'string' ? parsed.threadId : '',
    workspaceKey: typeof parsed.workspaceKey === 'string' ? parsed.workspaceKey : '',
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    title: rawTitle.replace(/\s+$/, ''),
    rawTitle,
    damaged: false,
    ...(continuationOf ? { continuationOf } : {}),
    ...(forkedFrom ? { forkedFrom } : {}),
    ...(inheritedThroughEntryId ? { inheritedThroughEntryId } : {}),
    ...(forkBaseline ? { forkBaseline } : {}),
  };
}

// info 严格解析 header 行（损坏时抛错；需要容错的读路径改用 parseHeaderLineSafe）
export function parseHeaderLine(line: string): ParsedSessionHeader {
  const header = parseHeaderLineSafe(line);
  if (header.damaged) {
    throw new Error('session header invalid');
  }
  return header;
}

// info 只读首行 header 的字节上限（title 定宽 256 字节 + 其余字段，8KB 足够）
const SESSION_HEADER_READ_BYTES = 8192;

/**
 * 读取会话文件 header（只读首行前 8KB，避免全量读盘；文件缺失/读失败返回 undefined）。
 * 供轻量透传 header 可选字段（如 fork 花费基线）的读路径使用。
 *
 * @param file 会话文件路径
 * @returns 解析后的 header；文件不可读时为 undefined
 */
export async function readSessionHeader(file: string): Promise<ParsedSessionHeader | undefined> {
  try {
    const handle = await fs.open(file, 'r');
    try {
      const buffer = Buffer.alloc(SESSION_HEADER_READ_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const line = buffer.subarray(0, bytesRead).toString('utf-8').split('\n')[0] ?? '';
      return parseHeaderLineSafe(line);
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

// info 落库前前置处理（失败降级为原样写入，不中断整批落盘）
function prepareEntriesForWrite(file: string, entries: readonly object[]): readonly object[] {
  try {
    return prepareEntriesForPersistence(entries, { sessionFile: file });
  } catch (error) {
    // info 前置处理异常：保留原始 entry 继续写入，由序列化层再做单条容错
    warnPrepareEntriesFailure({ file, reason: describeErrorReason(error) });
    return entries;
  }
}

/** 分块 entry 视图（读取端按需展开，写路径保持不可变分块复用） */
export interface SessionEntriesView<T extends { id: string } = SessionEntryBase> extends Iterable<T> {
  // info 不可变分块链
  head: ChunkedList<T> | undefined;
  // info 条目总数
  length: number;
  // info 末条 entry id
  lastId: string | null;
}

// info 创建可重复遍历的分块视图，避免调用方先展开完整数组
function createSessionEntriesView<T extends { id: string }>(
  head: ChunkedList<T> | undefined,
  length: number,
  lastId: string | null,
): SessionEntriesView<T> {
  return {
    head,
    length,
    lastId,
    [Symbol.iterator]() {
      return iterateChunkedList(head);
    },
  };
}

// info 把完整条目序列构建为分块视图
export function buildSessionEntriesView<T extends { id: string }>(
  entries: readonly T[],
): SessionEntriesView<T> {
  let head: ChunkedList<T> | undefined;
  let lastId: string | null = null;
  for (const entry of entries) {
    head = appendChunkedList(head, entry);
    lastId = entry.id;
  }
  return createSessionEntriesView(head, entries.length, lastId);
}

// info 向视图增量追加条目（只复制末块，旧块共享）
export function appendSessionEntriesView<T extends { id: string }>(
  view: SessionEntriesView<T>,
  appended: readonly T[],
): SessionEntriesView<T> {
  if (appended.length === 0) {
    return view;
  }
  let head = view.head;
  let lastId = view.lastId;
  for (const entry of appended) {
    head = appendChunkedList(head, entry);
    lastId = entry.id;
  }
  return createSessionEntriesView(head, view.length + appended.length, lastId);
}

// info 按需把分块视图展开为独立数组
export function materializeSessionEntriesView<T extends { id: string }>(
  view: SessionEntriesView<T>,
): T[] {
  return Array.from(iterateChunkedList(view.head));
}

// info 遍历分块视图（不创建完整数组）
export function iterateSessionEntriesView<T extends { id: string }>(
  view: SessionEntriesView<T>,
): Generator<T> {
  return iterateChunkedList(view.head);
}

// info 进程内 entries 缓存项（文件 → 分块条目视图 + 体积/mtime 校验基线）
interface SessionEntriesCacheEntry {
  // info 解析后的 header
  header: ParsedSessionHeader;
  // info 已解析条目分块视图
  entriesView: SessionEntriesView;
  // info 尾行是否 torn
  tornTail: boolean;
  // info 写入时文件体积基线
  sizeBytes: number;
  // info 写入时文件修改时间基线
  updatedAt: number;
}

// info 按解析后绝对路径索引的 entries 缓存
const sessionEntriesCache = new Map<string, SessionEntriesCacheEntry>();

// info 缓存键归一化（同文件不同相对写法命中同一缓存）
function sessionCacheKey(file: string): string {
  return path.resolve(file);
}

// info 登记 entries 缓存（写盘后与全量读后共用）
function setSessionEntriesCache(
  file: string,
  entry: SessionEntriesCacheEntry,
): void {
  sessionEntriesCache.set(sessionCacheKey(file), entry);
}

/**
 * 失效指定会话文件的 entries 缓存（文件被删除/迁移重写后调用）。
 * @param file 会话文件路径
 */
export function invalidateSessionEntriesCache(file: string): void {
  sessionEntriesCache.delete(sessionCacheKey(file));
}

/**
 * 同步读取会话文件缓存的 header（未加载/已失效时返回 undefined）。
 * 供需要 fork 来源/继承边界的同步路径消费，避免额外读盘。
 * @param file 会话文件路径
 * @returns 缓存 header；缓存未命中 undefined
 */
export function getCachedSessionHeader(file: string): ParsedSessionHeader | undefined {
  return sessionEntriesCache.get(sessionCacheKey(file))?.header;
}

// info 读取文件当前 stat 并生成缓存（体积/mtime 同口径）
async function statCacheBaseline(file: string): Promise<{ sizeBytes: number; updatedAt: number }> {
  const stat = await fs.stat(file);
  return { sizeBytes: stat.size, updatedAt: stat.mtimeMs };
}

// info 写会话文件（header + 初始 entry；覆盖写；落库前经门控前置处理，关闭时原样）
export async function writeSessionFile(
  file: string,
  meta: SessionHeaderMeta,
  entries: readonly object[],
): Promise<void> {
  await writeSessionFileWithPersisted(file, meta, entries);
}

// info 写会话文件并返回实际落库条目（迁移/新建路径登记缓存用）
export async function writeSessionFileWithPersisted(
  file: string,
  meta: SessionHeaderMeta,
  entries: readonly object[],
): Promise<readonly object[]> {
  // info 整份会话文件重写归入 session.rewrite 相位：长会话序列化阻塞可归因
  const outcome = withLoopPhase(SESSION_REWRITE_PHASE, () =>
    readColdTransiently(() => {
      const prepared = prepareEntriesForWrite(file, entries);
      const body = [encodeHeaderLine(meta)];
      const persisted: object[] = [];
      for (const entry of prepared) {
        const line = stringifySessionEntry(entry);
        // info 单条无法序列化时跳过该条，不阻断其余 entry 与 header 落盘
        if (line !== null) {
          body.push(`${line}\n`);
          persisted.push(entry);
        }
      }
      return { body, persisted };
    }),
  );
  await fs.writeFile(file, outcome.body.join(''), 'utf-8');
  const baseline = await statCacheBaseline(file);
  setSessionEntriesCache(file, {
    header: parseHeaderLineSafe(encodeHeaderLine(meta)),
    entriesView: buildSessionEntriesView(outcome.persisted as unknown as SessionEntryBase[]),
    tornTail: false,
    sizeBytes: baseline.sizeBytes,
    updatedAt: baseline.updatedAt,
  });
  return outcome.persisted;
}

// info 进程内按文件的写入串行链（追加与迁移回写共用；跨进程仍由 expectedSize 体积校验兜底）
const appendLocks = new Map<string, Promise<void>>();

// info 会话文件写入快照（版本=entry 条数；体积与 mtime 取自文件 stat）
export interface SessionFileSnapshot {
  // info 版本号（entry 条数）
  version: number;
  // info 文件体积（字节）
  sizeBytes: number;
  // info 修改时间（毫秒）
  updatedAt: number;
}

// info 读取当前写入快照（文件缺失/损坏时抛错，由调用方判定冲突）
export async function readSessionSnapshot(file: string): Promise<SessionFileSnapshot> {
  const read = await readEntriesCachedView(file);
  return {
    version: read.view.length,
    sizeBytes: read.sizeBytes,
    updatedAt: read.updatedAt,
  };
}

// info 带乐观并发校验的追加：期望快照与当前快照不一致时判定冲突，不写入
export async function appendEntriesGuarded(input: {
  // info 会话文件路径
  file: string;
  // info 待追加 entry
  entries: readonly object[];
  // info 调用方读取时的快照
  expected: SessionFileSnapshot;
  // info 会话 id（日志/冲突说明用；缺省取文件路径）
  sessionId?: string;
}): Promise<{
  // info 是否写入成功
  ok: boolean;
  // info 写入后长度（冲突时为当前长度）
  length: number;
  // info 写入后修改时间（成功时非空，供缓存基线更新）
  updatedAt?: number;
  // info 是否并发冲突
  conflict?: boolean;
  // info 冲突明细
  check?: SessionWriteCheck;
}> {
  const sessionId = input.sessionId ?? input.file;
  let current: SessionFileSnapshot;
  try {
    // info 并发校验只需 stat（体积+mtime），避免每次追加重读全文；version=-1 表示未校验条数
    const stat = await fs.stat(input.file);
    current = { version: -1, sizeBytes: stat.size, updatedAt: stat.mtimeMs };
  } catch {
    // info 快照读取失败：按冲突处理，交由调用方重读重试
    return { ok: false, length: 0, conflict: true };
  }
  const check = checkSessionWrite(
    { sessionId, ...input.expected },
    { sessionId, ...current },
  );
  if (!check.allowed) {
    return { ok: false, length: current.sizeBytes, conflict: true, check };
  }
  return appendEntries(input.file, input.entries, current.sizeBytes);
}

// info 进程内按文件入队写入任务（追加与迁移回写共用同一串行链）
function enqueueFileWriteTask<T>(file: string, task: () => Promise<T>): Promise<T> {
  const prev = appendLocks.get(file) ?? Promise.resolve();
  const run = prev.then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  appendLocks.set(file, tail);
  void tail.then(() => {
    if (appendLocks.get(file) === tail) {
      appendLocks.delete(file);
    }
  });
  return run;
}

// info 追加 entry 行（写失败回滚到原长度；expectedSize 用于跨写方并发校验；落库前经门控前置处理）
export async function appendEntries(
  file: string,
  entries: readonly object[],
  expectedSize?: number,
): Promise<{ ok: boolean; length: number; updatedAt?: number; conflict?: boolean }> {
  return enqueueFileWriteTask(
    file,
    () => appendEntriesUnlocked(file, prepareEntriesForWrite(file, entries), expectedSize),
  );
}

// info 迁移回写：串行链上以临时文件原子替换（体积基线不符说明有并发追加，放弃交由下次装载重试）
export async function rewriteSessionFileMigrated(input: {
  // info 会话文件路径
  file: string;
  // info 装载读取时的文件体积基线
  expectedSize: number;
  // info 重写 header 元数据（取自被迁移文件 header）
  meta: SessionHeaderMeta;
  // info 迁移后的完整 entry 序列
  entries: readonly object[];
}): Promise<boolean> {
  return enqueueFileWriteTask(input.file, async () => {
    try {
      const current = (await fs.stat(input.file)).size;
      if (current !== input.expectedSize) {
        return false;
      }
      const tmp = `${input.file}.migrate-tmp`;
      const persisted = await writeSessionFileWithPersisted(tmp, input.meta, input.entries);
      await fs.rename(tmp, input.file);
      // info 重命名后缓存键随文件迁移：删除临时键，按新条目重建目标文件缓存
      invalidateSessionEntriesCache(tmp);
      const baseline = await statCacheBaseline(input.file);
      setSessionEntriesCache(input.file, {
        header: parseHeaderLineSafe(encodeHeaderLine(input.meta)),
        entriesView: buildSessionEntriesView(persisted as unknown as SessionEntryBase[]),
        tornTail: false,
        sizeBytes: baseline.sizeBytes,
        updatedAt: baseline.updatedAt,
      });
      return true;
    } catch {
      // info 回写失败容忍：旧文件仍在，内存迁移结果已生效，下次装载重试
      return false;
    }
  });
}

// info 查找文件最后一个换行位置（从尾部向前分块扫描；找不到返回 -1）
async function findLastNewline(
  handle: fs.FileHandle,
  size: number,
): Promise<number> {
  const chunkBytes = 8192;
  let end = size;
  while (end > 0) {
    const start = Math.max(0, end - chunkBytes);
    const length = end - start;
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    const index = buffer.lastIndexOf(0x0a);
    if (index >= 0) {
      return start + index;
    }
    end = start;
  }
  return -1;
}

// info 修复尾行半写：末字节非换行时截断到最后一个换行（无换行则前置换行隔离 torn 行）
async function repairTornTail(
  handle: fs.FileHandle,
  size: number,
): Promise<{ size: number; prefix: string }> {
  if (size <= 0) {
    return { size, prefix: '' };
  }
  const lastByte = Buffer.alloc(1);
  await handle.read(lastByte, 0, 1, size - 1);
  if (lastByte[0] === 0x0a) {
    return { size, prefix: '' };
  }
  const lastNewline = await findLastNewline(handle, size);
  if (lastNewline < 0) {
    // info 全文无换行：无法截断（防丢 header），以换行隔离半写行后继续追加
    return { size, prefix: '\n' };
  }
  const truncated = lastNewline + 1;
  await handle.truncate(truncated);
  return { size: truncated, prefix: '' };
}

// info 以读写模式打开会话文件（缺失时先创建；Windows 下追加模式不支持 truncate/read，故用 r+）
async function openSessionFileForAppend(file: string): Promise<fs.FileHandle> {
  try {
    return await fs.open(file, 'r+');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    const created = await fs.open(file, 'w');
    await created.close();
    return fs.open(file, 'r+');
  }
}

// info 实际追加（调用方已在进程内串行）
async function appendEntriesUnlocked(
  file: string,
  entries: readonly object[],
  expectedSize?: number,
): Promise<{ ok: boolean; length: number; updatedAt?: number; conflict?: boolean }> {
  let handle: fs.FileHandle | undefined;
  let before = 0;
  try {
    // info 并发校验：调用方读取 entries 时的体积与当前不一致，说明有别的写方已追加，交由调用方重读
    if (expectedSize !== undefined) {
      const current = (await fs.stat(file)).size;
      if (current !== expectedSize) {
        return { ok: false, length: current, conflict: true };
      }
    }
    // info 以读写模式打开：先修复半写尾行，再定位末尾追加
    handle = await openSessionFileForAppend(file);
    before = (await handle.stat()).size;
    const currentCache = sessionEntriesCache.get(sessionCacheKey(file));
    // info 热路径跳过尾行探测：缓存与当前体积一致且上次记录非 torn 时，末字节必为换行
    const needRepair =
      !currentCache || currentCache.tornTail || currentCache.sizeBytes !== before;
    if (needRepair) {
      const repaired = await repairTornTail(handle, before);
      before = repaired.size;
      // info 修复前缀（无换行文件）需随本次写入前置
      if (repaired.prefix) {
        await handle.write(repaired.prefix, before, 'utf-8');
        before += Buffer.byteLength(repaired.prefix, 'utf-8');
      }
    }
    // info 逐条容错序列化：单条抛错仅跳过该条，避免整批写入失败导致会话停写
    const lines: string[] = [];
    const persisted: object[] = [];
    for (const entry of entries) {
      const line = stringifySessionEntry(entry);
      if (line !== null) {
        lines.push(line);
        persisted.push(entry);
      }
    }
    const text = lines.length > 0 ? `${lines.join('\n')}\n` : '';
    if (text.length > 0) {
      await handle.write(text, before, 'utf-8');
    }
    const afterStat = await handle.stat();
    await handle.close();
    handle = undefined;
    // info 增量更新 entries 缓存（无缓存时跳过，下次读取按全量重建）
    const cached = sessionEntriesCache.get(sessionCacheKey(file));
    if (cached) {
      cached.entriesView = appendSessionEntriesView(
        cached.entriesView,
        persisted as unknown as SessionEntryBase[],
      );
      cached.sizeBytes = afterStat.size;
      cached.updatedAt = afterStat.mtimeMs;
      cached.tornTail = false;
    }
    return { ok: true, length: afterStat.size, updatedAt: afterStat.mtimeMs };
  } catch {
    // info 回滚：截断回写入前长度（防半截残留）
    try {
      if (handle) {
        await handle.truncate(before);
        await handle.close();
      }
    } catch {
      // info 回滚失败：尽力而为
    }
    return { ok: false, length: before };
  }
}

// info 读会话文件（header + entries；尾行 torn 丢弃；sizeBytes 为体积基线，供迁移回写并发校验）
export async function readEntries(
  file: string,
): Promise<{ header: ParsedSessionHeader; entries: SessionEntryBase[]; tornTail: boolean; sizeBytes: number }> {
  // info 全量读盘计数：供诊断确认热写路径未反复读全文
  fullReadInvocationCount += 1;
  const text = await fs.readFile(file, 'utf-8');
  if (text.length === 0) {
    throw new Error('session file empty (missing header)');
  }
  const lines = text.split('\n');
  // info 去掉末尾空串（尾随换行产生）
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  if (lines.length === 0) {
    throw new Error('session file empty (missing header)');
  }
  // info header 损坏只降级本会话（版本 0/空线程 id），后续 entry 照常加载
  const header = parseHeaderLineSafe(lines[0]);
  if (header.damaged) {
    warnDamagedSessionHeader({ file, reason: 'invalid-header' });
  }
  const entries: SessionEntryBase[] = [];
  let tornTail = false;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    try {
      entries.push(JSON.parse(line) as SessionEntryBase);
    } catch {
      // info 坏行容忍：末行置 tornTail，其余静默跳过
      if (i === lines.length - 1) {
        tornTail = true;
      }
    }
  }
  return { header, entries, tornTail, sizeBytes: Buffer.byteLength(text, 'utf-8') };
}

// info 分块缓存读结果（含缓存基线，供写路径快照校验复用）
export interface CachedSessionEntriesViewRead {
  // info 解析后的 header
  header: ParsedSessionHeader;
  // info 已解析条目分块视图
  view: SessionEntriesView;
  // info 尾行是否 torn
  tornTail: boolean;
  // info 文件体积
  sizeBytes: number;
  // info 文件修改时间（毫秒）
  updatedAt: number;
}

// info 缓存读结果（完整数组形态，兼容需要遍历或修改调用方的旧调用面）
export interface CachedSessionEntriesRead extends Omit<CachedSessionEntriesViewRead, 'view'> {
  // info 已解析条目
  entries: SessionEntryBase[];
}

/**
 * 读取会话文件 entries 分块视图（缓存优先，stat 体积/mtime 校验）。
 * @param file 会话文件路径
 * @returns 分块视图与文件基线
 */
export async function readEntriesCachedView(file: string): Promise<CachedSessionEntriesViewRead> {
  if (isSessionPersistLegacyMode()) {
    const stat = await fs.stat(file);
    const read = await readEntries(file);
    return {
      header: read.header,
      view: buildSessionEntriesView(read.entries),
      tornTail: read.tornTail,
      sizeBytes: stat.size,
      updatedAt: stat.mtimeMs,
    };
  }
  const stat = await fs.stat(file);
  const cached = sessionEntriesCache.get(sessionCacheKey(file));
  if (cached && cached.sizeBytes === stat.size && cached.updatedAt === stat.mtimeMs) {
    return {
      header: cached.header,
      view: cached.entriesView,
      tornTail: cached.tornTail,
      sizeBytes: cached.sizeBytes,
      updatedAt: cached.updatedAt,
    };
  }
  const read = await readEntries(file);
  const view = buildSessionEntriesView(read.entries);
  setSessionEntriesCache(file, {
    header: read.header,
    entriesView: view,
    tornTail: read.tornTail,
    sizeBytes: stat.size,
    updatedAt: stat.mtimeMs,
  });
  return {
    header: read.header,
    view,
    tornTail: read.tornTail,
    sizeBytes: stat.size,
    updatedAt: stat.mtimeMs,
  };
}

/**
 * 读取会话文件 entries 完整数组（缓存优先，stat 体积/mtime 校验）。
 * @param file 会话文件路径
 * @returns 读取结果（含体积与修改时间基线）
 */
export async function readEntriesCached(file: string): Promise<CachedSessionEntriesRead> {
  const read = await readEntriesCachedView(file);
  return {
    header: read.header,
    entries: materializeSessionEntriesView(read.view),
    tornTail: read.tornTail,
    sizeBytes: read.sizeBytes,
    updatedAt: read.updatedAt,
  };
}
