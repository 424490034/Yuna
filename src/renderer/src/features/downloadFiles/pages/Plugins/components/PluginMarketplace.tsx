import React, { useMemo } from 'react';
import { t } from '../../../i18n';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import { DownloaderButton } from '../../../components/ui/Button';
import type { RemoteMarketplaceController } from '../hooks/useRemoteMarketplace';
import { useMarketplaceDialogs } from '../hooks/useMarketplaceDialogs';
import { matchesPluginSearch, sortMarketplaceItems } from '../utils/pluginList';
import { ActionRow, Badge } from '../sectionStyles';
import { MarketplaceDetailDialog } from './MarketplaceDetailDialog';
import { MarketplaceUninstallDialog } from './MarketplaceUninstallDialog';
import { PluginRemoteMarketplace } from './PluginRemoteMarketplace';
import {
  MarketplaceCard,
  MarketplaceCardDesc,
  MarketplaceCardHeader,
  MarketplaceCardMeta,
  MarketplaceCardTitle,
  MarketplaceCardTitleBlock,
  MarketplaceEmpty,
  MarketplaceGrid,
  MarketplaceHeader,
  MarketplaceHint,
  MarketplaceSection,
  MarketplaceTitle,
  MarketplaceTitleBlock,
  MarketplaceWarningList,
  MarketplaceWarningRow,
  MarketplaceWarnings,
  MarketplaceWarningsSummary,
} from '../styles';

/** 官方插件市场属性 */
export interface PluginMarketplaceProps {
  /** 官方插件条目 */
  items: DownloadPluginMarketplaceItem[];
  /** 扫描警告 */
  warnings: string[];
  /** 是否加载中 */
  loading: boolean;
  /** 正在操作的插件标识 */
  busyId: string | null;
  /** 安装官方插件 */
  onInstall: (item: DownloadPluginMarketplaceItem) => void;
  /** 更新官方插件 */
  onUpdate: (item: DownloadPluginMarketplaceItem) => void;
  /** 打开插件详情 */
  onOpenDetail: (pluginId: string) => void;
  /** 已安装插件 */
  plugins: DownloadPluginDescriptor[];
  /** 卸载已安装的远程插件 */
  onUninstallRemote: (pluginId: string) => Promise<void>;
  /** 远程市场控制器 */
  remote: RemoteMarketplaceController;
  /** 搜索词 */
  query?: string;
}

/**
 * 官方插件市场区块
 * @param props 市场属性
 * @returns 官方插件市场元素
 */
