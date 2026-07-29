/**
 * OpenClaw 主题管理 Provider
 * 管理主题状态，集成 antd ConfigProvider，动态切换主题算法
 * 将 antd Design Token 同步到 CSS 变量，实现 Tailwind 与 antd 主题统一
 */
import React, {
  createContext,
  useContext,
  useMemo,
  ReactNode,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { ConfigProvider, theme } from 'antd';
import { useSettingsStore } from '../stores/settings';

/* 主题类型 */
type ThemeMode = 'light' | 'dark' | 'system';

/* 主题上下文类型 */
interface OpenClawThemeContextType {
  /** 当前主题模式 */
  themeMode: ThemeMode;
  /** 实际应用的主题（解析 system 后的实际值） */
  effectiveTheme: 'light' | 'dark';
  /** 是否为暗色主题 */
  isDark: boolean;
  /** 设置主题模式 */
  setThemeMode: (mode: ThemeMode) => void;
}

/* 主题上下文初始值 */
const initialContext: OpenClawThemeContextType = {
  themeMode: 'system',
  effectiveTheme: 'light',
  isDark: false,
  setThemeMode: () => {},
};

/* 创建主题上下文 */
const OpenClawThemeContext =
  createContext<OpenClawThemeContextType>(initialContext);

/* Provider 属性类型 */
interface OpenClawThemeProviderProps {
  children: ReactNode;
}

/**
 * 获取系统主题偏好
 * @returns 系统主题是否为暗色
 */
const getSystemPrefersDark = (): boolean => {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/**
 * 将颜色字符串转换为 HSL 值
 * 支持 HEX 和 RGBA 格式
 * @param color - 颜色字符串 (HEX 或 RGBA)
 * @returns HSL 值数组 [h, s, l]
 */
const colorToHsl = (color: string): [number, number, number] => {
  /* 处理 rgba 格式 */
  const rgbaMatch = color.match(
    /rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/i,
  );
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1], 10) / 255;
    const g = parseInt(rgbaMatch[2], 10) / 255;
    const b = parseInt(rgbaMatch[3], 10) / 255;
    return rgbToHsl(r, g, b);
  }

  /* 处理 hex 格式 */
  const hexMatch = color.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (hexMatch) {
    const r = parseInt(hexMatch[1], 16) / 255;
    const g = parseInt(hexMatch[2], 16) / 255;
    const b = parseInt(hexMatch[3], 16) / 255;
    return rgbToHsl(r, g, b);
  }

  /* 默认返回白色 */
  return [0, 0, 100];
};

/**
 * 将 RGB 值转换为 HSL
 * @param r - 红色 (0-1)
 * @param g - 绿色 (0-1)
 * @param b - 蓝色 (0-1)
 * @returns HSL 值数组 [h, s, l]
 */
const rgbToHsl = (
  r: number,
  g: number,
  b: number,
): [number, number, number] => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }

  return [h * 360, s * 100, l * 100];
};

/**
 * 内部组件：同步 antd Token 到 CSS 变量
 * 柔和渐变+光效设计系统
 */
