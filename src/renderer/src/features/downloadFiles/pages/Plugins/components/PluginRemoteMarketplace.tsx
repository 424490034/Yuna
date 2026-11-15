import React, { useMemo } from 'react';
import { t } from '../../../i18n';
import type { MarketplaceChannel } from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderInput, DownloaderSelect } from '../../../components/ui/Form';
import type { RemoteMarketplaceController } from '../hooks/useRemoteMarketplace';
import { ActionRow, Badge } from '../sectionStyles';
import { PluginConsentDialog } from './PluginConsentDialog';
import {
  MarketplaceCard,
  MarketplaceCardDesc,
  MarketplaceCardHeader,
  MarketplaceCardMeta,
  MarketplaceCardTitle,
  MarketplaceCardTitleBlock,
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
}

/**
 * 远程插件市场区块
 * @param props 远程市场属性
 * @returns 远程市场元素
 */
export const PluginRemoteMarketplace: React.FC<PluginRemoteMarketplaceProps> = ({
  controller,
}: PluginRemoteMarketplaceProps) => {
  const result = controller.result;
  const items = useMemo(() => result?.items ?? [], [result]);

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
    return (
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
            <ActionRow>
              {item.revoked ? (
                <DownloaderButton variant="outline" size="xs" disabled>
                  {t('Revoked')}
                </DownloaderButton>
              ) : item.updateAvailable ? (
                <DownloaderButton
                  variant="primary"
                  size="xs"
                  loading={controller.busyId === item.id}
                  disabled={
                    controller.busyId !== null &&
                    controller.busyId !== item.id
                  }
                  onClick={() => void controller.update(item)}
                >
                  {t('Update')}
                </DownloaderButton>
              ) : item.installed ? (
                <DownloaderButton variant="outline" size="xs" disabled>
                  {t('Installed')}
                </DownloaderButton>
              ) : (
                <DownloaderButton
                  variant="primary"
                  size="xs"
                  loading={controller.busyId === item.id}
                  disabled={
                    controller.busyId !== null &&
                    controller.busyId !== item.id
                  }
                  onClick={() => void controller.install(item)}
                >
                  {t('Install')}
                </DownloaderButton>
              )}
            </ActionRow>
          </MarketplaceCard>
        ))}
      </MarketplaceGrid>
    );
  }, [controller, items, result]);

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
      </MarketplaceHeader>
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
