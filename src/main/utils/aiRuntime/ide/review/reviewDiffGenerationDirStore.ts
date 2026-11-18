/**
 * reviewDiffGenerationDirStore — PR diff 冻结代际的目录持久化存储。
 *
 * 每个代际独立落一个文件，按文件修改时间清理最旧条目；
 * 进程重启后仍可按 fetchedAt 读回旧快照，避免只存在于单次进程内存。
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type {
  ReviewDiffGenerationSnapshot,
  ReviewDiffGenerationStore,
} from './reviewDiffGenerationCore';

/** 默认持久化条目上限 */
export const REVIEW_DIFF_GENERATION_DIR_MAX_ENTRIES = 64;

/** 文件名由代际键摘要生成（避免 Windows 非法字符） */
function fileNameForKey(key: string): string {
  return `${createHash('sha256').update(key).digest('hex')}.json`;
}

/** 判断快照结构是否可安全回放 */
function isSnapshot(value: unknown): value is ReviewDiffGenerationSnapshot {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.key === 'string' &&
    typeof record.baseSha === 'string' &&
    typeof record.frozenAt === 'number' &&
    typeof record.rawDiff === 'string' &&
    Array.isArray(record.files)
  );
}

/** 清理超出上限的最旧文件 */
function prune(dir: string, maxEntries: number): void {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        const target = path.join(dir, name);
        const stat = fs.statSync(target);
        return { target, mtime: stat.mtimeMs };
      })
      .sort((a, b) => a.mtime - b.mtime);
    const overflow = files.length - Math.max(1, maxEntries);
    for (let index = 0; index < overflow; index += 1) {
      fs.rmSync(files[index].target, { force: true });
    }
  } catch {
    // info 清理失败不影响读写主流程
  }
}

/**
 * 创建目录持久化代际存储
 *
 * @param dir 存储目录
 * @param maxEntries 条目上限
 * @returns 代际存储
 */
export function createDirReviewDiffGenerationStore(
  dir: string,
  maxEntries: number = REVIEW_DIFF_GENERATION_DIR_MAX_ENTRIES,
): ReviewDiffGenerationStore {
  return {
    get(key) {
      try {
        const text = fs.readFileSync(path.join(dir, fileNameForKey(key)), 'utf8');
        const parsed: unknown = JSON.parse(text);
        return isSnapshot(parsed) ? parsed : undefined;
      } catch {
        return undefined;
      }
    },
    set(snapshot) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, fileNameForKey(snapshot.key)),
          JSON.stringify(snapshot),
          'utf8',
        );
        prune(dir, maxEntries);
      } catch {
        // info 落盘失败按未命中处理，不阻断审查主流程
      }
    },
  };
}
