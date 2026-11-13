/** 下载中心界面语言 */
export type AppLocale = 'zh-CN' | 'en';

/** 插值参数 */
export type TParams = Record<string, string | number | boolean | undefined>;

/** 翻译函数 */
export type TFunction = (key: string, params?: TParams) => string;
