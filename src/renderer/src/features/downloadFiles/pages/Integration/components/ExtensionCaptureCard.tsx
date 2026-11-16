import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Steps,
  Value,
} from '../styles';
import type { ExtensionRelayController } from '../hooks/useExtensionRelay';

/** 浏览器扩展安装卡片属性 */
interface ExtensionCaptureCardProps {
  /** 扩展 Relay 控制器 */
  relay: ExtensionRelayController;
}

/**
 * 浏览器扩展安装说明卡片
 * 与 IDE「设置 → 外部调用 → 浏览器」共用同一份已安装扩展目录
 * @param props 组件属性
 * @returns 扩展卡片
 */
export const ExtensionCaptureCard: React.FC<ExtensionCaptureCardProps> = (
  props: ExtensionCaptureCardProps,
) => {
  const { relay } = props;
  const status = relay.status;
  const installed = Boolean(status?.extension.installed);
  const needsUpdate = Boolean(status?.extension.needsUpdate);
  const directory = status?.extension.dir ?? '';
  const installLabel = needsUpdate
    ? t('Update extension')
    : installed
      ? t('Reinstall extension')
      : t('Install extension');

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Browser download capture')}</CardTitle>
        <StatusBadge $tone={installed && !needsUpdate ? 'ok' : 'warn'}>
          {installed
            ? needsUpdate
              ? t('Update available')
              : t('Available')
            : t('Unavailable')}
        </StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'After installing the browser extension, right-click links or native browser downloads are handed to the download center. The extension holds only a local loopback token; cookies and tokens are never written to logs.',
        )}
      </CardDescription>
      <Steps>
        <li>{t('Click "Install extension" to write the extension into the app data folder.')}</li>
        <li>{t('Open the browser extension manager and load the installed folder as an unpacked extension.')}</li>
        <li>
          {t(
            'Generate a pairing code below and enter it in the extension popup.',
          )}
        </li>
        <li>{t('Check the extension details and click "Allow" to trust it.')}</li>
      </Steps>
      <InfoRow>
        <Label>{t('Installed extension directory')}</Label>
        <Value>
          <Mono>{directory || '-'}</Mono>
        </Value>
      </InfoRow>
      <Actions>
        <DownloaderButton
          loading={relay.busy === 'install'}
          disabled={relay.busy !== null}
          onClick={relay.install}
        >
          {installLabel}
        </DownloaderButton>
        <DownloaderButton
          loading={relay.busy === 'openExtensions'}
          disabled={relay.busy !== null}
          onClick={relay.openExtensions}
        >
          {t('Open extension manager')}
        </DownloaderButton>
        <DownloaderButton
          loading={relay.busy === 'openFolder'}
          disabled={relay.busy !== null || !installed}
          onClick={relay.openFolder}
        >
          {t('Open extension folder')}
        </DownloaderButton>
        <DownloaderButton
          loading={relay.busy === 'copy'}
          disabled={relay.busy !== null || !directory}
          onClick={relay.copyPath}
        >
          {t('Copy extension path')}
        </DownloaderButton>
        <DownloaderButton
          loading={relay.busy === 'refresh'}
          disabled={relay.busy !== null}
          onClick={relay.refresh}
        >
          {t('Refresh')}
        </DownloaderButton>
      </Actions>
      {relay.error ? <CardDescription>{relay.error}</CardDescription> : null}
    </Card>
  );
};
