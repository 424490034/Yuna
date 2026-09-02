/* eslint-disable no-console */
/** ide 独立页面 — 请求工具函数 */
import { AxiosResponse } from 'axios';
import { axiosInstance } from '../config/setupAxios';

/** 从字符串数据中解析请求体 */
export const getPreviousRequestBody = <T>(data?: T) => {
  if (!data || typeof data !== 'string') {
    return null;
  }

  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
};

/** 从响应数据中解析请求体 */
export const getRequestBody = <T, R>(res?: AxiosResponse<T, R>) => {
  return res?.data ? getPreviousRequestBody(res?.data) : undefined;
};

/** 按类型递归裁剪值 */
function getValueByCur<T>(fn: (param: T) => T, cur: NonNullable<T>) {
  const valueTypeActionMap = {
    string: (cur: T) => `${cur}`.trim(),
    object: () => fn(cur),
  };
  const func = valueTypeActionMap[typeof cur as 'string' | 'object'];
  return func ? func(cur) : cur;
}

/** 递归裁剪对象/数组中的字符串空格 */
export const trimConfigData = <T>(data: T): T => {
  if (!data) {
    return data;
  }

  if (Array.isArray(data)) {
    return data.reduce(
      (pre, cur) => [...pre, getValueByCur(trimConfigData, cur)],
      [] as unknown as T,
    );
  }

  if (!Array.isArray(data)) {
    return Object.entries(data).reduce(
      (pre, [key, value]) => ({
        ...pre,
        [key]: getValueByCur(trimConfigData, value as NonNullable<T>),
      }),
      {} as T,
    );
  }
  return data;
};

/** 请求实例 */
export const request = axiosInstance;
