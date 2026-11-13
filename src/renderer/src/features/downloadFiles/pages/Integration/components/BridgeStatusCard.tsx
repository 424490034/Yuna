import { t } from '../../../i18n';
import React from 'react';
import type { BridgeHealthInfo } from '../../../../../../../main/utils/downloadBridge/types';
import {
  Card,
  CardDescription,
  CardTitle,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Value,
} from '../styles';

/** 桥接状态卡片属性 */
interface BridgeStatusCardProps {
  /** 桥接状态 */
  health: BridgeHealthInfo | null;
}

/**
 * 桥接状态卡片
 * @param props 组件属性
 * @returns 状态卡片
 */
export const BridgeStatusCard: React.FC<BridgeStatusCardProps> = ({
  health,
}: BridgeStatusCardProps) => {
  const running = Boolean(health?.running);
  return (
    <Card>
      <CardTitle>{t("Local bridge status")}</CardTitle>
      <CardDescription>
        {t("The extension communicates with the download center only over the local loopback address; tokens never appear in URL query strings.")}
      </CardDescription>
      <InfoRow>
        <Label>{t("Run status")}</Label>
        <Value>
          <StatusBadge $tone={running ? 'ok' : 'error'}>
            {running ? t("Running") : t("Not running")}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t("HTTP address")}</Label>
        <Value>
          <Mono>{health?.address ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t("WebSocket address")}</Label>
        <Value>
          <Mono>{health?.wsUrl ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t("Trusted extensions")}</Label>
        <Value>
          {health ? t("{0} total, {1} online", { "0": health.clientCount, "1": health.connectedCount }) : '-'}
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t("Protocol version")}</Label>
        <Value>v{health?.protocolVersion ?? 1}</Value>
      </InfoRow>
    </Card>
  );
};