export const PluginMarketplace: React.FC<PluginMarketplaceProps> = ({
  items,
  warnings,
  loading,
  busyId,
  onInstall,
  onUpdate,
  onOpenDetail,
  plugins,
  onUninstallRemote,
  remote,
  query = '',
}: PluginMarketplaceProps) => {
  const dialogs = useMarketplaceDialogs({ plugins, onUninstallRemote });

  /** 警告摘要文本 */
  const warningSummary = useMemo(
    () => t('{0} packages were skipped', { '0': warnings.length }),
    [warnings.length],
  );

  /** 过滤并排序后的官方插件 */
  const visibleItems = useMemo(
    () =>
      sortMarketplaceItems(items).filter((item) =>
        matchesPluginSearch(query, {
          id: item.id,
          name: item.name,
          description: item.description,
          tags: item.tags,
        }),
      ),
    [items, query],
  );

  /** 官方插件空态文本 */
  const emptyText = useMemo(() => {
    if (items.length > 0) {
      return t('No matching plugins');
    }
    return t('No official plugins available to install');
  }, [items.length]);

  return (
    <>
      <MarketplaceSection>
        <MarketplaceHeader>
          <MarketplaceTitleBlock>
            <MarketplaceTitle>
              {t('Official plugin marketplace')}
            </MarketplaceTitle>
            <MarketplaceHint>
              {t(
                'Official plugins ship with the app. Installation still requires a valid plugin.sig signature.',
              )}
            </MarketplaceHint>
          </MarketplaceTitleBlock>
        </MarketplaceHeader>
        {loading && items.length === 0 ? (
          <MarketplaceEmpty>{t('Loading official plugins')}</MarketplaceEmpty>
        ) : visibleItems.length === 0 ? (
          <MarketplaceEmpty>{emptyText}</MarketplaceEmpty>
        ) : (
          <MarketplaceGrid>
            {visibleItems.map((item) => {
              const openable = item.builtinInstalled;
              return (
                <MarketplaceCard
                  key={item.id}
                  $clickable={openable}
                  role={openable ? 'button' : undefined}
                  tabIndex={openable ? 0 : undefined}
                  aria-label={
                    openable
                      ? t('Open {0} details', { '0': item.name })
                      : undefined
                  }
                  onClick={openable ? () => onOpenDetail(item.id) : undefined}
                  onKeyDown={
                    openable
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onOpenDetail(item.id);
                          }
                        }
                      : undefined
                  }
                >
                  <MarketplaceCardHeader>
                    <MarketplaceCardTitleBlock>
                      <MarketplaceCardTitle>{item.name}</MarketplaceCardTitle>
                      <MarketplaceCardMeta>
                        {t('Version {0}', { '0': item.version })} ·{' '}
                        {item.author}
                      </MarketplaceCardMeta>
                    </MarketplaceCardTitleBlock>
                    {item.updateAvailable ? (
                      <Badge $tone="ok">{t('Update available')}</Badge>
                    ) : item.builtinInstalled ? (
                      <Badge $tone="muted">{t('Installed')}</Badge>
                    ) : null}
                  </MarketplaceCardHeader>
                  <MarketplaceCardDesc>{item.description}</MarketplaceCardDesc>
                  {item.builtinInstalled && item.installedVersion ? (
                    <MarketplaceCardMeta>
                      {t('Installed version {0}', {
                        '0': item.installedVersion,
                      })}
                    </MarketplaceCardMeta>
                  ) : null}
                  <ActionRow onClick={(event) => event.stopPropagation()}>
                    <DownloaderButton
                      variant="ghost"
                      size="xs"
                      onClick={() => dialogs.openOfficial(item)}
                    >
                      {t('View details')}
                    </DownloaderButton>
                    {item.updateAvailable ? (
                      <DownloaderButton
                        variant="primary"
                        size="xs"
                        loading={busyId === item.id}
                        disabled={busyId !== null && busyId !== item.id}
                        onClick={() => onUpdate(item)}
                      >
                        {t('Update')}
                      </DownloaderButton>
                    ) : item.builtinInstalled ? (
                      <DownloaderButton variant="outline" size="xs" disabled>
                        {t('Installed')}
                      </DownloaderButton>
                    ) : (
                      <DownloaderButton
                        variant="primary"
                        size="xs"
                        loading={busyId === item.id}
                        disabled={busyId !== null && busyId !== item.id}
                        onClick={() => onInstall(item)}
                      >
                        {t('Install')}
                      </DownloaderButton>
                    )}
                  </ActionRow>
                </MarketplaceCard>
              );
            })}
          </MarketplaceGrid>
        )}
        {warnings.length > 0 ? (
          <MarketplaceWarnings>
            <MarketplaceWarningsSummary>
              {warningSummary}
            </MarketplaceWarningsSummary>
            <MarketplaceWarningList>
              {warnings.map((warning) => (
                <MarketplaceWarningRow key={warning}>
                  {warning}
                </MarketplaceWarningRow>
              ))}
            </MarketplaceWarningList>
          </MarketplaceWarnings>
        ) : null}
      </MarketplaceSection>
      <PluginRemoteMarketplace
        controller={remote}
        onInspect={dialogs.openRemote}
        onUninstall={dialogs.requestUninstall}
        query={query}
      />
      {dialogs.detail ? (
        <MarketplaceDetailDialog
          entry={dialogs.detail}
          installed={dialogs.detailInstalled}
          onClose={dialogs.closeDetail}
        />
      ) : null}
      {dialogs.uninstallTarget ? (
        <MarketplaceUninstallDialog
          name={dialogs.uninstallTarget.name}
          busy={dialogs.uninstallBusy}
          onConfirm={() => void dialogs.confirmUninstall()}
          onCancel={dialogs.cancelUninstall}
        />
      ) : null}
    </>
  );
};
