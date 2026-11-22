import React, { useMemo } from 'react';
import { t } from '../../../i18n';
import type {
  MarketplaceChannel,
  RemoteMarketplaceItem,
} from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderInput, DownloaderSelect } from '../../../components/ui/Form';
import type { RemoteMarketplaceController } from '../hooks/useRemoteMarketplace';
import { matchesPluginSearch, sortMarketplaceItems } from '../utils/pluginList';
import { PluginConsentDialog } from './PluginConsentDialog';
import { PluginRemoteMarketplaceCard } from './PluginRemoteMarketplaceCard';
import {
  MarketplaceEmpty,
  MarketplaceError,
  MarketplaceGrid,
  MarketplaceHeader,
  MarketplaceHint,
  MarketplaceSection,
  MarketplaceSourceControls,
  MarketplaceSourceField,
  MarketplaceSourceInput,
  MarketplaceSourceLabel,
  MarketplaceSourceRow,
  MarketplaceStatus,
  MarketplaceTitle,
  MarketplaceTitleBlock,
} from '../styles';

/** 远程市场属性 */
export interface PluginRemoteMarketplaceProps {
  /** 远程市场控制器 */
  controller: RemoteMarketplaceController;
  /** 查看市场详情 */
  onInspect: (item: RemoteMarketplaceItem) => void;
  /** 卸载已安装插件 */
  onUninstall: (item: RemoteMarketplaceItem) => void;
  /** 搜索词 */
  query?: string;
}

/**
 * 远程插件市场区块
 * @param props 远程市场属性
 * @returns 远程市场元素
 */
export const PluginRemoteMarketplace: React.FC<
  PluginRemoteMarketplaceProps
> = ({
  controller,
  onInspect,
  onUninstall,
  query = '',
}: PluginRemoteMarketplaceProps) => {
  const result = controller.result;
  /** 全部远程插件 */
  const items = useMemo(() => result?.items ?? [], [result]);
  /** 过滤并排序后的远程插件 */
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
  const fetchedLabel = useMemo(
    () =>
      result?.fetchedAt
        ? new Date(result.fetchedAt).toLocaleString()
        : null,
    [result?.fetchedAt],
  );

  /** 渠道选项 */
  const channelOptions = useMemo(
    () => [
      { label: t('Stable'), value: 'stable' },
      { label: t('Beta'), value: 'beta' },
    ],
    [],
  );

  /** 切换渠道 */
  const handleChannelChange = (
    event: React.ChangeEvent<HTMLSelectElement>,
  ): void => {
    controller.setChannel(event.target.value as MarketplaceChannel);
  };

  /** 构建区块内容 */
  const content = useMemo(() => {
    if (!result || (controller.loading && items.length === 0)) {
      return (
        <MarketplaceEmpty>{t('Loading remote marketplace')}</MarketplaceEmpty>
      );
    }
    if (result.status === 'unconfigured') {
      return (
        <MarketplaceEmpty>
          {t('Remote marketplace is not configured')}
        </MarketplaceEmpty>
      );
    }
    if (result.status === 'error' && items.length === 0) {
      return (
        <MarketplaceError>
          {result.error?.message || t('Failed to load remote marketplace')}
        </MarketplaceError>
      );
    }
    if (items.length === 0) {
      return (
        <MarketplaceEmpty>{t('No remote plugins available')}</MarketplaceEmpty>
      );
    }
    if (visibleItems.length === 0) {
      return <MarketplaceEmpty>{t('No matching plugins')}</MarketplaceEmpty>;
    }
    return (
      <MarketplaceGrid>
        {visibleItems.map((item) => (
          <PluginRemoteMarketplaceCard
            key={item.id}
            item={item}
            busyId={controller.busyId}
            onInspect={onInspect}
            onUninstall={onUninstall}
            onUpdate={(entry) => void controller.update(entry)}
            onInstall={(entry) => void controller.install(entry)}
          />
        ))}
      </MarketplaceGrid>
    );
  }, [controller, items, visibleItems, result, onInspect, onUninstall]);

  return (
    <MarketplaceSection>
      <MarketplaceHeader>
        <MarketplaceTitleBlock>
          <MarketplaceTitle>{t('Remote plugin marketplace')}</MarketplaceTitle>
          <MarketplaceHint>
            {t(
              'Install plugins from a remote HTTPS index. The index and every package must carry a valid Ed25519 signature.',
            )}
          </MarketplaceHint>
        </MarketplaceTitleBlock>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={controller.refreshing}
          disabled={controller.saving}
          onClick={() => void controller.refresh()}
        >
          {t('Refresh remote marketplace')}
        </DownloaderButton>
      </MarketplaceHeader>
      {fetchedLabel ? (
        <MarketplaceStatus>
          {t('Last fetched')}: {fetchedLabel}
          {result?.cached ? ` · ${t('Marketplace snapshot cached')}` : ''}
        </MarketplaceStatus>
      ) : null}
      <MarketplaceSourceRow>
        <MarketplaceSourceField>
          <MarketplaceSourceLabel>
            {t('Marketplace source')}
          </MarketplaceSourceLabel>
          <MarketplaceHint>
            {t('Enter an HTTPS index URL and choose a release channel')}
          </MarketplaceHint>
        </MarketplaceSourceField>
        <MarketplaceSourceControls>
          <MarketplaceSourceInput>
            <DownloaderInput
              value={controller.sourceUrl}
              placeholder={t('Remote marketplace URL')}
              disabled={controller.saving}
              onChange={(event) => controller.setSourceUrl(event.target.value)}
            />
          </MarketplaceSourceInput>
          <DownloaderSelect
            value={controller.channel}
            options={channelOptions}
            disabled={controller.saving}
            onChange={handleChannelChange}
          />
          <DownloaderButton
            variant="primary"
            size="sm"
            loading={controller.saving}
            disabled={controller.saving}
            onClick={() => void controller.saveSource()}
          >
            {t('Save source')}
          </DownloaderButton>
        </MarketplaceSourceControls>
      </MarketplaceSourceRow>
      {result?.status === 'stale' ? (
        <MarketplaceStatus>
          {t('Showing the last successful snapshot')}
        </MarketplaceStatus>
      ) : null}
      {result?.status === 'stale' && result.error ? (
        <MarketplaceStatus>
          {t('Remote marketplace rejected: {0}', {
            '0': result.error.message,
          })}
        </MarketplaceStatus>
      ) : null}
      {content}
      {controller.consent ? (
        <PluginConsentDialog
          key={`${controller.consent.item.id}-${controller.consent.preview.manifest.version}`}
          preview={controller.consent.preview}
          busy={controller.busyId !== null}
          onConfirm={(grants) => void controller.confirmConsent(grants)}
          onCancel={controller.cancelConsent}
        />
      ) : null}
    </MarketplaceSection>
  );
};
