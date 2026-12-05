import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  ReactNode,
} from 'react';
import { ReactReduxContext } from 'react-redux';
import { Theme, ThemeClassNameHandout } from '../consts/theme';
import { IpcMainKey } from '../consts/ipcRenderer';
import type { AllReducers } from '../reducers';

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
  updateTheme: () => undefined,
};

const UserThemeConfigContext = React.createContext(InitialUserThemeConfig);

/**
 * 读取系统深色偏好
 * @returns 是否深色
 */
const readSystemDark = (): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/**
 * 应用主题到根节点，供 yuna 与弹框共享
 * @param theme 当前主题
 */
const applyDocumentTheme = (theme: Theme): void => {
  if (typeof document === 'undefined') {
    return;
  }
  const scheme = theme === Theme.Dark ? 'dark' : 'light';
  document.body.dataset.theme = scheme;
  document.documentElement.setAttribute('data-color-scheme', scheme);
};

export const UserThemeProvider = ({ children }: UserThemeProviderProps) => {
  const redux = useContext(ReactReduxContext);
  const readThemeMode = useCallback((): string => {
    if (!redux) {
      return 'light';
    }
    const state = redux.store.getState() as AllReducers;
    return state.setting.person.theme || 'light';
  }, [redux]);
  const subscribeThemeMode = useCallback(
    (listener: () => void) => {
      if (!redux) {
        return () => undefined;
      }
      return redux.store.subscribe(listener);
    },
    [redux],
  );
  const settingTheme = useSyncExternalStore(
    subscribeThemeMode,
    readThemeMode,
    readThemeMode,
  );
  const [fallbackTheme, setFallbackTheme] = useState<Theme | null>(null);
  const [systemDark, setSystemDark] = useState(readSystemDark);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => setSystemDark(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const theme = useMemo(() => {
    if (fallbackTheme) {
      return fallbackTheme;
    }
    if (settingTheme === 'dark') {
      return Theme.Dark;
    }
    if (settingTheme === 'light') {
      return Theme.White;
    }
    return systemDark ? Theme.Dark : Theme.White;
  }, [fallbackTheme, settingTheme, systemDark]);

  useEffect(() => {
    applyDocumentTheme(theme);
    /** 仅主窗口上报主题，避免壁纸等独立窗口覆盖桌宠主题 */
    const path = window.location.pathname;
    const isMainShell = path === '/' || path.endsWith('/index.html');
    if (!isMainShell) {
      return;
    }
    /** 主题方案同步给主进程，由主进程转发桌宠窗口 */
    const scheme = theme === Theme.Dark ? 'dark' : 'light';
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.PetDesktopTheme, [{ scheme }]);
  }, [theme]);

  // 切换应用主题并同步根节点
  const updateTheme = useCallback(() => {
    const next = theme === Theme.Dark ? Theme.White : Theme.Dark;
    if (redux) {
      redux.store.dispatch({
        type: 'STNGTHEME',
        payload: next === Theme.Dark ? 'dark' : 'light',
      });
      return;
    }
    setFallbackTheme(next);
  }, [redux, theme]);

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
