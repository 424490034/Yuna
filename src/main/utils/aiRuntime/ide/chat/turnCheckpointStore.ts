/**
 * 轮检查点存储
 *
 * 目的：轮内每 step 落盘 partial 产出，进程异常退出后可在下次启动恢复。
 * 目录：`YUAN_TURN_CHECKPOINT_DIR` 优先，缺省 `<userData>/turn-checkpoints`。
 */
import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { InterruptedTurnCheckpoint } from './restoreInterruptedTurnCore';
import { stringifyJsonAsync } from './stringifyJsonAsync';

/** 检查点目录环境变量 */
export const TURN_CHECKPOINT_DIR_ENV = 'YUAN_TURN_CHECKPOINT_DIR';

/** 解析检查点目录 */
export function resolveTurnCheckpointDir(): string {
  const custom = process.env[TURN_CHECKPOINT_DIR_ENV]?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(app.getPath('userData'), 'turn-checkpoints');
}

/** 线程检查点文件路径（threadId 清洗） */
function checkpointFile(dir: string, threadId: string): string {
  const safe = threadId.replace(/[^A-Za-z0-9._-]+/g, '-') || 'thread';
  return path.join(dir, `${safe}.json`);
}

/** 每线程落盘串行链：轮首空检查点、流式节流写与 step 写不得并发覆盖同一文件 */
const checkpointWriteChains = new Map<string, Promise<void>>();

/** 在指定线程的串行链上排队执行落盘任务 */
function enqueueCheckpointTask(threadId: string, task: () => Promise<void>): Promise<void> {
  const prev = checkpointWriteChains.get(threadId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(task);
  checkpointWriteChains.set(threadId, next);
  void next.finally(() => {
    if (checkpointWriteChains.get(threadId) === next) {
      checkpointWriteChains.delete(threadId);
    }
  });
  return next;
}

/**
 * 写入轮检查点（覆盖，串行 + 临时文件原子改名）
 *
 * @param checkpoint 检查点
 */
export function writeTurnCheckpoint(checkpoint: InterruptedTurnCheckpoint): Promise<void> {
  return enqueueCheckpointTask(checkpoint.threadId, async () => {
    const dir = resolveTurnCheckpointDir();
    await fs.mkdir(dir, { recursive: true });
    const target = checkpointFile(dir, checkpoint.threadId);
    const temp = `${target}.tmp`;
    const payload = await stringifyJsonAsync(checkpoint);
    await fs.writeFile(temp, payload ?? 'null', 'utf8');
    await fs.rename(temp, target);
  });
}

/** 清理轮检查点（排在本线程既有写任务之后，防迟到写入复活已清理检查点） */
export function clearTurnCheckpoint(threadId: string): Promise<void> {
  return enqueueCheckpointTask(threadId, async () => {
    const dir = resolveTurnCheckpointDir();
    await fs.rm(checkpointFile(dir, threadId), { force: true }).catch(() => undefined);
  });
}

/**
 * 读取全部检查点
 *
 * @returns 检查点列表（损坏文件跳过）
 */
export async function readTurnCheckpoints(): Promise<InterruptedTurnCheckpoint[]> {
  const dir = resolveTurnCheckpointDir();
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const result: InterruptedTurnCheckpoint[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) {
      continue;
    }
    try {
      const raw = await fs.readFile(path.join(dir, name), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof (parsed as InterruptedTurnCheckpoint).threadId === 'string' &&
        typeof (parsed as InterruptedTurnCheckpoint).text === 'string'
      ) {
        result.push(parsed as InterruptedTurnCheckpoint);
      }
    } catch {
      // info 损坏检查点跳过
    }
  }
  return result;
}
