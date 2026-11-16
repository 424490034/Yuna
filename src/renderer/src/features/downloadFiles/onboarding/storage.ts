import { normalizeLocale } from '../i18n/locale';
import { DISCLAIMER_VERSION } from './types';
import type { OnboardingRecord } from './types';

/** 引导确认记录持久化键 */
export const ONBOARDING_STORAGE_KEY = 'download-center-onboarding';

/** 引导记录持久化失败 */
export class OnboardingStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OnboardingStorageError';
  }
}

/**
 * 判断原始值是否为合法引导记录
 * @param value 原始值
 * @returns 是否合法
 */
const isOnboardingRecord = (value: unknown): value is OnboardingRecord => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<OnboardingRecord>;
  return (
    typeof candidate.version === 'number' &&
    Number.isFinite(candidate.version) &&
    typeof candidate.acceptedAt === 'string' &&
    candidate.acceptedAt.length > 0 &&
    normalizeLocale(candidate.locale) !== null
  );
};

/**
 * 解析引导记录字符串
 * @param raw 原始字符串
 * @returns 合法记录，解析失败时返回 null
 */
export const parseOnboardingRecord = (
  raw: string | null,
): OnboardingRecord | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isOnboardingRecord(parsed)) {
      return null;
    }
    const locale = normalizeLocale(parsed.locale);
    if (!locale) {
      return null;
    }
    return {
      version: parsed.version,
      acceptedAt: parsed.acceptedAt,
      locale,
    };
  } catch {
    return null;
  }
};

/**
 * 读取已保存的引导记录
 * @returns 合法记录，读取失败时返回 null
 */
export const readOnboardingRecord = (): OnboardingRecord | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return parseOnboardingRecord(
      window.localStorage.getItem(ONBOARDING_STORAGE_KEY),
    );
  } catch {
    return null;
  }
};

/**
 * 判断当前记录是否满足引导门禁
 * @param record 引导记录
 * @returns 是否已按当前版本确认
 */
export const isOnboardingSatisfied = (
  record: OnboardingRecord | null,
): boolean => record !== null && record.version === DISCLAIMER_VERSION;

/**
 * 持久化引导记录并回读校验
 * @param record 待保存记录
 * @throws OnboardingStorageError 存储不可用或回读校验失败时抛出
 */
export const saveOnboardingRecord = (record: OnboardingRecord): void => {
  if (typeof window === 'undefined') {
    throw new OnboardingStorageError('storage-unavailable');
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(record);
  } catch {
    throw new OnboardingStorageError('serialize-failed');
  }
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, serialized);
  } catch {
    throw new OnboardingStorageError('write-failed');
  }
  /**
   * 回读结果用于确认写入真实生效
   * 避免隐私模式等场景静默丢弃写入
   */
  const stored = parseOnboardingRecord(
    window.localStorage.getItem(ONBOARDING_STORAGE_KEY),
  );
  if (
    !stored ||
    stored.version !== record.version ||
    stored.locale !== record.locale
  ) {
    throw new OnboardingStorageError('verify-failed');
  }
};
