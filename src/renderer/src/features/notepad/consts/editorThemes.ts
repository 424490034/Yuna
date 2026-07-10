/**
 * Notepad 编辑器主题配色定义
 *
 * 三种主题：浅灰卡片（默认）、深色主题、暖色柔和
 * 每个主题包含 Markdown 页面所有元素的颜色令牌，
 * 供 NotepadThemeProvider 注入到 styled-components ThemeProvider。
 */

/** 主题标识 */
export type NotepadThemeName = 'light-card' | 'dark' | 'warm';

/** Monaco Editor 内置主题名映射 */
export const MONACO_THEME_MAP: Record<NotepadThemeName, string> = {
  'light-card': 'vs',
  dark: 'vs-dark',
  warm: 'vs',
};

/** 编辑器主题色值接口 */
export interface NotepadThemeColors {
  /** 页面背景 */
  pageBg: string;
  /** 卡片/块背景（编辑块和预览块的背景） */
  cardBg: string;
  /** 卡片边框 */
  cardBorder: string;
  /** 编辑态激活边框色 */
  editActiveBorder: string;
  /** 编辑态背景高亮 */
  editActiveBg: string;
  /** 预览块悬停背景 */
  previewHoverBg: string;
  /** 主要文字色 */
  textPrimary: string;
  /** 次要文字色 */
  textSecondary: string;

  /* ---- Markdown 预览元素 ---- */

  /** 标题文字色 */
  headingText: string;
  /** 行内代码背景 */
  inlineCodeBg: string;
  /** 行内代码文字色 */
  inlineCodeText: string;
  /** 代码块背景 */
  codeBlockBg: string;
  /** 代码块边框 */
  codeBlockBorder: string;
  /** 引用块左边框色 */
  blockquoteBorder: string;
  /** 引用块背景 */
  blockquoteBg: string;
  /** 引用块文字色 */
  blockquoteText: string;
  /** 表格边框 */
  tableBorder: string;
  /** 表格表头背景 */
  tableHeaderBg: string;
  /** 表格行背景 */
  tableRowBg: string;
  /** 表格交替行背景 */
  tableRowAltBg: string;
  /** 链接色 */
  linkColor: string;
  /** 分隔线色 */
  hrColor: string;

  /* ---- 目录侧边栏 ---- */
  /** 目录面板背景 */
  outlineBg: string;
  /** 目录面板边框 */
  outlineBorder: string;
  /** 目录项文字色 */
  outlineText: string;
  /** 目录项悬停背景 */
  outlineHoverBg: string;
  /** 当前激活目录项文字色 */
  outlineActiveText: string;
  /** 当前激活目录项背景 */
  outlineActiveBg: string;
}

/** 浅灰卡片主题（默认） */
export const LIGHT_CARD_THEME: NotepadThemeColors = {
  pageBg: '#f0f2f5',
  cardBg: '#ffffff',
  cardBorder: '#e8e8e8',
  editActiveBorder: '#2c68ff',
  editActiveBg: '#f5f7ff',
  previewHoverBg: '#f0f0f0',
  textPrimary: '#1f1f1f',
  textSecondary: '#5f5f5f',

  headingText: '#1a1a1a',
  inlineCodeBg: '#f5f5f5',
  inlineCodeText: '#d63384',
  codeBlockBg: '#f8f9fa',
  codeBlockBorder: '#e8e8e8',
  blockquoteBorder: '#2c68ff',
  blockquoteBg: '#f8f9ff',
  blockquoteText: '#5f5f5f',
  tableBorder: '#e0e0e0',
  tableHeaderBg: '#f5f5f5',
  tableRowBg: '#ffffff',
  tableRowAltBg: '#fafafa',
  linkColor: '#2c68ff',
  hrColor: '#e0e0e0',

  outlineBg: '#fafafa',
  outlineBorder: '#e8e8e8',
  outlineText: '#8c8c8c',
  outlineHoverBg: '#f0f0f0',
  outlineActiveText: '#2c68ff',
  outlineActiveBg: '#f0f5ff',
};

/** 深色主题 */
export const DARK_THEME: NotepadThemeColors = {
  pageBg: '#1e1e1e',
  cardBg: '#2d2d2d',
  cardBorder: '#404040',
  editActiveBorder: '#569cd6',
  editActiveBg: '#2a2d3a',
  previewHoverBg: '#383838',
  textPrimary: '#d4d4d4',
  textSecondary: '#808080',

  headingText: '#e0e0e0',
  inlineCodeBg: '#3a3a3a',
  inlineCodeText: '#ce9178',
  codeBlockBg: '#252526',
  codeBlockBorder: '#404040',
  blockquoteBorder: '#569cd6',
  blockquoteBg: '#2a2d3a',
  blockquoteText: '#9e9e9e',
  tableBorder: '#404040',
  tableHeaderBg: '#333333',
  tableRowBg: '#2d2d2d',
  tableRowAltBg: '#323232',
  linkColor: '#569cd6',
  hrColor: '#404040',

  outlineBg: '#252526',
  outlineBorder: '#404040',
  outlineText: '#808080',
  outlineHoverBg: '#383838',
  outlineActiveText: '#569cd6',
  outlineActiveBg: '#2a2d3a',
};

/** 暖色柔和主题 */
export const WARM_THEME: NotepadThemeColors = {
  pageBg: '#faf6f0',
  cardBg: '#fefcf8',
  cardBorder: '#f0e8d8',
  editActiveBorder: '#d4a574',
  editActiveBg: '#fdf6ee',
  previewHoverBg: '#f5efe6',
  textPrimary: '#3d3229',
  textSecondary: '#8c7a6b',

  headingText: '#2d241c',
  inlineCodeBg: '#f5efe6',
  inlineCodeText: '#b87333',
  codeBlockBg: '#f8f4ee',
  codeBlockBorder: '#e8ddcc',
  blockquoteBorder: '#d4a574',
  blockquoteBg: '#f8f1e8',
  blockquoteText: '#7a6b5e',
  tableBorder: '#e8ddcc',
  tableHeaderBg: '#f5efe6',
  tableRowBg: '#fefcf8',
  tableRowAltBg: '#faf5ed',
  linkColor: '#b87333',
  hrColor: '#e8ddcc',

  outlineBg: '#f8f4ee',
  outlineBorder: '#e8ddcc',
  outlineText: '#a09080',
  outlineHoverBg: '#f0e8dc',
  outlineActiveText: '#b87333',
  outlineActiveBg: '#f5efe6',
};

/** 主题名称映射（用于菜单显示） */
export const THEME_LABEL_MAP: Record<NotepadThemeName, string> = {
  'light-card': '浅灰卡片',
  dark: '深色主题',
  warm: '暖色柔和',
};

/** 获取主题色值 */
export const getThemeColors = (name: NotepadThemeName): NotepadThemeColors => {
  switch (name) {
    case 'dark':
      return DARK_THEME;
    case 'warm':
      return WARM_THEME;
    case 'light-card':
    default:
      return LIGHT_CARD_THEME;
  }
};
