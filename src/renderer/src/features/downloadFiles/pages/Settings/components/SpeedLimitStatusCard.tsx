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
      <span>当前生效</span>
      <span>
        {state ? REASON_TEXT[state.activeReason] ?? state.activeReason : '—'}
      </span>
    </StatusLine>
    <StatusLine>
      <span>下载 / 上传</span>
      <span>
        {formatSpeed(state?.effective.download ?? 0)} /{' '}
        {formatSpeed(state?.effective.upload ?? 0)}
      </span>
    </StatusLine>
    <BadgeRow>
      <Badge $tone={providerCount > 0 ? 'ok' : 'warn'}>
        测速提供方 {providerCount > 0 ? `${providerCount} 个` : '未配置'}
      </Badge>
      <Badge $tone="muted">低速模式 {state?.turtle ?? 'off'}</Badge>
    </BadgeRow>
  </StatusCard>
);
