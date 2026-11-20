import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLoadPreferences, useSavePreference } from '../../../apis/aria2/app';
import { useI18n } from '../i18n';
import { setByteUnitMode } from '../utils/byteUnits';
import { setDateDisplayMode } from '../utils/dateDisplay';
import {
  DEFAULT_DOWNLOAD_APPEARANCE,
  buildAppearancePreferences,
  buildLegacyAppearanceUpdates,
  hasAppearanceMigrationMarker,
  markAppearanceMigrated,
  readLegacyAppearance,
  type AppearanceStorage,
  type DownloadAppearancePreferences,
} from './appearancePreferences';

export type {
  AppearanceThemeMode,
  DownloadAccentColor,
  DownloadAppearancePreferences,
  ResolvedThemeScheme,
} from './appearancePreferences';
export {
  DEFAULT_DOWNLOAD_APPEARANCE,
  normalizeThemeMode,
  resolveThemeScheme,
} from './appearancePreferences';

/** 外观上下文值 */
interface DownloadAppearanceContextValue {
  /** 外观偏好 */
  preferences: DownloadAppearancePreferences;
  /** 是否加载中 */
  loading: boolean;
  /** 刷新偏好 */
  refresh: () => Promise<void>;
}

/** 外观上下文 */
const DownloadAppearanceContext =
  createContext<DownloadAppearanceContextValue>({
    preferences: DEFAULT_DOWNLOAD_APPEARANCE,
    loading: false,
    refresh: async () => undefined,
  });

/**
 * 读取系统深色偏好
 * @returns 是否深色
 */
const readSystemDark = (): boolean => {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/**
 * 读取浏览器本地存储
 * @returns 存储对象或 null
 */
const getAppearanceStorage = (): AppearanceStorage | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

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
  const [, savePreference] = useSavePreference({ preferences: {} }, true);
  // 系统深色偏好
  const [systemDark, setSystemDark] = useState(readSystemDark);
  // 迁移只执行一次，避免重复写入
  const migrationStartedRef = useRef(false);

  // 首次加载与语言切换时刷新配置
  useEffect(() => {
    void refetch();
  }, [locale, refetch]);

  // 跟随系统主题变化
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return undefined;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => setSystemDark(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  // 首次读取配置后迁移旧版本地外观设置
  useEffect(() => {
    if (!preferencesResult.data || migrationStartedRef.current) {
      return;
    }
    migrationStartedRef.current = true;
    const storage = getAppearanceStorage();
    if (hasAppearanceMigrationMarker(storage)) {
      return;
    }
    const updates = buildLegacyAppearanceUpdates(
      preferencesResult.data.user ?? {},
      readLegacyAppearance(storage),
    );
    if (Object.keys(updates).length === 0) {
      markAppearanceMigrated(storage);
      return;
    }
    void savePreference({ data: { preferences: { user: updates } } })
      .then(async () => {
        markAppearanceMigrated(storage);
        await refetch();
      })
      .catch(() => {
        // info 迁移失败时保留旧数据，下次启动重试
      });
  }, [preferencesResult.data, refetch, savePreference]);

  const preferences = useMemo<DownloadAppearancePreferences>(
    () => buildAppearancePreferences(preferencesResult.data?.user ?? {}, systemDark),
    [preferencesResult.data, systemDark],
  );

  // 在子组件渲染前同步全局格式化器，保证结果一致
  setByteUnitMode(preferences.byteUnits);
  setDateDisplayMode(preferences.dateDisplay);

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
