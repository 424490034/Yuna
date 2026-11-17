import { t } from '../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderEmpty, Spinner } from '../../components/ui/Feedback';
import { useMessage } from '../../../../hooks/useMessage';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import {
  useDownloadPluginDiagnostics,
  useDownloadPluginMarketplace,
  useDownloadPluginsList,
  useInstallDownloadPlugin,
  useToggleDownloadPlugin,
  useUninstallDownloadPlugin,
  useUpdateDownloadPlugin,
  useUpdateDownloadPluginConfig,
  useUpdateDownloadPluginPermissions,
} from '../../../../apis/aria2/plugins';
import type {
  DownloadPluginConfig,
  DownloadPluginDescriptor,
  PluginConsentPreview,
  PluginGrantsMap,
} from '../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import { PluginConsentDialog } from './components/PluginConsentDialog';
import { PluginDetail } from './components/PluginDetail';
import { PluginList } from './components/PluginList';
import { PluginMarketplace } from './components/PluginMarketplace';
import { PluginPackageActions } from './components/PluginPackageActions';
import { useRemoteMarketplace } from './hooks/useRemoteMarketplace';
import { PageLayout, PageToolbar } from './styles';

/**
 * 下载插件页
 * @returns 插件页元素
 */
export const PluginsPage: React.FC = () => {
  const [listResult, refetch] = useDownloadPluginsList();
  const [marketResult, refetchMarket] = useDownloadPluginMarketplace();
  const [diagnosticsResult, refetchDiagnostics] =
    useDownloadPluginDiagnostics();
  const [, togglePlugin] = useToggleDownloadPlugin();
  const [, updateConfig] = useUpdateDownloadPluginConfig();
  const [, updatePermissions] = useUpdateDownloadPluginPermissions();
  const [, installPlugin] = useInstallDownloadPlugin();
  const [, updatePlugin] = useUpdateDownloadPlugin();
  const [, uninstallPlugin] = useUninstallDownloadPlugin();
  const message = useMessage();
  const { pluginId, openPluginDetail } = useDownloadCenterNav();
  const handledPluginId = useRef<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [packageBusy, setPackageBusy] = useState(false);
  const [marketBusyId, setMarketBusyId] = useState<string | null>(null);
  const [packageConsent, setPackageConsent] = useState<{
    action: 'install' | 'update';
    id?: string;
    sourcePath: string;
    preview: PluginConsentPreview;
  } | null>(null);
  const plugins = useMemo(
    () => listResult.data?.plugins ?? [],
    [listResult.data],
  );
  const marketplaceItems = useMemo(
    () => marketResult.data?.items ?? [],
    [marketResult.data],
  );
  const marketplaceWarnings = useMemo(
    () =>
      (marketResult.data?.warnings ?? []).map(
        (warning) => `${warning.packagePath}: ${warning.message}`,
      ),
    [marketResult.data],
  );
  const active = useMemo(
    () =>
      plugins.find((plugin) => plugin.manifest.id === activeId) ?? plugins[0],
    [activeId, plugins],
  );
  const enabledCount = useMemo(
    () => plugins.filter((plugin) => plugin.enabled).length,
    [plugins],
  );
  const activeDiagnostics = useMemo(
    () =>
      diagnosticsResult.data?.plugins.find(
        (item) => item.id === active?.manifest.id,
      ),
    [active, diagnosticsResult.data],
  );

  // 消费导航中的插件深链，非法标识回退到插件列表
  useEffect(() => {
    if (!pluginId) {
      handledPluginId.current = null;
      return;
    }
    if (handledPluginId.current === pluginId) {
      return;
    }
    if (listResult.loading && plugins.length === 0) {
      return;
    }
    handledPluginId.current = pluginId;
    const exists = plugins.some((plugin) => plugin.manifest.id === pluginId);
    setActiveId(exists ? pluginId : null);
  }, [listResult.loading, pluginId, plugins]);

  /** 从市场卡片打开插件详情 */
  const handleOpenDetail = useCallback(
    (id: string) => {
      openPluginDetail(id);
    },
    [openPluginDetail],
  );

  /** 远程市场安装或更新后刷新页面数据 */
  const handleRemoteChanged = useCallback(async () => {
    await Promise.all([refetch(), refetchDiagnostics(), refetchMarket()]);
  }, [refetch, refetchDiagnostics, refetchMarket]);

  const remoteMarket = useRemoteMarketplace({
    onChanged: handleRemoteChanged,
  });

  /**
   * 选择插件
   * @param pluginId 插件标识
   */
  const handleSelect = useCallback((pluginId: string) => {
    setActiveId(pluginId);
  }, []);

  /**
   * 启用或停用插件
   * @param plugin 插件描述
   * @param enabled 是否启用
   */
  const handleToggle = useCallback(
    async (plugin: DownloadPluginDescriptor, enabled: boolean) => {
      setBusyId(plugin.manifest.id);
      try {
        await togglePlugin({
          data: { id: plugin.manifest.id, enabled },
        });
        await refetch();
        message.success(enabled ? t('Plugin enabled') : t('Plugin disabled'));
      } catch (error) {
        message.error(
          (error as Error).message ||
            (enabled
              ? t('Failed to enable plugin')
              : t('Failed to disable plugin')),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, togglePlugin],
  );

  /**
   * 保存插件配置
   * @param plugin 插件描述
   * @param config 配置
   */
  const handleSaveConfig = useCallback(
    async (plugin: DownloadPluginDescriptor, config: DownloadPluginConfig) => {
      setBusyId(plugin.manifest.id);
      try {
        await updateConfig({
          data: { id: plugin.manifest.id, patch: config },
        });
        await refetch();
        message.success(t('Configuration saved'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to save configuration'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, updateConfig],
  );

  /** 更新插件可选权限授予 */
  const handleUpdateGrants = useCallback(
    async (plugin: DownloadPluginDescriptor, patch: PluginGrantsMap) => {
      setBusyId(plugin.manifest.id);
      try {
        await updatePermissions({
          data: {
            id: plugin.manifest.id,
            action: 'update',
            grants: patch,
          },
        });
        await refetch();
        message.success(t('Plugin permissions updated'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to update plugin permissions'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, updatePermissions],
  );

  /** 刷新诊断快照 */
  const handleRefreshDiagnostics = useCallback(() => {
    void refetchDiagnostics();
  }, [refetchDiagnostics]);

  /** 安装外部插件 */
  const handleInstall = useCallback(
    async (sourcePath: string, confirm = false, grants?: PluginGrantsMap) => {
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
          setPackageConsent({
            action: 'install',
            sourcePath,
            preview: response.data.preview,
          });
          return;
        }
        setPackageConsent(null);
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
  const handleUpdate = useCallback(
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
          setPackageConsent({
            action: 'update',
            id,
            sourcePath,
            preview: response.data.preview,
          });
          return;
        }
        setPackageConsent(null);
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

  /** 确认本地插件权限差异 */
  const handlePackageConsent = useCallback(
    async (grants: PluginGrantsMap) => {
      if (!packageConsent) {
        return;
      }
      if (packageConsent.action === 'install') {
        await handleInstall(packageConsent.sourcePath, true, grants);
        return;
      }
      if (packageConsent.id) {
        await handleUpdate(
          packageConsent.id,
          packageConsent.sourcePath,
          true,
          grants,
        );
      }
    },
    [handleInstall, handleUpdate, packageConsent],
  );

  /** 卸载外部插件 */
  const handleUninstall = useCallback(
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

  /** 从官方市场安装插件 */
  const handleMarketInstall = useCallback(
    async (item: DownloadPluginMarketplaceItem) => {
      setMarketBusyId(item.id);
      try {
        await handleInstall(item.packagePath);
        await refetchMarket();
      } catch {
        // 失败提示由安装入口统一处理
      } finally {
        setMarketBusyId(null);
      }
    },
    [handleInstall, refetchMarket],
  );

  /** 从官方市场更新插件 */
  const handleMarketUpdate = useCallback(
    async (item: DownloadPluginMarketplaceItem) => {
      setMarketBusyId(item.id);
      try {
        await handleUpdate(item.id, item.packagePath);
        await refetchMarket();
      } catch {
        // 失败提示由更新入口统一处理
      } finally {
        setMarketBusyId(null);
      }
    },
    [handleUpdate, refetchMarket],
  );

  return (
    <PanelShell
      title={t('Plugins')}
      footer={
        <span>
          {t('Total')} {plugins.length} {t('plugins ·')} {enabledCount}{' '}
          {t('enabled')}
        </span>
      }
    >
      <PluginMarketplace
        items={marketplaceItems}
        warnings={marketplaceWarnings}
        loading={marketResult.loading}
        busyId={marketBusyId}
        onInstall={(item) => void handleMarketInstall(item)}
        onUpdate={(item) => void handleMarketUpdate(item)}
        onOpenDetail={handleOpenDetail}
        plugins={plugins}
        onUninstallRemote={handleUninstall}
        remote={remoteMarket}
      />
      <PageToolbar>
        <PluginPackageActions
          plugin={active}
          busy={packageBusy}
          onInstall={handleInstall}
          onUpdate={handleUpdate}
          onUninstall={handleUninstall}
        />
      </PageToolbar>
      {listResult.loading && plugins.length === 0 ? (
        <Spinner $size={16} />
      ) : plugins.length === 0 ? (
        <DownloaderEmpty
          title={t('No plugins')}
          description={t('Built-in plugins appear here after loading')}
        />
      ) : (
        <PageLayout>
          <PluginList
            plugins={plugins}
            activeId={active?.manifest.id}
            busyId={busyId}
            onSelect={handleSelect}
            onToggle={handleToggle}
          />
          {active ? (
            <PluginDetail
              key={active.manifest.id}
              plugin={active}
              busy={busyId === active.manifest.id}
              diagnostics={activeDiagnostics}
              diagnosticsLoading={diagnosticsResult.loading}
              onRefreshDiagnostics={handleRefreshDiagnostics}
              onToggle={handleToggle}
              onSaveConfig={handleSaveConfig}
              onUpdateGrants={handleUpdateGrants}
            />
          ) : null}
        </PageLayout>
      )}
      {packageConsent ? (
        <PluginConsentDialog
          key={`${packageConsent.sourcePath}-${packageConsent.preview.manifest.version}`}
          preview={packageConsent.preview}
          busy={packageBusy}
          onConfirm={(grants) => void handlePackageConsent(grants)}
          onCancel={() => setPackageConsent(null)}
        />
      ) : null}
    </PanelShell>
  );
};
