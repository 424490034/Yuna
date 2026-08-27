// info AiSharedThemeProvider — 为 components/ai/shared 组件树单独维护局部主题状态
// info 完全独立于全局 OpenClawThemeContext / UserThemeProvider，避免相互干扰
// info 主题切换仅作用于当前 Provider 子树内的所有组件（含 ChatShell 三栏、ResourceList、RightPanel 等）
// info 同时在此注入统一的 CSS 变量集（裸 HSL 三元组），作为三栏视觉一致的唯一真相源

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Theme, ThemeClassNameHandout } from '../../../../consts/theme';
import { StorageKey } from '../../../../consts/storage';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';

// info 主题切换过渡动画持续时间（毫秒）
const THEME_TRANSITION_DURATION = 280;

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

// info 主色 HSL 基准分量（唯一来源：buildCssVars 与 getAiSharedPrimaryColor 共用）
const PRIMARY_H = 217;
const PRIMARY_S = 91;

// info 输出与 shared 主题主色一致的 antd colorPrimary（供 ConfigProvider token 使用）
export const getAiSharedPrimaryColor = (isDark: boolean): string =>
  `hsl(${PRIMARY_H} ${PRIMARY_S}% ${isDark ? 65 : 59}%)`;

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
  // info 主色亮度分量（暗色提亮、亮色压深）
  const primaryH = PRIMARY_H;
  const primaryS = PRIMARY_S;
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
    '--text-tertiary': isDark ? 'hsl(220 10% 50%)' : 'hsl(220 10% 65%)',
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
    '--sidebar-accent-foreground': isDark
      ? 'hsl(220 15% 95%)'
      : 'hsl(220 15% 15%)',
    '--sidebar-border': isDark ? 'hsl(220 15% 22%)' : 'hsl(220 15% 88%)',
    '--sidebar-ring': primaryFull,
    '--sidebar-primary': primaryFull,
    '--sidebar-primary-foreground': isDark
      ? 'hsl(220 15% 6%)'
      : 'hsl(0 0% 100%)',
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
    '--warning-bg': isDark
      ? 'hsla(38 92% 55% / 0.12)'
      : 'hsla(38 92% 45% / 0.10)',
    '--info-bg': isDark
      ? 'hsla(217 91% 65% / 0.10)'
      : 'hsla(217 91% 59% / 0.08)',
    '--success-bg': isDark
      ? 'hsla(142 71% 45% / 0.10)'
      : 'hsla(142 71% 40% / 0.08)',
    '--purple-bg': isDark
      ? 'hsla(271 81% 66% / 0.10)'
      : 'hsla(271 81% 56% / 0.08)',

    // info 透明色阶
    '--edge-white-alpha-82': isDark
      ? 'rgba(255,255,255,0.82)'
      : 'rgba(0,0,0,0.82)',
    '--edge-white-alpha-55': isDark
      ? 'rgba(255,255,255,0.55)'
      : 'rgba(0,0,0,0.55)',
    '--edge-white-alpha-45': isDark
      ? 'rgba(255,255,255,0.45)'
      : 'rgba(0,0,0,0.45)',
    '--edge-white-alpha-20': isDark
      ? 'rgba(255,255,255,0.20)'
      : 'rgba(0,0,0,0.20)',
    '--edge-white-alpha-10': isDark
      ? 'rgba(255,255,255,0.10)'
      : 'rgba(0,0,0,0.10)',
    '--edge-white-alpha-08': isDark
      ? 'rgba(255,255,255,0.08)'
      : 'rgba(0,0,0,0.08)',
    '--edge-white-alpha-06': isDark
      ? 'rgba(255,255,255,0.06)'
      : 'rgba(0,0,0,0.06)',

    // info 滚动条
    '--scrollbar-thumb': isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)',
    '--scrollbar-thumb-hover': isDark
      ? 'rgba(255,255,255,0.32)'
      : 'rgba(0,0,0,0.28)',

    // info 浮层投影色（暗色加深、亮色保持浅灰蓝）
    '--shadow-color': isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.08)',

    // info 四级文本色（最弱层级：时间戳、编号、来源标签）
    '--text-quaternary': isDark ? 'hsl(220 10% 45%)' : 'hsl(220 10% 70%)',

    // info 三级背景（次级背景之上更弱一档，用于标签底色）
    '--background-tertiary': isDark ? 'hsl(220 15% 20%)' : 'hsl(220 15% 91%)',

    // info 主色派生态（hover 加深/提亮 + 聚焦投影）
    '--primary-hover': isDark
      ? `hsl(${primaryH} ${primaryS}% ${Math.min(primaryL + 10, 92)}%)`
      : `hsl(${primaryH} ${primaryS}% ${Math.max(primaryL - 6, 20)}%)`,
    '--primary-shadow': `hsla(${primaryH} ${primaryS}% ${primaryL}% / 0.2)`,

    // info 常量
    '--white': '#ffffff',
  } as CSSProperties;
}

