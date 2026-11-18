import { t } from '../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderTheme } from '../../styles/tokens';
import { Alert, DownloaderEmpty, Spinner } from '../../components/ui/Feedback';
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
import { DownloaderButton } from '../../components/ui/Button';
import { DownloaderInput } from '../../components/ui/Form';
import { DownloaderTabs } from '../../components/ui/Tabs';
import { PluginAvailability } from './components/PluginAvailability';
import { PluginCallGraph } from './components/PluginCallGraph';
import { PluginConsentDialog } from './components/PluginConsentDialog';
import { PluginDetail } from './components/PluginDetail';
import { PluginHookRankDialog } from './components/PluginHookRankDialog';
import { PluginList } from './components/PluginList';
import { PluginMarketplace } from './components/PluginMarketplace';
import { PluginPackageActions } from './components/PluginPackageActions';
import { useRemoteMarketplace } from './hooks/useRemoteMarketplace';
import { usePluginHookRank } from './hooks/usePluginHookRank';
import {
  usePluginOrder,
  type PluginMoveDirection,
} from './hooks/usePluginOrder';
import {
  matchesPluginSearch,
  resolveUnavailablePlugins,
} from './utils/pluginList';
import { PageLayout, PageTabsRow, PageToolbar, SearchField } from './styles';

/** 页面标签 */
type PluginsTab = 'installed' | 'graph';

/** 错误横幅容器 */
const ErrorBanner = styled.div`
  margin-bottom: 8px;
`;

/** 全页错误态容器 */
const ErrorState = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 24px;
`;

/** 全页错误卡片 */
const ErrorCard = styled(Alert)`
  width: 100%;
  max-width: 520px;
`;

/** 错误文案 */
const ErrorText = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 2px;
`;

