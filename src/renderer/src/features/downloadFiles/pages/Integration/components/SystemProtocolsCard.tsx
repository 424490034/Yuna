import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { CliIntegrationAction, IntegrationProtocolInfo } from '../types';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  InfoRow,
  Label,
  StatusBadge,
  Value,
} from '../styles';

/** 系统协议状态卡片属性 */
interface SystemProtocolsCardProps {
  /** 系统协议信息 */
  info: IntegrationProtocolInfo | null;
  /** 是否加载中 */
  loading: boolean;
  /** 当前进行中的操作 */
  pendingAction: CliIntegrationAction | null;
  /** 刷新状态 */
  onRefresh: () => void;
  /** 打开系统默认应用设置 */
  onOpenSettings: () => void;
  /** 修复协议注册 */
  onRepairProtocols?: () => void;
  /** 取消协议注册 */
  onUnregisterProtocols?: () => void;
}

/** 协议状态展示 */
const protocolText = (value: boolean | null, supported: boolean): string => {
  if (!supported) {
    return t('Unsupported platform');
  }
  if (value === null) {
    return t('Not detected');
  }
  return value ? t('Registered') : t('Not registered');
};

/** 协议状态色调 */
const protocolTone = (
  value: boolean | null,
  supported: boolean,
): 'ok' | 'warn' | 'muted' => {
  if (!supported || value === null) {
    return 'muted';
  }
  return value ? 'ok' : 'warn';
};

/**
 * 系统协议注册状态卡片
 * @param props 组件属性
 * @returns 协议卡片
 */
export const SystemProtocolsCard: React.FC<SystemProtocolsCardProps> = (
  props: SystemProtocolsCardProps,
) => {
  const {
    info,
    loading,
    pendingAction,
    onRefresh,
    onOpenSettings,
    onRepairProtocols,
    onUnregisterProtocols,
  } = props;
  const supported = Boolean(info?.supported);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('System protocols')}</CardTitle>
        <StatusBadge $tone={supported ? 'ok' : 'muted'}>
          {supported ? t('Detection supported') : t('Unsupported platform')}
        </StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'The installer registers yuna:// and magnet: links for the operating system. Registration status is read from the system registry; tokens never appear in protocol URLs.',
        )}
      </CardDescription>
      <InfoRow>
        <Label>{t('yuna protocol')}</Label>
        <Value>
          <StatusBadge $tone={protocolTone(info?.yuna ?? null, supported)}>
            {protocolText(info?.yuna ?? null, supported)}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('magnet protocol')}</Label>
        <Value>
          <StatusBadge $tone={protocolTone(info?.magnet ?? null, supported)}>
            {protocolText(info?.magnet ?? null, supported)}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Legacy mo protocol')}</Label>
        <Value>
          <StatusBadge $tone={protocolTone(info?.mo ?? null, supported)}>
            {protocolText(info?.mo ?? null, supported)}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Legacy motrix protocol')}</Label>
        <Value>
          <StatusBadge $tone={protocolTone(info?.motrix ?? null, supported)}>
            {protocolText(info?.motrix ?? null, supported)}
          </StatusBadge>
        </Value>
      </InfoRow>
      <CardDescription>
        {t(
          'Only yuna:// and magnet: are repaired. Legacy mo:// and motrix:// are shown from the actual system registration.',
        )}
      </CardDescription>
      <Actions>
        <DownloaderButton
          loading={pendingAction === 'open-protocols'}
          disabled={!supported}
          onClick={onOpenSettings}
        >
          {t('Open default apps settings')}
        </DownloaderButton>
        {onRepairProtocols ? (
          <DownloaderButton
            variant="primary"
            loading={pendingAction === 'repair-protocols'}
            disabled={!supported}
            onClick={onRepairProtocols}
          >
            {t('Repair protocol registration')}
          </DownloaderButton>
        ) : null}
        {onUnregisterProtocols ? (
          <DownloaderButton
            variant="destructive"
            loading={pendingAction === 'unregister-protocols'}
            disabled={!supported}
            onClick={onUnregisterProtocols}
          >
            {t('Unregister protocols')}
          </DownloaderButton>
        ) : null}
        <DownloaderButton
          loading={loading || pendingAction === 'refresh'}
          onClick={onRefresh}
        >
          {t('Refresh')}
        </DownloaderButton>
      </Actions>
    </Card>
  );
};
