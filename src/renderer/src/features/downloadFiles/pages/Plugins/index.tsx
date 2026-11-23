import React from 'react';
import { t } from '../../i18n';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { DownloaderTabs } from '../../components/ui/Tabs';
import { PluginCallGraph } from './components/PluginCallGraph';
import { PluginsDialogs } from './components/PluginsDialogs';
import { PluginErrorBanner } from './components/PluginsErrorViews';
import { PluginsInstalledTab } from './components/PluginsInstalledTab';
import { usePluginOperations } from './hooks/usePluginOperations';
import { usePluginPackages } from './hooks/usePluginPackages';
import { usePluginsCatalog } from './hooks/usePluginsCatalog';
import { usePluginsQuery } from './hooks/usePluginsQuery';
import { usePluginsRefresh } from './hooks/usePluginsRefresh';
import { PageTabsRow } from './styles';

/**
 * 下载插件页
 * @returns 插件页元素
 */
export const PluginsPage: React.FC = () => {
  // 数据查询
  const query = usePluginsQuery();
  // 目录状态
  const catalog = usePluginsCatalog(query);
  // 插件操作
  const operations = usePluginOperations({ refetch: query.refetch });
  // 插件包操作
  const packages = usePluginPackages({
    refetch: query.refetch,
    refetchMarket: query.refetchMarket,
    refetchDiagnostics: query.refetchDiagnostics,
  });
  // 刷新控制
  const refresh = usePluginsRefresh({
    refetch: query.refetch,
    refetchMarket: query.refetchMarket,
    refetchDiagnostics: query.refetchDiagnostics,
  });

  return (
    <PanelShell
      title={t('Plugins')}
      footer={
        <span>
          {t('Total')} {query.plugins.length} {t('plugins ·')}{' '}
          {catalog.enabledCount} {t('enabled')}
        </span>
      }
    >
      <PageTabsRow>
        <DownloaderTabs
          items={catalog.tabItems}
          value={catalog.tab}
          onChange={catalog.changeTab}
        />
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={refresh.refreshing}
          onClick={() => void refresh.refresh()}
        >
          {t('Refresh plugins')}
        </DownloaderButton>
      </PageTabsRow>
      {query.listError && query.hasPlugins ? (
        <PluginErrorBanner
          title={t('Failed to refresh plugins')}
          detail={query.listError.message}
          retrying={refresh.listRetrying}
          onRetry={() => void refresh.retryList()}
        />
      ) : null}
      {catalog.tab === 'installed' ? (
        <PluginsInstalledTab
          query={query}
          catalog={catalog}
          operations={operations}
          packages={packages}
          refresh={refresh}
        />
      ) : (
        <PluginCallGraph
          nodes={catalog.graphNodes}
          edges={catalog.graphEdges}
          loading={query.diagnosticsLoading}
          error={query.diagnosticsError}
          activePluginId={catalog.active?.manifest.id}
          onSelectPlugin={catalog.selectPlugin}
          onOpenPlugin={catalog.openGraphPlugin}
          onRefresh={refresh.refreshDiagnostics}
        />
      )}
      <PluginsDialogs
        hookRankOpen={catalog.hookRankOpen}
        hookRank={catalog.hookRank}
        onCloseHookRank={catalog.closeHookRank}
        consent={packages.consent}
        packageBusy={packages.packageBusy}
        onConfirmConsent={(grants) => void packages.confirmConsent(grants)}
        onCancelConsent={packages.dismissConsent}
      />
    </PanelShell>
  );
};
