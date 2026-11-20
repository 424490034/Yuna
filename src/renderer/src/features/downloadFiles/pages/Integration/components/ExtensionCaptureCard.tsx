import { t } from '../../../i18n';
import React from 'react';
import type { TrustedClientInfo } from '../../../../../../../main/utils/downloadBridge/types';
import type { ExtensionInstallBrowser } from '../../../../../../../main/utils/downloadBridge/extensionInstall';
import { DownloaderButton } from '../../../components/ui/Button';
import { EXTENSION_STORES } from '../extensionStores';
import type { CliIntegrationAction, IntegrationExtensionInfo } from '../types';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ClientDetail,
  ClientList,
  ClientMeta,
  ClientName,
  ClientRow,
  EmptyState,
  Hint,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Steps,
  Value,
} from '../styles';

/** 浏览器扩展安装卡片属性 */
interface ExtensionCaptureCardProps {
  /** 扩展目录信息 */
  info: IntegrationExtensionInfo | null;
  /** 当前进行中的操作 */
  pendingAction: CliIntegrationAction | null;
  /** 已连接扩展 */
  clients?: TrustedClientInfo[];
  /** 复制扩展路径 */
  onCopyPath: () => void;
  /** 打开扩展目录 */
  onOpenFolder: () => void;
  /** 安装或更新扩展 */
  onInstallExtension?: () => void;
  /** 准备标准清单 */
  onPrepareManifest?: (browser: ExtensionInstallBrowser) => void;
  /** 复制扩展 ID */
  onCopyExtensionId?: (extensionId: string) => void;
  /** 自动填入原生主机扩展 ID */
  onApplyDetectedIds?: () => void;
  /** 打开扩展商店 */
  onOpenStore?: (url: string) => void;
}

/**
 * 浏览器扩展安装说明卡片
 * @param props 组件属性
 * @returns 扩展卡片
 */
export const ExtensionCaptureCard: React.FC<ExtensionCaptureCardProps> = (
  props: ExtensionCaptureCardProps,
) => {
  const {
    info,
    pendingAction,
    clients = [],
    onCopyPath,
    onOpenFolder,
    onInstallExtension,
    onPrepareManifest,
    onCopyExtensionId,
    onApplyDetectedIds,
    onOpenStore,
  } = props;
  const available = Boolean(info?.available);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Browser download capture')}</CardTitle>
        <StatusBadge $tone={available ? 'ok' : 'warn'}>
          {available ? t('Available') : t('Unavailable')}
        </StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'After installing the browser extension, right-click links or native browser downloads are handed to the download center. The extension holds only a local loopback token; cookies and tokens are never written to logs.',
        )}
      </CardDescription>
      <Steps>
        <li>
          {t(
            'Install the extension first, then load the prepared manifest from the extension directory.',
          )}
        </li>
        <li>
          {t(
            'Generate a pairing code below and enter it in the extension popup.',
          )}
        </li>
        <li>
          {t('Check the extension details and click "Allow" to trust it.')}
        </li>
        <li>
          {t(
            'Grant cookie access in the extension as needed and enable automatic capture.',
          )}
        </li>
      </Steps>
      <InfoRow>
        <Label>{t('Extension directory')}</Label>
        <Value>
          <Mono>{info?.directory ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <Hint>
        {available
          ? t(
              'If the extension was loaded from the old folder, reload it once from this directory.',
            )
          : t(
              'Extension not installed yet. Click install to write the extension files.',
            )}
      </Hint>
      <Actions>
        {onInstallExtension ? (
          <DownloaderButton
            variant="primary"
            loading={pendingAction === 'install-extension'}
            onClick={onInstallExtension}
          >
            {t('Install / update extension')}
          </DownloaderButton>
        ) : null}
        <DownloaderButton
          loading={pendingAction === 'copy-extension'}
          disabled={!info?.directory}
          onClick={onCopyPath}
        >
          {t('Copy extension path')}
        </DownloaderButton>
        <DownloaderButton
          loading={pendingAction === 'open-extension'}
          disabled={!available}
          onClick={onOpenFolder}
        >
          {t('Open extension folder')}
        </DownloaderButton>
        {onPrepareManifest ? (
          <>
            <DownloaderButton
              variant="primary"
              loading={pendingAction === 'prepare-chrome'}
              disabled={!available}
              onClick={() => onPrepareManifest('chrome')}
            >
              {t('Prepare Chrome/Edge manifest')}
            </DownloaderButton>
            <DownloaderButton
              loading={pendingAction === 'prepare-firefox'}
              disabled={!available}
              onClick={() => onPrepareManifest('firefox')}
            >
              {t('Prepare Firefox manifest')}
            </DownloaderButton>
          </>
        ) : null}
      </Actions>

      <CardTitle>{t('Extension stores')}</CardTitle>
      <Actions>
        {EXTENSION_STORES.map((store) => (
          <DownloaderButton
            key={store.id}
            size="xs"
            disabled={!onOpenStore}
            onClick={() => onOpenStore?.(store.url)}
          >
            {t(store.label)}
          </DownloaderButton>
        ))}
      </Actions>
      <Hint>
        {t(
          'Store listing not published yet. Load the unpacked extension with the prepared manifest, or open the store search.',
        )}
      </Hint>

      <CardTitle>{t('Connected extensions')}</CardTitle>
      {clients.length === 0 ? (
        <EmptyState>{t('No connected extensions yet')}</EmptyState>
      ) : (
        <ClientList>
          {clients.map((client) => (
            <ClientRow key={client.id}>
              <ClientMeta>
                <ClientName>
                  {client.browser}
                  <StatusBadge $tone={client.connected ? 'ok' : 'muted'}>
                    {client.connected
                      ? t('Extension connected')
                      : t('Extension disconnected')}
                  </StatusBadge>
                </ClientName>
                <ClientDetail>
                  {t('Extension ID')}:{' '}
                  <Mono>{client.extensionId}</Mono>
                </ClientDetail>
              </ClientMeta>
              <Actions>
                {onCopyExtensionId ? (
                  <DownloaderButton
                    size="xs"
                    loading={pendingAction === 'copy-extension-id'}
                    onClick={() => onCopyExtensionId(client.extensionId)}
                  >
                    {t('Copy extension ID')}
                  </DownloaderButton>
                ) : null}
              </Actions>
            </ClientRow>
          ))}
        </ClientList>
      )}
      {onApplyDetectedIds ? (
        <Actions>
          <DownloaderButton
            size="xs"
            disabled={clients.length === 0}
            onClick={onApplyDetectedIds}
          >
            {t('Fill native host IDs')}
          </DownloaderButton>
        </Actions>
      ) : null}
    </Card>
  );
};
