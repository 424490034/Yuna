import { useCallback, useMemo, useState } from 'react';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import type { RemoteMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import type { MarketplaceDetailEntry } from '../components/MarketplaceDetailDialog';

/** 市场弹窗控制器参数 */
export interface UseMarketplaceDialogsOptions {
  /** 已安装插件 */
  plugins: DownloadPluginDescriptor[];
  /** 卸载已安装的远程插件 */
  onUninstallRemote: (pluginId: string) => Promise<void>;
}

/** 市场弹窗控制器 */
export interface MarketplaceDialogsController {
  /** 当前详情 */
  detail: MarketplaceDetailEntry | null;
  /** 详情对应的已安装插件 */
  detailInstalled?: DownloadPluginDescriptor;
  /** 待卸载条目 */
  uninstallTarget: RemoteMarketplaceItem | null;
  /** 是否卸载中 */
  uninstallBusy: boolean;
  /** 打开官方条目详情 */
  openOfficial: (item: DownloadPluginMarketplaceItem) => void;
  /** 打开远程条目详情 */
  openRemote: (item: RemoteMarketplaceItem) => void;
  /** 关闭详情 */
  closeDetail: () => void;
  /** 请求卸载 */
  requestUninstall: (item: RemoteMarketplaceItem) => void;
  /** 取消卸载 */
  cancelUninstall: () => void;
  /** 确认卸载 */
  confirmUninstall: () => Promise<void>;
}

/**
 * 管理市场详情与卸载弹窗
 * @param options 控制器参数
 * @returns 弹窗控制器
 */
export const useMarketplaceDialogs = ({
  plugins,
  onUninstallRemote,
}: UseMarketplaceDialogsOptions): MarketplaceDialogsController => {
  const [detail, setDetail] = useState<MarketplaceDetailEntry | null>(null);
  const [uninstallTarget, setUninstallTarget] =
    useState<RemoteMarketplaceItem | null>(null);
  const [uninstallBusy, setUninstallBusy] = useState(false);
  const installedById = useMemo(
    () =>
      new Map(plugins.map((plugin) => [plugin.manifest.id, plugin] as const)),
    [plugins],
  );
  const detailInstalled = detail
    ? installedById.get(detail.item.id)
    : undefined;

  /** 打开官方条目详情 */
  const openOfficial = useCallback((item: DownloadPluginMarketplaceItem) => {
    setDetail({ kind: 'official', item });
  }, []);

  /** 打开远程条目详情 */
  const openRemote = useCallback((item: RemoteMarketplaceItem) => {
    setDetail({ kind: 'remote', item });
  }, []);

  /** 关闭详情 */
  const closeDetail = useCallback(() => {
    setDetail(null);
  }, []);

  /** 请求卸载 */
  const requestUninstall = useCallback((item: RemoteMarketplaceItem) => {
    setUninstallTarget(item);
  }, []);

  /** 取消卸载 */
  const cancelUninstall = useCallback(() => {
    if (!uninstallBusy) {
      setUninstallTarget(null);
    }
  }, [uninstallBusy]);

  /** 确认卸载 */
  const confirmUninstall = useCallback(async () => {
    if (!uninstallTarget) {
      return;
    }
    setUninstallBusy(true);
    try {
      await onUninstallRemote(uninstallTarget.id);
      setUninstallTarget(null);
    } catch {
      // 失败提示由调用方统一处理
    } finally {
      setUninstallBusy(false);
    }
  }, [onUninstallRemote, uninstallTarget]);

  return {
    detail,
    detailInstalled,
    uninstallTarget,
    uninstallBusy,
    openOfficial,
    openRemote,
    closeDetail,
    requestUninstall,
    cancelUninstall,
    confirmUninstall,
  };
};
