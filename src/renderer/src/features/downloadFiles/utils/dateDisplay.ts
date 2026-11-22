/** 日期显示模式 */
export type DateDisplayMode = 'absolute' | 'relative';

/** 当前日期显示模式 */
let currentDateDisplayMode: DateDisplayMode = 'absolute';

/**
 * 设置日期显示模式
 * @param mode 显示模式
 */
export const setDateDisplayMode = (mode: DateDisplayMode): void => {
  currentDateDisplayMode = mode;
};

/**
 * 读取日期显示模式
 * @returns 显示模式
 */
export const getDateDisplayMode = (): DateDisplayMode =>
  currentDateDisplayMode;
