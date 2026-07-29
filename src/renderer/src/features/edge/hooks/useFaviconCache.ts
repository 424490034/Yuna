import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSocketContext } from '../../../providers/socket';
import {
  useEdgeFaviconQuery,
  useEdgeFaviconRefresh,
} from '../../../apis/edge/faviconCache';
import type {
  EdgeFaviconFetchFailedEvent,
  EdgeFaviconUpdatedEvent,
} from '../../../../../main/utils/nodeServer/types/edge/faviconCache';
import { FaviconEventName } from '../consts/favicon';
import { normalizePageUrl } from '../utils/urlUtils';

// info useFaviconCache 返回值
interface UseFaviconCacheResult {
  // info 数据 URL(命中缓存时返回 data:mime;base64,... )
  dataUrl: string | null;
  // info 是否正在加载
  loading: boolean;
  // info 错误信息
  error: string | null;
}

// info 单 URL Favicon 缓存订阅 Hook
export const useFaviconCache = (
  pageUrl: string,
  options: { autoRefresh?: boolean; hintFaviconUrl?: string } = {},
): UseFaviconCacheResult => {
  const { autoRefresh = true, hintFaviconUrl } = options;

  // info 缓存命中数据
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // info 规范化 URL
  const normalizedUrl = useMemo(() => normalizePageUrl(pageUrl), [pageUrl]);

  // info 接口实例(使用 manual 模式)
  const [, queryFavicon] = useEdgeFaviconQuery();
  const [, refreshFavicon] = useEdgeFaviconRefresh();

  // info 接口实例 ref(避免 useCallback 依赖不稳定导致 useEffect 死循环)
  const queryFaviconRef = useRef(queryFavicon);
  queryFaviconRef.current = queryFavicon;
  const refreshFaviconRef = useRef(refreshFavicon);
  refreshFaviconRef.current = refreshFavicon;

  // info Socket 订阅
  const { subscribe, unsubscribe } = useSocketContext();

  // info 缓存最新 URL 到 ref,避免 useEffect 依赖变化导致重订阅
  const normalizedUrlRef = useRef(normalizedUrl);
  normalizedUrlRef.current = normalizedUrl;

  // info 缓存 autoRefresh 和 hintFaviconUrl 到 ref,避免 queryCache 重建
  const autoRefreshRef = useRef(autoRefresh);
  autoRefreshRef.current = autoRefresh;
  const hintFaviconUrlRef = useRef(hintFaviconUrl);
  hintFaviconUrlRef.current = hintFaviconUrl;

  // info 正在请求的 URL 标记(避免同一 URL 重复触发请求)
  const requestingUrlRef = useRef<string | null>(null);

  // info Socket 事件回调(订阅 favicon 更新事件)
  const handleUpdated = useCallback(
    (payload: EdgeFaviconUpdatedEvent) => {
      if (!payload) {
        return;
      }

      const currentUrl = normalizedUrlRef.current;
      const eventUrl = normalizePageUrl(payload.pageUrl);

      if (eventUrl !== currentUrl) {
        return;
      }

      if (payload.dataUrl) {
        setDataUrl(payload.dataUrl);
        setError(null);
      }

      // info 请求已完成,清空请求标记
      requestingUrlRef.current = null;
      setLoading(false);
    },
    [],
  );

  // info Socket 事件回调(订阅 favicon 抓取失败事件,避免 loading 永久卡住)
  const handleFetchFailed = useCallback(
    (payload: EdgeFaviconFetchFailedEvent) => {
      if (!payload) {
        return;
      }

      const currentUrl = normalizedUrlRef.current;
      const eventUrl = normalizePageUrl(payload.pageUrl);

      if (eventUrl !== currentUrl) {
        return;
      }

      setError(payload.error || 'EDGE_FAVICON_FETCH_FAILED');
      // info 请求已完成,清空请求标记
      requestingUrlRef.current = null;
      setLoading(false);
    },
    [],
  );

  // info 主动查询缓存(通过 ref 调用,避免依赖变化导致 useEffect 重触发)
  const queryCacheRef = useRef<() => Promise<void>>(undefined);

  queryCacheRef.current = async () => {
    const currentUrl = normalizedUrlRef.current;

    // info 同一 URL 正在请求中则跳过,避免死循环
    if (!currentUrl || requestingUrlRef.current === currentUrl) {
      return;
    }

    requestingUrlRef.current = currentUrl;
    setLoading(true);
    setError(null);

    try {
      const response = await queryFaviconRef.current({ data: { pageUrl: currentUrl } });
      const cached = response.data.data;

      if (cached?.dataUrl) {
        setDataUrl(cached.dataUrl);
        setLoading(false);
        requestingUrlRef.current = null;
        return;
      }

      // info 未命中,触发后端抓取
      if (autoRefreshRef.current) {
        await refreshFaviconRef.current({
          data: { pageUrl: currentUrl, hintFaviconUrl: hintFaviconUrlRef.current },
        });
        // info loading 状态等待 Socket 事件或后续查询结束
        return;
      }

      setLoading(false);
    } catch (err) {
      setError((err as Error).message || '查询失败');
      setLoading(false);
      requestingUrlRef.current = null;
    }
  };

  // info URL 变化时重新查询(仅依赖 normalizedUrl,避免 queryCache 重建导致死循环)
  useEffect(() => {
    if (!normalizedUrl) {
      return;
    }

    // info 重置请求标记,允许新 URL 触发请求
    requestingUrlRef.current = null;
    void queryCacheRef.current?.();
  }, [normalizedUrl]);

  // info 订阅 Socket 更新和失败事件(只订阅一次,事件内通过 ref 比对 URL)
  useEffect(() => {
    subscribe<EdgeFaviconUpdatedEvent>(FaviconEventName.Updated, handleUpdated);
    subscribe<EdgeFaviconFetchFailedEvent>(FaviconEventName.FetchFailed, handleFetchFailed);

    return () => {
      unsubscribe<EdgeFaviconUpdatedEvent>(FaviconEventName.Updated, handleUpdated);
      unsubscribe<EdgeFaviconFetchFailedEvent>(FaviconEventName.FetchFailed, handleFetchFailed);
    };
  }, [handleUpdated, handleFetchFailed, subscribe, unsubscribe]);

  return useMemo(
    () => ({ dataUrl, loading, error }),
    [dataUrl, loading, error],
  );
};
