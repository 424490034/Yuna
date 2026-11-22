import { useCallback, useState } from 'react';
import { t } from '../../../i18n';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useRemoteMarketplace,
  type RemoteMarketplaceController,
} from './useRemoteMarketplace';

/** 插件页刷新控制参数 */
interface UsePluginsRefreshOptions {
  /** 刷新插件列表 */
  refetch: () => Promise<unknown>;
  /** 刷新插件市场 */
  refetchMarket: () => Promise<unknown>;
  /** 刷新诊断快照 */
  refetchDiagnostics: () => Promise<unknown>;
}

/** 插件页刷新控制结果 */
export interface PluginsRefreshController {
  /** 是否正在刷新插件 */
  refreshing: boolean;
  /** 列表是否正在重试 */
  listRetrying: boolean;
  /** 市场是否正在重试 */
  marketRetrying: boolean;
  /** 刷新插件注册表与市场数据 */
  refresh: () => Promise<void>;
  /** 重试加载插件列表 */
  retryList: () => Promise<void>;
  /** 重试加载插件市场 */
  retryMarket: () => Promise<void>;
  /** 刷新诊断快照 */
  refreshDiagnostics: () => void;
  /** 远程市场变更后刷新页面数据 */
  notifyChanged: () => Promise<void>;
  /** 远程市场控制器 */
  remoteMarket: RemoteMarketplaceController;
}

/**
 * 管理插件页的刷新、重试与远程市场联动
 * @param options 参数
 * @returns 刷新控制结果
 */
export const usePluginsRefresh = ({
  refetch,
  refetchMarket,
  refetchDiagnostics,
}: UsePluginsRefreshOptions): PluginsRefreshController => {
  const message = useMessage();
  const [refreshing, setRefreshing] = useState(false);
  const [listRetrying, setListRetrying] = useState(false);
  const [marketRetrying, setMarketRetrying] = useState(false);

  /** 刷新诊断快照 */
  const refreshDiagnostics = useCallback(() => {
    void refetchDiagnostics();
  }, [refetchDiagnostics]);

  /** 刷新插件注册表与市场数据 */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetch(), refetchMarket(), refetchDiagnostics()]);
      message.success(t('Plugins refreshed'));
    } catch (error) {
      message.error(
        (error as Error).message || t('Failed to refresh plugins'),
      );
    } finally {
      setRefreshing(false);
    }
  }, [message, refetch, refetchDiagnostics, refetchMarket]);

  /** 重试加载插件列表 */
  const retryList = useCallback(async () => {
    if (listRetrying) {
      return;
    }
    setListRetrying(true);
    try {
      await refetch();
    } catch {
      // 失败原因由查询错误态展示
    } finally {
      setListRetrying(false);
    }
  }, [listRetrying, refetch]);

  /** 重试加载插件市场 */
  const retryMarket = useCallback(async () => {
    if (marketRetrying) {
      return;
    }
    setMarketRetrying(true);
    try {
      await refetchMarket();
    } catch {
      // 失败原因由查询错误态展示
    } finally {
      setMarketRetrying(false);
    }
  }, [marketRetrying, refetchMarket]);

  /** 远程市场安装或更新后刷新页面数据 */
  const notifyChanged = useCallback(async () => {
    await Promise.all([refetch(), refetchDiagnostics(), refetchMarket()]);
  }, [refetch, refetchDiagnostics, refetchMarket]);

  const remoteMarket = useRemoteMarketplace({ onChanged: notifyChanged });

  return {
    refreshing,
    listRetrying,
    marketRetrying,
    refresh,
    retryList,
    retryMarket,
    refreshDiagnostics,
    notifyChanged,
    remoteMarket,
  };
};
