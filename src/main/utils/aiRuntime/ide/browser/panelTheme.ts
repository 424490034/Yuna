// info 侧栏面板主题解析：由 IDE 外观配置（colorMode/强调色/背景/前景）解析明暗与令牌覆写

/** 面板主题 */
export interface PanelTheme {
  /** 明暗模式 */
  mode: 'light' | 'dark';
  /** 强调色覆写（可选） */
  accent?: string;
  /** 背景色覆写（可选） */
  background?: string;
  /** 前景色覆写（可选） */
  foreground?: string;
}

/**
 * 解析面板主题
 * @param input 外观配置与系统明暗
 * @returns 面板主题
 */
export function resolvePanelTheme(input: {
  colorMode?: unknown;
  accentColor?: unknown;
  backgroundColor?: unknown;
  foregroundColor?: unknown;
  systemDark: boolean;
}): PanelTheme {
  const mode =
    input.colorMode === 'light' || input.colorMode === 'dark'
      ? input.colorMode
      : input.systemDark
        ? 'dark'
        : 'light';
  const theme: PanelTheme = { mode };
  if (typeof input.accentColor === 'string' && input.accentColor.trim().length > 0) {
    theme.accent = input.accentColor.trim();
  }
  if (typeof input.backgroundColor === 'string' && input.backgroundColor.trim().length > 0) {
    theme.background = input.backgroundColor.trim();
  }
  if (typeof input.foregroundColor === 'string' && input.foregroundColor.trim().length > 0) {
    theme.foreground = input.foregroundColor.trim();
  }
  return theme;
}
