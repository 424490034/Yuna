/** ide 独立页面 — 主题上下文 Provider */
import React, { useContext, useState, ReactNode, useCallback } from 'react';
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

/** 初始主题配置 */
const InitialUserThemeConfig: UserThemeConfig = {
  theme: Theme.White,
  themeClassName: 'theme-white',
  updateTheme: () => null,
};

const UserThemeConfigContext = React.createContext(InitialUserThemeConfig);

/** 主题 Provider */
export const UserThemeProvider = ({ children }: UserThemeProviderProps) => {
  const [theme, setTheme] = useState<Theme>(Theme.White);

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
