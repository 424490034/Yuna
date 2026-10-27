/**
 * prewalk 检查点存储
 *
 * 每轮运行覆盖写同线程检查点文件（原子写：temp + rename），
 * 提供按线程回读查询；目录：`YUAN_PREWALK_CHECKPOINT_DIR` 优先，缺省 `<userData>/prewalk-checkpoints`。
 */
import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PrewalkRunCheckpoint } from './prewalkTypes';

/** 检查点目录环境变量 */
export const PREWALK_CHECKPOINT_DIR_ENV = 'YUAN_PREWALK_CHECKPOINT_DIR';

/** 解析检查点目录 */
export function resolvePrewalkCheckpointDir(): string {
  const custom = process.env[PREWALK_CHECKPOINT_DIR_ENV]?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(app.getPath('userData'), 'prewalk-checkpoints');
}

/** 线程检查点文件路径（threadId 清洗为安全文件名） */
function checkpointFile(dir: string, threadId: string): string {
  const safe = threadId.replace(/[^A-Za-z0-9._-]+/g, '-') || 'thread';
  return path.join(dir, `${safe}.json`);
}

/**
 * 写入单次运行检查点（同线程覆盖）
 *
 * @param checkpoint 检查点
 */
export async function writePrewalkCheckpoint(checkpoint: PrewalkRunCheckpoint): Promise<void> {
  const dir = resolvePrewalkCheckpointDir();
  await fs.mkdir(dir, { recursive: true });
  const filePath = checkpointFile(dir, checkpoint.threadId);
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmpPath, JSON.stringify(checkpoint), 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

/**
 * 按线程回读检查点（查询面）
 *
 * @param threadId 线程 id
 * @returns 检查点；未写入或文件损坏返回 null
 */
export async function readThreadPrewalkCheckpoint(
  threadId: string,
): Promise<PrewalkRunCheckpoint | null> {
  const filePath = checkpointFile(resolvePrewalkCheckpointDir(), threadId);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as PrewalkRunCheckpoint).threadId === 'string' &&
      Array.isArray((parsed as PrewalkRunCheckpoint).steps)
    ) {
      return parsed as PrewalkRunCheckpoint;
    }
    return null;
  } catch {
    return null;
  }
}
