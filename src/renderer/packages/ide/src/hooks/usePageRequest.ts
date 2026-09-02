/** ide 独立页面 — 分页请求 Hook */
import { useCallback, useMemo } from 'react';
import { Header } from '../consts/request';
import { currentPageOf, pageSizeOf, totalElementsOf } from '../utils/header';
import { trimConfigData } from '../utils/request';
import { ExtendedConfig, ExtendedOptions, useRequest } from './useRequest';
import { PageTypeProps } from '../../../../../main/utils/nodeServer/types';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;

/** 分页请求 Hook */
export const usePageRequest = <TResponse = object, TBody = null>(
  { headers, ...rest }: ExtendedConfig<TBody>,
  options?: ExtendedOptions,
) => {
  const [res, initFetch] = useRequest<TResponse, TBody>(
    {
      ...rest,
      headers: {
        [Header.Page]: DEFAULT_PAGE,
        [Header.Size]: DEFAULT_PAGE_SIZE,
        ...headers,
      },
    },
    options,
  );

  const current = currentPageOf(res.response) ?? 0;
  const pageSize = pageSizeOf(res.response) ?? DEFAULT_PAGE_SIZE;
  const total = totalElementsOf(res.response) ?? 0;

  const fetch = useCallback(
    (...fetchParams: Parameters<typeof initFetch>) => {
      const [fetchConfig, fetchOptions] = fetchParams;

      return initFetch(
        {
          headers: {
            ...fetchConfig?.headers,
            [Header.Page]:
              (fetchConfig?.data as PageTypeProps)?.page || DEFAULT_PAGE,
            [Header.Size]:
              (fetchConfig?.data as PageTypeProps)?.pageSize || pageSize,
          },
          ...trimConfigData(fetchConfig),
        },
        fetchOptions,
      );
    },
    [initFetch, pageSize],
  );

  const pagination = useMemo(
    () => ({ current, total, pageSize }),
    [current, pageSize, total],
  );

  return [{ ...res, pagination }, fetch] as const;
};
