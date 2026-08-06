// info 搜索引擎配置 hook
// info 调用 /ai/web-search/get-config 获取搜索引擎配置

import { useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

export interface WebSearchProvider {
  id: string;
  name: string;
  enabled: boolean;
}

interface WebSearchConfigResponse {
  enabled?: boolean;
  providers?: WebSearchProvider[];
  error?: string;
}

export function useWebSearchProviders(): {
  providers: WebSearchProvider[];
  isConfigured: boolean;
  isLoading: boolean;
} {
  const [res, run] = useRequest<WebSearchConfigResponse>({
    url: NodeIPCServerUrl.WebSearchGetConfig,
    method: 'post',
  });
  const [providers, setProviders] = useState<WebSearchProvider[]>([]);

  useEffect(() => {
    let cancelled = false;
    run().then((axiosRes) => {
      if (!cancelled && axiosRes?.data) {
        const data = axiosRes.data;
        setProviders(data.providers ?? []);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isConfigured = providers.some((p) => p.enabled);

  return { providers, isConfigured, isLoading: res?.loading ?? false };
}