// info 将 CSS 变量集序列化为指定选择器下的样式文本
// info 用于让挂载到 body 的弹层 Portal（Modal/Dropdown 等）通过主题类名同样解析变量
function cssVarsToStyleText(selector: string, cssVars: CSSProperties): string {
  // 拼接变量声明
  const declarations = Object.entries(cssVars)
    .map(([key, value]) => `${key}: ${value};`)
    .join('');
  return `${selector} { ${declarations} }`;
}

// info 主题切换过渡动画 CSS 规则
// info 在主题切换时注入到 DOM 中，使所有颜色/背景/边框等属性平滑过渡
const themeTransitionCss = `
.theme-transition *,
.theme-transition *::before,
.theme-transition *::after {
  transition: background-color ${THEME_TRANSITION_DURATION}ms ease,
              color ${THEME_TRANSITION_DURATION}ms ease,
              border-color ${THEME_TRANSITION_DURATION}ms ease,
              border-top-color ${THEME_TRANSITION_DURATION}ms ease,
              border-right-color ${THEME_TRANSITION_DURATION}ms ease,
              border-bottom-color ${THEME_TRANSITION_DURATION}ms ease,
              border-left-color ${THEME_TRANSITION_DURATION}ms ease,
              box-shadow ${THEME_TRANSITION_DURATION}ms ease,
              outline-color ${THEME_TRANSITION_DURATION}ms ease,
              fill ${THEME_TRANSITION_DURATION}ms ease,
              stroke ${THEME_TRANSITION_DURATION}ms ease !important;
}
`;

// info AI shared 局部主题 Provider
// info 完全独立，不再与全局 OpenClaw 主题同步
// info 主题持久化到 localStorage（跨窗口 storage 事件自动同步），下次进入自动恢复
export const AiSharedThemeProvider: React.FC<AiSharedThemeProviderProps> = ({
  children,
  initialTheme,
}) => {
  // info 主题状态：优先读取 localStorage 已保存主题，否则用 initialTheme（默认浅色）
  const [themeValue, updateThemeStorage] = useLatestStorageValue<Theme>(
    StorageKey.AiSharedTheme,
    initialTheme ?? Theme.White,
  );
  // info 收窄类型：localStorage 无值时回退到 initialTheme（默认浅色）
  const theme = themeValue ?? initialTheme ?? Theme.White;

  // info 主题容器 ref，用于切换时注入过渡动画类
  const themeWrapperRef = useRef<HTMLDivElement>(null);

  // info 切换主题：深色 ↔ 浅色，并添加过渡动画，同时持久化到 localStorage
  const updateTheme = useCallback(() => {
    // 在主题切换前添加过渡类，使颜色变化平滑过渡
    const el = themeWrapperRef.current;
    if (el) {
      el.classList.add('theme-transition');
      // 过渡动画结束后移除过渡类，避免影响正常交互（如 hover 效果）
      setTimeout(() => {
        el.classList.remove('theme-transition');
      }, THEME_TRANSITION_DURATION + 50); // 略长于 transition 时长，确保动画完整
    }
    updateThemeStorage(theme === Theme.Dark ? Theme.White : Theme.Dark);
  }, [theme, updateThemeStorage]);

  // info 计算主题类名
  const themeClassName = ThemeClassNameHandout[theme];

  // info 计算裸 HSL 三元组变量集
  const isDark = theme === Theme.Dark;
  const cssVars = useMemo(() => buildCssVars(isDark), [isDark]);

  // info 生成按主题类名生效的变量规则，供挂载到 body 的弹层 Portal 携带主题类名时解析变量
  const themeClassCssText = useMemo(
    () => cssVarsToStyleText(`.${themeClassName}`, cssVars),
    [themeClassName, cssVars],
  );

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
        ref={themeWrapperRef}
        className={themeClassName}
        style={{
          ...cssVars,
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* info 注入主题切换过渡动画样式 */}
        <style>{themeTransitionCss}</style>
        {/* info 注入按主题类名生效的变量规则（弹层 Portal 通过 overlayClassName/rootClassName 携带主题类名） */}
        <style>{themeClassCssText}</style>
        {children}
      </div>
    </AiSharedThemeContext.Provider>
  );
};

// info 获取 AI shared 局部主题上下文的 Hook
export const useAiSharedThemeContext = (): AiSharedThemeContextType =>
  useContext(AiSharedThemeContext);
