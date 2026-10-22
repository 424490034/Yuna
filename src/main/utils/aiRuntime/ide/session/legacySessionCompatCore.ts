/**
 * 旧会话兼容（条目化读取 + 降级路径）
 *
 * 目标：历史会话（12 类既有条目 / 无 `version` 字段的旧数据）可读可续；
 * 转换留标记，异常时降级到旧路径并留下日志。
 */
import { migrateContextEntries } from '../chat/contextEntries/migration';
import type { ContextEntry } from '../chat/contextEntries/types';
import { isSessionEntry, type SessionEntry } from './sessionEntriesCore';

/** 旧会话读取结论 */
export interface LegacySessionReadResult {
  /** 转换后的条目（迁移成功时有效） */
  entries: ContextEntry[];
  /** 是否走了降级路径（旧路径读取） */
  degraded: boolean;
  /** 降级原因（降级时有效） */
  degradeReason?: string;
  /** 读到的原始条目数 */
  rawCount: number;
  /** 成功迁移的条目数 */
  migratedCount: number;
  /** 被丢弃的非法条目数 */
  droppedCount: number;
}

/**
 * 读取旧会话并转换为条目
 *
 * @param rawEntries 原始条目序列（来自磁盘或快照）
 * @returns 转换结论（失败时给出降级原因）
 */
export function readLegacySessionEntries(
  rawEntries: readonly unknown[],
): LegacySessionReadResult {
  const legacyEntries: SessionEntry[] = [];
  let dropped = 0;
  for (const raw of rawEntries) {
    if (isSessionEntry(raw)) {
      legacyEntries.push(raw);
      continue;
    }
    dropped += 1;
  }
  try {
    const migrated = migrateContextEntries(legacyEntries);
    return {
      entries: migrated,
      degraded: false,
      rawCount: legacyEntries.length,
      migratedCount: migrated.length,
      droppedCount: dropped,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      entries: [],
      degraded: true,
      degradeReason: `条目迁移失败，已降级到旧路径读取：${detail}`,
      rawCount: legacyEntries.length,
      migratedCount: 0,
      droppedCount: dropped,
    };
  }
}
