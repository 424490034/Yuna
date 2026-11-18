/**
 * 会话片段文件库服务
 *
 * 口径：
 * - 片段正文与索引都采用临时文件 + 原子改名写入，失败不留半文件；
 * - 编号定位优先查索引，索引缺失或损坏时回落到文件名扫描；
 * - 过期片段读取返回明确状态，清理时同时移除文件与索引项。
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

import { formatClipLocator, type ClipAnchor, type ClipPayload } from './sessionClipCore';

/** 索引文件名 */
export const SESSION_CLIP_INDEX_FILE = 'index.json';

/** 索引项 */
export interface SessionClipIndexEntry {
  /** 片段编号 */
  id: string;
  /** 文件路径（相对目录） */
  file: string;
  /** 标题 */
  title: string;
  /** 创建时间 */
  createdAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 来源锚点 */
  anchor?: ClipAnchor;
}

/** 写入入参 */
export interface WriteSessionClipInput {
  /** 片段目录 */
  dir: string;
  /** 片段载荷 */
  payload: ClipPayload;
  /** 正文 */
  text: string;
}

/** 写入结果 */
export interface WriteSessionClipResult {
  /** 文件绝对路径 */
  filePath: string;
  /** 定位地址 */
  locator: string;
  /** 索引是否更新成功 */
  indexUpdated: boolean;
}

/** 读取成功 */
export interface ReadSessionClipSuccess {
  /** 是否成功 */
  ok: true;
  /** 文件绝对路径 */
  filePath: string;
  /** 文件全文（含头部） */
  text: string;
  /** 片段载荷 */
  payload: ClipPayload;
}

/** 读取失败 */
export type ReadSessionClipFailure =
  | { ok: false; kind: 'not-found' }
  | { ok: false; kind: 'expired'; filePath: string }
  | { ok: false; kind: 'read-failed'; detail: string };

/** 读取结果 */
export type ReadSessionClipResult = ReadSessionClipSuccess | ReadSessionClipFailure;

/** 索引文件结构 */
interface SessionClipIndexFile {
  /** 版本 */
  version: 1;
  /** 索引项 */
  clips: SessionClipIndexEntry[];
}

/** 清洗编号为安全文件名前缀 */
function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]+/g, '_');
}

/** 判定索引项结构 */
function isIndexEntry(value: unknown): value is SessionClipIndexEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.file === 'string' &&
    typeof record.title === 'string' &&
    typeof record.createdAt === 'number' &&
    typeof record.expiresAt === 'number'
  );
}

/** 读取索引（损坏按空处理） */
async function readIndex(dir: string): Promise<SessionClipIndexEntry[]> {
  try {
    const raw = await readFile(path.join(dir, SESSION_CLIP_INDEX_FILE), 'utf8');
    const parsed = JSON.parse(raw) as Partial<SessionClipIndexFile>;
    return Array.isArray(parsed.clips) ? parsed.clips.filter(isIndexEntry) : [];
  } catch {
    return [];
  }
}

/** 原子写入文件 */
async function writeAtomic(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${randomUUID()}`;
  try {
    await writeFile(tempPath, content, 'utf8');
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** 写入索引（失败返回 false，不影响正文文件） */
async function writeIndex(dir: string, entries: readonly SessionClipIndexEntry[]): Promise<boolean> {
  try {
    const data: SessionClipIndexFile = { version: 1, clips: [...entries] };
    await writeAtomic(path.join(dir, SESSION_CLIP_INDEX_FILE), `${JSON.stringify(data)}\n`);
    return true;
  } catch {
    return false;
  }
}

/** 构造片段文件头部 */
function buildHeader(payload: ClipPayload): string {
  const lines = [
    `# ${payload.title}`,
    '',
    `> 片段 ${payload.id} · 创建 ${new Date(payload.createdAt).toISOString()} · 过期 ${new Date(payload.expiresAt).toISOString()}`,
    `> 定位 ${formatClipLocator(payload.id)}`,
  ];
  if (payload.anchor?.threadId) {
    lines.push(`> 会话 ${payload.anchor.threadId}`);
  }
  if (payload.anchor?.sessionFile) {
    lines.push(`> 会话文件 ${payload.anchor.sessionFile}`);
  }
  if (payload.anchor?.startIndex !== undefined) {
    lines.push(`> 消息下标 ${payload.anchor.startIndex}~${payload.anchor.endIndex ?? payload.anchor.startIndex}`);
  }
  lines.push('', '');
  return lines.join('\n');
}

