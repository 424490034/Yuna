import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useLoadPreferences } from '../../../apis/aria2/app';
import { useI18n } from '../i18n';
import {
  setByteUnitMode,
  type ByteUnitMode,
} from '../utils/byteUnits';

/** 强调色 */
export type DownloadAccentColor = 'blue' | 'teal' | 'violet' | 'amber' | 'rose';

/** 下载中心外观偏好 */
export interface DownloadAppearancePreferences {
  /** 减少动画 */
  reduceMotion: boolean;
  /** 字节单位制 */
  byteUnits: ByteUnitMode;
  /** 强调色 */
  accentColor: DownloadAccentColor;
}

/** 外观上下文值 */
interface DownloadAppearanceContextValue {
  /** 外观偏好 */
  preferences: DownloadAppearancePreferences;
  /** 是否加载中 */
  loading: boolean;
  /** 刷新偏好 */
  refresh: () => Promise<void>;
}

/** 默认外观偏好 */
export const DEFAULT_DOWNLOAD_APPEARANCE: DownloadAppearancePreferences = {
  reduceMotion: false,
  byteUnits: 'binary',
  accentColor: 'blue',
};

/** 外观上下文 */
const DownloadAppearanceContext =
  createContext<DownloadAppearanceContextValue>({
    preferences: DEFAULT_DOWNLOAD_APPEARANCE,
    loading: false,
    refresh: async () => undefined,
  });

/**
 * 将原始值归一化为布尔
 * @param raw 原始值
 * @returns 布尔值
 */
const toBoolean = (raw: unknown): boolean =>
  raw === true || raw === 'true' || raw === 1 || raw === '1';

/**
 * 归一化强调色
 * @param raw 原始值
 * @returns 强调色
 */
const normalizeAccent = (raw: unknown): DownloadAccentColor =>
  ['blue', 'teal', 'violet', 'amber', 'rose'].includes(String(raw))
    ? (String(raw) as DownloadAccentColor)
    : 'blue';

/**
 * 归一化字节单位制
 * @param raw 原始值
 * @returns 字节单位制
 */
const normalizeByteUnits = (raw: unknown): ByteUnitMode =>
  raw === 'decimal' ? 'decimal' : 'binary';

/** 外观提供者属性 */
export interface DownloadAppearancePreferencesProviderProps {
  /** 子元素 */
  children: ReactNode;
}

/**
 * 下载中心外观偏好提供者
 * 从真实用户配置读取外观选项并同步到全局格式化器
 */
export const DownloadAppearancePreferencesProvider: React.FC<
  DownloadAppearancePreferencesProviderProps
> = ({ children }: DownloadAppearancePreferencesProviderProps) => {
  // 语言上下文，仅用于刷新重绘
  const { locale } = useI18n();
  const [preferencesResult, refetch] = useLoadPreferences(true);

  // 首次加载与语言切换时刷新配置
  useEffect(() => {
    void refetch();
  }, [locale, refetch]);

  const preferences = useMemo<DownloadAppearancePreferences>(() => {
    const user = preferencesResult.data?.user ?? {};
    return {
      reduceMotion: toBoolean(user['reduce-motion']),
      byteUnits: normalizeByteUnits(user['byte-units']),
      accentColor: normalizeAccent(user['accent-color']),
    };
  }, [preferencesResult.data]);

  // 在子组件渲染前同步字节单位，保证格式化结果一致
  setByteUnitMode(preferences.byteUnits);

  const refresh = useCallback(async (): Promise<void> => {
    await refetch();
  }, [refetch]);

  const value = useMemo<DownloadAppearanceContextValue>(
    () => ({
      preferences,
      loading: preferencesResult.loading,
      refresh,
    }),
    [preferences, preferencesResult.loading, refresh],
  );

  return (
    <DownloadAppearanceContext.Provider value={value}>
      {children}
    </DownloadAppearanceContext.Provider>
  );
};

/**
 * 读取下载中心外观偏好
 * @returns 外观上下文
 */
export const useDownloadAppearancePreferences =
  (): DownloadAppearanceContextValue => useContext(DownloadAppearanceContext);