const TokenSync: React.FC<{
  children: ReactNode;
  containerRef: React.RefObject<HTMLDivElement | null>;
}> = ({ children, containerRef }) => {
  const { token } = theme.useToken();

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    /* 将 antd 颜色转换为 HSL 并设置到 CSS 变量 */
    const setColorVar = (varName: string, color: string) => {
      const [h, s, l] = colorToHsl(color);
      root.style.setProperty(
        `--${varName}`,
        `${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%`,
      );
    };

    /* 同步主要颜色变量 */
    setColorVar('background', token.colorBgBase);
    setColorVar('foreground', token.colorTextBase);
    setColorVar('card', token.colorBgContainer);
    setColorVar('card-foreground', token.colorText);
    setColorVar('popover', token.colorBgElevated);
    setColorVar('popover-foreground', token.colorText);
    setColorVar('primary', token.colorPrimary);
    setColorVar('primary-foreground', token.colorTextLightSolid);
    setColorVar('secondary', token.colorBgLayout);
    setColorVar('secondary-foreground', token.colorTextSecondary);
    setColorVar('muted', token.colorBgLayout);
    setColorVar('muted-foreground', token.colorTextDescription);
    setColorVar('accent', token.colorBgTextHover);
    setColorVar('accent-foreground', token.colorText);
    setColorVar('destructive', token.colorError);
    setColorVar('destructive-foreground', token.colorTextLightSolid);
    setColorVar('success', token.colorSuccess);
    setColorVar('warning', token.colorWarning);
    setColorVar('border', token.colorBorder);
    setColorVar('input', token.colorBorder);
    setColorVar('ring', token.colorPrimary);

    /* === 同步侧边栏专用色，确保 ChatShell/ResourceList 能随主题切换 === */
    setColorVar('sidebar', token.colorBgLayout);
    setColorVar('sidebar-foreground', token.colorText);
    setColorVar('sidebar-background', token.colorBgLayout);
    setColorVar('sidebar-accent', token.colorBgTextHover);
    setColorVar('sidebar-border', token.colorBorder);
    setColorVar('sidebar-ring', token.colorPrimary);

    /* 设置圆角 */
    root.style.setProperty('--radius', `${token.borderRadius}px`);

    /* === 同步渐变色系统变量 === */

    /* 获取各颜色 HSL 值 */
    const [bgH, bgS, bgL] = colorToHsl(token.colorBgBase);
    const [cardH, cardS, cardL] = colorToHsl(token.colorBgContainer);
    const [mutedH, mutedS, mutedL] = colorToHsl(token.colorBgLayout);

    /* 主色系变体 */
    const [primaryH, primaryS, primaryL] = colorToHsl(token.colorPrimary);
    const primaryLight = `${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(Math.min(primaryL + 15, 95))}%`;
    const primarySoft = `${Math.round(primaryH)} ${Math.round(primaryS * 0.8)}% ${Math.round(primaryL + 30)}%`;
    root.style.setProperty('--primary', `${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}%`);
    root.style.setProperty('--primary-light', primaryLight);
    root.style.setProperty('--primary-soft', primarySoft);

    /* 渐变色 */
    const gradientStart = primaryLight;
    const gradientEnd = `${Math.round(primaryH)} ${Math.round(primaryS * 0.6)}% ${Math.round(Math.min(primaryL + 40, 98))}%`;
    const gradientAccent = `${Math.round((primaryH + 40) % 360)} ${Math.round(primaryS * 0.8)}% ${Math.round(primaryL + 10)}%`;

    root.style.setProperty('--gradient-start', gradientStart);
    root.style.setProperty('--gradient-end', gradientEnd);
    root.style.setProperty('--gradient-accent', gradientAccent);

    /* 线性渐变背景 */
    const bgHsl = `${Math.round(bgH)} ${Math.round(bgS)}% ${Math.round(bgL)}%`;
    const cardHsl = `${Math.round(cardH)} ${Math.round(cardS)}% ${Math.round(cardL)}%`;
    const mutedHsl = `${Math.round(mutedH)} ${Math.round(mutedS)}% ${Math.round(mutedL)}%`;

    root.style.setProperty('--gradient-primary', `linear-gradient(135deg, hsl(${gradientStart}) 0%, hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}%) 100%)`);
    root.style.setProperty('--gradient-surface', `linear-gradient(180deg, hsl(${bgHsl}) 0%, hsl(${mutedHsl} / 0.5) 100%)`);
    root.style.setProperty('--gradient-card', `linear-gradient(145deg, hsl(${cardHsl}) 0%, hsl(${mutedHsl} / 0.2) 100%)`);
    root.style.setProperty('--gradient-glow', `radial-gradient(ellipse at center, hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.12) 0%, transparent 70%)`);

    /* Glow 效果 */
    const glowPrimary = `0 0 20px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.35)`;
    const glowPrimaryLg = `0 0 40px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.25)`;
    const glowAccent = `0 0 30px hsl(${gradientAccent} / 0.3)`;

    root.style.setProperty('--glow-primary', glowPrimary);
    root.style.setProperty('--glow-primary-lg', glowPrimaryLg);
    root.style.setProperty('--glow-accent', glowAccent);
    root.style.setProperty('--shadow-primary', `0 4px 24px -4px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.2)`);
    root.style.setProperty('--shadow-hover', `0 8px 32px -4px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.3)`);
    root.style.setProperty('--shadow-glow', `0 0 40px -8px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.35)`);

    /* 玻璃效果 */
    const [borderH, borderS, borderL] = colorToHsl(token.colorBorder);
    const borderHsl = `${Math.round(borderH)} ${Math.round(borderS)}% ${Math.round(borderL)}%`;
    root.style.setProperty('--glass-bg', `hsl(${bgHsl} / 0.7)`);
    root.style.setProperty('--glass-border', `hsl(${borderHsl} / 0.6)`);
    root.style.setProperty('--glass-shadow', `0 4px 30px -8px hsl(${Math.round(primaryH)} ${Math.round(primaryS)}% ${Math.round(primaryL)}% / 0.15)`);

    /* 光晕装饰 */
    root.style.setProperty('--glow-decorative-1', `radial-gradient(ellipse at 0% 0%, hsl(${gradientStart} / 0.25) 0%, transparent 50%)`);
    root.style.setProperty('--glow-decorative-2', `radial-gradient(ellipse at 100% 100%, hsl(${gradientAccent} / 0.15) 0%, transparent 50%)`);
  }, [token, containerRef]);

  return <>{children}</>;
};