/**
 * 写入片段文件并更新索引
 *
 * @param input 写入入参
 * @returns 写入结果
 */
export async function writeSessionClip(input: WriteSessionClipInput): Promise<WriteSessionClipResult> {
  const file = `${safeId(input.payload.id)}.md`;
  const filePath = path.join(input.dir, file);
  await writeAtomic(filePath, `${buildHeader(input.payload)}${input.text}\n`);
  const entries = await readIndex(input.dir);
  const nextEntries = entries.filter((entry) => entry.id !== input.payload.id);
  nextEntries.push({
    id: input.payload.id,
    file,
    title: input.payload.title,
    createdAt: input.payload.createdAt,
    expiresAt: input.payload.expiresAt,
    ...(input.payload.anchor ? { anchor: input.payload.anchor } : {}),
  });
  const indexUpdated = await writeIndex(input.dir, nextEntries);
  return { filePath, locator: formatClipLocator(input.payload.id), indexUpdated };
}

/**
 * 定位片段文件
 *
 * @param input 目录与编号
 * @returns 文件绝对路径；未找到 null
 */
export async function locateSessionClip(input: { dir: string; id: string }): Promise<string | null> {
  const entries = await readIndex(input.dir);
  const entry = entries.find((item) => item.id === input.id);
  if (entry) {
    const candidate = path.join(input.dir, entry.file);
    try {
      if ((await stat(candidate)).isFile()) {
        return candidate;
      }
    } catch {
      // 索引失效时继续按文件名扫描
    }
  }
  let names: string[];
  try {
    names = await readdir(input.dir);
  } catch {
    return null;
  }
  const prefix = `${safeId(input.id)}.`;
  const matched = names.find((name) => name === `${safeId(input.id)}.md` || name.startsWith(prefix));
  return matched ? path.join(input.dir, matched) : null;
}

/**
 * 读取片段（过期返回明确状态）
 *
 * @param input 目录、编号与当前时间
 * @returns 读取结果
 */
export async function readSessionClip(input: {
  dir: string;
  id: string;
  now?: number;
}): Promise<ReadSessionClipResult> {
  const filePath = await locateSessionClip({ dir: input.dir, id: input.id });
  if (!filePath) {
    return { ok: false, kind: 'not-found' };
  }
  const entries = await readIndex(input.dir);
  const entry = entries.find((item) => item.id === input.id);
  const now = input.now ?? Date.now();
  if (entry && now >= entry.expiresAt) {
    return { ok: false, kind: 'expired', filePath };
  }
  try {
    const text = await readFile(filePath, 'utf8');
    const info = await stat(filePath);
    const payload: ClipPayload = {
      id: input.id,
      title: entry?.title ?? input.id,
      text,
      createdAt: entry?.createdAt ?? info.mtimeMs,
      expiresAt: entry?.expiresAt ?? info.mtimeMs + 60 * 60 * 1000,
      messageCount: 0,
      truncated: false,
      ...(entry?.anchor ? { anchor: entry.anchor } : {}),
    };
    return { ok: true, filePath, text, payload };
  } catch (error) {
    return {
      ok: false,
      kind: 'read-failed',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 清理过期片段（同时移除索引项）
 *
 * @param input 目录与当前时间
 * @returns 清理数量
 */
export async function sweepSessionClips(input: { dir: string; now?: number }): Promise<number> {
  const entries = await readIndex(input.dir);
  const now = input.now ?? Date.now();
  const kept: SessionClipIndexEntry[] = [];
  let removed = 0;
  for (const entry of entries) {
    const filePath = path.join(input.dir, entry.file);
    let exists = true;
    try {
      await stat(filePath);
    } catch {
      exists = false;
    }
    if (!exists || now >= entry.expiresAt) {
      await rm(filePath, { force: true }).catch(() => undefined);
      removed += 1;
      continue;
    }
    kept.push(entry);
  }
  if (removed > 0) {
    await writeIndex(input.dir, kept);
  }
  return removed;
}
