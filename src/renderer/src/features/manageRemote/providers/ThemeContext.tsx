import {
  createContext,
  useContext,
  useEffect,
  type ReactNode,
  useCallback,
  useMemo,
} from 'react';
import { useManageSettings } from './ManageSettingsContext';

// info 主题类型
export type Theme = 'light' | 'dark' | 'blue';

// info 主题上下文类型
interface ThemeContextType {
  // info 当前主题
  theme: Theme;
  // info 设置主题
  setTheme: (theme: Theme) => void;
  // info 切换主题
  toggleTheme: () => void;
  // info 亮度
  brightness: number;
  // info 设置亮度
  setBrightness: (val: number) => void;
}

// info 主题上下文
const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// info ThemeProvider属性
interface ThemeProviderProps {
  children: ReactNode;
}

// info 主题Provider
export const ThemeProvider = ({ children }: ThemeProviderProps) => {
  // info 从ManageSettingsContext获取设置数据
  const manageSettings = useManageSettings();

  // info 当前主题
  const theme = (manageSettings.theme || 'light') as Theme;
  // info 当前亮度
  const brightness = manageSettings.brightness;

  // info 监听主题变化，设置data-theme属性
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // info 设置主题
  const setTheme = useCallback(
    (newTheme: Theme) => {
      manageSettings.updateSettings({ theme: newTheme });
    },
    [manageSettings],
  );

  // info 设置亮度
  const setBrightness = useCallback(
    (val: number) => {
      manageSettings.updateSettings({ brightness: val });
    },
    [manageSettings],
  );

  // info 切换主题（light → dark → blue 循环）
  const toggleTheme = useCallback(() => {
    const themes: Theme[] = ['light', 'dark', 'blue'];
    const currentIndex = themes.indexOf(theme);
    const nextIndex = (currentIndex + 1) % themes.length;
    const nextTheme = themes[nextIndex];
    setTheme(nextTheme);
  }, [theme, setTheme]);

  // info 上下文值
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

// info 获取主题上下文
export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

