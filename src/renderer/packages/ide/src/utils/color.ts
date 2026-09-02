/** ide 独立页面 — 主题色 CSS 变量注册工具 */
import {
  Theme,
  ThemeClassNameHandout,
  ThemeColor,
  ThemeColorHandOut,
} from '../consts/theme';

import { convertString } from './convertString';

/** 颜色映射类型 */
type FormatEnumType = {
  [name: string]: string;
};

/** 将颜色枚举转为 CSS 变量引用 */
export function colorFormat(
  themeEnum: FormatEnumType,
): Record<keyof typeof themeEnum, string> {
  const themeKeys = Object.keys(themeEnum);

  return themeKeys.reduce(
    (pre, cur) => ({
      ...pre,
      [cur]: `var(${convertString(cur, '--')})`,
    }),
    {},
  ) as Record<keyof typeof themeEnum, string>;
}

/** 生成单个主题的 CSS 变量声明 */
export function globalColorRegister(
  themeEnum: FormatEnumType,
  themeColor: ThemeColor,
): string {
  const themeKeys = Object.keys(themeEnum);

  return themeKeys.reduce(
    (pre, cur) =>
      `${pre}
      ${themeEnum[cur]}: ${themeColor[cur as keyof typeof themeColor]};`,
    '',
  );
}

/** 生成全部主题的 CSS 变量注册块（用于主题根节点 className 注入） */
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
      {},
    );
    return `
    ${pre}
    &.${className} {
      ${globalColorRegister(registerGlobalColorName, themeColor)}
    }
    `;
  }, '');
}
