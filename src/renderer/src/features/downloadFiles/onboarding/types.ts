import {
  DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION,
  DOWNLOAD_ONBOARDING_STORAGE_KEY,
} from '../../../../../shared/download/onboarding';
import type { DownloadLanguageOption } from '../i18n/types';
import type { AppLocale } from '../i18n/types';

/** 当前免责声明版本，版本升级后需要重新确认 */
export const DISCLAIMER_VERSION = DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION;

/** 引导确认记录持久化键 */
export const ONBOARDING_STORAGE_KEY = DOWNLOAD_ONBOARDING_STORAGE_KEY;

/** 引导步骤 */
export type OnboardingStep = 'disclaimer' | 'language';

/** 引导操作状态 */
export type OnboardingAction = 'accept' | 'decline' | null;

/** 已保存的引导确认记录 */
export interface OnboardingRecord {
  /** 免责声明版本 */
  version: number;
  /** 确认时间（ISO 字符串） */
  acceptedAt: string;
  /** 确认时使用的语言 */
  locale: AppLocale;
}

/** 语言选项 */
export type OnboardingLanguageOption = DownloadLanguageOption;
