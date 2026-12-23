/**
 * ide 独立页面设计令牌 — 颜色
 * 与 src/renderer/src 无关，采用自身语义化色板，统一在此维护
 */
import { convertString } from '../utils/convertString';

/** 浅色主题色板 */
export const WhiteColor = {
  /** 主色 */
  Primary: '#2c68ff',
  /** 主色浅底 */
  PrimaryLight: 'rgba(44, 104, 255, 0.1)',
  /** 主色半透明 */
  PrimaryAlpha: 'rgba(44, 104, 255, 0.7)',
  /** 主色上的前景文字色 */
  TextOnPrimary: '#ffffff',
  /** 页面背景 */
  Background: '#ffffff',
  /** 卡片/面板背景 */
  CardBg: '#f7f8fd',
  /** 主文字色 */
  TextPrimary: '#232630',
  /** 次级文字色 */
  TextSecondary: '#747c92',
  /** 弱化文字色 */
  TextDesc: '#BBBdC1',
  /** 边框色 */
  BorderColor: '#e6e6e6',
  /** 错误色 */
  Error: '#ff4d4f',
  /** 成功色 */
  Success: '#21c990',
  /** 警告色 */
  Warning: '#f9c047',
  /** 透明 */
  Transparent: 'rgba(0,0,0,0)',
  /** 纯白 */
  White: '#ffffff',
  /** 纯黑 */
  Black: '#000000',
  /** 树/列表悬停底色（--vscode-list.hoverBackground，Dark+/Light Modern 默认） */
  ListHover: '#f2f2f2',
  /** 树/列表激活（键盘焦点）选中底色（--vscode-list.activeSelectionBackground） */
  ListActiveSelection: '#e8e8e8',
  /** 树/列表激活选中前景（--vscode-list.activeSelectionForeground） */
  ListActiveSelectionFg: '#000000',
  /** 树/列表焦点描边（--vscode-list.focusOutline → focusBorder） */
  ListFocusOutline: '#005fb8',
  /** 树/列表失焦选中底色（--vscode-list.inactiveSelectionBackground） */
  ListInactiveSelection: '#e4e6f1',
  /** 树/列表弱化前景（--vscode-list.deemphasizedForeground，压缩链前段） */
  ListDeemphasizedForeground: '#8e8e90',
  /** 树缩进引导线描边（--vscode-tree.indentGuidesStroke） */
  TreeIndentGuideStroke: '#a9a9a9',
  /** 树缩进引导线非活动色（--vscode-tree.inactiveIndentGuidesStroke 默认 #a9a9a966） */
  TreeIndentGuideInactive: 'rgba(169, 169, 169, 0.4)',
  /** 工具栏/操作项悬停底色（--vscode-toolbar.hoverBackground，Light Modern 默认） */
  ToolbarHover: 'rgba(184, 184, 184, 0.31)',
  /** 滚动条滑块（--vscode-scrollbarSlider.background，Light Modern 默认） */
  ScrollbarSlider: 'rgba(100, 100, 100, 0.4)',
  /** 滚动条滑块悬停（--vscode-scrollbarSlider.hoverBackground） */
  ScrollbarSliderHover: 'rgba(100, 100, 100, 0.7)',
  /** 滚动条滑块激活（--vscode-scrollbarSlider.activeBackground） */
  ScrollbarSliderActive: 'rgba(191, 191, 191, 0.4)',
  /** 文件图标前景（--vscode-icon.foreground，Light Modern 默认） */
  IconForeground: '#424242',
  /** 输入框底色（--vscode-input.background，Light Modern 默认） */
  InputBackground: '#ffffff',
  /** 输入框前景（--vscode-input.foreground，Light Modern 默认） */
  InputForeground: '#3b3b3b',
  /** 输入框边框（--vscode-input.border，Light Modern 默认） */
  InputBorder: '#cecece',
  /** git 修改态前景（--vscode-gitDecoration.modifiedResourceForeground） */
  GitModified: '#895503',
  /** git 新增态前景（--vscode-gitDecoration.addedResourceForeground） */
  GitAdded: '#587c0c',
  /** git 删除态前景（--vscode-gitDecoration.deletedResourceForeground） */
  GitDeleted: '#ad0707',
  /** git 未跟踪态前景（--vscode-gitDecoration.untrackedResourceForeground） */
  GitUntracked: '#007100',
  /** git 冲突态前景（--vscode-gitDecoration.conflictingResourceForeground） */
  GitConflict: '#ad0707',
  /** git 忽略态前景（--vscode-gitDecoration.ignoredResourceForeground） */
  GitIgnored: '#8e8e90',
  /** 内联输入错误边框（--vscode-inputValidation.errorBorder） */
  InputValidationError: '#be1100',
  /** 徽标底色（--vscode-badge.background，Light Modern 覆盖值） */
  BadgeBg: '#cccccc',
  /** 徽标前景（--vscode-badge.foreground，Light Modern 覆盖值） */
  BadgeFg: '#3b3b3b',
  /** 右键菜单背景（--vscode-menu.background = dropdown.background 浅色默认） */
  MenuBackground: '#ffffff',
  /** 右键菜单前景（--vscode-menu.foreground = dropdown.foreground → foreground 浅色默认） */
  MenuForeground: '#3b3b3b',
  /** 右键菜单边框（--vscode-menu.border，Light Modern 覆盖值） */
  MenuBorder: '#cecece',
  /** 右键菜单悬停/选中底色（--vscode-menu.selectionBackground，Light Modern 覆盖值） */
  MenuSelectionBackground: '#005fb8',
  /** 右键菜单选中前景（--vscode-menu.selectionForeground → list.activeSelectionForeground 默认） */
  MenuSelectionFg: '#ffffff',
  /** 右键菜单分隔线（--vscode-menu.separatorBackground = foreground 20% 透明默认） */
  MenuSeparatorBackground: 'rgba(59, 59, 59, 0.2)',
  /** 右键菜单禁用项前景（--vscode-disabledForeground 默认） */
  MenuDisabledForeground: '#c2c2c2',
} as const;

