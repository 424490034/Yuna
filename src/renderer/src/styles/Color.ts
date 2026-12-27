import { convertString } from '../utils/convertString';

export const WhiteColor = {
  VideoRightBackground: '#7c7c7c',
  VideoBackground: '#333',
  WhiteTextColor: '#606266',
  WhiteBorderColor: '#dcdfe6',
  White: '#ffffff',
  Black: '#000',
  Error: '#ff4d4f',
  Primary: '#2c68ff',
  PrimaryLight: 'rgba(44, 104, 255, 0.1)',
  PrimaryAlpha: 'rgba(44, 104, 255, 0.7)',
  // info 主色背景上的前景文字色（白色）
  TextOnPrimary: '#ffffff',
  TextPrimary: '#3f4349',
  TextDesc: '#BBBDC1',
  DisableColor: 'rgba(0,0,0,0.5)',
  DisableBackground: '#f5f5f5',
  TextPrimaryIcon: '#2c68ff',
  IconBackground: '#3f4349',
  IconColor: '#ffffff',
  TextColor: '#232630',
  CardBg: '#F7F8FD',

  MenuBackground: 'hsla(0, 0%, 100%, 0.5)',
  TextHoverColor: '#2c68ff',
  Transparent: 'rgba(0,0,0,0)',
  BorderBackground: '#CCC',
  BorderColor: '#e6e6e6',
  BorderColorTwo: 'rgba(5, 5, 5, 0.06)',
  MaxIcon: '#f9c047',
  CloseIcon: '#f96057',
  MinIcon: '#5ccf65',

  LayoutBorder: '#cddce6',
  LayoutContentBackground: '#ffffff',
  LayoutBackground: '#ffffff',
  LayoutBackdropBackground: 'rgba(230, 238, 239, 0.95)',
  LayoutBackdrop: 'blur(15px)',
  TextDarkGray: '#4C5564',
  TextGray: '#9CA3AF',
  BackgroundBlue: '#D9EDFF',
  // info 项目集页 Dropbox 风格浅蓝页面底色
  PageBackgroundBlue: '#EAF4FB',
  ActionsColor: '#2C68FF',
  Background: '#F7F8FD',
  BackgroundRed: '#FFCACE',
  TextRed: '#F52F3E',

  WinColor: 'var(--txt-col)',
  WinBackGround: 'var(--fakeMica)',
  WinBorderColor: 'var(--dsb-col)',
  TextSecondary: '#747C92',
  WhiteLucency: 'rgba(255,255,255,0.5)',
  // info 玻璃拟态卡片背景与边框
  GlassBackground: 'rgba(255, 255, 255, 0.55)',
  GlassBorder: 'rgba(255, 255, 255, 0.35)',
  // info 玻璃拟态卡片 hover 背景
  GlassHoverBackground: 'rgba(255, 255, 255, 0.75)',
  // info 成功状态标签背景
  SuccessBg: 'rgba(33, 201, 144, 0.12)',
  // info 链路追踪启用提示条（背景/文字）
  InfoBannerSuccessBg: 'rgba(33, 201, 144, 0.08)',
  InfoBannerSuccessText: '#1a7a5a',
  // info 链路追踪禁用提示条（背景/文字）
  InfoBannerDisabledBg: 'rgba(249, 96, 87, 0.06)',
  InfoBannerDisabledText: '#a52828',
  // info 静默状态标签背景
  MutedBg: 'rgba(156, 163, 175, 0.12)',
  // info 浮动卡片阴影
  CardShadow: 'rgba(0, 0, 0, 0.06)',
  CardHoverShadow: 'rgba(0, 0, 0, 0.1)',
  // info 浮层细滚动条（浅色主题）
  ScrollbarThumb: 'rgba(0, 0, 0, 0.16)',
  // info 浮层细滚动条悬停（浅色主题）
  ScrollbarThumbHover: 'rgba(0, 0, 0, 0.28)',
  // info 欢迎屏柔和渐变面板底（蓝 → 紫低饱和洗底，现代 AI 欢迎页风）
  WelcomePanelBackground:
    'linear-gradient(135deg, rgba(44, 104, 255, 0.10) 0%, rgba(124, 58, 237, 0.08) 48%, rgba(59, 130, 246, 0.05) 100%)',
  // info 欢迎屏品牌徽标渐变底
  WelcomeBrandBackground: 'linear-gradient(135deg, #2c68ff 0%, #7c3aed 100%)',
  // info 欢迎屏品牌徽标前景色
  WelcomeBrandInk: '#ffffff',
  InputBorder: '#F7F8FD',
  WhiteBg: '#FFF',
  GreenOne: '#21c990',
  Success: '#21c990',
  Warning: '#f9c047',

  // Browser colors
  BackgroundPrimary: '#ffffff',
  BackgroundSecondary: '#f8f9fa',
  BackgroundTransparent: 'transparent',
  BorderPrimary: '#e1e5e9',

  // info 待办池卡片状态颜色
  WaitDesign: 'rgb(64, 224, 195)',
  Analyse: 'rgb(93, 207, 255)',
  WaitDevelop: 'rgb(91, 226, 238)',
  Develop: 'rgb(86, 171, 251)',
  WaitTest: 'rgb(169, 224, 114)',
  Test: 'rgb(115, 216, 151)',
  WaitReceiving: 'rgb(244, 214, 109)',
  Receiving: 'rgb(170, 170, 170)',
  // info 待办池优先级卡片状态颜色
  PriorityMax: 'rgb(255, 117, 117)',
  PriorityHigher: 'rgb(255, 159, 115)',
  PriorityNormal: 'rgb(246, 198, 89)',
  PriorityLower: 'rgb(93, 207, 255)',
  PriorityMin: 'rgb(115, 216, 151)',
  Folder: '#f5c53f',
  EdgeChromeBackground: '#1c1f2a',
  EdgeToolbarBackground: '#2d3139',
  EdgePanelBackground: '#20242d',
  EdgeMenuBackground: '#1f232c',
  EdgeOverlayBackground: 'rgba(0, 0, 0, 0.28)',
  EdgeShadow: 'rgba(0, 0, 0, 0.35)',
  EdgeWhiteAlpha06: 'rgba(255, 255, 255, 0.06)',
  EdgeWhiteAlpha07: 'rgba(255, 255, 255, 0.07)',
  EdgeWhiteAlpha08: 'rgba(255, 255, 255, 0.08)',
  EdgeWhiteAlpha10: 'rgba(255, 255, 255, 0.1)',
  EdgeWhiteAlpha12: 'rgba(255, 255, 255, 0.12)',
  EdgeWhiteAlpha15: 'rgba(255, 255, 255, 0.15)',
  EdgeWhiteAlpha18: 'rgba(255, 255, 255, 0.18)',
  EdgeWhiteAlpha20: 'rgba(255, 255, 255, 0.2)',
  EdgeWhiteAlpha30: 'rgba(255, 255, 255, 0.3)',
  EdgeWhiteAlpha45: 'rgba(255, 255, 255, 0.45)',
  EdgeWhiteAlpha50: 'rgba(255, 255, 255, 0.5)',
  EdgeWhiteAlpha52: 'rgba(255, 255, 255, 0.52)',
  EdgeWhiteAlpha55: 'rgba(255, 255, 255, 0.55)',
  EdgeWhiteAlpha82: 'rgba(255, 255, 255, 0.82)',
  EdgeWhiteAlpha85: 'rgba(255, 255, 255, 0.85)',
  EdgeWhiteAlpha90: 'rgba(255, 255, 255, 0.9)',
  // info 文件浏览器选中态颜色系列（蓝色系）
  SelectionBackground: 'rgba(92, 166, 255, 0.28)',
  SelectionBorder: 'rgba(255, 255, 255, 0.32)',
  SelectionHoverBackground: 'rgba(92, 166, 255, 0.14)',
  SelectionStrong: 'rgba(92, 166, 255, 0.6)',
  BookmarkDrawerHeaderBackground: '#0f0f0f',
  BookmarkDrawerBackground: '#eef4ff',
  BookmarkDrawerListBackground: '#ffffff',
  BookmarkDrawerSearchBackground: '#ffffff',
  BookmarkDrawerIconBackground: '#f1f3f4',
  BookmarkDrawerIconSelectedBackground: '#dbe8ff',
  BookmarkDrawerTextPrimary: '#202124',
  BookmarkDrawerTextSecondary: '#5f6368',
  BookmarkDrawerDivider: '#edf0f2',
  BookmarkDrawerFocus: '#1a73e8',
  BookmarkDrawerFooterButtonBackground: '#dbe8ff',
  BookmarkDrawerHoverBackground: 'rgba(0, 0, 0, 0.06)',
  BookmarkDrawerActiveBackground: 'rgba(0, 0, 0, 0.1)',
  BookmarkDrawerMenuShadow: 'rgba(60, 64, 67, 0.18)',
  KKToolbarBackground: 'rgba(255, 255, 255, 0.85)',
  KKToolbarActive: 'rgba(255, 255, 255, 1)',
  KKModelIcon: '#666',
  ScreenshotsBorder: '#39f',
  ScreenshotsPoint: '#39f',

  // info TOTP 安全验证登录页颜色系列
  TotpBackground: '#0d1226',
  TotpBackgroundDeep: '#070a1a',
  TotpBackgroundGlow: 'rgba(44, 104, 255, 0.16)',
  TotpBackgroundGlowSecondary: 'rgba(124, 58, 237, 0.12)',
  TotpCardBackground: 'rgba(255, 255, 255, 0.06)',
  TotpCardBorder: 'rgba(255, 255, 255, 0.1)',
  TotpCardShadow: 'rgba(0, 0, 0, 0.45)',
  TotpTextPrimary: '#ffffff',
  TotpTextSecondary: 'rgba(255, 255, 255, 0.6)',
  TotpTextMuted: 'rgba(255, 255, 255, 0.38)',
  TotpInputBackground: 'rgba(255, 255, 255, 0.08)',
  TotpInputBorder: 'rgba(255, 255, 255, 0.14)',
  TotpInputFocusBorder: 'rgba(124, 168, 255, 0.9)',
  TotpInputFocusGlow: 'rgba(44, 104, 255, 0.28)',
  TotpPrimary: '#4f8cff',
  TotpPrimaryDark: '#2c68ff',
  TotpError: '#ff6b6b',
  TotpErrorBackground: 'rgba(255, 107, 107, 0.12)',
  TotpSuccess: '#4cd9a8',
  TotpAccent: '#8b5cf6',

  // info 涉密档案柜 · 牛皮纸地面色（浅色：暖米白纸基）
  DossierGround: '#F5EFE2',
  // info 涉密档案柜 · 档案纸卡背景色（浅色：纸面白）
  DossierBackground: '#FBF7EC',
  // info 涉密档案柜 · 档案纸边色（浅色：纸边米褐）
  DossierBorder: '#D9CFB8',
  // info 涉密档案柜 · 档案纸 hover 背景（浅色：纸面压痕）
  DossierHoverBackground: '#EFE7D2',
  // info 涉密档案柜 · 档案墨色（浅色：墨黑）
  DossierInk: '#2A2620',
  // info 涉密档案柜 · 机密红印章色（固定语义色，不随主题切换）
  StampRed: '#C0392B',
  // info 涉密档案柜 · 机密红印章底色（浅色：红印泥淡底）
  StampRedBg: 'rgba(192, 57, 43, 0.08)',
  // info 涉密档案柜 · 已批准绿印章底色（浅色）
  StampApprovedBg: 'rgba(33, 201, 144, 0.10)',
  // info 涉密档案柜 · 待签发橙印章底色（浅色）
  StampPendingBg: 'rgba(249, 192, 71, 0.12)',
  // info 设置页统一卡片表面（浅色）
  SettingsSurface: '#FFFFFF',
  // info 设置页弱化表面（浅色：输入框、悬停行、计数标签）
  SettingsSurfaceMuted: '#F4F6FA',
  // info 设置页边框（浅色）
  SettingsBorder: '#E2E6ED',
  // info 设置页次级文字（浅色）
  SettingsTextSecondary: '#5E6675',
  // info 设置页辅助文字（浅色）
  SettingsTextMuted: '#8A92A0',
  // info 设置页成功状态前景（浅色）
  SettingsSuccess: '#138A66',
  // info 设置页成功状态底色（浅色）
  SettingsSuccessBg: 'rgba(33, 201, 144, 0.12)',
  // info 设置页待处理状态前景（浅色）
  SettingsWarning: '#B26A00',
  // info 设置页待处理状态底色（浅色）
  SettingsWarningBg: 'rgba(249, 192, 71, 0.18)',
  // info 设置页主色浅底（浅色）
  SettingsPrimaryTint: '#EEF3FF',
};

