import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  applyTargetRemoval,
  createTargetResult,
  type ResidualCleanupTargetResult,
} from './types';
import {
  readErrorCode,
  readErrorMessage,
  removeFileIfEligible,
  resolveRealPath,
} from './paths';

/** 日志清理参数 */
export interface LogCleanupInput {
  /** 日志文件路径 */
  logFile: string;
  /** 截止时间（毫秒） */
  cutoffMs: number;
  /** 保留的最新轮转文件数 */
  keepRecent?: number;
}

/** 轮转文件条目 */
interface RotatedLogEntry {
  /** 文件名称 */
  name: string;
  /** 轮转序号 */
  index: number;
}

/**
 * 解析轮转日志序号
 * @param name 文件名称
 * @param prefix 日志文件前缀
 * @returns 轮转序号，无法识别时为 -1
 */
const parseRotatedIndex = (name: string, prefix: string): number => {
  if (!name.startsWith(prefix)) {
    return -1;
  }
  const suffix = name.slice(prefix.length);
  if (!/^\d+$/.test(suffix)) {
    return -1;
  }
  return Number(suffix);
};

/**
 * 清理过期的轮转日志文件
 * 当前日志文件与最新轮转文件始终保留
 * @param input 清理参数
 * @returns 目标统计
 */
export const cleanupRotatedLogs = async (
  input: LogCleanupInput,
): Promise<ResidualCleanupTargetResult> => {
  const result = createTargetResult();
  const logFile = input.logFile.trim();
  if (!logFile) {
    return result;
  }
  const root = await resolveRealPath(path.dirname(logFile));
  const prefix = `${path.basename(logFile)}.`;

  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (readErrorCode(error) !== 'ENOENT') {
      result.failed += 1;
      result.error = readErrorMessage(error, '读取日志目录失败');
    }
    return result;
  }

  const rotated: RotatedLogEntry[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      continue;
    }
    const index = parseRotatedIndex(entry.name, prefix);
    if (index >= 0) {
      rotated.push({ name: entry.name, index });
    }
  }
  rotated.sort((left, right) => left.index - right.index);

  const keepRecent = Math.max(0, Math.trunc(input.keepRecent ?? 1));
  for (let position = 0; position < rotated.length; position += 1) {
    result.scanned += 1;
    if (position < keepRecent) {
      result.skipped += 1;
      continue;
    }
    const removal = await removeFileIfEligible({
      root,
      target: path.join(root, rotated[position].name),
      cutoffMs: input.cutoffMs,
    });
    applyTargetRemoval(result, removal);
  }

  return result;
};
