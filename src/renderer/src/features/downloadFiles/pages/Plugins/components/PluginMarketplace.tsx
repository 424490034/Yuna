import React, { useMemo } from 'react';
import { t } from '../../../i18n';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import { DownloaderButton } from '../../../components/ui/Button';
import type { RemoteMarketplaceController } from '../hooks/useRemoteMarketplace';
import { ActionRow, Badge } from '../sectionStyles';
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
  /** 远程市场控制器 */
  remote: RemoteMarketplaceController;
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
  remote,
}: PluginMarketplaceProps) => {
  /** 警告摘要文本 */
  const warningSummary = useMemo(
    () => t('{0} packages were skipped', { '0': warnings.length }),
    [warnings.length],
  );

  return (
    <>
      <MarketplaceSection>
        <MarketplaceHeader>
          <MarketplaceTitleBlock>
            <MarketplaceTitle>{t('Official plugin marketplace')}</MarketplaceTitle>
            <MarketplaceHint>
              {t(
                'Official plugins ship with the app. Installation still requires a valid plugin.sig signature.',
              )}
            </MarketplaceHint>
          </MarketplaceTitleBlock>
        </MarketplaceHeader>
        {loading && items.length === 0 ? (
          <MarketplaceEmpty>{t('Loading official plugins')}</MarketplaceEmpty>
        ) : items.length === 0 ? (
          <MarketplaceEmpty>
            {t('No official plugins available to install')}
          </MarketplaceEmpty>
        ) : (
          <MarketplaceGrid>
            {items.map((item) => (
              <MarketplaceCard key={item.id}>
                <MarketplaceCardHeader>
                  <MarketplaceCardTitleBlock>
                    <MarketplaceCardTitle>{item.name}</MarketplaceCardTitle>
                    <MarketplaceCardMeta>
                      {t('Version {0}', { '0': item.version })} · {item.author}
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
                <ActionRow>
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
            ))}
          </MarketplaceGrid>
        )}
        {warnings.length > 0 ? (
          <MarketplaceWarnings>
            <MarketplaceWarningsSummary>{warningSummary}</MarketplaceWarningsSummary>
            <MarketplaceWarningList>
              {warnings.map((warning) => (
                <MarketplaceWarningRow key={warning}>{warning}</MarketplaceWarningRow>
              ))}
            </MarketplaceWarningList>
          </MarketplaceWarnings>
        ) : null}
      </MarketplaceSection>
      <PluginRemoteMarketplace controller={remote} />
    </>
  );
};
