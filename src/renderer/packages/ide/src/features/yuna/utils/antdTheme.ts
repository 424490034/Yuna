/**
 * antd 主题桥接：把 Yuna 的 --void-* 令牌映射为 antd 核心 token 与高频组件 token。
 * 只覆盖颜色/字体等视觉语义，不改变 antd 的尺寸、圆角与布局体系。
 */
import { theme as antdTheme, type ThemeConfig } from 'antd';
import { readDomColorScheme, type EffectiveColorScheme } from '../../../../../agent-chat/src/utils/colorMode';

/** Yuna 主题色板（由 CSS 变量解析出的具体色值） */
export type YunaAntdPalette = {
  /** 当前明暗方案 */
  scheme: EffectiveColorScheme;
  /** 最底层背景 */
  bg0: string;
  /** 容器背景 */
  bg1: string;
  /** 浮层背景 */
  bg2: string;
  /** 强调背景 */
  bg3: string;
  /** 主文本 */
  fg0: string;
  /** 次文本 */
  fg1: string;
  /** 辅助文本 */
  fg2: string;
  /** 弱文本 */
  fg3: string;
  /** 品牌强调色 */
  accent: string;
  /** 成功色 */
  success: string;
  /** 警告色 */
  warning: string;
  /** 错误色 */
  error: string;
  /** 强调色上的前景色 */
  onAccent: string;
  /** 卡片/弹层阴影 */
  shadowCard: string;
  /** 内阴影 */
  shadowSoft: string;
  /** 界面字体 */
  fontFamily: string;
  /** 代码字体 */
  fontFamilyCode: string;
};

/** 颜色拆分结果 */
type RgbaParts = {
  /** 红 */
  r: number;
  /** 绿 */
  g: number;
  /** 蓝 */
  b: number;
  /** 透明度 */
  a: number;
};

/** 默认界面字体（与 index.css 保持一致） */
const DEFAULT_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue', sans-serif";

/** 默认代码字体（与 index.css 保持一致） */
const DEFAULT_CODE_FONT_FAMILY =
  "ui-monospace, 'SF Mono', 'SFMono-Regular', Menlo, Monaco, Consolas, monospace";

