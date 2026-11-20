import { createTranslate, getCurrentLocale } from './createTranslate';
import { isPseudoLocale, toPseudo } from './pseudo';
import type { AppLocale, TParams } from './types';

/** 复数形态 */
export interface LocalizedPluralForms {
  /** 单数形态 */
  one: string;
  /** 其他形态 */
  other: string;
}

/** 字节格式选项 */
export interface LocalizedByteFormatOptions {
  /** 语言，默认读取当前语言 */
  locale?: AppLocale;
  /** 换算基数，默认 1024 */
  base?: number;
  /** 小数位，默认 1 */
  decimals?: number;
  /** 单位列表 */
  units?: readonly string[];
}

/** 日期时间格式选项 */
export interface LocalizedDateTimeOptions {
  /** 语言，默认读取当前语言 */
  locale?: AppLocale;
  /** 输出形态 */
  mode?: 'date' | 'time' | 'datetime';
}

/** 复数格式选项 */
export interface LocalizedPluralOptions {
  /** 语言，默认读取当前语言 */
  locale?: AppLocale;
  /** 数量 */
  count: number;
  /** 单复数文案键 */
  forms: LocalizedPluralForms;
  /** 额外插值参数 */
  params?: TParams;
}

/**
 * 伪语言按英文 Intl 规则计算
 * @param locale 语言
 * @returns Intl 语言标识
 */
const resolveIntlLocale = (locale: AppLocale): string =>
  isPseudoLocale(locale) ? 'en' : locale;

/**
 * 按语言包装伪输出
 * @param locale 语言
 * @param text 原始文本
 * @returns 展示文本
 */
const wrapPseudo = (locale: AppLocale, text: string): string =>
  isPseudoLocale(locale) ? toPseudo(text) : text;

/**
 * 本地化字节格式
 * @param bytes 字节数
 * @param options 格式选项
 * @returns 可读文本
 */
export const formatLocalizedBytes = (
  bytes: number,
  options: LocalizedByteFormatOptions = {},
): string => {
  const locale = options.locale ?? getCurrentLocale();
  const units = options.units ?? ['B', 'KB', 'MB', 'GB', 'TB'];
  const base = options.base ?? 1024;
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return wrapPseudo(locale, `0 ${units[0]}`);
  }
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(base)),
  );
  const value = bytes / base ** index;
  const digits = index === 0 ? 0 : (options.decimals ?? 1);
  const formatted = new Intl.NumberFormat(resolveIntlLocale(locale), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return wrapPseudo(locale, `${formatted} ${units[index]}`);
};

/**
 * 本地化日期时间格式
 * @param time 时间戳
 * @param options 格式选项
 * @returns 日期时间文本
 */
export const formatLocalizedDateTime = (
  time: number,
  options: LocalizedDateTimeOptions = {},
): string => {
  const locale = options.locale ?? getCurrentLocale();
  const mode = options.mode ?? 'datetime';
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const formatOptions: Intl.DateTimeFormatOptions =
    mode === 'date'
      ? { year: 'numeric', month: '2-digit', day: '2-digit' }
      : mode === 'time'
        ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
        : {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          };
  const result = new Intl.DateTimeFormat(
    resolveIntlLocale(locale),
    formatOptions,
  ).format(date);
  return wrapPseudo(locale, result);
};

/**
 * 本地化日期
 * @param time 时间戳
 * @param locale 语言
 * @returns 日期文本
 */
export const formatLocalizedDate = (
  time: number,
  locale: AppLocale = getCurrentLocale(),
): string => formatLocalizedDateTime(time, { locale, mode: 'date' });

/**
 * 本地化时间
 * @param time 时间戳
 * @param locale 语言
 * @returns 时间文本
 */
export const formatLocalizedTime = (
  time: number,
  locale: AppLocale = getCurrentLocale(),
): string => formatLocalizedDateTime(time, { locale, mode: 'time' });

/**
 * 本地化相对时间
 * @param time 目标时间戳
 * @param now 当前时间戳
 * @param locale 语言
 * @returns 相对时间文本
 */
export const formatLocalizedRelativeTime = (
  time: number,
  now = Date.now(),
  locale: AppLocale = getCurrentLocale(),
): string => {
  const diff = time - now;
  const abs = Math.abs(diff);
  if (abs < 60_000) {
    return createTranslate(locale)('Just now');
  }
  const formatter = new Intl.RelativeTimeFormat(resolveIntlLocale(locale), {
    numeric: 'auto',
  });
  let result: string;
  if (abs < 3_600_000) {
    result = formatter.format(Math.round(diff / 60_000), 'minute');
  } else if (abs < 86_400_000) {
    result = formatter.format(Math.round(diff / 3_600_000), 'hour');
  } else {
    result = formatter.format(Math.round(diff / 86_400_000), 'day');
  }
  return wrapPseudo(locale, result);
};

/**
 * 本地化复数文案
 * @param options 复数选项
 * @returns 复数文本
 */
export const formatLocalizedPlural = (
  options: LocalizedPluralOptions,
): string => {
  const locale = options.locale ?? getCurrentLocale();
  const category = new Intl.PluralRules(resolveIntlLocale(locale)).select(
    options.count,
  );
  const key = category === 'one' ? options.forms.one : options.forms.other;
  return createTranslate(locale)(key, {
    ...options.params,
    '0': options.count,
  });
};
