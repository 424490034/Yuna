import { useMemo } from 'react';
import {
  useDownloadPluginDiagnostics,
  useDownloadPluginMarketplace,
  useDownloadPluginsList,
} from '../../../../../apis/aria2/plugins';
import type { DownloadPluginDiagnostics } from '../../../../../../../main/utils/downloadPlugins/external';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import type { DownloadPluginOrderSettings } from '../../../../../../../main/utils/downloadPlugins/orderTypes';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';

/** 插件页数据查询控制结果 */
export interface PluginsQueryController {
  /** 插件列表 */
  plugins: DownloadPluginDescriptor[];
  /** 服务端排序设置 */
  order?: DownloadPluginOrderSettings;
  /** 是否已有插件数据 */
  hasPlugins: boolean;
  /** 列表是否仍在加载 */
  listLoading: boolean;
  /** 是否仍处于首次加载 */
  listPending: boolean;
  /** 列表查询错误 */
  listError: Error | null;
  /** 市场插件条目 */
  marketplaceItems: DownloadPluginMarketplaceItem[];
  /** 可更新的市场插件索引 */
  marketplaceUpdates: Map<string, DownloadPluginMarketplaceItem>;
  /** 市场扫描警告 */
  marketplaceWarnings: string[];
  /** 市场是否加载中 */
  marketplaceLoading: boolean;
  /** 市场查询错误 */
  marketError: Error | null;
  /** 诊断快照 */
  diagnostics?: DownloadPluginDiagnostics;
  /** 诊断是否加载中 */
  diagnosticsLoading: boolean;
  /** 诊断错误文案 */
  diagnosticsError?: string;
  /** 刷新插件列表 */
  refetch: () => Promise<unknown>;
  /** 刷新插件市场 */
  refetchMarket: () => Promise<unknown>;
  /** 刷新诊断快照 */
  refetchDiagnostics: () => Promise<unknown>;
}

/**
 * 查询插件页所需数据并汇总派生状态
 * @returns 查询控制结果
 */
export const usePluginsQuery = (): PluginsQueryController => {
  const [listResult, refetch] = useDownloadPluginsList();
  const [marketResult, refetchMarket] = useDownloadPluginMarketplace();
  const [diagnosticsResult, refetchDiagnostics] =
    useDownloadPluginDiagnostics();
  // 插件列表
  const plugins = useMemo(
    () => listResult.data?.plugins ?? [],
    [listResult.data],
  );
  // 市场插件条目
  const marketplaceItems = useMemo(
    () => marketResult.data?.items ?? [],
    [marketResult.data],
  );
  // 可更新的市场插件索引
  const marketplaceUpdates = useMemo(
    () =>
      new Map(
        marketplaceItems
          .filter((item) => item.updateAvailable)
          .map((item) => [item.id, item]),
      ),
    [marketplaceItems],
  );
  // 市场扫描警告
  const marketplaceWarnings = useMemo(
    () =>
      (marketResult.data?.warnings ?? []).map(
        (warning) => `${warning.packagePath}: ${warning.message}`,
      ),
    [marketResult.data],
  );
  // 列表查询错误
  const listError = listResult.error;
  // 市场查询错误
  const marketError = marketResult.error;
  // 是否仍处于首次加载
  const listPending =
    listResult.loading || (listResult.data === undefined && !listError);

  return {
    plugins,
    order: listResult.data?.order,
    hasPlugins: plugins.length > 0,
    listLoading: listResult.loading,
    listPending,
    listError,
    marketplaceItems,
    marketplaceUpdates,
    marketplaceWarnings,
    marketplaceLoading: marketResult.loading,
    marketError,
    diagnostics: diagnosticsResult.data,
    diagnosticsLoading: diagnosticsResult.loading,
    diagnosticsError: diagnosticsResult.error?.message,
    refetch,
    refetchMarket,
    refetchDiagnostics,
  };
};
