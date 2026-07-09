import React, {
  createContext,
  useContext,
  useEffect,
  ReactNode,
  useCallback,
  useMemo,
} from 'react';
import { useMacOSSettings } from '../hooks/useMacOSSettings';

export type Theme = 'light' | 'dark' | 'blue';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  brightness: number;
  setBrightness: (val: number) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  /* info 从MacOSSettingsContext获取设置数据（theme已有localStorage缓存回退） */
  const macOSSettings = useMacOSSettings();

  const theme = (macOSSettings.theme || 'light') as Theme;
  const brightness = macOSSettings.brightness;

  // info 监听主题变化
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // info 设置主题
  const setTheme = useCallback(
    (newTheme: Theme) => {
      macOSSettings.updateSettings({ theme: newTheme });
    },
    [macOSSettings],
  );

  // info 设置亮度
  const setBrightness = useCallback(
    (val: number) => {
      macOSSettings.updateSettings({ brightness: val });
    },
    [macOSSettings],
  );

  // info 切换主题
  const toggleTheme = useCallback(() => {
    const themes: Theme[] = ['light', 'dark', 'blue'];
    const currentIndex = themes.indexOf(theme);
    const nextIndex = (currentIndex + 1) % themes.length;
    const nextTheme = themes[nextIndex];
    setTheme(nextTheme);
  }, [theme, setTheme]);

  const value: ThemeContextType = useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      brightness,
      setBrightness,
    }),
    [theme, setTheme, toggleTheme, brightness, setBrightness],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
