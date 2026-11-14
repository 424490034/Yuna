import { t } from '../../../i18n';
import React from 'react';
import type { SpeedLimitState } from '../../../../../apis/aria2/speedLimit';
import { formatSpeed } from '../../Downloads/utils';
import { REASON_TEXT } from './speedLimitPanelUtils';
import {
  Badge,
  BadgeRow,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 状态卡片属性 */
export interface SpeedLimitStatusCardProps {
  /** 限速状态 */
  state?: SpeedLimitState;
  /** 测速提供方数量 */
  providerCount: number;
}

/**
 * 限速状态卡片
 * @param props 属性
 * @returns 状态卡片
 */
export const SpeedLimitStatusCard: React.FC<SpeedLimitStatusCardProps> = ({
  state,
  providerCount,
}: SpeedLimitStatusCardProps) => (
  <StatusCard>
    <StatusLine>
      <span>{t("Currently active")}</span>
      <span>
        {state ? REASON_TEXT[state.activeReason] ?? state.activeReason : '—'}
      </span>
    </StatusLine>
    <StatusLine>
      <span>{t("Download / Upload")}</span>
      <span>
        {formatSpeed(state?.effective.download ?? 0)} /{' '}
        {formatSpeed(state?.effective.upload ?? 0)}
      </span>
    </StatusLine>
    <BadgeRow>
      <Badge $tone={providerCount > 0 ? 'ok' : 'warn'}>
        {t("Speed test providers")} {providerCount > 0 ? t("{0} items", { "0": providerCount }) : t("Not configured")}
      </Badge>
      <Badge $tone="muted">{t("Low-speed mode")} {state?.turtle ?? 'off'}</Badge>
    </BadgeRow>
  </StatusCard>
);
