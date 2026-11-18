import { localized, t } from '../../../../i18n';
import React from 'react';
import { Server } from 'lucide-react';
import { BadgeTrigger } from './BadgeTrigger';
import { StatusDot } from './styles';
import type { EngineBadgeStatus } from './types';

/** 引擎徽标文案 */
export const ENGINE_TEXT: Record<EngineBadgeStatus, string> = localized({
  unknown: "Engine unknown",
  ready: "Engine ready",
  starting: "Engine starting",
  offline: "Engine offline",
  error: "Engine error",
});

/** 引擎徽标色调 */
const ENGINE_TONE: Record<
  EngineBadgeStatus,
  'ok' | 'info' | 'warn' | 'error' | 'muted'
> = {
  unknown: 'muted',
  ready: 'ok',
  starting: 'info',
  offline: 'error',
  error: 'error',
};

/** 引擎徽标属性 */
export interface EngineBadgeProps {
  /** 引擎状态 */
  status: EngineBadgeStatus;
  /** 打开引擎诊断 */
  onOpen?: () => void;
}

/**
 * 下载引擎徽标
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const EngineBadge: React.FC<EngineBadgeProps> = ({
  status,
  onOpen,
}: EngineBadgeProps) => (
  <BadgeTrigger
    title={t("Download engine status")}
    actionLabel={t("Open engine diagnostics")}
    onClick={onOpen}
  >
    <StatusDot $tone={ENGINE_TONE[status]} aria-hidden="true" />
    <Server aria-hidden="true" />
    <span>{ENGINE_TEXT[status]}</span>
  </BadgeTrigger>
);
