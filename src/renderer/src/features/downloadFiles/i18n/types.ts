import type { DownloadLocale } from '../../../../../shared/download/locales';

/** 下载中心界面语言，包含仅用于测试的伪语言 */
export type AppLocale = DownloadLocale | 'en-XA';

/** 语言选项 */
export interface DownloadLanguageOption {
  /** 语言标识 */
  value: AppLocale;
  /** 文案键 */
  labelKey: string;
  /** 缺失翻译时的原生名称 */
  nativeLabel: string;
}

/** 插值参数 */
export type TParams = Record<string, string | number | boolean | undefined>;

/** 翻译函数 */
export type TFunction = (key: string, params?: TParams) => string;
