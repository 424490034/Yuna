// info AiSharedThemeProvider — 为 components/ai/shared 组件树单独维护局部主题状态
// info 完全独立于全局 OpenClawThemeContext / UserThemeProvider，避免相互干扰
// info 主题切换仅作用于当前 Provider 子树内的所有组件（含 ChatShell 三栏、ResourceList、RightPanel 等）
// info 同时在此注入统一的 CSS 变量集（裸 HSL 三元组），作为三栏视觉一致的唯一真相源

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Theme, ThemeClassNameHandout } from '../../../../consts/theme';

// info 局部主题上下文类型
type AiSharedThemeContextType = {
  // info 当前主题
  theme: Theme;
  // info 主题类名
  themeClassName: string;
  // info 切换主题
  updateTheme: () => void;
};

// info Provider Props
type AiSharedThemeProviderProps = {
  // info 被 Provider 包裹的子节点
  children: ReactNode;
  // info 初始主题，默认浅色
  initialTheme?: Theme;
};

// info 默认上下文值
const InitialAiSharedThemeContext: AiSharedThemeContextType = {
  theme: Theme.White,
  themeClassName: ThemeClassNameHandout[Theme.White],
  updateTheme: () => {},
};

const AiSharedThemeContext = createContext<AiSharedThemeContextType>(
  InitialAiSharedThemeContext,
);

/**
 * 根据主题计算 CSS 变量集。
 *
 * 变量语义约定（与原 UnifiedAiChatPanel cssVars 保持一致）：
 * - 所有变量均为完整颜色值（如 "hsl(220 15% 6%)"、"#ffffff"、"rgba(...)"）。
 * - 消费端统一用 var(--xxx) 直接引用，禁止再包裹 hsl()。
 * - 需要 alpha 变体时，直接提供独立的完整值变量（如 --primary-light）。
 *
 * 覆盖 ChatShell 三栏 + ResourceList + RightPanel + Messages 全部消费点。
 */
