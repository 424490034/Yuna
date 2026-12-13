/**
 * 外部会话发现服务
 *
 * 口径：
 * - 只读扫描 Claude/Codex/Antigravity 数据根，不写入外部目录；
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
import { defaultAgyRoot, listAgySessions } from './foreignSessionAgyDiscoveryCore';
import { listCodexSessions } from './foreignSessionCodexDiscoveryCore';
import { readForeignPrefix } from './foreignSessionFileCore';
import {
  foreignPreview,
  foreignString,
  isForeignRecord,
} from './foreignSessionRecordCore';

/** 列表依赖目录 */
export interface ForeignSessionRoots {
  /** Claude 数据根 */
  claudeRoot: string;
  /** Codex 数据根 */
  codexRoot: string;
  /** Antigravity 应用数据根（可选，缺省取默认位置） */
  agyRoot?: string;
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
  if (input.source === 'agy') {
    return listAgySessions(path.resolve(input.agyRoot ?? defaultAgyRoot()), limit);
  }
  throw new ForeignSessionError('UNKNOWN_SOURCE', `不支持的来源：${String(input.source)}`);
}
