/**
 * 窗口级本地存储封装：同一存储键内按 yunaWinId 分桶，写入只改动当前窗口条目。
 * 用于布局/终端标签等"同根多窗互相覆盖"场景，读取时兼容旧版平铺载荷。
 */

/** 窗口级存储信封版本（与业务载荷版本区分） */
export const WINDOW_SCOPED_STORAGE_VERSION = 1;

/** 无窗口身份时的回退桶（测试/浏览器 mock 环境） */
export const DEFAULT_WINDOW_STORAGE_ID = '__default__';

/** 单个窗口的存储条目 */
export interface WindowScopedEntry<T> {
  /** 业务载荷 */
  value: T;
  /** 写入时间戳（ms，聚焦对账按 mtime 增量判断） */
  mtime: number;
}

/** 窗口级存储信封 */
export interface WindowScopedEnvelope<T> {
  /** 信封版本号 */
  windowScopedVersion: 1;
  /** 窗口 id → 条目 */
  windows: Record<string, WindowScopedEntry<T>>;
}

/** 判定是否为普通对象（排除数组与 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 读取当前窗口 id（URL query yunaWinId；缺失回落默认桶） */
export function readWindowStorageId(search?: string): string {
  try {
    const query = search ?? (typeof window === 'undefined' ? '' : window.location.search);
    const value = new URLSearchParams(query).get('yunaWinId');
    return value && value.trim() ? value : DEFAULT_WINDOW_STORAGE_ID;
  } catch {
    return DEFAULT_WINDOW_STORAGE_ID;
  }
}

/** 判定未知值是否为窗口级信封 */
export function isWindowScopedEnvelope<T>(value: unknown): value is WindowScopedEnvelope<T> {
  return (
    isPlainRecord(value) &&
    value.windowScopedVersion === WINDOW_SCOPED_STORAGE_VERSION &&
    isPlainRecord(value.windows)
  );
}

/** 解析窗口级信封（非法/旧版平铺载荷返回 null，由调用方走 legacy 分支） */
export function parseWindowScopedEnvelope<T>(
  raw: string | null | undefined,
): WindowScopedEnvelope<T> | null {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isWindowScopedEnvelope<T>(parsed)) {
      return null;
    }
    const windows: Record<string, WindowScopedEntry<T>> = {};
    for (const [winId, entry] of Object.entries(parsed.windows)) {
      if (!winId || !isPlainRecord(entry) || !Number.isFinite(entry.mtime)) {
        continue;
      }
      windows[winId] = {
        value: entry.value as T,
        mtime: entry.mtime as number,
      };
    }
    return { windowScopedVersion: WINDOW_SCOPED_STORAGE_VERSION, windows };
  } catch {
    return null;
  }
}

/** 读取指定窗口条目（无条目返回 null） */
export function readWindowScopedEntry<T>(
  envelope: WindowScopedEnvelope<T> | null,
  winId: string,
): WindowScopedEntry<T> | null {
  if (!envelope) {
    return null;
  }
  return envelope.windows[winId] ?? null;
}

/** 读取 mtime 最新的窗口条目（新窗口恢复/当前窗口无条目时回退） */
export function readLatestWindowScopedEntry<T>(
  envelope: WindowScopedEnvelope<T> | null,
): WindowScopedEntry<T> | null {
  if (!envelope) {
    return null;
  }
  let latest: WindowScopedEntry<T> | null = null;
  for (const entry of Object.values(envelope.windows)) {
    if (!latest || entry.mtime > latest.mtime) {
      latest = entry;
    }
  }
  return latest;
}

/** 将窗口条目写入信封（保留其他窗口条目；旧版平铺载荷无法解析时新建信封） */
export function writeWindowScopedEntry<T>(args: {
  raw: string | null | undefined;
  winId: string;
  value: T;
  mtime?: number;
}): string {
  const { raw, winId, value, mtime } = args;
  const envelope = parseWindowScopedEnvelope<T>(raw) ?? {
    windowScopedVersion: WINDOW_SCOPED_STORAGE_VERSION,
    windows: {},
  };
  const next: WindowScopedEnvelope<T> = {
    windowScopedVersion: WINDOW_SCOPED_STORAGE_VERSION,
    windows: {
      ...envelope.windows,
      [winId]: { value, mtime: typeof mtime === 'number' ? mtime : Date.now() },
    },
  };
  return JSON.stringify(next);
}

/** 删除指定窗口条目（返回 null 表示信封已无窗口，调用方应移除整键） */
export function removeWindowScopedEntry<T>(
  raw: string | null | undefined,
  winId: string,
): string | null {
  const envelope = parseWindowScopedEnvelope<T>(raw);
  if (!envelope) {
    return null;
  }
  const windows = { ...envelope.windows };
  delete windows[winId];
  if (Object.keys(windows).length === 0) {
    return null;
  }
  return JSON.stringify({
    windowScopedVersion: WINDOW_SCOPED_STORAGE_VERSION,
    windows,
  } satisfies WindowScopedEnvelope<T>);
}
