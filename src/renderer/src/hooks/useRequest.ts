import axios, { AxiosPromise, AxiosRequestConfig, AxiosResponse } from 'axios';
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
  /* 保存 Hook 级请求头，手动 refetch 时不能丢失 */
  const headersRef = useRef(headers);
  headersRef.current = headers;

  /* 从上次响应中提取请求体，供 result.requestBody 使用 */
  const requestBody = useMemo(() => {
    const newRequestBody = getPreviousRequestBody(res.response?.config?.data);
    return newRequestBody ?? (initialRequestBody.current as TBody);
  }, [res]);

  /* 用 ref 镜像最新请求体：fetch 内部读取 ref，避免 fetch 依赖 requestBody。
   * requestBody 依赖 res（axios-hooks 每次请求完成后引用必变），
   * 若 fetch 依赖 requestBody 会导致 run/fetch 每次请求后重建；
   * 调用方将 run 放入 useEffect 依赖并调用时，将形成"请求 → run 变 → effect 重跑 → 再请求"死循环。
   * 优化后：配置不变时 run/fetch 引用稳定，可安全放入 effect 依赖。 */
  const requestBodyRef = useRef(requestBody);
  requestBodyRef.current = requestBody;

  /* 最近一次成功响应，取消请求时兜底返回，避免调用方 await 后解构崩溃 */
  const lastResponseRef = useRef<AxiosResponse<TResponse> | undefined>(undefined);
  lastResponseRef.current = res.response;

  /* 直接调用 initFetch，不做 debounce，避免组件卸载时 Promise 永不 resolve。
   * 取消类错误（组件卸载自动取消 / 新请求取代旧请求）视为正常流程：
   * 优先返回上次成功响应，无历史响应时返回 undefined，
   * 避免调用方产生未处理的 Promise 拒绝（控制台报错 / 误弹错误提示）。 */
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
          headers: {
            ...(withAuth && getAuthHeader()),
            ...(headersRef.current ?? {}),
            ...(newHeader ?? {}),
          },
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

      /* 附加空处理：防止调用方丢弃返回的 Promise（fire-and-forget）时产生未处理的拒绝 */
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