/** 读取根节点 CSS 变量（缺失时回退） */
const readCssVar = (name: string, fallback: string): string => {
  // info 服务端/测试环境无 document 时直接回退
  if (typeof document === 'undefined') {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

/** 把三位/四位十六进制展开为六位/八位 */
const expandHex = (value: string): string => {
  if (value.length === 3 || value.length === 4) {
    return value
      .split('')
      .map((char) => `${char}${char}`)
      .join('');
  }
  return value;
};

/** 解析十六进制/rgb/rgba 颜色（无法解析时返 null） */
const parseColor = (value: string): RgbaParts | null => {
  const raw = value.trim();
  // info 十六进制（#rgb / #rrggbb / #rrggbbaa）
  if (raw.startsWith('#')) {
    const hex = expandHex(raw.slice(1));
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
      return null;
    }
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }
  // info rgb/rgba 函数
  const match = raw.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (!match) {
    return null;
  }
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
};

/** 给颜色叠加透明度（解析失败时保留原色） */
const withAlpha = (color: string, alpha: number): string => {
  const parsed = parseColor(color);
  if (!parsed) {
    return color;
  }
  const nextAlpha = Math.max(0, Math.min(1, parsed.a * alpha));
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${nextAlpha})`;
};

/** 读取当前 Yuna 主题色板（所有值均为具体色值，antd 派生 token 依赖真实颜色） */
export function readYunaAntdPalette(): YunaAntdPalette {
  const scheme = readDomColorScheme();
  const dark = scheme === 'dark';
  return {
    scheme,
    bg0: readCssVar('--void-bg-0', dark ? '#11171c' : '#e8edf5'),
    bg1: readCssVar('--void-bg-1', dark ? '#151c22' : '#f5f7fb'),
    bg2: readCssVar('--void-bg-2', dark ? '#1e2831' : '#edf2f8'),
    bg3: readCssVar('--void-bg-3', dark ? '#293743' : '#dfe6f0'),
    fg0: readCssVar('--void-fg-0', dark ? '#f3f7f8' : '#18202e'),
    fg1: readCssVar('--void-fg-1', dark ? '#ced7dc' : '#354055'),
    fg2: readCssVar('--void-fg-2', dark ? '#94a3af' : '#5f6d86'),
    fg3: readCssVar('--void-fg-3', dark ? '#657582' : '#8b98ad'),
    accent: readCssVar('--void-ring', dark ? '#37d6d4' : '#418eff'),
    success: readCssVar('--void-status-success', dark ? '#4ade80' : '#15803d'),
    warning: readCssVar('--void-status-warning', dark ? '#facc15' : '#a16207'),
    error: readCssVar('--void-status-error', dark ? '#f87171' : '#b91c1c'),
    onAccent: readCssVar('--void-on-accent', dark ? '#0b1116' : '#ffffff'),
    shadowCard: readCssVar(
      '--void-shadow-card',
      dark ? '0 20px 44px rgba(0, 0, 0, 0.26)' : '0 24px 72px rgba(24, 32, 46, 0.14)',
    ),
    shadowSoft: readCssVar(
      '--void-shadow-soft',
      dark
        ? 'inset 0 1px 0 rgba(243, 247, 248, 0.03)'
        : 'inset 0 1px 0 rgba(232, 237, 245, 0.94)',
    ),
    fontFamily: readCssVar('--void-ui-font-family', DEFAULT_FONT_FAMILY),
    fontFamilyCode: readCssVar('--void-code-font-family', DEFAULT_CODE_FONT_FAMILY),
  };
}

/** 构建 antd 主题配置（核心 token + 高频浮层/表单/数据组件） */
export function buildAntdThemeConfig(palette: YunaAntdPalette): ThemeConfig {
  const {
    scheme,
    bg0,
    bg1,
    bg2,
    bg3,
    fg0,
    fg1,
    fg2,
    fg3,
    accent,
    success,
    warning,
    error,
    onAccent,
  } = palette;
  const dark = scheme === 'dark';
  /** 常规描边 */
  const border = withAlpha(fg1, dark ? 0.16 : 0.2);
  /** 弱描边 */
  const borderSoft = withAlpha(fg1, dark ? 0.09 : 0.12);
  /** 主色浅底 */
  const accentSoft = withAlpha(accent, dark ? 0.14 : 0.1);
  /** 主色悬停浅底 */
  const accentSoftHover = withAlpha(accent, dark ? 0.2 : 0.16);
  /** 弹层主色描边 */
  const accentBorder = withAlpha(accent, dark ? 0.46 : 0.42);
  /** 输入聚焦光晕 */
  const focusRing = `0 0 0 2px ${withAlpha(accent, dark ? 0.18 : 0.16)}`;

  return {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: accent,
      colorInfo: accent,
      colorSuccess: success,
      colorWarning: warning,
      colorError: error,
      colorLink: accent,
      colorTextBase: fg0,
      colorBgBase: bg0,
      colorText: fg0,
      colorTextSecondary: fg1,
      colorTextTertiary: fg2,
      colorTextQuaternary: fg3,
      colorTextHeading: fg0,
      colorTextLabel: fg1,
      colorTextDescription: fg2,
      colorTextPlaceholder: withAlpha(fg2, 0.72),
      colorTextDisabled: withAlpha(fg2, 0.46),
      colorTextLightSolid: palette.onAccent,
      colorWhite: palette.onAccent,
      boxShadow: palette.shadowCard,
      boxShadowSecondary: palette.shadowCard,
      boxShadowTertiary: palette.shadowSoft,
      colorBgLayout: bg0,
      colorBgContainer: bg1,
      colorBgElevated: bg2,
      colorBgSpotlight: bg3,
      colorBgMask: withAlpha('#000000', dark ? 0.55 : 0.35),
      colorBgContainerDisabled: withAlpha(bg3, 0.62),
      colorBgTextHover: withAlpha(fg0, 0.06),
      colorBgTextActive: withAlpha(fg0, 0.1),
      colorBorder: border,
      colorBorderSecondary: borderSoft,
      colorBorderBg: bg1,
      colorSplit: withAlpha(fg1, dark ? 0.1 : 0.12),
      colorFill: withAlpha(fg0, 0.18),
      colorFillSecondary: withAlpha(fg0, 0.12),
      colorFillTertiary: withAlpha(fg0, 0.08),
      colorFillQuaternary: withAlpha(fg0, 0.05),
      colorFillAlter: withAlpha(fg0, 0.04),
      colorFillContent: withAlpha(fg0, 0.06),
      colorFillContentHover: withAlpha(fg0, 0.08),
      colorIcon: fg2,
      colorIconHover: fg0,
      colorHighlight: withAlpha(accent, dark ? 0.22 : 0.18),
      colorPrimaryBg: accentSoft,
      colorPrimaryBgHover: accentSoftHover,
      colorPrimaryBorder: accentBorder,
      colorPrimaryBorderHover: withAlpha(accent, dark ? 0.64 : 0.58),
      colorSuccessBg: withAlpha(success, dark ? 0.14 : 0.12),
      colorSuccessBorder: withAlpha(success, dark ? 0.36 : 0.3),
      colorWarningBg: withAlpha(warning, dark ? 0.14 : 0.12),
      colorWarningBorder: withAlpha(warning, dark ? 0.36 : 0.3),
      colorErrorBg: withAlpha(error, dark ? 0.14 : 0.12),
      colorErrorBorder: withAlpha(error, dark ? 0.36 : 0.3),
      colorInfoBg: accentSoft,
      colorInfoBorder: accentBorder,
      colorErrorOutline: withAlpha(error, dark ? 0.2 : 0.16),
      colorWarningOutline: withAlpha(warning, dark ? 0.2 : 0.16),
      controlOutline: withAlpha(accent, dark ? 0.22 : 0.18),
      controlItemBgHover: withAlpha(fg0, 0.08),
      controlItemBgActive: accentSoft,
      controlItemBgActiveHover: accentSoftHover,
      fontFamily: palette.fontFamily,
      fontFamilyCode: palette.fontFamilyCode,
    },
    components: {
      Button: {
        primaryShadow: 'none',
        defaultShadow: 'none',
        dangerShadow: 'none',
        defaultBg: bg2,
        defaultBorderColor: border,
        defaultColor: fg0,
        defaultHoverBg: bg3,
        defaultHoverBorderColor: accentBorder,
        defaultHoverColor: accent,
        defaultActiveBg: bg3,
        defaultActiveBorderColor: accent,
        defaultActiveColor: accent,
      },
      Input: {
        addonBg: bg2,
        hoverBorderColor: withAlpha(accent, dark ? 0.5 : 0.46),
        activeBorderColor: accent,
        activeShadow: focusRing,
        hoverBg: bg1,
        activeBg: bg1,
        errorActiveShadow: `0 0 0 2px ${withAlpha(error, dark ? 0.18 : 0.16)}`,
        warningActiveShadow: `0 0 0 2px ${withAlpha(warning, dark ? 0.18 : 0.16)}`,
      },
      Select: {
        selectorBg: bg1,
        optionSelectedBg: accentSoft,
        optionActiveBg: bg2,
        optionSelectedColor: fg0,
        optionSelectedFontWeight: 500,
        hoverBorderColor: withAlpha(accent, dark ? 0.5 : 0.46),
        activeBorderColor: accent,
        activeOutlineColor: withAlpha(accent, dark ? 0.2 : 0.18),
        clearBg: bg1,
        multipleItemBg: bg2,
        multipleItemBorderColor: borderSoft,
        multipleItemColorDisabled: fg3,
      },
      Cascader: {
        optionSelectedBg: accentSoft,
        optionSelectedColor: fg0,
      },
      TreeSelect: {
        nodeHoverBg: bg2,
        nodeSelectedBg: accentSoft,
        nodeSelectedColor: fg0,
      },
      InputNumber: {
        addonBg: bg2,
        hoverBorderColor: withAlpha(accent, dark ? 0.5 : 0.46),
        activeBorderColor: accent,
        activeShadow: focusRing,
        handleBg: bg2,
        handleActiveBg: bg3,
        filledHandleBg: bg2,
      },
      Switch: {
        handleBg: fg2,
        handleShadow: 'none',
      },
      Progress: {
        defaultColor: accent,
        remainingColor: bg3,
        circleTextColor: fg0,
      },
      Radio: {
        buttonBg: bg2,
        buttonCheckedBg: accentSoft,
        buttonColor: fg1,
        buttonSolidCheckedBg: accent,
        buttonSolidCheckedHoverBg: accent,
        buttonSolidCheckedColor: onAccent,
      },
      Slider: {
        railBg: bg3,
        railHoverBg: bg3,
        trackBg: accent,
        trackHoverBg: accent,
        handleColor: accent,
        handleActiveColor: accent,
        dotBorderColor: accent,
        dotActiveBorderColor: accent,
      },
      Upload: {
        actionsColor: accent,
      },
      Tree: {
        nodeHoverBg: bg2,
        nodeSelectedBg: accentSoft,
        nodeSelectedColor: fg0,
        directoryNodeSelectedBg: accent,
        directoryNodeSelectedColor: onAccent,
      },
      Collapse: {
        headerBg: bg1,
        contentBg: bg1,
      },
      Descriptions: {
        labelBg: bg2,
        titleColor: fg0,
        contentColor: fg1,
        extraColor: fg2,
      },
      Avatar: {
        groupBorderColor: bg1,
      },
      Notification: {
        progressBg: accent,
      },
      DatePicker: {
        cellHoverBg: bg2,
        cellActiveWithRangeBg: accentSoft,
        cellHoverWithRangeBg: accentSoft,
        activeBorderColor: accent,
        hoverBorderColor: withAlpha(accent, dark ? 0.5 : 0.46),
        activeShadow: focusRing,
      },
      Calendar: {
        fullBg: bg1,
        itemActiveBg: accentSoft,
      },
      Breadcrumb: {
        itemColor: fg2,
        lastItemColor: fg1,
        linkColor: fg2,
        linkHoverColor: accent,
        separatorColor: fg3,
      },
      Skeleton: {
        gradientFromColor: bg2,
        gradientToColor: bg3,
      },
      Table: {
        headerBg: bg2,
        headerColor: fg1,
        headerSortActiveBg: bg3,
        headerSortHoverBg: bg2,
        bodySortBg: bg1,
        rowHoverBg: bg2,
        rowSelectedBg: accentSoft,
        rowSelectedHoverBg: accentSoftHover,
        rowExpandedBg: bg2,
        borderColor: borderSoft,
        headerSplitColor: borderSoft,
        footerBg: bg1,
        footerColor: fg2,
      },
      Modal: {
        headerBg: bg1,
        contentBg: bg1,
        footerBg: bg1,
        titleColor: fg0,
      },
      Dropdown: {
        colorBgElevated: bg2,
      },
      Menu: {
        itemBg: bg2,
        itemHoverBg: bg3,
        subMenuItemBg: bg2,
        itemSelectedBg: accentSoft,
        itemColor: fg1,
        itemHoverColor: fg0,
        itemSelectedColor: accent,
      },
      Tabs: {
        cardBg: bg2,
        inkBarColor: accent,
        itemColor: fg2,
        itemActiveColor: accent,
        itemHoverColor: fg0,
        itemSelectedColor: fg0,
      },
      Segmented: {
        trackBg: bg2,
        itemColor: fg2,
        itemHoverColor: fg0,
        itemHoverBg: bg3,
        itemActiveBg: bg3,
        itemSelectedBg: bg1,
        itemSelectedColor: fg0,
      },
      Pagination: {
        itemBg: bg1,
        itemActiveBg: accentSoft,
        itemLinkBg: bg1,
        itemActiveBgDisabled: withAlpha(bg3, 0.6),
        itemInputBg: bg1,
      },
      Tooltip: {
        colorBgSpotlight: bg3,
        colorTextLightSolid: fg0,
      },
      Card: {
        headerBg: bg1,
      },
      Tag: {
        defaultBg: bg2,
        defaultColor: fg1,
      },
      Form: {
        labelColor: fg1,
      },
      Message: {
        contentBg: bg2,
      },
    },
  };
}

/** 读取当前主题并构建 antd 配置（App 挂载与主题变更时调用） */
export function readAntdThemeConfig(): ThemeConfig {
  return buildAntdThemeConfig(readYunaAntdPalette());
}
