import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createTranslate, setCurrentLocale } from './createTranslate';
import {
  DOWNLOAD_LANGUAGE_CHANGE_EVENT,
  DOWNLOAD_LANGUAGE_STORAGE_KEY,
  detectLocale,
  normalizeLocale,
  persistLocale,
} from './locale';
import type { AppLocale, TFunction } from './types';

/** 国际化上下文值 */
interface DownloadI18nContextValue {
  /** 当前语言 */
  locale: AppLocale;
  /** 切换语言 */
  setLocale: (locale: AppLocale) => void;
  /** 翻译函数 */
  t: TFunction;
}

/** 默认上下文值 */
const defaultContextValue: DownloadI18nContextValue = {
  locale: 'zh-CN',
  setLocale: () => undefined,
  t: createTranslate('zh-CN'),
};

/** 国际化上下文 */
const DownloadI18nContext =
  createContext<DownloadI18nContextValue>(defaultContextValue);

/** 国际化提供者属性 */
export interface DownloadI18nProviderProps {
  /** 子元素 */
  children: ReactNode;
  /** 初始语言，覆盖自动检测 */
  initialLocale?: AppLocale;
}

/**
 * 下载中心国际化提供者
 * @param props 提供者属性
 * @returns 上下文提供者
 */
export const DownloadI18nProvider: React.FC<DownloadI18nProviderProps> = ({
  children,
  initialLocale,
}: DownloadI18nProviderProps) => {
  const [locale, setLocaleState] = useState<AppLocale>(
    () => initialLocale ?? detectLocale(),
  );

  setCurrentLocale(locale);

  const setLocale = useCallback((nextLocale: AppLocale) => {
    setCurrentLocale(nextLocale);
    persistLocale(nextLocale);
    setLocaleState(nextLocale);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<AppLocale>(DOWNLOAD_LANGUAGE_CHANGE_EVENT, {
          detail: nextLocale,
        }),
      );
    }
  }, []);

  useEffect(() => {
    const syncHostLocale = (): void => {
      const nextLocale = detectLocale();
      setLocaleState((previous) => {
        if (previous === nextLocale) {
          return previous;
        }
        setCurrentLocale(nextLocale);
        return nextLocale;
      });
    };
    const handleVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        syncHostLocale();
      }
    };
    window.addEventListener('focus', syncHostLocale);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', syncHostLocale);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    const handleStorage = (event: StorageEvent): void => {
      if (event.key !== DOWNLOAD_LANGUAGE_STORAGE_KEY) {
        return;
      }
      const nextLocale = normalizeLocale(event.newValue);
      if (nextLocale) {
        setCurrentLocale(nextLocale);
        setLocaleState(nextLocale);
      }
    };
    const handleLocaleChange = (event: Event): void => {
      const nextLocale = normalizeLocale(
        (event as CustomEvent<AppLocale>).detail,
      );
      if (nextLocale) {
        setCurrentLocale(nextLocale);
        setLocaleState(nextLocale);
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(DOWNLOAD_LANGUAGE_CHANGE_EVENT, handleLocaleChange);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(
        DOWNLOAD_LANGUAGE_CHANGE_EVENT,
        handleLocaleChange,
      );
    };
  }, []);

  const t = useMemo(() => createTranslate(locale), [locale]);
  const value = useMemo<DownloadI18nContextValue>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return (
    <DownloadI18nContext.Provider value={value}>
      {children}
    </DownloadI18nContext.Provider>
  );
};

/**
 * 读取下载中心国际化上下文
 * @returns 国际化上下文
 */
export const useI18n = (): DownloadI18nContextValue =>
  useContext(DownloadI18nContext);
