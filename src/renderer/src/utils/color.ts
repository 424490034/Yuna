import {
  Theme,
  ThemeClassNameHandout,
  ThemeColor,
  ThemeColorHandOut,
} from '../consts/theme';

import { convertString } from './convertString';

type FormatEnumType = {
  [name: string]: string;
};

export function colorFormat(
  themeEnum: FormatEnumType
): Record<keyof typeof themeEnum, string> {
  const themeKeys = Object.keys(themeEnum);

  return themeKeys.reduce(
    (pre, cur) => ({
      ...pre,
      [cur]: `var(${convertString(cur, '--')})`,
    }),
    {}
  ) as Record<keyof typeof themeEnum, string>;
}

export function globalColorRegister(
  themeEnum: FormatEnumType,
  themeColor: ThemeColor
): string {
  const themeKeys = Object.keys(themeEnum);

  return themeKeys.reduce(
    (pre, cur) =>
      `${pre}
      ${themeEnum[cur]}: ${themeColor[cur as keyof typeof themeColor]};`,
    ''
  );
}

export function getAllColorRegister() {
  const themeKeys = Object.values(Theme);

  return themeKeys.reduce((pre, cur) => {
    const className = ThemeClassNameHandout[cur as Theme];

    const themeColor = ThemeColorHandOut[cur as Theme];

    const registerGlobalColorName = Object.keys(themeColor).reduce(
      (all, newKey) => ({
        ...all,
        [newKey]: convertString(newKey, '--'),
      }),
      {}
    );
    return `
    ${pre}
    &.${className} {
      ${globalColorRegister(registerGlobalColorName, themeColor)}
    }
    `;
  }, '');
}