/**
 * OpenClaw 主题管理 Provider 组件
 * 集成 antd ConfigProvider，根据主题设置动态切换算法
 */
export const OpenClawThemeProvider: React.FC<OpenClawThemeProviderProps> = ({
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const themeMode = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);

  /* 计算实际应用的主题 */
  const effectiveTheme = useMemo((): 'light' | 'dark' => {
    if (themeMode === 'system') {
      return getSystemPrefersDark() ? 'dark' : 'light';
    }
    return themeMode;
  }, [themeMode]);

  /* 是否为暗色主题 */
  const isDark = useMemo(() => effectiveTheme === 'dark', [effectiveTheme]);

  /* 设置主题模式 */
  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      setTheme(mode);
    },
    [setTheme],
  );

  /* 监听主题变化，更新 HTML 根元素的类名 */
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(effectiveTheme);
  }, [effectiveTheme]);

  /* 监听系统主题变化（当主题设置为 system 时） */
  useEffect(() => {
    if (themeMode !== 'system') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const root = window.document.documentElement;
      const newTheme = mediaQuery.matches ? 'dark' : 'light';
      root.classList.remove('light', 'dark');
      root.classList.add(newTheme);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, [themeMode]);

  /* 根据主题选择 antd 算法 */
  const algorithm = useMemo(() => {
    return isDark ? theme.darkAlgorithm : theme.defaultAlgorithm;
  }, [isDark]);

  /* 上下文值 */
  const contextValue = useMemo<OpenClawThemeContextType>(
    () => ({
      themeMode,
      effectiveTheme,
      isDark,
      setThemeMode,
    }),
    [themeMode, effectiveTheme, isDark, setThemeMode],
  );

  return (
    <OpenClawThemeContext.Provider value={contextValue}>
      <div
        ref={containerRef}
        id="openclawApp"
        style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      >
        <ConfigProvider
          theme={{
            algorithm,
            token: {
              colorBgBase: isDark ? '#0a0a0a' : '#ffffff',
              colorTextBase: isDark ? '#fafafa' : '#1e293b',
              colorText: isDark ? '#e5e5e5' : '#1e293b',
              colorTextSecondary: isDark ? '#a3a3a3' : '#64748b',
              colorTextDescription: isDark ? '#a3a3a3' : '#64748b',
              colorBgContainer: isDark ? '#171717' : '#ffffff',
              colorBgElevated: isDark ? '#262626' : '#ffffff',
              colorBgLayout: isDark ? '#0a0a0a' : '#f8fafc',
              colorBorder: isDark ? '#525252' : '#e2e8f0',
              colorBgTextHover: isDark
                ? 'rgba(255, 255, 255, 0.08)'
                : 'rgba(0, 0, 0, 0.04)',
            },
          }}
        >
          <TokenSync containerRef={containerRef}>{children}</TokenSync>
        </ConfigProvider>
      </div>
    </OpenClawThemeContext.Provider>
  );
};

/**
 * 获取 OpenClaw 主题上下文的 Hook
 * @returns 主题上下文值
 */
export const useOpenClawThemeContext = (): OpenClawThemeContextType => {
  const context = useContext(OpenClawThemeContext);
  return context;
};
