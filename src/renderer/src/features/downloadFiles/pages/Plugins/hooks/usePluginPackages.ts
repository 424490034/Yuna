import { useCallback, useState } from 'react';
import { t } from '../../../i18n';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useInstallDownloadPlugin,
  useUninstallDownloadPlugin,
  useUpdateDownloadPlugin,
} from '../../../../../apis/aria2/plugins';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import type { PluginGrantsMap } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginPackageConsent } from '../types';

/** 插件包操作控制参数 */
interface UsePluginPackagesOptions {
  /** 刷新插件列表 */
  refetch: () => Promise<unknown>;
  /** 刷新插件市场 */
  refetchMarket: () => Promise<unknown>;
  /** 刷新诊断快照 */
  refetchDiagnostics: () => Promise<unknown>;
}

/** 插件包操作控制结果 */
export interface PluginPackagesController {
  /** 包操作是否进行中 */
  packageBusy: boolean;
  /** 正在操作的官方市场条目 */
  marketBusyId: string | null;
  /** 待确认的权限差异 */
  consent: PluginPackageConsent | null;
  /** 安装外部插件 */
  install: (
    sourcePath: string,
    confirm?: boolean,
    grants?: PluginGrantsMap,
  ) => Promise<void>;
  /** 更新外部插件 */
  update: (
    id: string,
    sourcePath: string,
    confirm?: boolean,
    grants?: PluginGrantsMap,
  ) => Promise<void>;
  /** 卸载外部插件 */
  uninstall: (id: string) => Promise<void>;
  /** 确认本地插件权限差异 */
  confirmConsent: (grants: PluginGrantsMap) => Promise<void>;
  /** 关闭权限确认 */
  dismissConsent: () => void;
  /** 从官方市场安装插件 */
  installMarket: (item: DownloadPluginMarketplaceItem) => Promise<void>;
  /** 从官方市场更新插件 */
  updateMarket: (item: DownloadPluginMarketplaceItem) => Promise<void>;
}

/**
 * 管理插件包的安装、更新、卸载与权限确认
 * @param options 参数
 * @returns 插件包操作控制结果
 */
export const usePluginPackages = ({
  refetch,
  refetchMarket,
  refetchDiagnostics,
}: UsePluginPackagesOptions): PluginPackagesController => {
  const [, installPlugin] = useInstallDownloadPlugin();
  const [, updatePlugin] = useUpdateDownloadPlugin();
  const [, uninstallPlugin] = useUninstallDownloadPlugin();
  const message = useMessage();
  const [packageBusy, setPackageBusy] = useState(false);
  const [marketBusyId, setMarketBusyId] = useState<string | null>(null);
  const [consent, setConsent] = useState<PluginPackageConsent | null>(null);

  /** 安装外部插件 */
  const install = useCallback(
    async (
      sourcePath: string,
      confirm = false,
      grants?: PluginGrantsMap,
    ) => {
      if (!sourcePath) {
        message.error(t('Plugin path is required'));
        throw new Error('empty plugin path');
      }
      setPackageBusy(true);
      try {
        const response = await installPlugin({
          data: { sourcePath, confirm, grants },
        });
        if (response.data.status === 'consent-required') {
          setConsent({
            action: 'install',
            sourcePath,
            preview: response.data.preview,
          });
          return;
        }
        setConsent(null);
        await Promise.all([refetch(), refetchDiagnostics(), refetchMarket()]);
        message.success(t('Plugin installed'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to install plugin'),
        );
        throw error;
      } finally {
        setPackageBusy(false);
      }
    },
    [installPlugin, message, refetch, refetchDiagnostics, refetchMarket],
  );

  /** 更新外部插件 */
  const update = useCallback(
    async (
      id: string,
      sourcePath: string,
      confirm = false,
      grants?: PluginGrantsMap,
    ) => {
      if (!sourcePath) {
        message.error(t('Plugin path is required'));
        throw new Error('empty plugin path');
      }
      setPackageBusy(true);
      try {
        const response = await updatePlugin({
          data: { id, sourcePath, confirm, grants },
        });
        if (response.data.status === 'consent-required') {
          setConsent({
            action: 'update',
            id,
            sourcePath,
            preview: response.data.preview,
          });
          return;
        }
        setConsent(null);
        await Promise.all([refetch(), refetchDiagnostics(), refetchMarket()]);
        message.success(t('Plugin updated'));
      } catch (error) {
        message.error((error as Error).message || t('Failed to update plugin'));
        throw error;
      } finally {
        setPackageBusy(false);
      }
    },
    [message, refetch, refetchDiagnostics, refetchMarket, updatePlugin],
  );

  /** 卸载外部插件 */
  const uninstall = useCallback(
    async (id: string) => {
      setPackageBusy(true);
      try {
        await uninstallPlugin({ data: { id } });
        await Promise.all([refetch(), refetchDiagnostics(), refetchMarket()]);
        message.success(t('Plugin uninstalled'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to uninstall plugin'),
        );
        throw error;
      } finally {
        setPackageBusy(false);
      }
    },
    [message, refetch, refetchDiagnostics, refetchMarket, uninstallPlugin],
  );

  /** 确认本地插件权限差异 */
  const confirmConsent = useCallback(
    async (grants: PluginGrantsMap) => {
      if (!consent) {
        return;
      }
      if (consent.action === 'install') {
        await install(consent.sourcePath, true, grants);
        return;
      }
      if (consent.id) {
        await update(consent.id, consent.sourcePath, true, grants);
      }
    },
    [consent, install, update],
  );

  /** 关闭权限确认 */
  const dismissConsent = useCallback(() => {
    setConsent(null);
  }, []);

  /** 从官方市场安装插件 */
  const installMarket = useCallback(
    async (item: DownloadPluginMarketplaceItem) => {
      setMarketBusyId(item.id);
      try {
        await install(item.packagePath);
        await refetchMarket();
      } catch {
        // 失败提示由安装入口统一处理
      } finally {
        setMarketBusyId(null);
      }
    },
    [install, refetchMarket],
  );

  /** 从官方市场更新插件 */
  const updateMarket = useCallback(
    async (item: DownloadPluginMarketplaceItem) => {
      setMarketBusyId(item.id);
      try {
        await update(item.id, item.packagePath);
        await refetchMarket();
      } catch {
        // 失败提示由更新入口统一处理
      } finally {
        setMarketBusyId(null);
      }
    },
    [refetchMarket, update],
  );

  return {
    packageBusy,
    marketBusyId,
    consent,
    install,
    update,
    uninstall,
    confirmConsent,
    dismissConsent,
    installMarket,
    updateMarket,
  };
};
