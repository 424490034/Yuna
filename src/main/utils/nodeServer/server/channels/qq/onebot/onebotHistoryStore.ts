// src/main/utils/nodeServer/server/channels/qq/onebot/onebotHistoryStore.ts
// info OneBot 历史归档存储：按账号/按天 JSONL 追加，单日文件滚动，过期清理

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

// info 单日归档文件滚动阈值（5MB）
export const ONEBOT_HISTORY_MAX_FILE_BYTES = 5 * 1024 * 1024;

// info 归档保留天数
export const ONEBOT_HISTORY_RETENTION_DAYS = 30;

// info 一天毫秒数
const DAY_MS = 24 * 60 * 60 * 1000;

// info 归档行结构
export interface OneBotHistoryEntry {
  // info 消息时间戳（毫秒）
  ts: number;
  // info 会话标识（group:xxx / private:xxx）
  chatId: string;
  // info 发送者外部用户 ID
  userId: string;
  // info 发送者显示名
  senderName: string;
  // info 平台消息 ID
  messageId: string;
  // info 消息文本（调用方负责脱敏）
  text: string;
}

// info 追加归档参数
export interface AppendHistoryEntryParams {
  // info 渠道账号
  accountId: string;
  // info 归档记录
  entry: OneBotHistoryEntry;
  // info 归档根目录（缺省取 userData，测试可注入）
  rootDir?: string;
  // info 单文件滚动阈值（缺省 5MB，测试可注入）
  maxFileBytes?: number;
}

// info 进程内按「目录+日期」串行写入链
const writeChains = new Map<string, Promise<void>>();

// info 构造缺省归档根目录（userData/channels/onebot-history）
function defaultRootDir(): string {
  return path.join(app.getPath('userData'), 'channels', 'onebot-history');
}

// info 账号目录名归一：过滤路径分隔符等不安全字符
function sanitizeAccountId(accountId: string): string {
  const cleaned = accountId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || '_';
}

// info 账号归档目录
export function historyDirOf(accountId: string, rootDir?: string): string {
  return path.join(rootDir ?? defaultRootDir(), sanitizeAccountId(accountId));
}

// info 时间戳格式化为本地日期（YYYY-MM-DD）
export function formatHistoryDay(ts: number): string {
  const date = new Date(ts);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// info 按 key 串行入队写入任务（前序失败不阻塞后续）
function enqueueWrite(key: string, task: () => Promise<void>): Promise<void> {
  const previous = writeChains.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  writeChains.set(key, tail);
  void tail.then(() => {
    if (writeChains.get(key) === tail) {
      writeChains.delete(key);
    }
  });
  return run;
}

// info 选择可写入文件：当前文件写不下则滚动到 -1/-2...
async function pickWritableFile(
  dir: string,
  day: string,
  lineBytes: number,
  maxFileBytes: number,
): Promise<string> {
  for (let index = 0; ; index += 1) {
    const name = index === 0 ? `${day}.jsonl` : `${day}-${index}.jsonl`;
    const file = path.join(dir, name);
    let size = 0;
    try {
      size = (await fs.stat(file)).size;
    } catch {
      return file;
    }
    if (size === 0 || size + lineBytes <= maxFileBytes) {
      return file;
    }
  }
}

// info 追加一行（写失败回滚到写入前长度，防半截残留）
async function appendLine(file: string, line: string): Promise<void> {
  let handle: fs.FileHandle | undefined;
  let before = 0;
  try {
    handle = await fs.open(file, 'a');
    before = (await handle.stat()).size;
    await handle.write(line, undefined, 'utf-8');
    await handle.close();
  } catch (error) {
    try {
      if (handle) {
        await handle.truncate(before);
        await handle.close();
      }
    } catch {
      // info 回滚失败：尽力而为
    }
    throw error;
  }
}

// info 追加一条归档记录（按天归档；同目录同日期串行写入）
export async function appendHistoryEntry(params: AppendHistoryEntryParams): Promise<void> {
  const day = formatHistoryDay(params.entry.ts);
  const dir = historyDirOf(params.accountId, params.rootDir);
  const line = `${JSON.stringify(params.entry)}\n`;
  const lineBytes = Buffer.byteLength(line, 'utf-8');
  const maxFileBytes = params.maxFileBytes ?? ONEBOT_HISTORY_MAX_FILE_BYTES;
  await enqueueWrite(`${dir}|${day}`, async () => {
    await fs.mkdir(dir, { recursive: true });
    const file = await pickWritableFile(dir, day, lineBytes, maxFileBytes);
    await appendLine(file, line);
  });
}

// info 按消息 ID 查找归档参数
export interface FindHistoryByMessageIdParams {
  // info 渠道账号
  accountId: string;
  // info 平台消息 ID
  messageId: string;
  // info 会话过滤（缺省不限）
  chatId?: string;
  // info 回溯天数（缺省 7）
  days?: number;
  // info 当前时间（缺省 Date.now）
  now?: number;
  // info 归档根目录（缺省取 userData，测试可注入）
  rootDir?: string;
}
// info 列出某天全部归档文件（滚动文件序号降序）
async function listDayArchiveFiles(dir: string, day: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir);
    return entries
      .map((name) => ({ name, match: name.match(/^(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.jsonl$/) }))
      .filter(
        (item): item is { name: string; match: RegExpExecArray } =>
          item.match !== null && item.match[1] === day,
      )
      .map((item) => ({ name: item.name, index: item.match[2] ? Number(item.match[2]) : 0 }))
      .sort((left, right) => right.index - left.index)
      .map((item) => path.join(dir, item.name));
  } catch {
    return [];
  }
}

