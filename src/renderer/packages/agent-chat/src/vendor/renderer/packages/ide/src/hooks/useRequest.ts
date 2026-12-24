/** ide 独立页面 — 请求 Hook（基于 axios-hooks 封装） */
import axios, { AxiosPromise, AxiosRequestConfig, AxiosResponse } from 'axios';
import useAxios, { Options, RefetchOptions, ResponseValues } from 'axios-hooks';
import { useCallback, useMemo, useRef } from 'react';
import { ErrorMessageRecord } from '../consts/errors';
import { StorageKey } from '../consts/storage';
import { ResponseError } from '../types';
import { getPreviousRequestBody, trimConfigData } from '../utils/request';
import { Storage } from '../utils/storage';
// 不在此处做 debounce，调用方如需防抖请自行在调用站点处理

/** 已有错误码类型 */
type ExistedErrorCode = keyof typeof ErrorMessageRecord;

/** 基础请求配置 */
type BaseConfig<TBody> = AxiosRequestConfig<TBody>;
/** 扩展请求配置，支持静默错误码 */
export type ExtendedConfig<TBody> = BaseConfig<TBody> & {
  errorsToSilent?: ExistedErrorCode[];
};

/** 扩展选项 */
type ExtraOptions = {
  withAuth?: boolean;
  trimSpaces?: boolean;
};
/* 从 Options 中移除 debounce，确保 axios-hooks 返回直接的 refetch */
export type ExtendedOptions = Omit<Options, 'debounce'> & ExtraOptions;

/** 扩展响应值，附带 requestBody */
export type ExtendedResponseValues<TResponse, TBody, TError> = ResponseValues<
  TResponse,
  TBody,
  TError
> & { requestBody: TBody };

/** useRequest 返回值元组 */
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

/** 通用请求 Hook */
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

  /* 用 ref 镜像最新请求体：fetch 内部读取 ref，避免 fetch 依赖 requestBody */
  const requestBodyRef = useRef(requestBody);
  requestBodyRef.current = requestBody;

  /* 最近一次成功响应，取消请求时兜底返回 */
  const lastResponseRef = useRef<AxiosResponse<TResponse> | undefined>(undefined);
  lastResponseRef.current = res.response;

  /* 直接调用 initFetch，不做 debounce，取消类错误视为正常流程 */
  const fetch: (
    config?: AxiosRequestConfig<TBody>,
    options?: RefetchOptions,
  ) => AxiosPromise<TResponse> = useCallback(
    (cfg?: AxiosRequestConfig<TBody>, newOptions?: RefetchOptions) => {
      const { headers: newHeader, ...rest } = (cfg ??
        {}) as AxiosRequestConfig<TBody>;
      const body = requestBodyRef.current;

      const requestPromise = initFetch(
        {
          data: trimSpaces ? trimConfigData(body) : body,
          ...(trimSpaces ? trimConfigData(rest) : rest),
          headers: { ...(withAuth && getAuthHeader()), ...(newHeader ?? {}) },
        },
        newOptions,
      );

      const resultPromise = requestPromise.then(
        (response) => response,
        (error: unknown) => {
          if (
            axios.isCancel(error) ||
            (error as { code?: string })?.code === 'ERR_CANCELED'
          ) {
            return lastResponseRef.current as AxiosResponse<TResponse>;
          }

          throw error;
        },
      );

      /* 附加空处理：防止调用方丢弃返回的 Promise 时产生未处理的拒绝 */
      void resultPromise.catch(() => {});

      return resultPromise;
    },
    [initFetch, withAuth, trimSpaces],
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
