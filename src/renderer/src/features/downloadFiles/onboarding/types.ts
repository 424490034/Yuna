import type { AppLocale } from '../i18n/types';

/** 当前免责声明版本，版本升级后需要重新确认 */
export const DISCLAIMER_VERSION = 1;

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
export interface OnboardingLanguageOption {
  /** 语言标识 */
  value: AppLocale;
  /** 文案键 */
  labelKey: string;
}
