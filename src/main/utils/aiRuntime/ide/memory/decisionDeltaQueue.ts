/**
 * decisionDeltaQueue — 决策 delta 无锁文件队列（IO）
 * 队列目录：<memoryDir>/.delta-queue/<sessionId>/<ts>-<rand>.json，单文件单条、无锁文件；
 * 写入失败/撕裂文件在列举时跳过且永不消费（半写不阻塞队列）。
 * 合并落地：list → mergeDecisionDocument 全空拒覆盖 → 临时文件 + rename 原子替换 decisions.md。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import {
  buildMemoryEntrypoint,
  MEMORY_ENTRYPOINT_NAME,
  scanMemoryTopicFiles,
} from './memdir';
import {
  mergeDecisionDocument,
  type DecisionDelta,
} from './decisionDeltaCore';

/** 决策文档文件名（记忆目录内，参与记忆索引与召回） */
export const DECISION_DOC_NAME = 'decisions.md';

/** 队列子目录名（点前缀避开记忆索引扫描） */
const QUEUE_DIR_NAME = '.delta-queue';

/** 队列入队文件句柄结构 */
interface QueuedDecisionDelta {
  delta: DecisionDelta;
  file: string;
}

/** 会话 ID 清洗（队列目录段安全） */
function sanitizeSessionId(sessionId: string): string {
  const cleaned = sessionId.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'session';
}

/** 队列根目录 */
export function decisionQueueDir(memoryDir: string): string {
  return path.join(memoryDir, QUEUE_DIR_NAME);
}

/** 决策文档路径 */
export function decisionDocPath(memoryDir: string): string {
  return path.join(memoryDir, DECISION_DOC_NAME);
}

/** 单条入队（每轮抽取产出一条文件；撕裂/失败文件由列举侧跳过） */
export async function appendDecisionDelta(
  memoryDir: string,
  delta: DecisionDelta,
): Promise<string | null> {
  const dir = path.join(decisionQueueDir(memoryDir), sanitizeSessionId(delta.sessionId));
  const file = path.join(
    dir,
    `${delta.ts}-${Math.random().toString(36).slice(2, 8)}.json`,
  );
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, JSON.stringify(delta), 'utf-8');
    return file;
  } catch (err) {
    aiLogger.warn(
      `[decision-delta] 入队失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

/** 列举队列（按会话分组；损坏文件跳过且不消费） */
export async function listDecisionDeltas(
  memoryDir: string,
): Promise<Array<{ sessionId: string; deltas: QueuedDecisionDelta[] }>> {
  const root = decisionQueueDir(memoryDir);
  let sessionDirs: string[];
  try {
    sessionDirs = (await fs.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  const groups: Array<{ sessionId: string; deltas: QueuedDecisionDelta[] }> = [];
  for (const sessionId of sessionDirs) {
    const dir = path.join(root, sessionId);
    const names = (await fs.readdir(dir).catch(() => [] as string[]))
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b));
    const deltas: QueuedDecisionDelta[] = [];
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const parsed = JSON.parse(await fs.readFile(file, 'utf-8')) as DecisionDelta;
        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.v === 1 &&
          typeof parsed.statement === 'string'
        ) {
          deltas.push({ delta: parsed, file });
        }
      } catch {
        // info 撕裂或异物文件：留给人工检查，永不消费
      }
    }
    if (deltas.length > 0) {
      groups.push({ sessionId, deltas });
    }
  }
  groups.sort((a, b) => (a.deltas[0]?.delta.ts ?? 0) - (b.deltas[0]?.delta.ts ?? 0));
  return groups;
}

/** 消费已合并的队列文件并清理空目录（文件可能已被并发消费者删除，忽略） */
export async function consumeDecisionDeltas(files: readonly string[]): Promise<void> {
  const dirs = new Set<string>();
  for (const file of files) {
    try {
      await fs.rm(file, { force: true });
    } catch {
      // info 删除失败仅导致重复投递
    }
    dirs.add(path.dirname(file));
  }
  for (const dir of dirs) {
    try {
      const remain = await fs.readdir(dir);
      if (remain.length === 0) {
        await fs.rmdir(dir);
      }
    } catch {
      // info 目录已被清理
    }
  }
}

/** 决策文档默认头（首次创建时写入，附带可信度分级 frontmatter） */
const DECISION_DOC_HEADER = [
  '---',
  'name: 项目决策记录',
  'description: 会话中沉淀的架构/产品/风格决策与约束（自动合并，勿手工重排）',
  'type: project',
  'veracity: inferred',
  'trustTier: DERIVED',
  '---',
  '',
].join('\n');

/** 重建记忆入口索引（决策文档纳入索引后才可被相关性精选召回） */
async function rebuildMemoryIndex(memoryDir: string): Promise<void> {
  const headers = await scanMemoryTopicFiles(memoryDir);
  await fs.writeFile(
    path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
    buildMemoryEntrypoint(headers),
    'utf-8',
  );
}

/** 合并结果 */
export interface DrainDecisionResult {
  /** 本轮合并入库的决策条数 */
  merged: number;
  /** 是否触发全空拒覆盖（有队列但无有效增量） */
  refusedAllEmpty: boolean;
}

/**
 * 落盘合并：列举队列 → 全空拒覆盖合并 → 原子替换 decisions.md → 消费队列 → 重建索引
 */
export async function drainDecisionQueue(memoryDir: string): Promise<DrainDecisionResult> {
  const groups = await listDecisionDeltas(memoryDir);
  if (groups.length === 0) {
    return { merged: 0, refusedAllEmpty: false };
  }
  const deltas = groups.flatMap((group) => group.deltas.map((queued) => queued.delta));
  const docPath = decisionDocPath(memoryDir);
  let current = '';
  try {
    current = await fs.readFile(docPath, 'utf-8');
  } catch {
    current = DECISION_DOC_HEADER;
  }
  const merged = mergeDecisionDocument({ current, deltas });
  try {
    if (merged.added > 0) {
      const tmp = `${docPath}.${process.pid}.tmp`;
      await fs.writeFile(tmp, merged.content, 'utf-8');
      await fs.rename(tmp, docPath);
      await rebuildMemoryIndex(memoryDir);
    }
    // info 全空拒覆盖同样消费队列：无效增量无重试价值
    const files = groups.flatMap((group) => group.deltas.map((queued) => queued.file));
    await consumeDecisionDeltas(files);
  } catch (err) {
    aiLogger.warn(
      `[decision-delta] 合并落盘失败（保留队列下轮重试）: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { merged: 0, refusedAllEmpty: merged.refusedAllEmpty };
  }
  return { merged: merged.added, refusedAllEmpty: merged.refusedAllEmpty };
}
