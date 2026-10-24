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

/**
 * 写入轮检查点（覆盖）
 *
 * @param checkpoint 检查点
 */
export async function writeTurnCheckpoint(checkpoint: InterruptedTurnCheckpoint): Promise<void> {
  const dir = resolveTurnCheckpointDir();
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    checkpointFile(dir, checkpoint.threadId),
    JSON.stringify(checkpoint),
    'utf8',
  );
}

/** 清理轮检查点 */
export async function clearTurnCheckpoint(threadId: string): Promise<void> {
  const dir = resolveTurnCheckpointDir();
  await fs.rm(checkpointFile(dir, threadId), { force: true }).catch(() => undefined);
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
