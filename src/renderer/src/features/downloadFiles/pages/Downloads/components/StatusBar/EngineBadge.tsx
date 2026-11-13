import React from 'react';
import { Server } from 'lucide-react';
import { BadgeBase, StatusDot } from './styles';
import type { EngineBadgeStatus } from './types';

/** 引擎徽标文案 */
export const ENGINE_TEXT: Record<EngineBadgeStatus, string> = {
  unknown: '引擎 未知',
  ready: '引擎 就绪',
  starting: '引擎 启动中',
  offline: '引擎 离线',
  error: '引擎 异常',
};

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
}

/**
 * 下载引擎徽标
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const EngineBadge: React.FC<EngineBadgeProps> = ({
  status,
}: EngineBadgeProps) => (
  <BadgeBase title="下载引擎状态">
    <StatusDot $tone={ENGINE_TONE[status]} aria-hidden="true" />
    <Server aria-hidden="true" />
    <span>{ENGINE_TEXT[status]}</span>
  </BadgeBase>
);
