/**
 * 文件共享浏览器 — 主题模式 Hook
 * 使用 Storage 封装持久化主题偏好
 * 导出: useThemeMode() => { theme, isDark, toggleTheme }
 */
import { useState, useCallback, useMemo } from 'react';
import { Storage } from '../../../utils/storage';

/** 主题存储键 */
const THEME_STORAGE_KEY = 'file-browser-theme';

/** 主题类型 */
type ThemeMode = 'light' | 'dark';

/**
 * 从 Storage 读取初始主题
 * @returns 存储的主题或默认 'light'
 */
const getInitialTheme = (): ThemeMode => {
  try {
    const stored = Storage.get<string>(THEME_STORAGE_KEY);

    if (stored === 'dark' || stored === 'light') {
      return stored;
    }
  } catch {
    // Storage 不可用时回退默认
  }

  return 'light';
};

/**
 * 主题模式 Hook 返回值
 */
interface UseThemeModeResult {
  /** 当前主题模式 */
  theme: ThemeMode;
  /** 是否为深色模式 */
  isDark: boolean;
  /** 切换主题（light <-> dark） */
  toggleTheme: () => void;
}

/**
 * 主题模式管理 Hook
 * 使用 localStorage 持久化用户的主题偏好
 */
export const useThemeMode = (): UseThemeModeResult => {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  /** 是否为深色模式 */
  const isDark = useMemo(() => theme === 'dark', [theme]);

  /** 切换主题模式 */
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';

      try {
        Storage.set(THEME_STORAGE_KEY, next);
      } catch {
        // 静默处理
      }

      return next;
    });
  }, []);

  return { theme, isDark, toggleTheme };
};
