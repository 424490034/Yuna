/** ide 独立页面 — 主题上下文 Provider */
import React, { useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { Theme, ThemeClassNameHandout } from '../consts/theme';

/** Provider 属性 */
type UserThemeProviderProps = {
  children: ReactNode;
};

/** 主题配置上下文值 */
type UserThemeConfig = {
  theme: Theme;
  themeClassName: string;
  updateTheme: () => void;
};

/** 从外壳读取当前生效配色（入口渲染前写入 data-color-scheme，应用层运行时更新） */
const readDomScheme = (): Theme =>
  document.documentElement.getAttribute('data-color-scheme') === 'dark' ? Theme.Dark : Theme.White;

/** 初始主题配置（跟随外壳生效配色，属性缺失时回落浅色） */
const InitialUserThemeConfig: UserThemeConfig = {
  theme: Theme.White,
  themeClassName: 'theme-white',
  updateTheme: () => null,
};

const UserThemeConfigContext = React.createContext(InitialUserThemeConfig);

/** 主题 Provider */
export const UserThemeProvider = ({ children }: UserThemeProviderProps) => {
  const [theme, setTheme] = useState<Theme>(readDomScheme);

  // 外壳配色变化时同步内层主题类（外壳统一经 data-color-scheme 属性切换深浅）
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(readDomScheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme'],
    });
    return () => {
      observer.disconnect();
    };
  }, []);

  const updateTheme = useCallback(() => {
    setTheme(Theme.Dark === theme ? Theme.White : Theme.Dark);
  }, [theme]);

  return (
    <UserThemeConfigContext.Provider
      value={{
        theme,
        themeClassName: ThemeClassNameHandout[theme],
        updateTheme,
      }}
    >
      {children}
    </UserThemeConfigContext.Provider>
  );
};

/** 读取主题上下文 */
export const useUserThemeContext = () => useContext(UserThemeConfigContext);
