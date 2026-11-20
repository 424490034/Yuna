/**
 * 外部会话发现服务
 *
 * 口径：
 * - 只读扫描 Claude/Codex 数据根，不写入外部目录；
 * - 列表只读取文件元数据与有界前缀，避免整文件解析；
 * - 来源路径必须位于配置根内，越界直接拒绝。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import {
  ForeignSessionError,
  type ForeignSessionInfo,
  type ForeignSessionSource,
} from './foreignSessionTypes';
import {
  foreignPreview,
  foreignString,
  foreignTimestamp,
  isForeignRecord,
  parseForeignJsonl,
} from './foreignSessionRecordCore';

/** 列表依赖目录 */
export interface ForeignSessionRoots {
  /** Claude 数据根 */
  claudeRoot: string;
  /** Codex 数据根 */
  codexRoot: string;
  /** 本地会话存储根 */
  sessionRoot: string;
}

/** 列表入参 */
export interface ListForeignSessionsInput extends ForeignSessionRoots {
  /** 来源 */
  source: ForeignSessionSource;
  /** 单来源最大扫描条数 */
  maxSessions?: number;
}

/** 有界前缀字节数 */
const PREFIX_BYTES = 64 * 1024;

/** 单次列表默认上限 */
const DEFAULT_MAX_SESSIONS = 200;

/** 校验目标位于根目录内 */
export function assertForeignPathInside(root: string, target: string): string {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
    throw new ForeignSessionError('OUTSIDE_ROOT', `路径越出外部会话根：${target}`);
  }
  return resolved;
}

/** 递归收集 JSONL 文件 */
async function collectJsonlFiles(directory: string, depth = 0): Promise<string[]> {
  if (depth > 6) {
    return [];
  }
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsonlFiles(child, depth + 1)));
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push(child);
    }
  }
  return files;
}

/** 读取文件有界前缀 */
export async function readForeignPrefix(file: string): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(PREFIX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, PREFIX_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

/** 读取消息内容中的文本 */
function readForeignText(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return undefined;
  }
  const texts: string[] = [];
  for (const item of content) {
    if (isForeignRecord(item) && item.type === 'text' && typeof item.text === 'string') {
      texts.push(item.text);
    }
  }
  return texts.length > 0 ? texts.join(' ') : undefined;
}

/** 从前缀中提取工作目录与首条用户消息 */
function readClaudePrefixMeta(prefix: string): { cwd?: string; firstMessage?: string } {
  let cwd: string | undefined;
  let firstMessage: string | undefined;
  for (const line of prefix.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isForeignRecord(value)) {
      continue;
    }
    cwd ??= foreignString(value, 'cwd');
    if (!firstMessage && value.type === 'user' && isForeignRecord(value.message)) {
      firstMessage = foreignPreview(readForeignText(value.message.content));
    }
    if (cwd && firstMessage) {
      break;
    }
  }
  return { ...(cwd ? { cwd } : {}), ...(firstMessage ? { firstMessage } : {}) };
}

/** 读取 Claude 侧栏标题（去控制字符并折叠空白） */
export async function readClaudeSidecarTitle(
  transcript: string,
  sessionId: string,
): Promise<string | undefined> {
  const file = path.join(path.dirname(transcript), sessionId, 'custom-title.json');
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    return isForeignRecord(parsed) ? foreignPreview(foreignString(parsed, 'customTitle')) : undefined;
  } catch {
    return undefined;
  }
}

/** 列出 Claude 会话 */
async function listClaudeSessions(root: string, maxSessions: number): Promise<ForeignSessionInfo[]> {
  const sessions: ForeignSessionInfo[] = [];
  for (const containerName of ['projects', '.projects']) {
    const container = path.join(root, containerName);
    const projects = await fs.readdir(container, { withFileTypes: true }).catch(() => []);
    for (const project of projects) {
      if (!project.isDirectory()) {
        continue;
      }
      const directory = path.join(container, project.name);
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (sessions.length >= maxSessions) {
          return sessions;
        }
        if (!entry.isFile() || !entry.name.endsWith('.jsonl')) {
          continue;
        }
        const file = path.join(directory, entry.name);
        const id = path.basename(entry.name, '.jsonl');
        try {
          const stat = await fs.stat(file);
          const meta = readClaudePrefixMeta(await readForeignPrefix(file));
          const title = await readClaudeSidecarTitle(file, id);
          sessions.push({
            source: 'claude',
            id,
            path: file,
            cwd: meta.cwd ?? '',
            ...(title ? { title } : {}),
            createdAt: stat.birthtimeMs || stat.ctimeMs,
            modifiedAt: stat.mtimeMs,
            ...(meta.firstMessage ? { firstMessage: meta.firstMessage } : {}),
          });
        } catch {
          continue;
        }
      }
    }
  }
  return sessions.sort((left, right) => right.modifiedAt - left.modifiedAt);
}

/** 读取 Codex 标题索引 */
async function readCodexIndex(root: string): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const file = path.join(root, 'session_index.jsonl');
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    try {
      const value: unknown = JSON.parse(line);
      if (isForeignRecord(value)) {
        const id = foreignString(value, 'id');
        const name = foreignPreview(foreignString(value, 'thread_name'));
        if (id && name) {
          titles.set(id, name);
        }
      }
    } catch {
      continue;
    }
  }
  return titles;
}

/** 列出 Codex 会话 */
async function listCodexSessions(root: string, maxSessions: number): Promise<ForeignSessionInfo[]> {
  const titles = await readCodexIndex(root);
  const roots = ['sessions', '.sessions', 'archived_sessions'].map((name) => path.join(root, name));
  const files = (await Promise.all(roots.map((directory) => collectJsonlFiles(directory)))).flat();
  const sessions: ForeignSessionInfo[] = [];
  for (const file of files.slice(0, maxSessions)) {
    try {
      const records = parseForeignJsonl(await readForeignPrefix(file), []);
      const meta = records.find((record) => record.value.type === 'session_meta');
      if (!meta || !isForeignRecord(meta.value.payload)) {
        continue;
      }
      const id = foreignString(meta.value.payload, 'id') ?? path.basename(file, '.jsonl');
      const stat = await fs.stat(file);
      const title = titles.get(id);
      sessions.push({
        source: 'codex',
        id,
        path: file,
        cwd: foreignString(meta.value.payload, 'cwd') ?? '',
        ...(title ? { title } : {}),
        createdAt: foreignTimestamp(meta.value.payload.timestamp, stat.birthtimeMs || stat.ctimeMs),
        modifiedAt: stat.mtimeMs,
      });
    } catch {
      continue;
    }
  }
  return sessions.sort((left, right) => right.modifiedAt - left.modifiedAt);
}

/**
 * 列出外部会话
 *
 * @param input 列表入参
 * @returns 轻量元数据列表
 */
export async function listForeignSessions(input: ListForeignSessionsInput): Promise<ForeignSessionInfo[]> {
  const limit = input.maxSessions ?? DEFAULT_MAX_SESSIONS;
  if (input.source === 'claude') {
    return listClaudeSessions(path.resolve(input.claudeRoot), limit);
  }
  if (input.source === 'codex') {
    return listCodexSessions(path.resolve(input.codexRoot), limit);
  }
  throw new ForeignSessionError('UNKNOWN_SOURCE', `不支持的来源：${String(input.source)}`);
}
