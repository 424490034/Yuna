/**
 * 子代理持久化记录存储：init sidecar、转录与墓碑读取。
 *
 * 目录口径统一为 `<userData>/subagent_transcripts/<threadId>/`（与工件目录、墓碑同口径）。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import {
  sanitizeTranscriptFilePart,
  SUBAGENT_TRANSCRIPT_SUFFIX,
} from './subAgentTranscriptCore';
import { SUBAGENT_TOMBSTONE_SUFFIX } from './subagentTombstoneCore';
import {
  parseSubagentInit,
  subagentPersistKey,
  type SubagentInitRecord,
} from './subagentInitCore';

/** init sidecar 后缀 */
export const SUBAGENT_INIT_SUFFIX = '.init.json';

/**
 * 默认转录根目录（`<userData>/subagent_transcripts`；app 未就绪返回 null）
 *
 * @returns 根目录或 null
 */
export function defaultSubagentTranscriptRoot(): string | null {
  try {
    return path.join(app.getPath('userData'), 'subagent_transcripts');
  } catch {
    return null;
  }
}

/**
 * 线程子代理目录
 *
 * @param root 转录根目录
 * @param threadId 线程 id
 * @returns 目录绝对路径
 */
export function resolveSubagentThreadDir(root: string, threadId: string): string {
  return path.join(root, sanitizeTranscriptFilePart(threadId));
}

/**
 * init sidecar 路径
 *
 * @param root 转录根目录
 * @param threadId 线程 id
 * @param agentId 子代理 id
 * @returns 文件绝对路径
 */
export function resolveSubagentInitPath(root: string, threadId: string, agentId: string): string {
  return path.join(resolveSubagentThreadDir(root, threadId), `${sanitizeTranscriptFilePart(agentId)}${SUBAGENT_INIT_SUFFIX}`);
}

/**
 * 写入 init 记录（原子替换）
 *
 * @param root 转录根目录
 * @param record 记录
 */
export async function writeSubagentInit(root: string, record: SubagentInitRecord): Promise<void> {
  const target = resolveSubagentInitPath(root, record.threadId, record.agentId);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(record, null, 2), 'utf8');
  await fs.rename(temp, target);
}

/**
 * 更新 init 记录（不存在或损坏时跳过）
 *
 * @param root 转录根目录
 * @param key 线程与子代理 id
 * @param patch 状态与附加字段
 * @returns 更新后的记录；未找到返回 null
 */
export async function updateSubagentInit(
  root: string,
  key: { threadId: string; agentId: string },
  patch: Partial<Pick<SubagentInitRecord, 'status' | 'resumedTaskId'>> & { now?: number },
): Promise<SubagentInitRecord | null> {
  const target = resolveSubagentInitPath(root, key.threadId, key.agentId);
  let raw: string;
  try {
    raw = await fs.readFile(target, 'utf8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown;
  } catch {
    return null;
  }
  const record = parseSubagentInit(parsed);
  if (!record) {
    return null;
  }
  const next: SubagentInitRecord = {
    ...record,
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.resumedTaskId ? { resumedTaskId: patch.resumedTaskId } : {}),
    updatedAt: patch.now ?? Date.now(),
  };
  await writeSubagentInit(root, next);
  return next;
}

/**
 * 列出全部 init 记录（目录缺失/单文件损坏跳过）
 *
 * @param root 转录根目录
 * @returns 记录列表
 */
export async function listSubagentInits(root: string): Promise<SubagentInitRecord[]> {
  let threadDirs: string[];
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    threadDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(root, entry.name));
  } catch {
    return [];
  }
  const out: SubagentInitRecord[] = [];
  for (const dir of threadDirs) {
    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith(SUBAGENT_INIT_SUFFIX)) {
        continue;
      }
      try {
        const raw = await fs.readFile(path.join(dir, file), 'utf8');
        const record = parseSubagentInit(JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown);
        if (record) {
          out.push(record);
        }
      } catch {
        // info 单条损坏不影响其余记录
      }
    }
  }
  return out;
}

/**
 * 收集已写墓碑的子代理键
 *
 * @param root 转录根目录
 * @returns `threadId/agentId` 集合
 */
export async function listSubagentTombstoneKeys(root: string): Promise<Set<string>> {
  const keys = new Set<string>();
  let threadDirs: string[];
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    threadDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(root, entry.name));
  } catch {
    return keys;
  }
  for (const dir of threadDirs) {
    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith(SUBAGENT_TOMBSTONE_SUFFIX)) {
        continue;
      }
      const stem = file.slice(0, -SUBAGENT_TOMBSTONE_SUFFIX.length);
      const agentId = stem.endsWith(SUBAGENT_TRANSCRIPT_SUFFIX)
        ? stem.slice(0, -SUBAGENT_TRANSCRIPT_SUFFIX.length)
        : stem.replace(/\.md$/, '');
      keys.add(subagentPersistKey(path.basename(dir), agentId));
    }
  }
  return keys;
}

/**
 * 读取指定子代理转录正文（缺失返回 null）
 *
 * @param root 转录根目录
 * @param threadId 线程 id
 * @param agentId 子代理 id
 * @returns 转录正文或 null
 */
export async function readSubagentTranscript(
  root: string,
  threadId: string,
  agentId: string,
): Promise<string | null> {
  const target = path.join(
    resolveSubagentThreadDir(root, threadId),
    `${sanitizeTranscriptFilePart(agentId)}${SUBAGENT_TRANSCRIPT_SUFFIX}`,
  );
  try {
    return await fs.readFile(target, 'utf8');
  } catch {
    return null;
  }
}
