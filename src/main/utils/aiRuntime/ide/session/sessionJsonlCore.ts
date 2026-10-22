// info JSONL 会话存储读写核心：header 定宽首行 + append-only entry 行
// info 写失败回滚长度；尾行 torn 丢弃；读路径坏行容忍
import * as fs from 'node:fs/promises';

// info header title slot 定宽字节数
export const SESSION_HEADER_SLOT_BYTES = 256;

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
}

// info 解析后的 header（含定宽原文与去尾空白标题）
export interface ParsedSessionHeader extends SessionHeaderMeta {
  // info 定宽 title slot 原文（含 padding）
  rawTitle?: string;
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

// info 编码 header 行（JSON + 定宽 title slot；含尾随换行）
export function encodeHeaderLine(meta: SessionHeaderMeta): string {
  const payload = {
    v: 1,
    threadId: meta.threadId,
    workspaceKey: meta.workspaceKey,
    createdAt: meta.createdAt,
    title: padTitle(meta.title),
  };
  return `${JSON.stringify(payload)}\n`;
}

// info 解析 header 行（去尾空白标题；保留定宽原文）
export function parseHeaderLine(line: string): ParsedSessionHeader {
  const parsed = JSON.parse(line.trim()) as {
    threadId?: unknown;
    workspaceKey?: unknown;
    createdAt?: unknown;
    title?: unknown;
  };
  const rawTitle = typeof parsed.title === 'string' ? parsed.title : '';
  return {
    threadId: typeof parsed.threadId === 'string' ? parsed.threadId : '',
    workspaceKey: typeof parsed.workspaceKey === 'string' ? parsed.workspaceKey : '',
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    title: rawTitle.replace(/\s+$/, ''),
    rawTitle,
  };
}

// info 写会话文件（header + 初始 entry；覆盖写）
export async function writeSessionFile(
  file: string,
  meta: SessionHeaderMeta,
  entries: readonly object[],
): Promise<void> {
  const lines = [encodeHeaderLine(meta), ...entries.map((entry) => `${JSON.stringify(entry)}\n`)];
  await fs.writeFile(file, lines.join(''), 'utf-8');
}

// info 进程内按文件的追加串行链（跨进程仍由 expectedSize 体积校验兜底）
const appendLocks = new Map<string, Promise<void>>();

// info 追加 entry 行（写失败回滚到原长度；expectedSize 用于跨写方并发校验）
export async function appendEntries(
  file: string,
  entries: readonly object[],
  expectedSize?: number,
): Promise<{ ok: boolean; length: number; conflict?: boolean }> {
  const prev = appendLocks.get(file) ?? Promise.resolve();
  const run = prev.then(() => appendEntriesUnlocked(file, entries, expectedSize));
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
    const text = entries.length > 0 ? `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n` : '';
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

// info 读会话文件（header + entries；尾行 torn 丢弃）
export async function readEntries(
  file: string,
): Promise<{ header: ParsedSessionHeader; entries: SessionEntryBase[]; tornTail: boolean }> {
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
  const header = parseHeaderLine(lines[0]);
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
  return { header, entries, tornTail };
}
