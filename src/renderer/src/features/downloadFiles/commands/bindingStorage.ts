import { DOWNLOAD_COMMAND_MAP } from '../../../../../shared/download/commands';

/** 本地存储键 */
const STORAGE_KEY = 'download-center-command-bindings';
/** 桌面存储键 */
const ELECTRON_STORE_KEY = 'DOWNLOAD_COMMAND_BINDINGS';

/** 快捷键覆盖表 */
export type CommandOverrides = Record<string, string | null>;

/**
 * 判断是否有效覆盖值
 * @param value 原始值
 * @returns 是否有效
 */
const isValidOverride = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

/**
 * 读取并校验覆盖表
 * @param raw 原始数据
 * @returns 覆盖表
 */
export const parseOverrides = (raw: unknown): CommandOverrides => {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const result: CommandOverrides = {};
  Object.entries(raw as Record<string, unknown>).forEach(([commandId, value]) => {
    if (!DOWNLOAD_COMMAND_MAP[commandId] || !isValidOverride(value)) {
      return;
    }
    result[commandId] = value;
  });
  return result;
};

/**
 * 读取本地覆盖表
 * @returns 覆盖表
 */
export const loadOverrides = (): CommandOverrides => {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return parseOverrides(JSON.parse(raw));
    }
  } catch {
    // 本地数据损坏时回退到桌面存储
  }
  try {
    return parseOverrides(window.electron?.store?.get<unknown>(ELECTRON_STORE_KEY));
  } catch {
    return {};
  }
};

/**
 * 持久化覆盖表
 * @param overrides 覆盖表
 */
export const persistOverrides = (overrides: CommandOverrides): void => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // 本地存储不可用时仅保留当前会话
  }
  try {
    window.electron?.store?.set(ELECTRON_STORE_KEY, overrides);
  } catch {
    // 桌面存储失败不阻断快捷键修改
  }
};
