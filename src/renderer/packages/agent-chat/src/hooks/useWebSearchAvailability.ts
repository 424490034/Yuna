// info 联网搜索入口可用性：已开启且存在启用且已填 Key 的搜索源
import { useEffect, useMemo, useRef } from 'react';
import { useWebSearchConfigQuery, type WebSearchStoreConfig } from '../apis/builtinTools';

// info 联网搜索配置变更事件（保存成功后由设置面板派发）
export const WEB_SEARCH_CONFIG_CHANGED_EVENT = 'yuna:web-search-config-changed';

/** 通知联网搜索配置已变更，触发入口可用性重算 */
export function notifyWebSearchConfigChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WEB_SEARCH_CONFIG_CHANGED_EVENT));
}

/** 判定是否展示联网搜索入口：已开启且存在启用且已填 Key 的搜索源 */
export function isWebSearchAvailable(config: WebSearchStoreConfig | undefined): boolean {
  if (config?.enabled !== true) return false;
  return (config.providers ?? []).some(
    (provider) =>
      provider.type === 'search' &&
      provider.enabled !== false &&
      typeof provider.apiKey === 'string' &&
      provider.apiKey.trim().length > 0,
  );
}

// info 入口可用性结果
export interface WebSearchAvailabilityResult {
  // info 是否展示联网搜索入口
  available: boolean;
  // info 配置是否已加载（首帧未加载时按不可用处理，避免入口闪现）
  loaded: boolean;
}

/** 读取联网搜索配置并派生入口可用性（窗口聚焦/配置变更时重取，不轮询） */
export function useWebSearchAvailability(): WebSearchAvailabilityResult {
  // info 配置查询（挂载即拉取一次）
  const [res, refetch] = useWebSearchConfigQuery();
  // info refetch 引用镜像，事件监听只注册一次
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  useEffect(() => {
    /** 重取联网搜索配置（失败静默，保持当前可用性） */
    const handleRefresh = (): void => {
      void refetchRef.current().catch(() => undefined);
    };
    window.addEventListener('focus', handleRefresh);
    window.addEventListener(WEB_SEARCH_CONFIG_CHANGED_EVENT, handleRefresh);
    return () => {
      window.removeEventListener('focus', handleRefresh);
      window.removeEventListener(WEB_SEARCH_CONFIG_CHANGED_EVENT, handleRefresh);
    };
  }, []);

  // info 服务端配置
  const config = res.data?.data;
  // info 入口可用性（配置引用变化时重算）
  const available = useMemo(() => isWebSearchAvailable(config), [config]);
  return { available, loaded: res.data !== undefined };
}