/** 深色主题色板 */
export const DarkColor: Record<keyof typeof WhiteColor, string> = {
  Primary: '#4f8cff',
  PrimaryLight: 'rgba(79, 140, 255, 0.16)',
  PrimaryAlpha: 'rgba(79, 140, 255, 0.7)',
  TextOnPrimary: '#ffffff',
  Background: '#1e1f22',
  CardBg: '#2a2b2f',
  TextPrimary: '#e6e6e6',
  TextSecondary: '#9ca3af',
  TextDesc: '#6b7280',
  BorderColor: '#3f4145',
  Error: '#ff6b6b',
  Success: '#4cd9a8',
  Warning: '#f9c047',
  Transparent: 'rgba(0,0,0,0)',
  White: '#ffffff',
  Black: '#000000',
  /** 树/列表悬停底色（--vscode-list.hoverBackground，Dark+ 默认） */
  ListHover: '#2a2d2e',
  /** 树/列表激活（键盘焦点）选中底色（--vscode-list.activeSelectionBackground） */
  ListActiveSelection: '#04395e',
  /** 树/列表激活选中前景（--vscode-list.activeSelectionForeground） */
  ListActiveSelectionFg: '#ffffff',
  /** 树/列表焦点描边（--vscode-list.focusOutline → focusBorder） */
  ListFocusOutline: '#007fd4',
  /** 树/列表失焦选中底色（--vscode-list.inactiveSelectionBackground） */
  ListInactiveSelection: '#37373d',
  /** 树/列表弱化前景（--vscode-list.deemphasizedForeground，压缩链前段） */
  ListDeemphasizedForeground: '#8c8c8c',
  /** 树缩进引导线描边（--vscode-tree.indentGuidesStroke） */
  TreeIndentGuideStroke: '#585858',
  /** 树缩进引导线非活动色（--vscode-tree.inactiveIndentGuidesStroke 默认 #a9a9a966） */
  TreeIndentGuideInactive: 'rgba(169, 169, 169, 0.4)',
  /** 工具栏/操作项悬停底色（--vscode-toolbar.hoverBackground，Dark+ 默认） */
  ToolbarHover: 'rgba(90, 93, 94, 0.31)',
  /** 滚动条滑块（--vscode-scrollbarSlider.background，Dark+ 默认） */
  ScrollbarSlider: 'rgba(121, 121, 121, 0.4)',
  /** 滚动条滑块悬停（--vscode-scrollbarSlider.hoverBackground） */
  ScrollbarSliderHover: 'rgba(100, 100, 100, 0.7)',
  /** 滚动条滑块激活（--vscode-scrollbarSlider.activeBackground） */
  ScrollbarSliderActive: 'rgba(191, 191, 191, 0.4)',
  /** 文件图标前景（--vscode-icon.foreground，Dark+ 默认） */
  IconForeground: '#c5c5c5',
  /** 输入框底色（--vscode-input.background，Dark+ 默认） */
  InputBackground: '#3c3c3c',
  /** 输入框前景（--vscode-input.foreground，Dark+ 默认） */
  InputForeground: '#cccccc',
  /** 输入框边框（--vscode-input.border，Dark+ 默认） */
  InputBorder: '#3c3c3c',
  /** git 修改态前景（--vscode-gitDecoration.modifiedResourceForeground） */
  GitModified: '#e2c08d',
  /** git 新增态前景（--vscode-gitDecoration.addedResourceForeground） */
  GitAdded: '#81b88b',
  /** git 删除态前景（--vscode-gitDecoration.deletedResourceForeground） */
  GitDeleted: '#c74e39',
  /** git 未跟踪态前景（--vscode-gitDecoration.untrackedResourceForeground） */
  GitUntracked: '#73c991',
  /** git 冲突态前景（--vscode-gitDecoration.conflictingResourceForeground） */
  GitConflict: '#e4676b',
  /** git 忽略态前景（--vscode-gitDecoration.ignoredResourceForeground） */
  GitIgnored: '#8c8c8c',
  /** 内联输入错误边框（--vscode-inputValidation.errorBorder） */
  InputValidationError: '#be1100',
  /** 徽标底色（--vscode-badge.background，Dark+ 默认） */
  BadgeBg: '#4d4d4d',
  /** 徽标前景（--vscode-badge.foreground，Dark+ 默认） */
  BadgeFg: '#ffffff',
  /** 右键菜单背景（--vscode-menu.background，Dark+ 覆盖值） */
  MenuBackground: '#252526',
  /** 右键菜单前景（--vscode-menu.foreground，Dark+ 覆盖值） */
  MenuForeground: '#cccccc',
  /** 右键菜单边框（--vscode-menu.border，Dark+ 覆盖值） */
  MenuBorder: '#454545',
  /** 右键菜单悬停/选中底色（--vscode-menu.selectionBackground，Dark Modern 覆盖值） */
  MenuSelectionBackground: '#0078d4',
  /** 右键菜单选中前景（--vscode-menu.selectionForeground → list.activeSelectionForeground 默认） */
  MenuSelectionFg: '#ffffff',
  /** 右键菜单分隔线（--vscode-menu.separatorBackground，Dark+ 覆盖值） */
  MenuSeparatorBackground: '#454545',
  /** 右键菜单禁用项前景（--vscode-disabledForeground 默认） */
  MenuDisabledForeground: '#808080',
};

/**
 * 将颜色令牌转为 CSS 变量引用
 * 由 Main 层 getAllColorRegister 注入主题变量后，组件通过 var() 跟随主题切换
 */
export function colorFormat(): Record<keyof typeof WhiteColor, string> {
  const themeKeys = Object.keys(WhiteColor);

  return themeKeys.reduce(
    (pre, cur) => ({
      ...pre,
      [cur]: `var(${convertString(cur, '--')})`,
    }),
    {},
  ) as Record<keyof typeof WhiteColor, string>;
}

/** 统一导出的颜色入口（CSS 变量引用，随主题切换） */
export const Color: Record<keyof typeof WhiteColor, string> = colorFormat();
