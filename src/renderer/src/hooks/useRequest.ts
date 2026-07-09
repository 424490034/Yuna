import { AxiosPromise, AxiosRequestConfig } from 'axios';
import useAxios, { Options, RefetchOptions, ResponseValues } from 'axios-hooks';
import { useCallback, useMemo, useRef } from 'react';
import { ErrorMessageRecord } from '../consts/errors';
import { StorageKey } from '../consts/storage';
import { ResponseError } from '../types';
import { getPreviousRequestBody, trimConfigData } from '../utils/request';
import { Storage } from '../utils/storage';
// 不在此处做 debounce，调用方如需防抖请自行在调用站点处理

type ExistedErrorCode = keyof typeof ErrorMessageRecord;

type BaseConfig<TBody> = AxiosRequestConfig<TBody>;
export type ExtendedConfig<TBody> = BaseConfig<TBody> & {
  errorsToSilent?: ExistedErrorCode[];
};

type ExtraOptions = {
  withAuth?: boolean;
  trimSpaces?: boolean;
};
/* 从 Options 中移除 debounce，确保 axios-hooks 返回直接的 refetch */
export type ExtendedOptions = Omit<Options, 'debounce'> & ExtraOptions;

export type ExtendedResponseValues<TResponse, TBody, TError> = ResponseValues<
  TResponse,
  TBody,
  TError
> & { requestBody: TBody };

type ExtendedUseAxiosResult<TResponse, TBody, TError> = [
  ExtendedResponseValues<TResponse, TBody, TError>,
  (
    config?: AxiosRequestConfig<TBody>,
    options?: RefetchOptions,
  ) => AxiosPromise<TResponse>,
  () => void,
];

/* 获取认证头信息 */
const getAuthHeader = () => ({
  token: Storage.get<string>(StorageKey.Token),
});

export const useRequest = <
  TResponse = object,
  TBody = null,
  TError = ResponseError,
>(
  { headers, ...restConfig }: ExtendedConfig<TBody>,
  { withAuth = true, trimSpaces = false, ...options }: ExtendedOptions = {},
): ExtendedUseAxiosResult<TResponse, TBody, TError> => {
  const [res, initFetch, cancel] = useAxios<TResponse, TBody, TError>(
    {
      ...restConfig,
      headers: { ...(withAuth && getAuthHeader()), ...headers },
    },
    options,
  );
  /* 保存初始请求体，用于 requestBody 计算 */
  const initialRequestBody = useRef(restConfig?.data);

  /* 从上次响应中提取请求体，供 result.requestBody 使用 */
  const requestBody = useMemo(() => {
    const newRequestBody = getPreviousRequestBody(res.response?.config?.data);
    return newRequestBody ?? (initialRequestBody.current as TBody);
  }, [res]);

  /* 直接调用 initFetch，不做 debounce，避免组件卸载时 Promise 永不 resolve */
  const fetch: (
    config?: AxiosRequestConfig<TBody>,
    options?: RefetchOptions,
  ) => AxiosPromise<TResponse> = useCallback(
    (cfg?: AxiosRequestConfig<TBody>, newOptions?: RefetchOptions) => {
      const { headers: newHeader, ...rest } = (cfg ??
        {}) as AxiosRequestConfig<TBody>;

      return initFetch(
        {
          data: trimSpaces ? trimConfigData(requestBody) : requestBody,
          ...(trimSpaces ? trimConfigData(rest) : rest),
          headers: { ...(withAuth && getAuthHeader()), ...(newHeader ?? {}) },
        },
        newOptions,
      );
    },
    [initFetch, requestBody, withAuth, trimSpaces],
  );

  /* 组装返回结果，包含 requestBody */
  const result = useMemo(() => {
    return {
      ...res,
      requestBody,
      data: res?.data,
    };
  }, [requestBody, res]);

  return [result, fetch, cancel];
};
