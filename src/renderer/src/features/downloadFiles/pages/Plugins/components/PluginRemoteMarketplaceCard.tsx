import React from 'react';
import { t } from '../../../i18n';
import type { RemoteMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import { DownloaderButton } from '../../../components/ui/Button';
import { ActionRow, Badge } from '../sectionStyles';
import {
  MarketplaceCard,
  MarketplaceCardDesc,
  MarketplaceCardHeader,
  MarketplaceCardMeta,
  MarketplaceCardTitle,
  MarketplaceCardTitleBlock,
} from '../styles';

/** 远程市场卡片属性 */
export interface PluginRemoteMarketplaceCardProps {
  /** 市场条目 */
  item: RemoteMarketplaceItem;
  /** 正在操作的插件标识 */
  busyId: string | null;
  /** 查看市场详情 */
  onInspect: (item: RemoteMarketplaceItem) => void;
  /** 更新插件 */
  onUpdate: (item: RemoteMarketplaceItem) => void;
  /** 安装插件 */
  onInstall: (item: RemoteMarketplaceItem) => void;
  /** 卸载已安装插件 */
  onUninstall: (item: RemoteMarketplaceItem) => void;
}

/**
 * 远程插件市场卡片
 * @param props 卡片属性
 * @returns 市场卡片元素
 */
export const PluginRemoteMarketplaceCard: React.FC<
  PluginRemoteMarketplaceCardProps
> = ({
  item,
  busyId,
  onInspect,
  onUpdate,
  onInstall,
  onUninstall,
}: PluginRemoteMarketplaceCardProps) => {
  const busy = busyId === item.id;
  const blocked = busyId !== null && busyId !== item.id;

  // 键盘打开详情
  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onInspect(item);
    }
  };

  return (
    <MarketplaceCard
      $clickable
      role="button"
      tabIndex={0}
      aria-label={t('Open {0} details', { '0': item.name })}
      onClick={() => onInspect(item)}
      onKeyDown={handleKeyDown}
    >
      <MarketplaceCardHeader>
        <MarketplaceCardTitleBlock>
          <MarketplaceCardTitle>{item.name}</MarketplaceCardTitle>
          <MarketplaceCardMeta>
            {t('Version {0}', { '0': item.version })} · {item.author}
          </MarketplaceCardMeta>
        </MarketplaceCardTitleBlock>
        {item.revoked ? (
          <Badge $tone="warn">{t('Revoked')}</Badge>
        ) : item.updateAvailable ? (
          <Badge $tone="ok">{t('Update available')}</Badge>
        ) : item.installed ? (
          <Badge $tone="muted">{t('Installed')}</Badge>
        ) : item.channel === 'beta' ? (
          <Badge $tone="muted">{t('Beta')}</Badge>
        ) : null}
      </MarketplaceCardHeader>
      <MarketplaceCardDesc>{item.description}</MarketplaceCardDesc>
      {item.installed && item.installedVersion ? (
        <MarketplaceCardMeta>
          {t('Installed version {0}', { '0': item.installedVersion })}
        </MarketplaceCardMeta>
      ) : null}
      <ActionRow onClick={(event) => event.stopPropagation()}>
        <DownloaderButton
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={() => onInspect(item)}
        >
          {t('View details')}
        </DownloaderButton>
        {item.revoked ? (
          <DownloaderButton variant="outline" size="xs" disabled>
            {t('Revoked')}
          </DownloaderButton>
        ) : item.updateAvailable ? (
          <DownloaderButton
            variant="primary"
            size="xs"
            loading={busy}
            disabled={blocked}
            onClick={() => onUpdate(item)}
          >
            {t('Update')}
          </DownloaderButton>
        ) : item.installed ? (
          <DownloaderButton
            variant="destructive"
            size="xs"
            loading={busy}
            disabled={blocked}
            onClick={() => onUninstall(item)}
          >
            {t('Uninstall')}
          </DownloaderButton>
        ) : (
          <DownloaderButton
            variant="primary"
            size="xs"
            loading={busy}
            disabled={blocked}
            onClick={() => onInstall(item)}
          >
            {t('Install')}
          </DownloaderButton>
        )}
      </ActionRow>
    </MarketplaceCard>
  );
};
