import { localized, t } from '../../../../i18n';
import React from 'react';
import { Globe } from 'lucide-react';
import { BadgeBase, StatusDot } from './styles';
import type { NatBadgeStatus } from './types';

/** NAT 徽标文案 */
export const NAT_TEXT: Record<NatBadgeStatus, string> = localized({
  unknown: "NAT unknown",
  disabled: "NAT disabled",
  connecting: "NAT connecting",
  pending: "NAT pending mapping",
  mapped: "NAT mapped",
  error: "NAT error",
});

/** NAT 徽标色调 */
const NAT_TONE: Record<
  NatBadgeStatus,
  'ok' | 'info' | 'warn' | 'error' | 'muted'
> = {
  unknown: 'muted',
  disabled: 'muted',
  connecting: 'info',
  pending: 'warn',
  mapped: 'ok',
  error: 'error',
};

/** NAT 徽标属性 */
export interface NatBadgeProps {
  /** NAT 状态 */
  status: NatBadgeStatus;
}

/**
 * NAT 端口映射徽标
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const NatBadge: React.FC<NatBadgeProps> = ({
  status,
}: NatBadgeProps) => (
  <BadgeBase title={t("NAT port mapping status")}>
    <StatusDot $tone={NAT_TONE[status]} aria-hidden="true" />
    <Globe aria-hidden="true" />
    <span>{NAT_TEXT[status]}</span>
  </BadgeBase>
);