// info 按消息 ID 倒序查找归档，返回首条命中
export async function findByMessageId(
  params: FindHistoryByMessageIdParams,
): Promise<OneBotHistoryEntry | null> {
  const messageId = params.messageId.trim();
  if (!messageId) {
    return null;
  }
  const dir = historyDirOf(params.accountId, params.rootDir);
  const days = Math.max(1, Math.floor(params.days ?? 7));
  const now = params.now ?? Date.now();
  for (let offset = 0; offset < days; offset += 1) {
    const dayDate = new Date(now);
    dayDate.setDate(dayDate.getDate() - offset);
    const files = await listDayArchiveFiles(dir, formatHistoryDay(dayDate.getTime()));
    for (const file of files) {
      let content: string;
      try {
        content = await fs.readFile(file, 'utf-8');
      } catch {
        continue;
      }
      const lines = content.split('\n');
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const line = lines[index].trim();
        if (!line) {
          continue;
        }
        let parsed: OneBotHistoryEntry;
        try {
          parsed = JSON.parse(line) as OneBotHistoryEntry;
        } catch {
          continue;
        }
        const valid =
          typeof parsed.ts === 'number' &&
          typeof parsed.chatId === 'string' &&
          typeof parsed.userId === 'string' &&
          typeof parsed.senderName === 'string' &&
          typeof parsed.text === 'string';
        if (!valid || parsed.messageId !== messageId) {
          continue;
        }
        if (params.chatId !== undefined && parsed.chatId !== params.chatId) {
          continue;
        }
        return parsed;
      }
    }
  }
  return null;
}

// info 删除保留期外的日归档文件，返回删除数量
export async function pruneExpired(
  accountId: string,
  now: number,
  rootDir?: string,
): Promise<number> {
  const dir = historyDirOf(accountId, rootDir);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return 0;
  }
  const cutoffDay = formatHistoryDay(now - ONEBOT_HISTORY_RETENTION_DAYS * DAY_MS);
  let removed = 0;
  for (const name of names) {
    const match = name.match(/^(\d{4}-\d{2}-\d{2})(?:-\d+)?\.jsonl$/);
    if (!match || match[1] >= cutoffDay) {
      continue;
    }
    try {
      await fs.unlink(path.join(dir, name));
      removed += 1;
    } catch {
      // info 单文件删除失败不阻断其余清理
    }
  }
  return removed;
}
