import { DarkColor, WhiteColor } from '../styles/Color';

export enum Theme {
  Dark = 'dark',
  White = 'white',
}

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

export type ThemeColorHandOutType = Record<Theme, ThemeColor>;

export const ThemeClassNameHandout: Record<Theme, string> = {
  [Theme.Dark]: 'theme-dark',
  [Theme.White]: 'theme-white',
};

export const ThemeColorHandOut = {
  [Theme.Dark]: DarkColor,
  [Theme.White]: WhiteColor,
};
