import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  applyTargetRemoval,
  createTargetResult,
  type ResidualCleanupTargetResult,
} from './types';
import {
  normalizeKey,
  readErrorCode,
  readErrorMessage,
  removeDirectoryIfEligible,
  resolveRealPath,
} from './paths';

/** 媒体临时目录清理参数 */
export interface MediaTempCleanupInput {
  /** 临时根目录 */
  tempRoot: string;
  /** 目录前缀 */
  tempPrefix: string;
  /** 截止时间（毫秒） */
  cutoffMs: number;
  /** 活动任务临时目录 */
  activeDirs: readonly string[];
}

/**
 * 清理过期的媒体临时目录
 * 仅处理指定前缀目录，跳过符号链接与活动任务目录
 * @param input 清理参数
 * @returns 目标统计
 */
export const cleanupMediaTemp = async (
  input: MediaTempCleanupInput,
): Promise<ResidualCleanupTargetResult> => {
  const result = createTargetResult();
  const root = await resolveRealPath(input.tempRoot);
  const activeKeys = new Set<string>();
  for (const dir of input.activeDirs) {
    activeKeys.add(normalizeKey(dir));
    activeKeys.add(normalizeKey(await resolveRealPath(dir)));
  }

  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (readErrorCode(error) !== 'ENOENT') {
      result.failed += 1;
      result.error = readErrorMessage(error, '读取临时目录失败');
    }
    return result;
  }

  for (const entry of entries) {
    if (!entry.name.startsWith(input.tempPrefix)) {
      continue;
    }
    result.scanned += 1;
    const removal = await removeDirectoryIfEligible({
      root,
      target: path.join(root, entry.name),
      cutoffMs: input.cutoffMs,
      isProtected: (key) => activeKeys.has(key),
    });
    applyTargetRemoval(result, removal);
  }

  return result;
};
