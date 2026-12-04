/**
 * decisionDeltaQueue — 决策 delta 持久 outbox（IO 门面）
 *
 * 队列目录：<memoryDir>/.delta-queue/<sessionId>/<batchHash>.json，单文件承载一批决策；
 * 批量文件先写临时文件再 rename 提交，未提交批次不进入列举；
 * 身份去重（kind + statement + 否决方案）；失败按文件独立退避，达到上限或过期后移入隔离区；
 * 队列锁保证入队与 drain 快照互斥，崩溃遗留锁按 mtime 回收。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import { mergeDecisionDocument, type DecisionDelta } from './decisionDeltaCore';
import { readDecisionDoc, rebuildDecisionMemoryIndex } from './decisionDocIO';
import {
  decisionBatchFileName,
  decisionDeltaIdentity,
  DECISION_OUTBOX_MAX_FILES,
  parseDecisionQueuePayload,
  type DecisionBatchPayload,
} from './decisionOutboxCore';
import { withDecisionOutboxLock, type DecisionOutboxLockResult } from './decisionOutboxLock';
import {
  pruneDecisionQuarantine,
  pruneDecisionTempFiles,
  scanDecisionQueueFiles,
} from './decisionOutboxMaintenance';
import {
  allocateDecisionSequences,
  nextDecisionSequence,
  sortDecisionByPublication,
} from './decisionOutboxSequence';
import {
  consumeDecisionOutboxFiles,
  listDecisionOutbox,
  recordDecisionOutboxFailure,
} from './decisionOutboxStore';
/** 决策文档文件名（记忆目录内，参与记忆索引与召回） */
export const DECISION_DOC_NAME = 'decisions.md';

/** 队列子目录名（点前缀避开记忆索引扫描） */
const QUEUE_DIR_NAME = '.delta-queue';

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

/** 文件是否存在 */
async function fileExists(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
}

/** 合并结果 */
export interface DrainDecisionResult {
  /** 本轮合并入库的决策条数 */
  merged: number;
  /** 是否触发全空拒覆盖（有队列但无有效增量） */
  refusedAllEmpty: boolean;
  /** 队列被其他 drain 占用，本轮未消费 */
  busy?: boolean;
  /** 损坏/过期文件被隔离数 */
  quarantined?: number;
  /** 退避窗口内跳过数 */
  skipped?: number;
  /** 合并失败进入退避的文件数 */
  deferred?: number;
}

