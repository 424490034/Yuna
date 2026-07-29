// info AiSharedThemeProvider — 为 components/ai/shared 组件树单独维护局部主题状态
// info 不依赖全局 UserThemeProvider，避免 OperatingFloor 切换主题时影响其他页面
// info 主题切换仅作用于当前 UnifiedAiChatPanel 实例内部的 antd / @ant-design/x 组件

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Theme, ThemeClassNameHandout } from '../../../../consts/theme';
import { useOpenClawThemeContext } from '../../../../features/openclaw/providers/OpenClawThemeProvider';

// info 局部主题上下文类型
type AiSharedThemeContextType = {
  // info 当前主题
  theme: Theme;
  // info 主题类名
  themeClassName: string;
  // info 切换主题
  updateTheme: () => void;
};

// info 默认值为浅色主题
type AiSharedThemeProviderProps = {
  // info 被 Provider 包裹的子节点
  children: ReactNode;
  // info 初始主题，默认跟随全局
  initialTheme?: Theme;
};

const InitialAiSharedThemeContext: AiSharedThemeContextType = {
  theme: Theme.White,
  themeClassName: ThemeClassNameHandout[Theme.White],
  updateTheme: () => {},
};

const AiSharedThemeContext = createContext<AiSharedThemeContextType>(
  InitialAiSharedThemeContext,
);

/**
 * 将全局 effectiveTheme 映射到 AI shared Theme 枚举。
 */
function globalThemeToAiTheme(globalTheme: 'light' | 'dark'): Theme {
  return globalTheme === 'dark' ? Theme.Dark : Theme.White;
}

// info AI shared 局部主题 Provider
// info 现在与全局 OpenClaw 主题保持同步，确保 ChatShell 左右面板和中间聊天区一致
export const AiSharedThemeProvider: React.FC<AiSharedThemeProviderProps> = ({
  children,
}) => {
  const { effectiveTheme } = useOpenClawThemeContext();

  // info 初始主题跟随全局
  const [theme, setTheme] = useState<Theme>(() =>
    globalThemeToAiTheme(effectiveTheme),
  );

  // info 全局主题变化时同步局部主题
  useEffect(() => {
    setTheme(globalThemeToAiTheme(effectiveTheme));
  }, [effectiveTheme]);

  // info 切换主题：深色 ↔ 浅色
  const updateTheme = useCallback(() => {
    setTheme((prev) => (prev === Theme.Dark ? Theme.White : Theme.Dark));
  }, []);

  const value = useMemo<AiSharedThemeContextType>(
    () => ({
      theme,
      themeClassName: ThemeClassNameHandout[theme],
      updateTheme,
    }),
    [theme, updateTheme],
  );

  return (
    <AiSharedThemeContext.Provider value={value}>
      {children}
    </AiSharedThemeContext.Provider>
  );
};

// info 获取 AI shared 局部主题上下文的 Hook
export const useAiSharedThemeContext = (): AiSharedThemeContextType =>
  useContext(AiSharedThemeContext);
