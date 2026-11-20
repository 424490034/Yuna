// info JSONL 会话存储读写核心：header 定宽首行 + append-only entry 行
// info 写失败回滚长度；尾行 torn 丢弃；读路径坏行容忍
import * as fs from 'node:fs/promises';

import {
  checkSessionWrite,
  type SessionWriteCheck,
} from './sessionWriteGuardCore';
// info 落库前置处理（WS-AB AB5）：超长裁剪 + 签名块保留 + 图片载荷 blob 外置（门控缺省关闭）
import { prepareEntriesForPersistence } from './sessionPersistTrimCore';
// info 落盘序列化容错：抛错 getter 降级投影，单条失败不阻断同批其余 entry
import { stringifySessionEntry } from './sessionEntrySerializeCore';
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
  };
  return `${JSON.stringify(payload)}\n`;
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
  };
  const rawTitle = typeof parsed.title === 'string' ? parsed.title : '';
  const version =
    typeof parsed.v === 'number' && Number.isInteger(parsed.v) && parsed.v >= 0 ? parsed.v : 0;
  const continuationOf =
    typeof parsed.continuationOf === 'string' && parsed.continuationOf.length > 0
      ? parsed.continuationOf
      : undefined;
  return {
    version,
    threadId: typeof parsed.threadId === 'string' ? parsed.threadId : '',
    workspaceKey: typeof parsed.workspaceKey === 'string' ? parsed.workspaceKey : '',
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    title: rawTitle.replace(/\s+$/, ''),
    rawTitle,
    damaged: false,
    ...(continuationOf ? { continuationOf } : {}),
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

// info 写会话文件（header + 初始 entry；覆盖写；落库前经门控前置处理，关闭时原样）
export async function writeSessionFile(
  file: string,
  meta: SessionHeaderMeta,
  entries: readonly object[],
): Promise<void> {
  // info 整份会话文件重写归入 session.rewrite 相位：长会话序列化阻塞可归因
  const lines = withLoopPhase(SESSION_REWRITE_PHASE, () => {
    const prepared = prepareEntriesForWrite(file, entries);
    const body = [encodeHeaderLine(meta)];
    for (const entry of prepared) {
      const line = stringifySessionEntry(entry);
      // info 单条无法序列化时跳过该条，不阻断其余 entry 与 header 落盘
      if (line !== null) {
        body.push(`${line}\n`);
      }
    }
    return body;
  });
  await fs.writeFile(file, lines.join(''), 'utf-8');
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
  const stat = await fs.stat(file);
  const read = await readEntries(file);
  return {
    version: read.entries.length,
    sizeBytes: stat.size,
    updatedAt: stat.mtimeMs,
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
): Promise<{ ok: boolean; length: number; conflict?: boolean }> {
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
      await writeSessionFile(tmp, input.meta, input.entries);
      await fs.rename(tmp, input.file);
      return true;
    } catch {
      // info 回写失败容忍：旧文件仍在，内存迁移结果已生效，下次装载重试
      return false;
    }
  });
}

// info 实际追加（调用方已在进程内串行）
async function appendEntriesUnlocked(
  file: string,
  entries: readonly object[],
  expectedSize?: number,
): Promise<{ ok: boolean; length: number; conflict?: boolean }> {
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
    handle = await fs.open(file, 'a');
    before = (await handle.stat()).size;
    // info 逐条容错序列化：单条抛错仅跳过该条，避免整批写入失败导致会话停写
    const lines: string[] = [];
    for (const entry of entries) {
      const line = stringifySessionEntry(entry);
      if (line !== null) {
        lines.push(line);
      }
    }
    const text = lines.length > 0 ? `${lines.join('\n')}\n` : '';
    if (text.length > 0) {
      await handle.write(text, undefined, 'utf-8');
    }
    const after = (await handle.stat()).size;
    await handle.close();
    return { ok: true, length: after };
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