/** 批量入队（身份去重 + 原子提交；单会话失败不影响其余批次，整体不抛出） */
export async function appendDecisionDeltas(
  memoryDir: string,
  deltas: readonly DecisionDelta[],
): Promise<string[]> {
  if (deltas.length === 0) {
    return [];
  }
  const root = decisionQueueDir(memoryDir);
  let result: DecisionOutboxLockResult<string[]> = { locked: false };
  try {
    result = await withDecisionOutboxLock(root, async () => {
      const existingPaths = await scanDecisionQueueFiles(root);
      const existingDeltas: DecisionDelta[] = [];
      const known = new Set<string>();
      for (const entry of existingPaths) {
        try {
          const parsed = parseDecisionQueuePayload(await fs.readFile(entry.file, 'utf-8'));
          if (parsed) {
            existingDeltas.push(...parsed);
            parsed.forEach((delta) => known.add(decisionDeltaIdentity(delta)));
          }
        } catch {
          // info 损坏文件由列举侧隔离，不阻塞新入队
        }
      }
      const fresh: DecisionDelta[] = [];
      for (const delta of deltas) {
        const identity = decisionDeltaIdentity(delta);
        if (known.has(identity)) {
          continue;
        }
        known.add(identity);
        fresh.push(delta);
      }
      // info 队列锁内分配发布序：接续现有最大发布序，越界则拒绝写入
      const sequences = allocateDecisionSequences(nextDecisionSequence(existingDeltas), fresh.length);
      if (!sequences) {
        aiLogger.warn('[decision-delta] 发布序已达上界，拒绝新入队');
        return [];
      }
      const bySession = new Map<string, DecisionDelta[]>();
      fresh.forEach((delta, index) => {
        const sequenced: DecisionDelta = { ...delta, sequence: sequences[index] };
        const batch = bySession.get(sequenced.sessionId) ?? [];
        batch.push(sequenced);
        bySession.set(sequenced.sessionId, batch);
      });
      if (existingPaths.length + bySession.size > DECISION_OUTBOX_MAX_FILES) {
        aiLogger.warn('[decision-delta] 队列容量已满，拒绝新入队');
        return [];
      }
      const written: string[] = [];
      for (const [sessionId, batch] of bySession) {
        const dir = path.join(root, sanitizeSessionId(sessionId));
        const file = path.join(dir, decisionBatchFileName(batch));
        if (await fileExists(file)) {
          continue;
        }
        const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
        try {
          await fs.mkdir(dir, { recursive: true });
          const payload: DecisionBatchPayload = { v: 2, deltas: batch };
          await fs.writeFile(tmp, JSON.stringify(payload), 'utf-8');
          await fs.rename(tmp, file);
          written.push(file);
        } catch (error) {
          await fs.rm(tmp, { force: true }).catch(() => undefined);
          // info 单会话写入失败不阻塞其余批次，留待下轮重试
          aiLogger.warn(
            `[decision-delta] 入队失败: session=${sessionId}, ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      return written;
    });
  } catch (error) {
    aiLogger.warn(
      `[decision-delta] 队列锁异常，入队降级到下轮: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
  if (!result.locked) {
    aiLogger.warn('[decision-delta] 队列锁繁忙，入队降级到下轮');
    return [];
  }
  return result.value;
}

/** 单条入队（兼容旧调用；内部走批量提交） */
export async function appendDecisionDelta(
  memoryDir: string,
  delta: DecisionDelta,
): Promise<string | null> {
  const written = await appendDecisionDeltas(memoryDir, [delta]);
  return written[0] ?? null;
}

/** 是否存在尚未消费的会话批次目录（空队列零 IO 开销快速判定） */
export async function hasPendingDecisionDeltas(memoryDir: string): Promise<boolean> {
  try {
    const entries = await fs.readdir(decisionQueueDir(memoryDir), { withFileTypes: true });
    return entries.some((entry) => entry.isDirectory() && !entry.name.startsWith('.'));
  } catch {
    return false;
  }
}

/**
 * 轮首清账：仅当队列存在未消费批次时执行 drain，避免空队列每轮加锁。
 * @param memoryDir 记忆目录
 * @param options 测试可注入时钟
 * @returns 合并结果；无待处理批次返回 null
 */
export async function drainPendingDecisionDeltas(
  memoryDir: string,
  options?: { nowMs?: number },
): Promise<DrainDecisionResult | null> {
  if (!(await hasPendingDecisionDeltas(memoryDir))) {
    return null;
  }
  return drainDecisionQueue(memoryDir, options);
}

/** 列举队列（按会话分组；损坏/过期文件移入隔离区） */
export async function listDecisionDeltas(
  memoryDir: string,
): Promise<Array<{ sessionId: string; deltas: Array<{ delta: DecisionDelta; file: string }> }>> {
  const root = decisionQueueDir(memoryDir);
  const listed = await withDecisionOutboxLock(root, () => listDecisionOutbox(root, Date.now()));
  if (!listed.locked) {
    return [];
  }
  // info 文件已按发布序排序，分组顺序沿用，避免同 ts/同 mtime 时抖动
  const groups = listed.value.files.map((entry) => ({
    sessionId: entry.sessionId,
    deltas: entry.deltas.map((delta) => ({ delta, file: entry.file })),
  }));
  return groups;
}

/** 消费已合并的队列文件并清理空目录（幂等） */
export async function consumeDecisionDeltas(files: readonly string[]): Promise<void> {
  const roots = new Set(files.map((file) => path.dirname(path.dirname(file))));
  for (const root of roots) {
    await consumeDecisionOutboxFiles(root, files);
  }
}

/**
 * 落盘合并：列举 → 全空拒覆盖合并 → 原子替换 → 消费 → 重建索引
 *
 * @param memoryDir 记忆目录
 * @param options 测试可注入时钟
 * @returns 合并结果
 */
export async function drainDecisionQueue(
  memoryDir: string,
  options?: { nowMs?: number },
): Promise<DrainDecisionResult> {
  const root = decisionQueueDir(memoryDir);
  const nowMs = options?.nowMs ?? Date.now();
  // info 全程持锁：列举、合并、消费互斥，避免并发 drain 重复合并与临时文件互覆
  const locked = await withDecisionOutboxLock(root, async (): Promise<DrainDecisionResult> => {
    await pruneDecisionQuarantine(root, nowMs).catch(() => undefined);
    await pruneDecisionTempFiles(root, nowMs).catch(() => undefined);
    const { files, quarantined, skipped } = await listDecisionOutbox(root, nowMs);
    if (files.length === 0) {
      return { merged: 0, refusedAllEmpty: false, quarantined, skipped, deferred: 0 };
    }
    // info 全局按发布序排序：旧文件优先，同 ts/同 mtime 时按发布序稳定定序
    const deltas = sortDecisionByPublication(
      files.flatMap((entry) =>
        entry.deltas.map((delta) => ({ delta, file: entry.file, published: entry.published })),
      ),
    ).map((entry) => entry.delta);
    const docPath = decisionDocPath(memoryDir);
    const current = await readDecisionDoc(docPath);
    const merged = mergeDecisionDocument({ current, deltas });
    const filePaths = files.map((entry) => entry.file);
    const tmp = `${docPath}.${process.pid}.tmp`;
    try {
      if (merged.added > 0) {
        await fs.writeFile(tmp, merged.content, 'utf-8');
        await fs.rename(tmp, docPath);
        await rebuildDecisionMemoryIndex(memoryDir);
      }
      await consumeDecisionOutboxFiles(root, filePaths);
      return {
        merged: merged.added,
        refusedAllEmpty: merged.refusedAllEmpty,
        quarantined,
        skipped,
        deferred: 0,
      };
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      await recordDecisionOutboxFailure(root, filePaths, error, nowMs).catch(() => undefined);
      aiLogger.warn(
        `[decision-delta] 合并落盘失败（按文件退避后重试）: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        merged: 0,
        refusedAllEmpty: merged.refusedAllEmpty,
        quarantined,
        skipped,
        deferred: files.length,
      };
    }
  });
  if (!locked.locked) {
    return { merged: 0, refusedAllEmpty: false, busy: true, quarantined: 0, skipped: 0, deferred: 0 };
  }
  return locked.value;
}
