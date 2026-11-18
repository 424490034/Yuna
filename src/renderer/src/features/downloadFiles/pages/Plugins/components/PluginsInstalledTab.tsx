import React, { useCallback } from 'react';
import { t } from '../../../i18n';
import {
  DownloaderEmpty,
  Spinner,
} from '../../../components/ui/Feedback';
import type {
  PluginsCatalogController,
} from '../hooks/usePluginsCatalog';
import type { PluginOperationsController } from '../hooks/usePluginOperations';
import type { PluginPackagesController } from '../hooks/usePluginPackages';
import type { PluginsQueryController } from '../hooks/usePluginsQuery';
import type { PluginsRefreshController } from '../hooks/usePluginsRefresh';
import { PageLayout } from '../styles';
import { PluginAvailability } from './PluginAvailability';
import { PluginDetail } from './PluginDetail';
import { PluginList } from './PluginList';
import { PluginMarketplace } from './PluginMarketplace';
import { PluginLoadError, PluginErrorBanner } from './PluginsErrorViews';
import { PluginsToolbar } from './PluginsToolbar';

/** 已安装插件标签页参数 */
export interface PluginsInstalledTabProps {
  /** 查询控制 */
  query: PluginsQueryController;
  /** 目录控制 */
  catalog: PluginsCatalogController;
  /** 插件操作控制 */
  operations: PluginOperationsController;
  /** 插件包操作控制 */
  packages: PluginPackagesController;
  /** 刷新控制 */
  refresh: PluginsRefreshController;
}

/**
 * 已安装插件标签页
 * @param props 标签页参数
 * @returns 已安装插件标签元素
 */
export const PluginsInstalledTab: React.FC<PluginsInstalledTabProps> = ({
  query,
  catalog,
  operations,
  packages,
  refresh,
}: PluginsInstalledTabProps) => {
  // 更新插件搜索词
  const updateSearchQuery = catalog.setSearchQuery;

  /** 更新插件搜索词 */
  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      updateSearchQuery(event.target.value);
    },
    [updateSearchQuery],
  );

  return (
    <>
      <PluginsToolbar
        searchQuery={catalog.searchQuery}
        onSearchChange={handleSearchChange}
        onOpenHookRank={catalog.openHookRank}
        active={catalog.active}
        packageBusy={packages.packageBusy}
        onInstall={packages.install}
        onUpdate={packages.update}
        onUninstall={packages.uninstall}
      />
      {query.marketError ? (
        <PluginErrorBanner
          title={
            query.marketplaceItems.length > 0
              ? t('Failed to refresh plugin marketplace')
              : t('Failed to load plugin marketplace')
          }
          detail={query.marketError.message}
          retrying={refresh.marketRetrying}
          onRetry={() => void refresh.retryMarket()}
        />
      ) : null}
      <PluginAvailability items={catalog.unavailablePlugins} />
      <PluginMarketplace
        items={query.marketplaceItems}
        warnings={query.marketplaceWarnings}
        loading={query.marketplaceLoading}
        busyId={packages.marketBusyId}
        onInstall={(item) => void packages.installMarket(item)}
        onUpdate={(item) => void packages.updateMarket(item)}
        onOpenDetail={catalog.openDetail}
        plugins={query.plugins}
        onUninstallRemote={packages.uninstall}
        remote={refresh.remoteMarket}
        query={catalog.searchQuery}
      />
      {query.listPending ? (
        <Spinner $size={16} />
      ) : query.listError && !query.hasPlugins ? (
        <PluginLoadError
          title={t('Failed to load plugins')}
          detail={query.listError.message}
          retrying={refresh.listRetrying}
          onRetry={() => void refresh.retryList()}
        />
      ) : query.plugins.length === 0 ? (
        <DownloaderEmpty
          title={t('No plugins')}
          description={t('Built-in plugins appear here after loading')}
        />
      ) : (
        <PageLayout>
          <PluginList
            plugins={catalog.filteredPlugins}
            activeId={catalog.active?.manifest.id}
            busyId={operations.busyId}
            onSelect={catalog.selectPlugin}
            onToggle={operations.toggle}
            emptyText={t('No matching plugins')}
            updates={query.marketplaceUpdates}
            updateBusyId={packages.marketBusyId}
            onUpdate={(item) => void packages.updateMarket(item)}
            onMove={catalog.order.move}
            canMove={catalog.order.canMove}
            onResetOrder={catalog.order.reset}
            orderBusy={catalog.order.saving}
            orderError={catalog.order.error}
            orderSaved={catalog.order.saved}
            reorderDisabled={catalog.reorderDisabled}
          />
          {catalog.active ? (
            <PluginDetail
              key={catalog.active.manifest.id}
              plugin={catalog.active}
              busy={operations.busyId === catalog.active.manifest.id}
              diagnostics={catalog.activeDiagnostics}
              diagnosticsLoading={query.diagnosticsLoading}
              onRefreshDiagnostics={refresh.refreshDiagnostics}
              onToggle={operations.toggle}
              onSaveConfig={operations.saveConfig}
              onUpdateGrants={operations.updateGrants}
            />
          ) : null}
        </PageLayout>
      )}
    </>
  );
};
