import { detectLocale } from './locale';
import { messagesEn } from './messages.en';
import { messagesZhCN } from './messages.zh-CN';
import { isPseudoLocale, toPseudo } from './pseudo';
import type { AppLocale, TFunction, TParams } from './types';

/** 语言资源注册表，新增语言时在此登记 */
const MESSAGE_RESOURCES: Partial<Record<AppLocale, Record<string, string>>> = {
  'zh-CN': messagesZhCN,
  en: messagesEn,
};

/** 资源缺失时的回退顺序 */
const FALLBACK_LOCALES: readonly AppLocale[] = ['en', 'zh-CN'];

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
 * 解析文案模板，缺失时按英文、中文顺序回退
 * @param locale 语言
 * @param key 文案键
 * @returns 文案模板，全部缺失时返回 undefined
 */
export const resolveMessage = (
  locale: AppLocale,
  key: string,
): string | undefined => {
  const direct = MESSAGE_RESOURCES[locale]?.[key];
  if (direct) {
    return direct;
  }
  for (const fallback of FALLBACK_LOCALES) {
    if (fallback === locale) {
      continue;
    }
    const value = MESSAGE_RESOURCES[fallback]?.[key];
    if (value) {
      return value;
    }
  }
  return undefined;
};

/**
 * 读取某语言相对中文基准缺失的文案键
 * @param locale 语言
 * @returns 缺失键列表
 */
export const getMissingMessageKeys = (locale: AppLocale): string[] => {
  const coverageLocale = isPseudoLocale(locale) ? 'en' : locale;
  const resource = MESSAGE_RESOURCES[coverageLocale] ?? {};
  return Object.keys(messagesZhCN).filter((key) => !(key in resource));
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
  const pseudo = isPseudoLocale(locale);
  return (key: string, params?: TParams): string => {
    const template = resolveMessage(locale, key) ?? key;
    const result = interpolate(template, params);
    return pseudo ? toPseudo(result) : result;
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
