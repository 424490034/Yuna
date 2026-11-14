import { StoreStorageKey } from '../../../consts/storage';
import type { AppLocale } from './types';

/** 下载中心语言持久化键 */
export const DOWNLOAD_LANGUAGE_STORAGE_KEY = 'download-center-language';

/** 语言切换广播事件 */
export const DOWNLOAD_LANGUAGE_CHANGE_EVENT = 'download-center-language-change';

/**
 * 归一化语言标识
 * @param raw 原始语言值
 * @returns 支持的语言，不支持时返回 null
 */
export const normalizeLocale = (raw: unknown): AppLocale | null => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value.startsWith('en')) {
    return 'en';
  }
  if (value.startsWith('zh')) {
    return 'zh-CN';
  }
  return null;
};

/** 读取本地显式语言设置 */
const readStoredLocale = (): AppLocale | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return normalizeLocale(window.localStorage.getItem(DOWNLOAD_LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
};

/** 读取 IDE 当前语言设置 */
const readIdeLocale = (): AppLocale | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const settings = window.electron?.store?.get<Record<string, unknown>>(
      StoreStorageKey.IdeYunaSettingsStore,
    );
    return normalizeLocale(settings?.language);
  } catch {
    return null;
  }
};

/**
 * 检测下载中心初始语言
 * @returns 优先复用应用/IDE 语言，无法获取时默认简体中文
 */
export const detectLocale = (): AppLocale =>
  readStoredLocale() ?? readIdeLocale() ?? 'zh-CN';

/**
 * 持久化下载中心语言
 * @param locale 语言
 */
export const persistLocale = (locale: AppLocale): void => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(DOWNLOAD_LANGUAGE_STORAGE_KEY, locale);
  } catch {
    // info 存储不可用时仅保持当前会话语言
  }
};
