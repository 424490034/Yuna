/**
 * decisionOutboxMaintenance — 决策 outbox 状态与维护 IO
 *
 * 负责重试状态读写、队列文件扫描、隔离区搬运与过期清理；
 * 所有函数按「单次失败不影响其余文件」处理，调用方负责队列锁。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomically } from '../../core/atomicFile';
import {
  DECISION_OUTBOX_QUARANTINE_DIR,
  DECISION_OUTBOX_STATE_NAME,
  DECISION_OUTBOX_TEMP_TTL_MS,
  emptyDecisionOutboxState,
  isDecisionOutboxQuarantineExpired,
  parseDecisionOutboxState,
  type DecisionOutboxState,
} from './decisionOutboxCore';

/** 队列文件定位 */
export interface ScannedDecisionFile {
  /** 文件绝对路径 */
  file: string;
  /** 会话目录名（清洗后） */
  sessionId: string;
}

/** 读取重试状态（缺失/损坏回退为空状态） */
export async function readDecisionOutboxState(root: string): Promise<DecisionOutboxState> {
  try {
    const raw = await fs.readFile(path.join(root, DECISION_OUTBOX_STATE_NAME), 'utf-8');
    return parseDecisionOutboxState(JSON.parse(raw));
  } catch {
    return emptyDecisionOutboxState();
  }
}

/** 原子写入重试状态 */
export async function writeDecisionOutboxState(
  root: string,
  state: DecisionOutboxState,
): Promise<void> {
  const target = path.join(root, DECISION_OUTBOX_STATE_NAME);
  await writeFileAtomically(target, JSON.stringify(state), { mode: 0o600 });
}

/** 扫描已提交队列文件（仅 json，忽略隔离区） */
export async function scanDecisionQueueFiles(root: string): Promise<ScannedDecisionFile[]> {
  let dirs;
  try {
    dirs = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: ScannedDecisionFile[] = [];
  for (const dir of dirs) {
    if (!dir.isDirectory() || dir.name === DECISION_OUTBOX_QUARANTINE_DIR) {
      continue;
    }
    const sessionDir = path.join(root, dir.name);
    let names: string[];
    try {
      names = await fs.readdir(sessionDir);
    } catch {
      continue;
    }
    for (const name of names.filter((item) => item.endsWith('.json'))) {
      out.push({ file: path.join(sessionDir, name), sessionId: dir.name });
    }
  }
  return out;
}

/** 移入隔离区（单条失败保留原文件，下轮继续尝试） */
export async function quarantineDecisionFiles(
  root: string,
  files: readonly string[],
  nowMs: number,
): Promise<number> {
  if (files.length === 0) {
    return 0;
  }
  const dir = path.join(root, DECISION_OUTBOX_QUARANTINE_DIR);
  await fs.mkdir(dir, { recursive: true });
  let count = 0;
  for (const file of files) {
    const target = path.join(
      dir,
      `${nowMs}-${process.pid}-${Math.random().toString(36).slice(2, 8)}-${path.basename(file)}`,
    );
    try {
      await fs.rename(file, target);
      await fs.utimes(target, new Date(nowMs), new Date(nowMs));
      count += 1;
    } catch {
      // info 隔离失败保留原文件
    }
  }
  return count;
}

/** 清理过期隔离文件 */
export async function pruneDecisionQuarantine(root: string, nowMs: number): Promise<void> {
  const dir = path.join(root, DECISION_OUTBOX_QUARANTINE_DIR);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const stat = await fs.stat(file);
      if (isDecisionOutboxQuarantineExpired(stat.mtimeMs, nowMs)) {
        await fs.rm(file, { force: true });
      }
    } catch {
      // info 已被并发清理
    }
  }
}

/** 清理超时临时文件（崩溃遗留的未提交批次，含仅有 tmp 的会话目录） */
export async function pruneDecisionTempFiles(root: string, nowMs: number): Promise<void> {
  let dirs: string[];
  try {
    dirs = (await fs.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name !== DECISION_OUTBOX_QUARANTINE_DIR)
      .map((entry) => path.join(root, entry.name));
  } catch {
    return;
  }
  for (const dir of dirs) {
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const name of names.filter((item) => item.endsWith('.tmp'))) {
      const file = path.join(dir, name);
      try {
        const stat = await fs.stat(file);
        if (stat.mtimeMs < nowMs - DECISION_OUTBOX_TEMP_TTL_MS) {
          await fs.rm(file, { force: true });
        }
      } catch {
        // info 已被并发清理
      }
    }
  }
}
