/**
 * antd 语言桥接：IDE 语言（AppLocale）→ antd Locale 语言包映射 + 跨层同步事件。
 *
 * App.tsx 的 ConfigProvider 在 I18nProvider 外层拿不到 locale 状态，
 * 经「setLocale 派发 DOM 自定义事件 → App 层监听」单向同步；
 * 初始值由 App 层挂载时直读 settings（与 monacoNls 同口径）。
 */
import type { Locale } from 'antd/es/locale';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import type { AppLocale } from '../i18n/types';
/** antd 语言同步事件名（I18nContext setLocale 时派发，App 层监听） */
export const ANTD_LOCALE_EVENT = 'yuna:antd-locale';

/** AppLocale → antd Locale 语言包映射（zh-CN → zh_CN，en → en_US） */
export function antdLocaleOf(locale: AppLocale): Locale {
  return locale === 'en' ? enUS : zhCN;
}

/** 派发 antd 语言同步事件（I18nContext setLocale 调用；非浏览器环境静默跳过） */
export function dispatchAntdLocaleChange(locale: AppLocale): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(new CustomEvent(ANTD_LOCALE_EVENT, { detail: locale }));
}
