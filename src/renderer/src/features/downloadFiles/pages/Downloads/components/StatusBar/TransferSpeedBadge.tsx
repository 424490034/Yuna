import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { formatBytes } from '../../utils';
import { BadgeBase, SpeedText } from './styles';

/** 传输速度徽标属性 */
export interface TransferSpeedBadgeProps {
  /** 下载速度（字节/秒） */
  downloadSpeed: number | null;
  /** 上传速度（字节/秒） */
  uploadSpeed: number | null;
}

/**
 * 格式化速度值
 * @param value 字节/秒
 * @returns 可读文本
 */
const formatRate = (value: number | null): string => {
  if (value === null) {
    return '未知';
  }
  return value <= 0 ? '0 B/s' : `${formatBytes(value, 1)}/s`;
};

/**
 * 传输速度徽标
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const TransferSpeedBadge: React.FC<TransferSpeedBadgeProps> = ({
  downloadSpeed,
  uploadSpeed,
}: TransferSpeedBadgeProps) => (
  <BadgeBase title="当前传输速度">
    <ArrowDown aria-hidden="true" />
    <SpeedText>{formatRate(downloadSpeed)}</SpeedText>
    <ArrowUp aria-hidden="true" />
    <SpeedText>{formatRate(uploadSpeed)}</SpeedText>
  </BadgeBase>
);
