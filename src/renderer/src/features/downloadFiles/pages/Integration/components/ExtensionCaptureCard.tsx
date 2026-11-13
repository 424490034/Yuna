import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { CliIntegrationAction, IntegrationExtensionInfo } from '../types';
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

/** 浏览器扩展安装卡片属性 */
interface ExtensionCaptureCardProps {
  /** 扩展目录信息 */
  info: IntegrationExtensionInfo | null;
  /** 当前进行中的操作 */
  pendingAction: CliIntegrationAction | null;
  /** 复制扩展路径 */
  onCopyPath: () => void;
  /** 打开扩展目录 */
  onOpenFolder: () => void;
}

/**
 * 浏览器扩展安装说明卡片
 * @param props 组件属性
 * @returns 扩展卡片
 */
export const ExtensionCaptureCard: React.FC<ExtensionCaptureCardProps> = (
  props: ExtensionCaptureCardProps,
) => {
  const { info, pendingAction, onCopyPath, onOpenFolder } = props;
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
            'Load the matching browser manifest from resources/download-extension.',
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
      <Actions>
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
      </Actions>
    </Card>
  );
};
