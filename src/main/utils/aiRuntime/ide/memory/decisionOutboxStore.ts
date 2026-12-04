/**
 * decisionOutboxStore — 决策 outbox 列举 / 消费 / 重试退避
 *
 * 调用方负责持有队列锁；列举时损坏或过期文件移入隔离区，
 * 失败按文件累计次数并写入下次可重试时间，达到上限后隔离。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { DecisionDelta } from './decisionDeltaCore';
import {
  computeDecisionOutboxBackoff,
  decisionOutboxFileKey,
  DECISION_OUTBOX_MAX_ATTEMPTS,
  isDecisionOutboxExpired,
  parseDecisionQueuePayload,
} from './decisionOutboxCore';
import {
  quarantineDecisionFiles,
  readDecisionOutboxState,
  scanDecisionQueueFiles,
  writeDecisionOutboxState,
} from './decisionOutboxMaintenance';
import { compareDecisionPublication } from './decisionOutboxSequence';

/** 队列文件（一批决策） */
export interface DecisionQueueFile {
  /** 承载文件绝对路径 */
  file: string;
  /** 会话目录名 */
  sessionId: string;
  /** 本批决策 */
  deltas: DecisionDelta[];
  /** 文件 mtime（旧文件无发布序时按mtime/文件名兜底） */
  published: number;
}

/** 列举结果 */
export interface ListedDecisionQueue {
  /** 可消费文件 */
  files: DecisionQueueFile[];
  /** 损坏/过期隔离数 */
  quarantined: number;
  /** 退避窗口内跳过数 */
  skipped: number;
}

/**
 * 列举队列（调用方需持有队列锁）
 *
 * @param root 队列根目录
 * @param nowMs 当前时间
 * @returns 可消费文件与隔离/跳过统计
 */
export async function listDecisionOutbox(
  root: string,
  nowMs: number,
): Promise<ListedDecisionQueue> {
  const state = await readDecisionOutboxState(root);
  const paths = await scanDecisionQueueFiles(root);
  const files: DecisionQueueFile[] = [];
  const invalid: string[] = [];
  let skipped = 0;
  for (const entry of paths) {
    let stat;
    try {
      stat = await fs.stat(entry.file);
    } catch {
      continue;
    }
    if (isDecisionOutboxExpired(stat.mtimeMs, nowMs)) {
      invalid.push(entry.file);
      continue;
    }
    const meta = state.entries[decisionOutboxFileKey(root, entry.file)];
    if (meta && meta.nextAttemptAt > nowMs) {
      skipped += 1;
      continue;
    }
    let raw: string;
    try {
      raw = await fs.readFile(entry.file, 'utf-8');
    } catch {
      continue;
    }
    const deltas = parseDecisionQueuePayload(raw);
    if (!deltas) {
      invalid.push(entry.file);
      continue;
    }
    files.push({ file: entry.file, sessionId: entry.sessionId, deltas, published: stat.mtimeMs });
  }
  // info 按首条决策的发布序稳定排序，同 ts/同 mtime 时保持确定顺序
  files.sort((a, b) =>
    compareDecisionPublication(
      {
        sequence: a.deltas[0]?.sequence,
        ts: a.deltas[0]?.ts ?? 0,
        published: a.published,
        file: a.file,
      },
      {
        sequence: b.deltas[0]?.sequence,
        ts: b.deltas[0]?.ts ?? 0,
        published: b.published,
        file: b.file,
      },
    ),
  );
  const quarantined = await quarantineDecisionFiles(root, invalid, nowMs);
  return { files, quarantined, skipped };
}

/** 消费已合并文件并清理空目录（调用方需持有队列锁） */
export async function consumeDecisionOutboxFiles(
  root: string,
  files: readonly string[],
): Promise<void> {
  const state = await readDecisionOutboxState(root);
  let changed = false;
  const dirs = new Set<string>();
  for (const file of files) {
    try {
      await fs.rm(file, { force: true });
    } catch {
      // info 文件可能已被并发消费者删除
    }
    const key = decisionOutboxFileKey(root, file);
    if (state.entries[key]) {
      delete state.entries[key];
      changed = true;
    }
    dirs.add(path.dirname(file));
  }
  if (changed) {
    await writeDecisionOutboxState(root, state).catch(() => undefined);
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

/** 记录合并失败并按文件退避，达到上限移入隔离区（调用方需持有队列锁） */
export async function recordDecisionOutboxFailure(
  root: string,
  files: readonly string[],
  error: unknown,
  nowMs: number,
): Promise<void> {
  const state = await readDecisionOutboxState(root);
  const message = error instanceof Error ? error.message : String(error);
  const expired: string[] = [];
  for (const file of files) {
    const key = decisionOutboxFileKey(root, file);
    const attempts = (state.entries[key]?.attempts ?? 0) + 1;
    if (attempts >= DECISION_OUTBOX_MAX_ATTEMPTS) {
      delete state.entries[key];
      expired.push(file);
      continue;
    }
    state.entries[key] = {
      attempts,
      nextAttemptAt: nowMs + computeDecisionOutboxBackoff(attempts),
      lastError: message,
    };
  }
  await writeDecisionOutboxState(root, state).catch(() => undefined);
  await quarantineDecisionFiles(root, expired, nowMs);
}
