import React, { useContext, useState, ReactNode, useCallback } from 'react';
import { Theme, ThemeClassNameHandout } from '../consts/theme';

type UserThemeProviderProps = {
  children: ReactNode;
};

type UserThemeConfig = {
  theme: Theme;
  themeClassName: string;
  updateTheme: () => void;
};

const InitialUserThemeConfig: UserThemeConfig = {
  theme: Theme.White,
  themeClassName: 'theme-white',

  updateTheme: () => null,
};

const UserThemeConfigContext = React.createContext(InitialUserThemeConfig);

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

export const useUserThemeContext = () => useContext(UserThemeConfigContext);
