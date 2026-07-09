/* eslint-disable no-console */
import { AxiosResponse } from 'axios';
import { axiosInstance } from '../../setupAxios';

/* eslint-disable @typescript-eslint/no-shadow */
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

export const getRequestBody = <T, R>(res?: AxiosResponse<T, R>) => {
  return res?.data ? getPreviousRequestBody(res?.data) : undefined;
};

function getValueByCur<T>(fn: (param: T) => T, cur: NonNullable<T>) {
  const valueTypeActionMap = {
    string: (cur: T) => `${cur}`.trim(),
    object: () => fn(cur),
  };
  const func = valueTypeActionMap[typeof cur as 'string' | 'object'];
  return func ? func(cur) : cur;
}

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

export const request = axiosInstance;
