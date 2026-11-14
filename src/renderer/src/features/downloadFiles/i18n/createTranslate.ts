import { detectLocale } from './locale';
import { messagesEn } from './messages.en';
import { messagesZhCN } from './messages.zh-CN';
import type { AppLocale, TFunction, TParams } from './types';

/** 当前生效语言，供非 React 模块读取 */
let currentLocale: AppLocale = detectLocale();

/**
 * 读取当前语言
 * @returns 当前语言
 */
export const getCurrentLocale = (): AppLocale => currentLocale;

/**
 * 同步当前语言
 * @param locale 语言
 */
export const setCurrentLocale = (locale: AppLocale): void => {
  currentLocale = locale;
};

/**
 * 替换文案占位符
 * @param template 文案模板
 * @param params 参数
 * @returns 插值后的文案
 */
export const interpolate = (template: string, params?: TParams): string => {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined || value === null ? match : String(value);
  });
};

/**
 * 按语言创建翻译函数
 * @param locale 语言
 * @returns 翻译函数
 */
export const createTranslate = (locale: AppLocale): TFunction => {
  const primary = locale === 'en' ? messagesEn : messagesZhCN;
  const secondary = locale === 'en' ? messagesZhCN : messagesEn;
  return (key: string, params?: TParams): string => {
    const template = primary[key] ?? secondary[key] ?? key;
    return interpolate(template, params);
  };
};

/**
 * 使用当前语言翻译
 * @param key 文案键
 * @param params 插值参数
 * @returns 翻译结果
 */
export const t: TFunction = (key: string, params?: TParams): string =>
  createTranslate(currentLocale)(key, params);
