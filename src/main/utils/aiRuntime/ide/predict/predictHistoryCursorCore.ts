/**
 * 预测历史游标核心：按文件记录偏移/时间/大小，原子持久化、损坏回退与增量起点解析。
 */

import fs from 'node:fs';
import path from 'node:path';

import { writeFileAtomicallySync } from '../../core/atomicFile';

/** 历史游标版本 */
export const PREDICT_HISTORY_CURSOR_VERSION = 1;

/** 游标加载状态 */
export type PredictHistoryCursorStatus = 'missing' | 'loaded' | 'corrupt' | 'unsupported';

/** 单个历史文件的游标条目 */
export interface PredictHistoryCursorEntry {
  /** 归一化文件路径 */
  path: string;
  /** 已消费的字节偏移 */
  offset: number;
  /** 上次读取时的修改时间（毫秒） */
  mtimeMs: number;
  /** 上次读取时的文件大小 */
  size: number;
  /** 累计摄取提示数（文件重置后从本文件重新计数） */
  ingested: number;
}

/** 历史游标状态 */
export interface PredictHistoryCursorState {
  /** 游标版本 */
  version: number;
  /** 文件条目列表 */
  entries: PredictHistoryCursorEntry[];
}

/** 游标加载结果 */
export interface PredictHistoryCursorLoadResult {
  /** 加载状态 */
  status: PredictHistoryCursorStatus;
  /** 可用的游标状态 */
  state: PredictHistoryCursorState;
}

/** 文件状态 */
export interface PredictHistoryFileStat {
  /** 文件大小 */
  size: number;
  /** 修改时间（毫秒） */
  mtimeMs: number;
}

/** 增量起点 */
export interface PredictHistoryCursorStart {
  /** 起始字节偏移 */
  offset: number;
  /** 是否因截断或轮转重置 */
  reset: boolean;
}

/**
 * 创建空游标状态。
 * @returns 空游标状态
 */
export function createEmptyHistoryCursor(): PredictHistoryCursorState {
  return { version: PREDICT_HISTORY_CURSOR_VERSION, entries: [] };
}

/**
 * 判断值是否为非负有限数。
 * @param value 原始值
 * @returns 是否为非负有限数
 */
function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * 校验并解析单个游标条目。
 * @param raw 原始值
 * @returns 合法条目（非法时为 null）
 */
function parseCursorEntry(raw: unknown): PredictHistoryCursorEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始条目对象 */
  const value = raw as Record<string, unknown>;
  if (typeof value.path !== 'string' || value.path.trim().length === 0) {
    return null;
  }
  if (
    !isNonNegativeNumber(value.offset) ||
    !isNonNegativeNumber(value.mtimeMs) ||
    !isNonNegativeNumber(value.size) ||
    !isNonNegativeNumber(value.ingested)
  ) {
    return null;
  }
  return {
    path: value.path,
    offset: Math.floor(value.offset),
    mtimeMs: Math.floor(value.mtimeMs),
    size: Math.floor(value.size),
    ingested: Math.floor(value.ingested),
  };
}

/**
 * 校验并解析游标状态。
 * @param raw 原始值
 * @returns 游标状态（合法时）或 null
 */
function parseCursorState(raw: unknown): PredictHistoryCursorState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始状态对象 */
  const value = raw as Record<string, unknown>;
  if (!isNonNegativeNumber(value.version) || !Array.isArray(value.entries)) {
    return null;
  }
  /** 条目列表 */
  const entries: PredictHistoryCursorEntry[] = [];
  for (const item of value.entries) {
    /** 合法条目 */
    const entry = parseCursorEntry(item);
    if (!entry) {
      return null;
    }
    entries.push(entry);
  }
  return { version: Math.floor(value.version), entries };
}

/**
 * 按路径键归一化比较（Windows 忽略大小写）。
 * @param filePath 文件路径
 * @returns 比较键
 */
function pathKey(filePath: string): string {
  /** 绝对路径 */
  const absolute = path.resolve(filePath);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
}

/**
 * 查找文件游标条目。
 * @param state 游标状态
 * @param filePath 文件路径
 * @returns 匹配条目或 undefined
 */
export function findHistoryCursorEntry(
  state: PredictHistoryCursorState,
  filePath: string,
): PredictHistoryCursorEntry | undefined {
  /** 目标比较键 */
  const key = pathKey(filePath);
  return state.entries.find((entry) => pathKey(entry.path) === key);
}

/**
 * 插入或替换文件游标条目。
 * @param state 游标状态
 * @param entry 游标条目
 * @returns 新游标状态
 */
export function upsertHistoryCursorEntry(
  state: PredictHistoryCursorState,
  entry: PredictHistoryCursorEntry,
): PredictHistoryCursorState {
  /** 目标比较键 */
  const key = pathKey(entry.path);
  /** 保留的非目标条目 */
  const entries = state.entries.filter((item) => pathKey(item.path) !== key);
  return { version: PREDICT_HISTORY_CURSOR_VERSION, entries: [...entries, entry] };
}

/**
 * 从磁盘加载游标，异常、损坏或不支持版本一律回退为空状态。
 * @param cursorPath 游标路径
 * @returns 加载结果
 */
export function loadPredictHistoryCursor(cursorPath: string): PredictHistoryCursorLoadResult {
  if (!fs.existsSync(cursorPath) || !fs.statSync(cursorPath).isFile()) {
    return { status: 'missing', state: createEmptyHistoryCursor() };
  }
  try {
    /** 去 BOM 的原始文本 */
    const text = fs.readFileSync(cursorPath, 'utf8').replace(/^\uFEFF/, '');
    /** 解析后的状态 */
    const state = parseCursorState(JSON.parse(text));
    if (!state) {
      return { status: 'corrupt', state: createEmptyHistoryCursor() };
    }
    if (state.version !== PREDICT_HISTORY_CURSOR_VERSION) {
      return { status: 'unsupported', state: createEmptyHistoryCursor() };
    }
    return { status: 'loaded', state };
  } catch {
    // info 解析异常按损坏处理
    return { status: 'corrupt', state: createEmptyHistoryCursor() };
  }
}

/**
 * 原子写入游标状态。
 * @param cursorPath 游标路径
 * @param state 游标状态
 */
export function savePredictHistoryCursor(cursorPath: string, state: PredictHistoryCursorState): void {
  writeFileAtomicallySync(cursorPath, `${JSON.stringify(state)}\n`);
}

/**
 * 根据上次条目与当前文件状态解析增量起点。
 * @param previous 上次游标条目
 * @param stat 当前文件状态
 * @returns 起始偏移与重置标记
 */
export function resolveHistoryStart(
  previous: PredictHistoryCursorEntry | undefined,
  stat: PredictHistoryFileStat,
): PredictHistoryCursorStart {
  if (!previous) {
    return { offset: 0, reset: false };
  }
  /** 文件被截断 */
  const truncated = stat.size < previous.size || stat.size < previous.offset;
  // info 修改时间回退视为轮转或替换
  const rotated = stat.mtimeMs < previous.mtimeMs;
  if (truncated || rotated) {
    return { offset: 0, reset: true };
  }
  return { offset: previous.offset, reset: false };
}
