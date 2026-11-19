/** 下载中心支持的界面语言 */
export type DownloadLocale = 'zh-CN' | 'en';

/** 语言描述：文案键与原生名称共同保证缺失翻译时可回退 */
export interface DownloadLocaleDescriptor {
  /** 语言标识 */
  value: DownloadLocale;
  /** 界面文案键 */
  labelKey: string;
  /** 原生语言名称，作为缺失翻译时的回退 */
  nativeLabel: string;
  /** 兼容的语言前缀 */
  prefixes: readonly string[];
}

/** 默认界面语言 */
export const DEFAULT_DOWNLOAD_LOCALE: DownloadLocale = 'zh-CN';

/** 全局语言资源清单，引导与设置共用同一份数据 */
export const DOWNLOAD_LOCALES: readonly DownloadLocaleDescriptor[] = [
  {
    value: 'zh-CN',
    labelKey: 'Simplified Chinese',
    nativeLabel: '简体中文',
    prefixes: ['zh'],
  },
  {
    value: 'en',
    labelKey: 'English',
    nativeLabel: 'English',
    prefixes: ['en'],
  },
];

/**
 * 判断值是否为受支持的下载中心语言
 * @param value 原始值
 * @returns 是否为受支持语言
 */
export const isDownloadLocale = (value: unknown): value is DownloadLocale =>
  typeof value === 'string' &&
  DOWNLOAD_LOCALES.some((locale) => locale.value === value);

/**
 * 归一化语言标识
 * @param raw 原始语言值
 * @returns 支持的语言，不支持时返回 null
 */
export const normalizeDownloadLocale = (
  raw: unknown,
): DownloadLocale | null => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  const descriptor = DOWNLOAD_LOCALES.find((locale) =>
    locale.prefixes.some((prefix) => value.startsWith(prefix)),
  );
  return descriptor?.value ?? null;
};

/**
 * 列出语言选项，供引导步骤与设置项复用
 * @returns 语言选项
 */
export const listDownloadLocales = (): readonly DownloadLocaleDescriptor[] =>
  DOWNLOAD_LOCALES;

/**
 * 解析语言文案，翻译缺失时回退到原生名称
 * @param descriptor 语言描述
 * @param translate 翻译函数
 * @returns 语言展示名称
 */
export const resolveLocaleLabel = (
  descriptor: DownloadLocaleDescriptor,
  translate: (key: string) => string,
): string => {
  const label = translate(descriptor.labelKey);
  return label && label !== descriptor.labelKey
    ? label
    : descriptor.nativeLabel;
};
