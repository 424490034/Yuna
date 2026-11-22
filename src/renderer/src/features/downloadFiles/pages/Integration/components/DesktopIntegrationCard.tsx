import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { DesktopIntegrationCardProps } from '../types';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Hint,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Value,
} from '../styles';

/**
 * 解析运行形态展示文案
 * @param status 桌面集成状态
 * @returns 运行形态文案
 */
const runtimeText = (
  status: DesktopIntegrationCardProps['status'],
): string => {
  if (!status) {
    return t('Not detected');
  }
  if (status.runtimeKind === 'appimage') {
    return t('AppImage runtime');
  }
  if (status.runtimeKind === 'linux-package') {
    return t('Linux package');
  }
  return t('Unsupported platform');
};

/**
 * Linux 桌面集成卡片
 * @param props 组件属性
 * @returns 卡片内容
 */
export const DesktopIntegrationCard: React.FC<DesktopIntegrationCardProps> = (
  props: DesktopIntegrationCardProps,
) => {
  const {
    status,
    loading,
    installLoading,
    uninstallLoading,
    message,
    onRefresh,
    onInstall,
    onUninstall,
  } = props;
  const supported = Boolean(status?.supported);
  const installed = Boolean(
    status?.desktopEntryInstalled &&
      status?.iconInstalled &&
      status?.protocolHandlerInstalled,
  );
  const tone = !supported ? 'muted' : installed ? 'ok' : 'warn';
  const badgeText = !supported
    ? t('Unsupported platform')
    : installed
      ? t('Installed')
      : t('Not installed');
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Linux desktop integration')}</CardTitle>
        <StatusBadge $tone={tone}>{badgeText}</StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'Installs a user-level desktop entry, application icon, yuna:// and magnet: protocol handlers, and native messaging manifests. Files are written under your home directory and never overwrite other applications.',
        )}
      </CardDescription>
      <InfoRow>
        <Label>{t('Runtime')}</Label>
        <Value>{runtimeText(status)}</Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Application file')}</Label>
        <Value>
          <Mono>{status?.appImagePath ?? status?.execPath ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Desktop entry')}</Label>
        <Value>
          <Mono>{status?.desktopEntryPath ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Application icon')}</Label>
        <Value>
          <Mono>{status?.iconPath ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Protocol handler')}</Label>
        <Value>
          <StatusBadge
            $tone={status?.protocolHandlerInstalled ? 'ok' : 'warn'}
          >
            {status?.protocolHandlerInstalled
              ? t('Registered')
              : t('Not registered')}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Native host manifests')}</Label>
        <Value>
          <StatusBadge $tone={status?.nativeHostInstalled ? 'ok' : 'warn'}>
            {status?.nativeHostInstalled
              ? (status.nativeHostBrowsers.join(', ') || t('Installed'))
              : t('Not installed')}
          </StatusBadge>
        </Value>
      </InfoRow>
      <Actions>
        <DownloaderButton loading={loading} onClick={onRefresh}>
          {t('Refresh')}
        </DownloaderButton>
        <DownloaderButton
          loading={installLoading}
          disabled={!supported || uninstallLoading}
          onClick={onInstall}
        >
          {t('Install desktop integration')}
        </DownloaderButton>
        <DownloaderButton
          loading={uninstallLoading}
          disabled={!supported || installLoading || !installed}
          onClick={onUninstall}
        >
          {t('Uninstall desktop integration')}
        </DownloaderButton>
      </Actions>
      {status?.warnings.length ? (
        <Hint $error>{status.warnings.join(' ')}</Hint>
      ) : null}
      {message ? <Hint $error={message.error}>{message.text}</Hint> : null}
    </Card>
  );
};
