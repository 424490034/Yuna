/**
 * Antigravity（agy）会话发现核心
 *
 * 口径：
 * - 只读扫描 agy 应用数据目录，不写入来源；
 * - 会话列表来自 history.jsonl 与 brain 目录，标题取自注释文件；
 * - 转录按完整文件、分块目录、紧凑文件顺序择优，缺失即跳过。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  foreignPreview,
  foreignString,
  foreignTimestamp,
  isForeignRecord,
  parseForeignJsonl,
} from './foreignSessionRecordCore';
import type { ForeignSessionInfo } from './foreignSessionTypes';

/** agy 应用数据子目录名 */
const APP_DATA_DIR = 'antigravity-cli';
/** 完整转录文件名 */
const FULL_TRANSCRIPT = 'transcript_full.jsonl';
/** 紧凑转录文件名 */
const COMPACT_TRANSCRIPT = 'transcript.jsonl';
/** 注释标题行 */
const ANNOTATION_TITLE = /^title:\s*"((?:[^"\\]|\\.)*)"/m;

/** agy 应用数据目录默认位置 */
export function defaultAgyRoot(): string {
  const base = process.env.ANTIGRAVITY_GEMINI_DIR || path.join(os.homedir(), '.gemini');
  return path.join(base, APP_DATA_DIR);
}

/** 从转录路径反推会话 id */
export function agyConversationId(sourcePath: string): string {
  const parts = path.resolve(sourcePath).split(path.sep);
  const brain = parts.lastIndexOf('brain');
  if (brain >= 0 && brain + 1 < parts.length) {
    return parts[brain + 1];
  }
  return path.basename(sourcePath).replace(/\.jsonl$/, '');
}

/** 索引项 */
interface AgyMeta {
  /** 首条用户消息摘要 */
  firstMessage?: string;
  /** 工作目录 */
  cwd?: string;
  /** 最近活动时间（毫秒） */
  modified?: number;
}

/** 工作区 URI 列表取首个本地路径 */
function workspaceCwd(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const uris: unknown = JSON.parse(value);
    if (!Array.isArray(uris)) {
      return undefined;
    }
    for (const uri of uris) {
      if (typeof uri === 'string' && uri.startsWith('file:')) {
        try {
          return fileURLToPath(uri);
        } catch {
          continue;
        }
      }
    }
  } catch {
    // 索引行残缺时仍按会话 id 列出。
  }
  return undefined;
}

/** 从 history.jsonl 补全会话元数据 */
async function readHistory(root: string, meta: Map<string, AgyMeta>): Promise<void> {
  const text = await fs.readFile(path.join(root, 'history.jsonl'), 'utf8').catch(() => '');
  for (const record of parseForeignJsonl(text, [])) {
    const value = record.value;
    if (foreignString(value, 'type') === 'slash_command') {
      continue;
    }
    const id = foreignString(value, 'conversationId');
    if (!id) {
      continue;
    }
    const entry = meta.get(id) ?? {};
    meta.set(id, entry);
    entry.firstMessage ??= foreignPreview(foreignString(value, 'display'));
    const workspace = foreignString(value, 'workspace');
    if (!entry.cwd && workspace) {
      entry.cwd = workspaceCwd(workspace) ?? (workspace.startsWith('[') ? undefined : workspace);
    }
    const time = foreignTimestamp(value.timestamp, 0);
    if (time > (entry.modified ?? 0)) {
      entry.modified = time;
    }
  }
}

/** 判断目标是文件还是目录 */
async function kindOf(target: string): Promise<'file' | 'dir' | undefined> {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory() ? 'dir' : 'file';
  } catch {
    return undefined;
  }
}

/** 展开转录目标为按名排序的 JSONL 文件列表 */
async function transcriptFiles(target: string): Promise<string[]> {
  const stat = await fs.stat(target);
  if (!stat.isDirectory()) {
    return [target];
  }
  const names = (await fs.readdir(target)).filter((name) => name.endsWith('.jsonl')).sort();
  return names.map((name) => path.join(target, name));
}

/** 毫秒时间修饰 */
interface Transcript {
  /** 转录路径（文件或分块目录） */
  path: string;
  /** 修改时间 */
  modified: number;
}

/** 取 agy 留下的最完整转录形态 */
async function findTranscript(root: string, id: string): Promise<Transcript | undefined> {
  const logs = path.join(root, 'brain', id, '.system_generated', 'logs');
  const candidates = [
    path.join(logs, FULL_TRANSCRIPT),
    path.join(logs, 'chunks', 'transcript_full'),
    path.join(logs, COMPACT_TRANSCRIPT),
  ];
  for (const candidate of candidates) {
    const kind = await kindOf(candidate);
    if (!kind) {
      continue;
    }
    if (kind === 'dir' && (await transcriptFiles(candidate)).length === 0) {
      continue;
    }
    const stat = await fs.stat(candidate);
    return { path: candidate, modified: stat.mtimeMs };
  }
  return undefined;
}

/** 第一条 step 的创建时间 */
async function firstStepTime(transcript: string): Promise<number | undefined> {
  const first = (await transcriptFiles(transcript))[0];
  if (!first) {
    return undefined;
  }
  const text = await fs.readFile(first, 'utf8').catch(() => '');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    try {
      const value: unknown = JSON.parse(line);
      if (isForeignRecord(value)) {
        const time = foreignTimestamp(value.created_at, 0);
        return time > 0 ? time : undefined;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

/** 读取注释标题 */
async function readAnnotationTitle(root: string, id: string): Promise<string | undefined> {
  const text = await fs.readFile(path.join(root, 'annotations', `${id}.pbtxt`), 'utf8').catch(() => '');
  const quoted = ANNOTATION_TITLE.exec(text)?.[1];
  if (quoted === undefined) {
    return undefined;
  }
  try {
    return foreignPreview(JSON.parse(`"${quoted}"`));
  } catch {
    return foreignPreview(quoted);
  }
}

/**
 * 列出 agy 会话
 *
 * @param root agy 应用数据目录
 * @param maxSessions 最大条数
 * @returns 轻量元数据列表（按修改时间倒序）
 */
export async function listAgySessions(root: string, maxSessions: number): Promise<ForeignSessionInfo[]> {
  const resolved = path.resolve(root);
  const meta = new Map<string, AgyMeta>();
  await readHistory(resolved, meta);
  const brain = await fs.readdir(path.join(resolved, 'brain'), { withFileTypes: true }).catch(() => []);
  for (const entry of brain) {
    if (entry.isDirectory() && !meta.has(entry.name)) {
      meta.set(entry.name, {});
    }
  }
  const sessions: ForeignSessionInfo[] = [];
  for (const [id, entry] of meta) {
    const transcript = await findTranscript(resolved, id);
    if (!transcript) {
      continue;
    }
    const stat = await fs.stat(transcript.path).catch(() => undefined);
    const title = await readAnnotationTitle(resolved, id);
    const createdAt = (await firstStepTime(transcript.path)) ?? stat?.birthtimeMs ?? transcript.modified;
    sessions.push({
      source: 'agy',
      id,
      path: transcript.path,
      cwd: entry.cwd ?? '',
      ...(title ? { title } : {}),
      createdAt,
      modifiedAt: Math.max(entry.modified ?? 0, transcript.modified),
      ...(entry.firstMessage ? { firstMessage: entry.firstMessage } : {}),
    });
  }
  return sessions.sort((left, right) => right.modifiedAt - left.modifiedAt).slice(0, maxSessions);
}