export const DarkColor: Record<keyof typeof WhiteColor, string> = {
  Black: '#000',
  BorderColor: '#e6e6e6',
  BorderColorTwo: 'rgba(5, 5, 5, 0.06)',
  VideoRightBackground: '#7c7c7c',
  VideoBackground: '#333',
  WhiteBg: '#FFF',
  BorderBackground: '#CCC',
  InputBorder: '#F7F8FD',
  WhiteTextColor: '#606266',
  WhiteBorderColor: '#dcdfe6',
  White: '#ffffff',
  Error: '#ff4d4f',
  Primary: '#2c68ff',
  PrimaryLight: 'rgba(44, 104, 255, 0.1)',
  PrimaryAlpha: 'rgba(44, 104, 255, 0.7)',
  // info 主色背景上的前景文字色（白色）
  TextOnPrimary: '#ffffff',
  TextPrimary: '#ffffff',
  TextDesc: '#BBBDC1',
  DisableColor: 'rgba(0,0,0,0.5)',
  DisableBackground: '#f5f5f5',

  TextPrimaryIcon: '#2c68ff',
  IconBackground: '#ffffff',
  TextColor: '#ffffff',
  IconColor: '#3f4349',

  MenuBackground: 'hsla(0, 0%, 100%, 0.5)',
  TextHoverColor: '#232630',
  Transparent: 'rgba(0,0,0,0)',
  CardBg: '#F7F8FD',

  MaxIcon: '#f9c047',
  CloseIcon: '#f96057',
  MinIcon: '#5ccf65',

  LayoutBorder: '#ffffff',
  LayoutContentBackground: '#ffffff',
  LayoutBackground: '#000000',
  LayoutBackdropBackground: 'rgba(0, 27, 43, 0.9)',
  LayoutBackdrop: 'blur(15px)',
  TextDarkGray: '#4C5564',
  TextGray: '#9CA3AF',
  ActionsColor: '#2C68FF',
  BackgroundBlue: '#D9EDFF',
  // info 项目集页 Dropbox 风格浅蓝页面底色（深色）
  PageBackgroundBlue: 'rgba(44, 104, 255, 0.12)',
  Background: '#F7F8FD',
  BackgroundRed: '#FFCACE',
  TextRed: '#F52F3E',
  WinColor: 'var(--txt-col)',
  WinBackGround: 'var(--fakeMica)',
  WinBorderColor: 'var(--dsb-col)',
  TextSecondary: '#747C92',
  WhiteLucency: 'rgba(255,255,255,0.5)',
  // info 玻璃拟态卡片背景与边框
  GlassBackground: 'rgba(30, 30, 30, 0.55)',
  GlassBorder: 'rgba(255, 255, 255, 0.15)',
  // info 玻璃拟态卡片 hover 背景
  GlassHoverBackground: 'rgba(45, 45, 45, 0.7)',
  // info 成功状态标签背景
  SuccessBg: 'rgba(33, 201, 144, 0.12)',
  // info 链路追踪启用提示条（背景/文字）
  InfoBannerSuccessBg: 'rgba(33, 201, 144, 0.08)',
  InfoBannerSuccessText: '#1a7a5a',
  // info 链路追踪禁用提示条（背景/文字）
  InfoBannerDisabledBg: 'rgba(249, 96, 87, 0.06)',
  InfoBannerDisabledText: '#a52828',
  // info 静默状态标签背景
  MutedBg: 'rgba(156, 163, 175, 0.12)',
  // info 浮动卡片阴影
  CardShadow: 'rgba(0, 0, 0, 0.06)',
  CardHoverShadow: 'rgba(0, 0, 0, 0.1)',
  // info 浮层细滚动条（深色主题）
  ScrollbarThumb: 'rgba(255, 255, 255, 0.18)',
  // info 浮层细滚动条悬停（深色主题）
  ScrollbarThumbHover: 'rgba(255, 255, 255, 0.32)',
  GreenOne: '#21c990',
  Success: '#21c990',
  Warning: '#f9c047',

  // Browser colors
  BackgroundPrimary: '#1a1a1a',
  BackgroundSecondary: '#2d2d2d',
  BackgroundTransparent: 'transparent',
  BorderPrimary: '#404040',

  // info 待办池卡片状态颜色
  WaitDesign: 'rgb(64, 224, 195)',
  Analyse: 'rgb(93, 207, 255)',
  WaitDevelop: 'rgb(91, 226, 238)',
  Develop: 'rgb(86, 171, 251)',
  WaitTest: 'rgb(169, 224, 114)',
  Test: 'rgb(115, 216, 151)',
  WaitReceiving: 'rgb(244, 214, 109)',
  Receiving: 'rgb(170, 170, 170)',
  // info 待办池优先级卡片状态颜色
  PriorityMax: 'rgb(255, 117, 117)',
  PriorityHigher: 'rgb(255, 159, 115)',
  PriorityNormal: 'rgb(246, 198, 89)',
  PriorityLower: 'rgb(93, 207, 255)',
  PriorityMin: 'rgb(115, 216, 151)',
  Folder: '#f5c53f',
  EdgeChromeBackground: '#1c1f2a',
  EdgeToolbarBackground: '#2d3139',
  EdgePanelBackground: '#20242d',
  EdgeMenuBackground: '#1f232c',
  EdgeOverlayBackground: 'rgba(0, 0, 0, 0.28)',
  EdgeShadow: 'rgba(0, 0, 0, 0.35)',
  EdgeWhiteAlpha06: 'rgba(255, 255, 255, 0.06)',
  EdgeWhiteAlpha07: 'rgba(255, 255, 255, 0.07)',
  EdgeWhiteAlpha08: 'rgba(255, 255, 255, 0.08)',
  EdgeWhiteAlpha10: 'rgba(255, 255, 255, 0.1)',
  EdgeWhiteAlpha12: 'rgba(255, 255, 255, 0.12)',
  EdgeWhiteAlpha15: 'rgba(255, 255, 255, 0.15)',
  EdgeWhiteAlpha18: 'rgba(255, 255, 255, 0.18)',
  EdgeWhiteAlpha20: 'rgba(255, 255, 255, 0.2)',
  EdgeWhiteAlpha30: 'rgba(255, 255, 255, 0.3)',
  EdgeWhiteAlpha45: 'rgba(255, 255, 255, 0.45)',
  EdgeWhiteAlpha50: 'rgba(255, 255, 255, 0.5)',
  EdgeWhiteAlpha52: 'rgba(255, 255, 255, 0.52)',
  EdgeWhiteAlpha55: 'rgba(255, 255, 255, 0.55)',
  EdgeWhiteAlpha82: 'rgba(255, 255, 255, 0.82)',
  EdgeWhiteAlpha85: 'rgba(255, 255, 255, 0.85)',
  EdgeWhiteAlpha90: 'rgba(255, 255, 255, 0.9)',
  // info 文件浏览器选中态颜色系列（深色模式与浅色一致）
  SelectionBackground: 'rgba(92, 166, 255, 0.28)',
  SelectionBorder: 'rgba(255, 255, 255, 0.32)',
  SelectionHoverBackground: 'rgba(92, 166, 255, 0.14)',
  SelectionStrong: 'rgba(92, 166, 255, 0.6)',
  BookmarkDrawerHeaderBackground: '#0f0f0f',
  BookmarkDrawerBackground: '#eef4ff',
  BookmarkDrawerListBackground: '#ffffff',
  BookmarkDrawerSearchBackground: '#ffffff',
  BookmarkDrawerIconBackground: '#f1f3f4',
  BookmarkDrawerIconSelectedBackground: '#dbe8ff',
  BookmarkDrawerTextPrimary: '#202124',
  BookmarkDrawerTextSecondary: '#5f6368',
  BookmarkDrawerDivider: '#edf0f2',
  BookmarkDrawerFocus: '#1a73e8',
  BookmarkDrawerFooterButtonBackground: '#dbe8ff',
  BookmarkDrawerHoverBackground: 'rgba(0, 0, 0, 0.06)',
  BookmarkDrawerActiveBackground: 'rgba(0, 0, 0, 0.1)',
  BookmarkDrawerMenuShadow: 'rgba(60, 64, 67, 0.18)',
  KKToolbarBackground: 'rgba(255, 255, 255, 0.85)',
  KKToolbarActive: 'rgba(255, 255, 255, 1)',
  KKModelIcon: '#666',
  ScreenshotsBorder: '#39f',
  ScreenshotsPoint: '#39f',

  // info TOTP 安全验证登录页颜色系列（暗色同值，登录页本身固定深色氛围）
  TotpBackground: '#0d1226',
  TotpBackgroundDeep: '#070a1a',
  TotpBackgroundGlow: 'rgba(44, 104, 255, 0.16)',
  TotpBackgroundGlowSecondary: 'rgba(124, 58, 237, 0.12)',
  TotpCardBackground: 'rgba(255, 255, 255, 0.06)',
  TotpCardBorder: 'rgba(255, 255, 255, 0.1)',
  TotpCardShadow: 'rgba(0, 0, 0, 0.45)',
  TotpTextPrimary: '#ffffff',
  TotpTextSecondary: 'rgba(255, 255, 255, 0.6)',
  TotpTextMuted: 'rgba(255, 255, 255, 0.38)',
  TotpInputBackground: 'rgba(255, 255, 255, 0.08)',
  TotpInputBorder: 'rgba(255, 255, 255, 0.14)',
  TotpInputFocusBorder: 'rgba(124, 168, 255, 0.9)',
  TotpInputFocusGlow: 'rgba(44, 104, 255, 0.28)',
  TotpPrimary: '#4f8cff',
  TotpPrimaryDark: '#2c68ff',
  TotpError: '#ff6b6b',
  TotpErrorBackground: 'rgba(255, 107, 107, 0.12)',
  TotpSuccess: '#4cd9a8',
  TotpAccent: '#8b5cf6',

  // info 涉密档案柜 · 牛皮纸地面色（深色：深纤维纸基）
  DossierGround: '#211F1A',
  // info 涉密档案柜 · 档案纸卡背景色（深色：暗纸面）
  DossierBackground: '#2A2722',
  // info 涉密档案柜 · 档案纸边色（深色：纸边透光）
  DossierBorder: 'rgba(217, 207, 184, 0.22)',
  // info 涉密档案柜 · 档案纸 hover 背景（深色：纸面压痕）
  DossierHoverBackground: '#38352E',
  // info 涉密档案柜 · 档案墨色（深色：纸面墨色）
  DossierInk: '#E8E1D0',
  // info 涉密档案柜 · 机密红印章色（固定语义色，不随主题切换）
  StampRed: '#C0392B',
  // info 涉密档案柜 · 机密红印章底色（深色：红印泥淡底）
  StampRedBg: 'rgba(192, 57, 43, 0.14)',
  // info 涉密档案柜 · 已批准绿印章底色（深色）
  StampApprovedBg: 'rgba(33, 201, 144, 0.16)',
  // info 涉密档案柜 · 待签发橙印章底色（深色）
  StampPendingBg: 'rgba(249, 192, 71, 0.18)',
  // info 设置页统一卡片表面（深色）
  SettingsSurface: '#292B31',
  // info 设置页弱化表面（深色：输入框、悬停行、计数标签）
  SettingsSurfaceMuted: '#34373F',
  // info 设置页边框（深色）
  SettingsBorder: 'rgba(255, 255, 255, 0.12)',
  // info 设置页次级文字（深色）
  SettingsTextSecondary: '#B6BDCB',
  // info 设置页辅助文字（深色）
  SettingsTextMuted: '#8E96A5',
  // info 设置页成功状态前景（深色）
  SettingsSuccess: '#3DD6A3',
  // info 设置页成功状态底色（深色）
  SettingsSuccessBg: 'rgba(61, 214, 163, 0.16)',
  // info 设置页待处理状态前景（深色）
  SettingsWarning: '#F3C355',
  // info 设置页待处理状态底色（深色）
  SettingsWarningBg: 'rgba(243, 195, 85, 0.16)',
  // info 设置页主色浅底（深色）
  SettingsPrimaryTint: 'rgba(79, 140, 255, 0.18)',
  // info 欢迎屏渐变三件套（半透明洗底，深浅色底通用同值）
  WelcomePanelBackground:
    'linear-gradient(135deg, rgba(44, 104, 255, 0.10) 0%, rgba(124, 58, 237, 0.08) 48%, rgba(59, 130, 246, 0.05) 100%)',
  WelcomeBrandBackground: 'linear-gradient(135deg, #2c68ff 0%, #7c3aed 100%)',
  WelcomeBrandInk: '#ffffff',
};

