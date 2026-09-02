/** ide 独立页面 — 主题常量 */
import { DarkColor, WhiteColor } from '../styles/Color';

/** 主题模式枚举 */
export enum Theme {
  Dark = 'dark',
  White = 'white',
}

/** 主题色板类型 */
export type ThemeColor = typeof DarkColor | typeof WhiteColor;

/** 主题色板映射类型 */
export type ThemeColorHandOutType = Record<Theme, ThemeColor>;

/** 主题类名映射 */
export const ThemeClassNameHandout: Record<Theme, string> = {
  [Theme.Dark]: 'theme-dark',
  [Theme.White]: 'theme-white',
};

/** 主题色板分发 */
export const ThemeColorHandOut = {
  [Theme.Dark]: DarkColor,
  [Theme.White]: WhiteColor,
};
