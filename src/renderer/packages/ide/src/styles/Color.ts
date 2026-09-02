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