/* 主题感知颜色映射，使用 TokenSync 同步的 CSS 变量实现深色/浅色自动切换 */
export const ThemeColor: Record<keyof typeof WhiteColor, string> = {
  /* 背景色 */
  White: 'hsl(var(--card))',
  Background: 'hsl(var(--background))',
  CardBg: 'hsl(var(--muted))',
  WhiteBg: 'hsl(var(--card))',
  BackgroundPrimary: 'hsl(var(--card))',
  BackgroundSecondary: 'hsl(var(--muted))',
  BackgroundTransparent: 'transparent',

  /* 文本色 */
  TextPrimary: 'hsl(var(--foreground))',
  TextDesc: 'hsl(var(--muted-foreground))',
  TextSecondary: 'hsl(var(--secondary-foreground))',
  TextColor: 'hsl(var(--foreground))',
  WhiteTextColor: 'hsl(var(--muted-foreground))',
  TextDarkGray: 'hsl(var(--muted-foreground))',
  TextGray: 'hsl(var(--muted-foreground))',
  TextRed: 'hsl(var(--destructive))',

  /* 边框色 */
  BorderColor: 'hsl(var(--border))',
  BorderColorTwo: 'hsl(var(--border))',
  BorderPrimary: 'hsl(var(--border))',
  WhiteBorderColor: 'hsl(var(--border))',
  BorderBackground: 'hsl(var(--border))',
  LayoutBorder: 'hsl(var(--border))',
  InputBorder: 'hsl(var(--muted))',

  /* 主色 */
  Primary: 'hsl(var(--primary))',
  PrimaryLight: 'hsl(var(--primary) / 0.1)',
  PrimaryAlpha: 'hsl(var(--primary) / 0.7)',
  // info 主色背景上的前景文字色（白色）
  TextOnPrimary: '#ffffff',
  TextPrimaryIcon: 'hsl(var(--primary))',
  TextHoverColor: 'hsl(var(--primary))',
  ActionsColor: 'hsl(var(--primary))',

  /* 错误/警告/成功色 */
  Error: 'hsl(var(--destructive))',
  BackgroundRed: 'hsl(var(--destructive) / 0.1)',
  BackgroundBlue: 'hsl(var(--primary) / 0.08)',
  // info 项目集页 Dropbox 风格浅蓝页面底色（主题感知）
  PageBackgroundBlue: 'hsl(var(--primary) / 0.08)',
  Warning: '#f9c047',
  Success: '#21c990',
  GreenOne: '#21c990',

  /* 图标色 */
  IconBackground: 'hsl(var(--foreground))',
  IconColor: 'hsl(var(--card))',

  /* 交互色 */
  MenuBackground: 'hsl(var(--card) / 0.5)',
  WhiteLucency: 'hsl(var(--card) / 0.5)',
  // info 玻璃拟态卡片背景与边框
  GlassBackground: 'hsl(var(--card) / 0.55)',
  GlassBorder: 'hsl(var(--border) / 0.5)',
  // info 玻璃拟态卡片 hover 背景
  GlassHoverBackground: 'hsl(var(--card) / 0.8)',
  // info 成功状态标签背景
  SuccessBg: 'hsl(var(--success) / 0.12)',
  // info 链路追踪启用提示条（背景/文字）
  InfoBannerSuccessBg: 'hsl(var(--success) / 0.08)',
  InfoBannerSuccessText: 'hsl(var(--success))',
  // info 链路追踪禁用提示条（背景/文字）
  InfoBannerDisabledBg: 'hsl(var(--destructive) / 0.06)',
  InfoBannerDisabledText: 'hsl(var(--destructive))',
  // info 静默状态标签背景
  MutedBg: 'hsl(var(--muted-foreground) / 0.12)',
  // info 浮动卡片阴影
  CardShadow: 'rgba(0, 0, 0, 0.06)',
  CardHoverShadow: 'rgba(0, 0, 0, 0.1)',
  // info 浮层细滚动条（主题感知）
  ScrollbarThumb: 'hsl(var(--foreground) / 0.16)',
  // info 浮层细滚动条悬停（主题感知）
  ScrollbarThumbHover: 'hsl(var(--foreground) / 0.28)',
  DisableColor: 'hsl(var(--foreground) / 0.5)',
  DisableBackground: 'hsl(var(--muted))',
  Transparent: 'transparent',

  /* 布局色 */
  LayoutContentBackground: 'hsl(var(--card))',
  LayoutBackground: 'hsl(var(--card))',
  LayoutBackdropBackground: 'hsl(var(--background) / 0.95)',
  LayoutBackdrop: 'blur(15px)',

  /* 窗口控制色 */
  MaxIcon: '#f9c047',
  CloseIcon: '#f96057',
  MinIcon: '#5ccf65',

  /* 系统变量 */
  WinColor: 'var(--txt-col)',
  WinBackGround: 'var(--fakeMica)',
  WinBorderColor: 'var(--dsb-col)',

  /* 视频色 */
  VideoRightBackground: '#7c7c7c',
  VideoBackground: '#333',
  Black: '#000',

  /* 待办池状态色 */
  WaitDesign: 'rgb(64, 224, 195)',
  Analyse: 'rgb(93, 207, 255)',
  WaitDevelop: 'rgb(91, 226, 238)',
  Develop: 'rgb(86, 171, 251)',
  WaitTest: 'rgb(169, 224, 114)',
  Test: 'rgb(115, 216, 151)',
  WaitReceiving: 'rgb(244, 214, 109)',
  Receiving: 'rgb(170, 170, 170)',
  PriorityMax: 'rgb(255, 117, 117)',
  PriorityHigher: 'rgb(255, 159, 115)',
  PriorityNormal: 'rgb(246, 198, 89)',
  PriorityLower: 'rgb(93, 207, 255)',
  PriorityMin: 'rgb(115, 216, 151)',
  Folder: '#f5c53f',
  EdgeChromeBackground: '#1c1f2a',
  EdgeToolbarBackground: '#2d3139',
  EdgePanelBackground: '#20242d',
  EdgeMenuBackground: '#1f232c',
  EdgeOverlayBackground: 'rgba(0, 0, 0, 0.28)',
  EdgeShadow: 'rgba(0, 0, 0, 0.35)',
  EdgeWhiteAlpha06: 'rgba(255, 255, 255, 0.06)',
  EdgeWhiteAlpha07: 'rgba(255, 255, 255, 0.07)',
  EdgeWhiteAlpha08: 'rgba(255, 255, 255, 0.08)',
  EdgeWhiteAlpha10: 'rgba(255, 255, 255, 0.1)',
  EdgeWhiteAlpha12: 'rgba(255, 255, 255, 0.12)',
  EdgeWhiteAlpha15: 'rgba(255, 255, 255, 0.15)',
  EdgeWhiteAlpha18: 'rgba(255, 255, 255, 0.18)',
  EdgeWhiteAlpha20: 'rgba(255, 255, 255, 0.2)',
  EdgeWhiteAlpha30: 'rgba(255, 255, 255, 0.3)',
  EdgeWhiteAlpha45: 'rgba(255, 255, 255, 0.45)',
  EdgeWhiteAlpha50: 'rgba(255, 255, 255, 0.5)',
  EdgeWhiteAlpha52: 'rgba(255, 255, 255, 0.52)',
  EdgeWhiteAlpha55: 'rgba(255, 255, 255, 0.55)',
  EdgeWhiteAlpha82: 'rgba(255, 255, 255, 0.82)',
  EdgeWhiteAlpha85: 'rgba(255, 255, 255, 0.85)',
  EdgeWhiteAlpha90: 'rgba(255, 255, 255, 0.9)',
  // info 文件浏览器选中态颜色系列（主题感知：跟随主色变量）
  SelectionBackground: 'hsl(var(--primary) / 0.28)',
  SelectionBorder: 'hsl(var(--card) / 0.32)',
  SelectionHoverBackground: 'hsl(var(--primary) / 0.14)',
  SelectionStrong: 'hsl(var(--primary) / 0.6)',
  BookmarkDrawerHeaderBackground: '#0f0f0f',
  BookmarkDrawerBackground: '#eef4ff',
  BookmarkDrawerListBackground: '#ffffff',
  BookmarkDrawerSearchBackground: '#ffffff',
  BookmarkDrawerIconBackground: '#f1f3f4',
  BookmarkDrawerIconSelectedBackground: '#dbe8ff',
  BookmarkDrawerTextPrimary: '#202124',
  BookmarkDrawerTextSecondary: '#5f6368',
  BookmarkDrawerDivider: '#edf0f2',
  BookmarkDrawerFocus: '#1a73e8',
  BookmarkDrawerFooterButtonBackground: '#dbe8ff',
  BookmarkDrawerHoverBackground: 'rgba(0, 0, 0, 0.06)',
  BookmarkDrawerActiveBackground: 'rgba(0, 0, 0, 0.1)',
  BookmarkDrawerMenuShadow: 'rgba(60, 64, 67, 0.18)',
  KKToolbarBackground: 'rgba(255, 255, 255, 0.85)',
  KKToolbarActive: 'rgba(255, 255, 255, 1)',
  KKModelIcon: '#666',
  ScreenshotsBorder: '#39f',
  ScreenshotsPoint: '#39f',

  /* TOTP 安全验证登录页颜色系列（固定深色氛围，不随主题切换） */
  TotpBackground: '#0d1226',
  TotpBackgroundDeep: '#070a1a',
  TotpBackgroundGlow: 'rgba(44, 104, 255, 0.16)',
  TotpBackgroundGlowSecondary: 'rgba(124, 58, 237, 0.12)',
  TotpCardBackground: 'rgba(255, 255, 255, 0.06)',
  TotpCardBorder: 'rgba(255, 255, 255, 0.1)',
  TotpCardShadow: 'rgba(0, 0, 0, 0.45)',
  TotpTextPrimary: '#ffffff',
  TotpTextSecondary: 'rgba(255, 255, 255, 0.6)',
  TotpTextMuted: 'rgba(255, 255, 255, 0.38)',
  TotpInputBackground: 'rgba(255, 255, 255, 0.08)',
  TotpInputBorder: 'rgba(255, 255, 255, 0.14)',
  TotpInputFocusBorder: 'rgba(124, 168, 255, 0.9)',
  TotpInputFocusGlow: 'rgba(44, 104, 255, 0.28)',
  TotpPrimary: '#4f8cff',
  TotpPrimaryDark: '#2c68ff',
  TotpError: '#ff6b6b',
  TotpErrorBackground: 'rgba(255, 107, 107, 0.12)',
  TotpSuccess: '#4cd9a8',
  TotpAccent: '#8b5cf6',

  // info 涉密档案柜 · 牛皮纸地面色（主题感知 CSS 变量，由 getAllColorRegister 注册）
  DossierGround: 'var(--dossier-ground)',
  // info 涉密档案柜 · 档案纸卡背景色（主题感知 CSS 变量）
  DossierBackground: 'var(--dossier-background)',
  // info 涉密档案柜 · 档案纸边色（主题感知 CSS 变量）
  DossierBorder: 'var(--dossier-border)',
  // info 涉密档案柜 · 档案纸 hover 背景（主题感知 CSS 变量）
  DossierHoverBackground: 'var(--dossier-hover-background)',
  // info 涉密档案柜 · 档案墨色（主题感知 CSS 变量）
  DossierInk: 'var(--dossier-ink)',
  // info 涉密档案柜 · 机密红印章色（固定语义色，不随主题切换）
  StampRed: '#C0392B',
  // info 涉密档案柜 · 机密红印章底色（主题感知 CSS 变量）
  StampRedBg: 'var(--stamp-red-bg)',
  // info 涉密档案柜 · 已批准绿印章底色（主题感知 CSS 变量）
  StampApprovedBg: 'var(--stamp-approved-bg)',
  // info 涉密档案柜 · 待签发橙印章底色（主题感知 CSS 变量）
  StampPendingBg: 'var(--stamp-pending-bg)',
  // info 设置页统一卡片表面（主题感知 CSS 变量）
  SettingsSurface: 'hsl(var(--card))',
  // info 设置页弱化表面（主题感知 CSS 变量）
  SettingsSurfaceMuted: 'hsl(var(--muted))',
  // info 设置页边框（主题感知 CSS 变量）
  SettingsBorder: 'hsl(var(--border))',
  // info 设置页次级文字（主题感知 CSS 变量）
  SettingsTextSecondary: 'hsl(var(--muted-foreground))',
  // info 设置页辅助文字（主题感知 CSS 变量）
  SettingsTextMuted: 'hsl(var(--muted-foreground))',
  // info 设置页成功状态前景（主题感知 CSS 变量）
  SettingsSuccess: 'hsl(var(--success))',
  // info 设置页成功状态底色（主题感知 CSS 变量）
  SettingsSuccessBg: 'hsl(var(--success) / 0.12)',
  // info 设置页待处理状态前景（主题感知 CSS 变量）
  SettingsWarning: '#f9c047',
  // info 设置页待处理状态底色（主题感知 CSS 变量）
  SettingsWarningBg: 'hsl(var(--warning) / 0.18)',
  // info 设置页主色浅底（主题感知 CSS 变量）
  SettingsPrimaryTint: 'hsl(var(--primary) / 0.1)',
  // info 欢迎屏渐变三件套（半透明洗底，主题切换下同样成立）
  WelcomePanelBackground:
    'linear-gradient(135deg, rgba(44, 104, 255, 0.10) 0%, rgba(124, 58, 237, 0.08) 48%, rgba(59, 130, 246, 0.05) 100%)',
  WelcomeBrandBackground: 'linear-gradient(135deg, #2c68ff 0%, #7c3aed 100%)',
  WelcomeBrandInk: '#ffffff',
};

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

export const Color: Record<keyof typeof WhiteColor, string> = colorFormat();
