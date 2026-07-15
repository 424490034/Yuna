/**
 * NotepadThemeProvider - 记事本编辑器主题上下文
 *
 * 使用 styled-components ThemeProvider 注入三种主题色值，
 * 支持持久化到 localStorage，包裹在 Notepad 编辑区域外部。
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ThemeProvider } from 'styled-components';
import { Storage } from '../../../utils/storage';
import { StorageKey } from '../../../consts/storage';
import {
  getThemeColors,
  NotepadThemeColors,
  NotepadThemeName,
} from '../consts/editorThemes';

/** localStorage 存储键名 */
const STORAGE_KEY = StorageKey.NotepadTheme;

/** 默认主题 */
const DEFAULT_THEME: NotepadThemeName = 'light-card';

/** 主题上下文类型 */
interface NotepadThemeContextType {
  /** 当前主题名 */
  themeName: NotepadThemeName;
  /** 切换主题 */
  setThemeName: (name: NotepadThemeName) => void;
}

const NotepadThemeContext = createContext<NotepadThemeContextType>({
  themeName: DEFAULT_THEME,
  setThemeName: () => {},
});

/** 读取持久化的主题配置 */
const loadTheme = (): NotepadThemeName => {
  const saved = Storage.get<string>(STORAGE_KEY);
  if (saved === 'dark' || saved === 'warm' || saved === 'light-card') {
    return saved;
  }
  return DEFAULT_THEME;
};

/** 保存主题配置 */
const saveTheme = (name: NotepadThemeName): void => {
  Storage.set(STORAGE_KEY, name);
};

/** 外部可用的 Context hook */
export const useNotepadTheme = (): NotepadThemeContextType =>
  useContext(NotepadThemeContext);

/** 获取当前主题色值（外部组件可直接调用） */
export const useNotepadThemeColors = (): NotepadThemeColors => {
  const { themeName } = useNotepadTheme();
  return useMemo(() => getThemeColors(themeName), [themeName]);
};

/**
 * NotepadThemeProvider 属性
 */
interface NotepadThemeProviderProps {
  children: React.ReactNode;
}

/**
 * 记事本编辑器主题提供者
 *
 * 包裹在 Notepad 编辑区域外部，通过 styled-components ThemeProvider
 * 向下注入主题色值，所有 styled 组件可通过 ${props => props.theme.xxx} 访问。
 */
export const NotepadThemeProvider = ({ children }: NotepadThemeProviderProps) => {
  const [themeName, setThemeNameState] = useState<NotepadThemeName>(loadTheme);

  /** 切换主题且持久化 */
  const setThemeName = useCallback((name: NotepadThemeName) => {
    setThemeNameState(name);
    saveTheme(name);
  }, []);

  /** 当前主题色值 */
  const themeColors = useMemo(() => getThemeColors(themeName), [themeName]);

  /** 默认加载一次 */
  useEffect(() => {
    const saved = loadTheme();
    if (saved !== themeName) {
      setThemeNameState(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contextValue = useMemo(
    () => ({ themeName, setThemeName }),
    [themeName, setThemeName],
  );

  return (
    <NotepadThemeContext.Provider value={contextValue}>
      <ThemeProvider theme={themeColors}>{children}</ThemeProvider>
    </NotepadThemeContext.Provider>
  );
};