function buildCssVars(isDark: boolean): CSSProperties {
  // info 主色 HSL 分量（用于构造各种完整值）
  const primaryH = 217;
  const primaryS = 91;
  const primaryL = isDark ? 65 : 59;
  const primaryFull = `hsl(${primaryH} ${primaryS}% ${primaryL}%)`;

  return {
    // info 基础色
    '--background': isDark ? 'hsl(220 15% 6%)' : 'hsl(220 20% 98%)',
    '--foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--card': isDark ? 'hsl(220 15% 10%)' : 'hsl(0 0% 100%)',
    '--card-foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--popover': isDark ? 'hsl(220 15% 10%)' : 'hsl(0 0% 100%)',
    '--popover-foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',

    // info 次级背景
    '--muted': isDark ? 'hsl(220 15% 15%)' : 'hsl(220 15% 94%)',
    '--muted-foreground': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
    '--accent': isDark ? 'hsl(220 15% 16%)' : 'hsl(220 20% 92%)',
    '--accent-foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--secondary': isDark ? 'hsl(220 15% 15%)' : 'hsl(220 15% 94%)',
    '--secondary-foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 20%)',

    // info 主色系
    '--primary': primaryFull,
    '--primary-foreground': isDark ? 'hsl(220 15% 6%)' : 'hsl(0 0% 100%)',
    '--primary-light': `hsla(${primaryH} ${primaryS}% ${primaryL}% / 0.15)`,
    '--primary-alpha': `hsla(${primaryH} ${primaryS}% ${primaryL}% / 0.7)`,
    '--text-primary-icon': primaryFull,

    // info 文本色
    '--text-primary': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--text-secondary': isDark ? 'hsl(220 15% 85%)' : 'hsl(220 15% 30%)',
    '--text-desc': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
    '--text-color': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--text-dark-gray': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
    '--text-gray': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
    '--text-on-primary': '#ffffff',

    // info 边框色
    '--border': isDark ? 'hsl(220 15% 22%)' : 'hsl(220 15% 88%)',
    '--border-color': isDark ? 'hsl(220 15% 30%)' : 'hsl(220 15% 80%)',
    '--border-color-two': isDark ? 'hsl(220 15% 30%)' : 'hsl(220 15% 80%)',
    '--border-subtle': isDark ? 'hsl(220 15% 18%)' : 'hsl(220 15% 90%)',
    '--input': isDark ? 'hsl(220 15% 15%)' : 'hsl(220 15% 94%)',
    '--ring': primaryFull,

    // info 侧边栏专用色（左侧 ResourceList）
    '--sidebar': isDark ? 'hsl(220 15% 9%)' : 'hsl(220 15% 97%)',
    '--sidebar-foreground': isDark ? 'hsl(220 15% 90%)' : 'hsl(220 15% 20%)',
    '--sidebar-background': isDark ? 'hsl(220 15% 9%)' : 'hsl(220 15% 97%)',
    '--sidebar-accent': isDark ? 'hsl(220 15% 16%)' : 'hsl(220 20% 92%)',
    '--sidebar-accent-foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
    '--sidebar-border': isDark ? 'hsl(220 15% 22%)' : 'hsl(220 15% 88%)',
    '--sidebar-ring': primaryFull,
    '--sidebar-primary': primaryFull,
    '--sidebar-primary-foreground': isDark ? 'hsl(220 15% 6%)' : 'hsl(0 0% 100%)',
    '--sidebar-active-bg': isDark ? 'hsl(220 15% 16%)' : 'hsl(220 20% 92%)',
    '--sidebar-active-border': primaryFull,

    // info 背景层级
    '--background-secondary': isDark ? 'hsl(220 15% 15%)' : 'hsl(220 15% 94%)',
    '--layout-background': isDark ? 'hsl(220 15% 6%)' : 'hsl(220 20% 98%)',
    '--edge-panel-background': isDark ? '#2d3139' : '#f0f2f5',

    // info 背景别名（兼容既有消费点）
    '--background-primary': isDark ? 'hsl(220 15% 10%)' : 'hsl(0 0% 100%)',
    '--hover-bg': isDark ? 'hsl(220 15% 16%)' : 'hsl(220 20% 92%)',

    // info 状态色
    '--destructive': isDark ? 'hsl(0 72% 60%)' : 'hsl(0 84% 60%)',
    '--error': isDark ? 'hsl(0 72% 60%)' : 'hsl(0 84% 60%)',
    '--success': isDark ? 'hsl(142 71% 45%)' : 'hsl(142 71% 40%)',
    '--warning': isDark ? 'hsl(38 92% 55%)' : 'hsl(38 92% 45%)',

    // info 状态色背景（低透明度，用于节点/标签底色）
    '--error-bg': isDark ? 'hsla(0 72% 60% / 0.12)' : 'hsla(0 84% 60% / 0.10)',
    '--warning-bg': isDark ? 'hsla(38 92% 55% / 0.12)' : 'hsla(38 92% 45% / 0.10)',
    '--info-bg': isDark ? 'hsla(217 91% 65% / 0.10)' : 'hsla(217 91% 59% / 0.08)',
    '--success-bg': isDark ? 'hsla(142 71% 45% / 0.10)' : 'hsla(142 71% 40% / 0.08)',
    '--purple-bg': isDark ? 'hsla(271 81% 66% / 0.10)' : 'hsla(271 81% 56% / 0.08)',

    // info 透明色阶
    '--edge-white-alpha-82': isDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.82)',
    '--edge-white-alpha-55': isDark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)',
    '--edge-white-alpha-45': isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)',
    '--edge-white-alpha-20': isDark ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.20)',
    '--edge-white-alpha-10': isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)',
    '--edge-white-alpha-08': isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
    '--edge-white-alpha-06': isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',

    // info 滚动条
    '--scrollbar-thumb': isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)',
    '--scrollbar-thumb-hover': isDark ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.28)',

    // info 常量
    '--white': '#ffffff',
  } as CSSProperties;
}

// info AI shared 局部主题 Provider
// info 完全独立，不再与全局 OpenClaw 主题同步
export const AiSharedThemeProvider: React.FC<AiSharedThemeProviderProps> = ({
  children,
  initialTheme,
}) => {
  // info 初始主题：优先用 initialTheme，默认浅色
  const [theme, setTheme] = useState<Theme>(initialTheme ?? Theme.White);

  // info 切换主题：深色 ↔ 浅色
  const updateTheme = useCallback(() => {
    setTheme((prev) => (prev === Theme.Dark ? Theme.White : Theme.Dark));
  }, []);

  // info 计算主题类名
  const themeClassName = ThemeClassNameHandout[theme];

  // info 计算裸 HSL 三元组变量集
  const isDark = theme === Theme.Dark;
  const cssVars = useMemo(() => buildCssVars(isDark), [isDark]);

  const value = useMemo<AiSharedThemeContextType>(
    () => ({
      theme,
      themeClassName,
      updateTheme,
    }),
    [theme, themeClassName, updateTheme],
  );

  return (
    <AiSharedThemeContext.Provider value={value}>
      {/* info 注入 CSS 变量集，作为三栏主题唯一真相源 */}
      <div
        className={themeClassName}
        style={{
          ...cssVars,
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </AiSharedThemeContext.Provider>
  );
};

// info 获取 AI shared 局部主题上下文的 Hook
export const useAiSharedThemeContext = (): AiSharedThemeContextType =>
  useContext(AiSharedThemeContext);
