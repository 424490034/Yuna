/**
 * lspVersionCore — 文档快照版本号纯核心（无 IO、无状态闭包外泄）。
 *
 * 目标：把快照条目的 version 真正 per-file 化——任一文件变更只使其自身失效，
 * 其余文件继续复用已解析的 AST 与检查状态，让语言服务增量更新得以生效。
 * 与 lspWorkerSource.ts 内同语义逻辑保持语义同步（eval 模式无法共享模块，改动需同步）。
 */

/** 未快照文件的固定版本回落值（磁盘 mtime 失效检测已保证内容刷新时快照 version 同步变化） */
export const UNSNAPSHOT_VERSION = '1';

/** 快照条目中参与版本计算的形状（纯子集；worker 内条目另有 content/mtimeMs 字段） */
export interface LspVersionEntryLike {
  /** 上次写入时的内容（字符串恒等比较判定内容是否变化） */
  content: string;
  /** 该文件自己的版本号（内容变化才递增） */
  version: number;
}

/** 版本推进结果 */
export interface LspVersionAdvance {
  /** 写入条目的 per-file 版本号 */
  version: number;
  /** 推进后的全局序列值（内容未变时保持原值） */
  seq: number;
}

/**
 * 计算写入快照时的版本号：
 * - 内容未变（字符串恒等）→ 复用旧 version，序列不递增
 * - 内容变化或新文件 → 序列递增，新 version 取递增后的序列值
 */
export function nextSnapshotVersion(
  prev: LspVersionEntryLike | null,
  newContent: string,
  currentSeq: number,
): LspVersionAdvance {
  // info 字符串恒等比较：内容未变时复用旧 version，避免无关文件全量失效
  if (prev && prev.content === newContent) {
    return { version: prev.version, seq: currentSeq };
  }
  return { version: currentSeq + 1, seq: currentSeq + 1 };
}
