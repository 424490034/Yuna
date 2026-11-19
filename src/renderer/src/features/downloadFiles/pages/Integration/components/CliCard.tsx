import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type {
  CliIntegrationAction,
  IntegrationCliInfo,
} from '../types';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  CodeBlock,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Steps,
  Value,
} from '../styles';

/** CLI 状态卡片属性 */
interface CliCardProps {
  /** CLI 集成信息 */
  info: IntegrationCliInfo | null;
  /** 是否加载中 */
  loading: boolean;
  /** 当前进行中的操作 */
  pendingAction: CliIntegrationAction | null;
  /** 刷新状态 */
  onRefresh: () => void;
  /** 复制命令 */
  onCopyCommand: () => void;
  /** 打开 CLI 目录 */
  onOpenFolder: () => void;
}

/**
 * 下载 CLI 状态卡片
 * @param props 组件属性
 * @returns CLI 卡片
 */
export const CliCard: React.FC<CliCardProps> = (props: CliCardProps) => {
  const { info, loading, pendingAction, onRefresh, onCopyCommand, onOpenFolder } =
    props;
  const cli = info;
  const available = Boolean(cli?.available);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Download CLI')}</CardTitle>
        <StatusBadge $tone={available ? 'ok' : 'warn'}>
          {available ? t('Available') : t('Unavailable')}
        </StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'The bundled CLI talks to the download center over the local loopback nodeServer. It reads the endpoint file first and never puts the token in the URL.',
        )}
      </CardDescription>
      <InfoRow>
        <Label>{t('Version')}</Label>
        <Value>
          <Mono>{cli?.version ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('CLI path')}</Label>
        <Value>
          <Mono>{cli?.scriptPath ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Endpoint file')}</Label>
        <Value>
          <Mono>{cli?.endpointFile ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Global command')}</Label>
        <Value>
          {cli?.globalCommandDetected ? t('Detected') : t('Not detected')}
        </Value>
      </InfoRow>
      <CodeBlock>
        <Mono>{cli?.command ?? '-'}</Mono>
      </CodeBlock>
      <Actions>
        <DownloaderButton
          loading={pendingAction === 'copy-cli'}
          disabled={!cli?.command}
          onClick={onCopyCommand}
        >
          {t('Copy CLI command')}
        </DownloaderButton>
        <DownloaderButton
          loading={pendingAction === 'open-cli'}
          disabled={!available}
          onClick={onOpenFolder}
        >
          {t('Open CLI folder')}
        </DownloaderButton>
        <DownloaderButton
          loading={loading || pendingAction === 'refresh'}
          onClick={onRefresh}
        >
          {t('Refresh')}
        </DownloaderButton>
      </Actions>
      <CardTitle>{t('CLI installation')}</CardTitle>
      <Steps>
        <li>
          {t(
            'Node.js 22+ is required. The CLI ships with the app; run the copied command directly.',
          )}
        </li>
        <li>
          {t(
            'To expose a global command, run the CLI install command with --apply, or run pnpm link --global in the CLI directory without rewriting PATH.',
          )}
        </li>
        <li>
          {t(
            'The CLI reads the endpoint file before the electron-store config and default ports, so it follows the actual nodeServer port.',
          )}
        </li>
      </Steps>
    </Card>
  );
};