/** 错误标题 */
const ErrorTitle = styled.span`
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 错误详情 */
const ErrorDetail = styled.span`
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/** 错误操作 */
const ErrorAction = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
`;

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
  const [tab, setTab] = useState<PluginsTab>('installed');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // 列表重试中
  const [listRetrying, setListRetrying] = useState(false);
  // 市场重试中
  const [marketRetrying, setMarketRetrying] = useState(false);
  const [hookRankOpen, setHookRankOpen] = useState(false);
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
  // 是否已有插件数据
  const hasPlugins = plugins.length > 0;
  // 列表查询错误
  const listError = listResult.error;
  // 市场查询错误
  const marketError = marketResult.error;
  // 是否仍处于首次加载
  const listPending =
    listResult.loading || (listResult.data === undefined && !listError);
  // 插件顺序与持久化控制
  const {
    plugins: sortedPlugins,
    settings: orderSettings,
    saving: orderSaving,
    error: orderError,
    saved: orderSaved,
    move: movePlugin,
    canMove: canMovePlugin,
    reset: resetPluginOrder,
  } = usePluginOrder({ plugins, serverSettings: listResult.data?.order });
  // 按钩子的插件排序控制
  const hookRankControls = usePluginHookRank({
    plugins,
    settings: orderSettings,
  });
  const clearHookRankFeedback = hookRankControls.clearFeedback;
  /** 搜索生效时禁止调整顺序 */
  const reorderDisabled = searchQuery.trim().length > 0;
  /** 过滤后的插件列表 */
  const filteredPlugins = useMemo(
    () =>
      sortedPlugins.filter((plugin) =>
        matchesPluginSearch(searchQuery, {
          id: plugin.manifest.id,
          name: plugin.manifest.name,
          description: plugin.manifest.description,
        }),
      ),
    [searchQuery, sortedPlugins],
  );
  const marketplaceItems = useMemo(
    () => marketResult.data?.items ?? [],
    [marketResult.data],
  );
  /** 可更新的市场插件索引 */
  const marketplaceUpdates = useMemo(
    () =>
      new Map(
        marketplaceItems
          .filter((item) => item.updateAvailable)
          .map((item) => [item.id, item]),
      ),
    [marketplaceItems],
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
      sortedPlugins.find((plugin) => plugin.manifest.id === activeId) ??
      sortedPlugins[0],
    [activeId, sortedPlugins],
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
  /** 不可用插件 */
  const unavailablePlugins = useMemo(
    () =>
      listPending
        ? []
        : resolveUnavailablePlugins(plugins, diagnosticsResult.data?.plugins),
    [diagnosticsResult.data?.plugins, listPending, plugins],
  );
  /** 调用图节点 */
  const graphNodes = useMemo(
    () => diagnosticsResult.data?.nodes ?? [],
    [diagnosticsResult.data],
  );
  /** 调用图边 */
  const graphEdges = useMemo(
    () => diagnosticsResult.data?.edges ?? [],
    [diagnosticsResult.data],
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

  /** 页面标签项 */
  const tabItems = useMemo(
    () => [
      { key: 'installed', label: t('Installed plugins') },
      { key: 'graph', label: t('Call graph') },
    ],
    [],
  );

  /** 从市场卡片打开插件详情 */
  const handleOpenDetail = useCallback(
    (id: string) => {
      openPluginDetail(id);
    },
    [openPluginDetail],
  );

  /** 切换页面标签 */
  const handleTabChange = useCallback((key: string) => {
    setTab(key === 'graph' ? 'graph' : 'installed');
  }, []);

  /** 从调用图打开插件详情 */
  const handleOpenGraphPlugin = useCallback((id: string) => {
    setActiveId(id);
    setTab('installed');
  }, []);

  /** 更新插件搜索词 */
  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setSearchQuery(event.target.value);
    },
    [],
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

  /** 移动插件顺序 */
  const handleMovePlugin = useCallback(
    (pluginId: string, direction: PluginMoveDirection) => {
      void movePlugin(pluginId, direction);
    },
    [movePlugin],
  );

  /** 重置插件顺序 */
  const handleResetPluginOrder = useCallback(() => {
    void resetPluginOrder();
  }, [resetPluginOrder]);

  /** 打开钩子排序编辑器 */
  const handleOpenHookRank = useCallback(() => {
    clearHookRankFeedback();
    setHookRankOpen(true);
  }, [clearHookRankFeedback]);

  /** 关闭钩子排序编辑器 */
  const handleCloseHookRank = useCallback(() => {
    setHookRankOpen(false);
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

  /** 刷新插件注册表与市场数据 */
  const handleRefresh = useCallback(async () => {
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
  const handleRetryList = useCallback(async () => {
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
  const handleRetryMarket = useCallback(async () => {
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
      <PageTabsRow>
        <DownloaderTabs
          items={tabItems}
          value={tab}
          onChange={handleTabChange}
        />
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={refreshing}
          onClick={() => void handleRefresh()}
        >
          {t('Refresh plugins')}
        </DownloaderButton>
      </PageTabsRow>
      {listError && hasPlugins ? (
        <ErrorBanner>
          <Alert $tone="error" role="alert">
            <ErrorText>
              <ErrorTitle>{t('Failed to refresh plugins')}</ErrorTitle>
              {listError.message ? (
                <ErrorDetail>{listError.message}</ErrorDetail>
              ) : null}
            </ErrorText>
            <ErrorAction>
              <DownloaderButton
                variant="outline"
                size="xs"
                loading={listRetrying}
                disabled={listRetrying}
                onClick={() => void handleRetryList()}
              >
                {t('Retry')}
              </DownloaderButton>
            </ErrorAction>
          </Alert>
        </ErrorBanner>
      ) : null}
      {tab === 'installed' ? (
        <>
          <PageToolbar>
            <SearchField>
              <DownloaderInput
                value={searchQuery}
                aria-label={t('Search plugins')}
                placeholder={t(
                  'Search plugins by name, id, description or tags',
                )}
                onChange={handleSearchChange}
              />
            </SearchField>
            <DownloaderButton
              variant="outline"
              size="sm"
              onClick={handleOpenHookRank}
            >
              {t('Edit hook ranks')}
            </DownloaderButton>
            <PluginPackageActions
              plugin={active}
              busy={packageBusy}
              onInstall={handleInstall}
              onUpdate={handleUpdate}
              onUninstall={handleUninstall}
            />
          </PageToolbar>
          {marketError ? (
            <ErrorBanner>
              <Alert $tone="error" role="alert">
                <ErrorText>
                  <ErrorTitle>
                    {marketplaceItems.length > 0
                      ? t('Failed to refresh plugin marketplace')
                      : t('Failed to load plugin marketplace')}
                  </ErrorTitle>
                  {marketError.message ? (
                    <ErrorDetail>{marketError.message}</ErrorDetail>
                  ) : null}
                </ErrorText>
                <ErrorAction>
                  <DownloaderButton
                    variant="outline"
                    size="xs"
                    loading={marketRetrying}
                    disabled={marketRetrying}
                    onClick={() => void handleRetryMarket()}
                  >
                    {t('Retry')}
                  </DownloaderButton>
                </ErrorAction>
              </Alert>
            </ErrorBanner>
          ) : null}
          <PluginAvailability items={unavailablePlugins} />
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
            query={searchQuery}
          />
          {listPending ? (
            <Spinner $size={16} />
          ) : listError && !hasPlugins ? (
            <ErrorState>
              <ErrorCard $tone="error" role="alert">
                <ErrorText>
                  <ErrorTitle>{t('Failed to load plugins')}</ErrorTitle>
                  {listError.message ? (
                    <ErrorDetail>{listError.message}</ErrorDetail>
                  ) : null}
                </ErrorText>
                <ErrorAction>
                  <DownloaderButton
                    variant="outline"
                    size="xs"
                    loading={listRetrying}
                    disabled={listRetrying}
                    onClick={() => void handleRetryList()}
                  >
                    {t('Retry')}
                  </DownloaderButton>
                </ErrorAction>
              </ErrorCard>
            </ErrorState>
          ) : plugins.length === 0 ? (
            <DownloaderEmpty
              title={t('No plugins')}
              description={t('Built-in plugins appear here after loading')}
            />
          ) : (
            <PageLayout>
              <PluginList
                plugins={filteredPlugins}
                activeId={active?.manifest.id}
                busyId={busyId}
                onSelect={handleSelect}
                onToggle={handleToggle}
                emptyText={t('No matching plugins')}
                updates={marketplaceUpdates}
                updateBusyId={marketBusyId}
                onUpdate={(item) => void handleMarketUpdate(item)}
                onMove={handleMovePlugin}
                canMove={canMovePlugin}
                onResetOrder={handleResetPluginOrder}
                orderBusy={orderSaving}
                orderError={orderError}
                orderSaved={orderSaved}
                reorderDisabled={reorderDisabled}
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
        </>
      ) : (
        <PluginCallGraph
          nodes={graphNodes}
          edges={graphEdges}
          loading={diagnosticsResult.loading}
          error={diagnosticsResult.error?.message}
          activePluginId={active?.manifest.id}
          onSelectPlugin={handleSelect}
          onOpenPlugin={handleOpenGraphPlugin}
          onRefresh={handleRefreshDiagnostics}
        />
      )}
      {hookRankOpen ? (
        <PluginHookRankDialog
          controls={hookRankControls}
          onClose={handleCloseHookRank}
        />
      ) : null}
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
