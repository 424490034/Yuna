import type { DownloadLocale } from './locales';
import { normalizeDownloadLocale } from './locales';

/** 当前免责声明版本，版本升级后需要重新确认 */
export const DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION = 1;

/** 引导确认记录持久化键 */
export const DOWNLOAD_ONBOARDING_STORAGE_KEY = 'download-center-onboarding';

/** 已保存的引导确认记录 */
export interface DownloadOnboardingCompletion {
  /** 免责声明版本 */
  version: number;
  /** 确认时间（ISO 字符串） */
  acceptedAt: string;
  /** 确认时使用的语言 */
  locale: DownloadLocale;
}

/**
 * 归一化引导确认记录
 * @param value 原始值
 * @returns 合法记录，非法时返回 null
 */
export const normalizeDownloadOnboardingCompletion = (
  value: unknown,
): DownloadOnboardingCompletion | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const candidate = value as Partial<DownloadOnboardingCompletion>;
  if (
    typeof candidate.version !== 'number' ||
    !Number.isFinite(candidate.version) ||
    typeof candidate.acceptedAt !== 'string' ||
    candidate.acceptedAt.length === 0
  ) {
    return null;
  }
  const locale = normalizeDownloadLocale(candidate.locale);
  if (!locale) {
    return null;
  }
  return {
    version: candidate.version,
    acceptedAt: candidate.acceptedAt,
    locale,
  };
};

/**
 * 判断引导记录是否满足指定版本
 * @param value 原始记录
 * @param currentVersion 当前免责声明版本
 * @returns 是否已按当前版本确认
 */
export const isDownloadOnboardingSatisfied = (
  value: unknown,
  currentVersion: number = DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION,
): boolean => {
  const record = normalizeDownloadOnboardingCompletion(value);
  return record !== null && record.version === currentVersion;
};
