/**
 * 终端窗口标签快照的窗口级持久化：同一存储键内按 yunaWinId 分桶，
 * 多个终端窗口各自恢复/保存自己的标签页，避免全局单键互相覆盖。
 */

import {
  parseWindowScopedEnvelope,
  readWindowScopedEntry,
  readWindowStorageId,
  writeWindowScopedEntry,
} from '../../utils/windowScopedStorage';

/** 可恢复终端标签（仅记录 profile 引用） */
export type TerminalRestorableTab = {
  /** 终端 Profile id */
  profileId: string;
};

/** 可恢复终端窗口快照（标签 + 活动项 + 分屏状态） */
export type TerminalRestorableSnapshot = {
  /** 标签列表 */
  tabs: TerminalRestorableTab[];
  /** 活动标签下标 */
  activeIndex?: number;
  /** 分屏状态 */
  split?: {
    /** 是否启用分屏 */
    enabled: boolean;
    /** 分屏方向 */
    orientation: 'horizontal' | 'vertical';
    /** 副分屏标签下标 */
    secondaryIndex: number;
    /** 分屏比例 */
    ratio: number;
  };
};

/** 空快照 */
export const EMPTY_TERMINAL_TABS_SNAPSHOT: TerminalRestorableSnapshot = { tabs: [] };

/** 判定是否为普通对象（排除数组与 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 归一旧版平铺快照（数组或 { tabs } 两种历史形态） */
function normalizeSnapshot(parsed: unknown): TerminalRestorableSnapshot {
  const record = isPlainRecord(parsed) ? parsed : null;
  const rawTabs = Array.isArray(parsed) ? parsed : Array.isArray(record?.tabs) ? record.tabs : [];
  const tabs = rawTabs.filter(
    (item): item is TerminalRestorableTab =>
      isPlainRecord(item) && typeof item.profileId === 'string',
  );
  const activeIndex =
    record &&
    typeof record.activeIndex === 'number' &&
    record.activeIndex >= 0 &&
    record.activeIndex < tabs.length
      ? Math.floor(record.activeIndex)
      : undefined;
  const rawSplit = record?.split;
  const rawOrientation = isPlainRecord(rawSplit) ? rawSplit.orientation : undefined;
  const split =
    isPlainRecord(rawSplit) &&
    rawSplit.enabled === true &&
    (rawOrientation === 'horizontal' || rawOrientation === 'vertical') &&
    typeof rawSplit.secondaryIndex === 'number' &&
    rawSplit.secondaryIndex >= 0 &&
    rawSplit.secondaryIndex < tabs.length
      ? {
          enabled: true as const,
          orientation: rawOrientation as 'horizontal' | 'vertical',
          secondaryIndex: Math.floor(rawSplit.secondaryIndex),
          ratio:
            typeof rawSplit.ratio === 'number'
              ? Math.max(0.2, Math.min(0.8, rawSplit.ratio))
              : 0.5,
        }
      : undefined;
  return { tabs, activeIndex, split };
}

/**
 * 读取当前窗口的终端标签快照：
 * 窗口条目优先，无条目回落最近写入窗口，旧版平铺载荷兼容；非法数据返回空快照。
 */
export function loadTerminalTabsSnapshot(
  raw: string | null | undefined,
  windowId: string = readWindowStorageId(),
): TerminalRestorableSnapshot {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return EMPTY_TERMINAL_TABS_SNAPSHOT;
  }
  try {
    const envelope = parseWindowScopedEnvelope<unknown>(raw);
    if (envelope) {
      // info 当前窗口有条目（含空墓碑）即以其为准，避免被其他窗口标签复活
      const own = readWindowScopedEntry(envelope, windowId);
      if (own) {
        return normalizeSnapshot(own.value);
      }
      // info 新窗口无条目时回落最近的非空窗口条目
      const alive = Object.values(envelope.windows)
        .filter((entry) => entry.value !== null)
        .sort((left, right) => right.mtime - left.mtime)[0];
      return alive ? normalizeSnapshot(alive.value) : EMPTY_TERMINAL_TABS_SNAPSHOT;
    }
    return normalizeSnapshot(JSON.parse(raw) as unknown);
  } catch {
    return EMPTY_TERMINAL_TABS_SNAPSHOT;
  }
}

/**
 * 写入当前窗口的终端标签快照并返回新原始串：
 * 空快照仅移除当前窗口桶；移除后无其他窗口条目时返回 null（调用方移除整键）。
 */
export function serializeTerminalTabsSnapshot(args: {
  raw: string | null | undefined;
  snapshot: TerminalRestorableSnapshot;
  windowId?: string;
  mtime?: number;
}): string | null {
  const { raw, snapshot, mtime } = args;
  const windowId = args.windowId ?? readWindowStorageId();
  if (snapshot.tabs.length === 0) {
    // info 写空墓碑而不是直接删桶：保留"该窗口已清空"事实，避免读取时回落到其他窗口
    const cleared = writeWindowScopedEntry<unknown>({
      raw,
      winId: windowId,
      value: null,
      mtime,
    });
    const parsed = parseWindowScopedEnvelope<unknown>(cleared);
    const hasAlive = parsed
      ? Object.values(parsed.windows).some((entry) => entry.value !== null)
      : false;
    return hasAlive ? cleared : null;
  }
  return writeWindowScopedEntry({
    raw,
    winId: windowId,
    value: snapshot,
    mtime,
  });
}

/**
 * 聚焦对账增量读取：仅当窗口条目 mtime 大于上次读取值才返回快照。
 * 旧版平铺载荷无 mtime，返回 null（调用方按全量恢复处理）。
 */
export function loadTerminalTabsSnapshotIfNewer(args: {
  raw: string | null | undefined;
  lastMtime: number;
  windowId?: string;
}): { snapshot: TerminalRestorableSnapshot; mtime: number } | null {
  const envelope = parseWindowScopedEnvelope<unknown>(args.raw);
  if (!envelope) {
    return null;
  }
  const windowId = args.windowId ?? readWindowStorageId();
  const own = readWindowScopedEntry(envelope, windowId);
  const alive = Object.values(envelope.windows)
    .filter((item) => item.value !== null)
    .sort((left, right) => right.mtime - left.mtime)[0];
  const entry = own ?? alive ?? null;
  if (!entry || entry.mtime <= args.lastMtime) {
    return null;
  }
  return { snapshot: normalizeSnapshot(entry.value), mtime: entry.mtime };
}
