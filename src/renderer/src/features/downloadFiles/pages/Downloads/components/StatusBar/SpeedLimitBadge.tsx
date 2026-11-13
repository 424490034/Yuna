import React from 'react';
import { Gauge } from 'lucide-react';
import { formatBytes } from '../../utils';
import { BadgeBase, SpeedText } from './styles';

/** 限速徽标属性 */
export interface SpeedLimitBadgeProps {
  /** 下载限速（字节/秒） */
  downloadLimit: number | null;
  /** 上传限速（字节/秒） */
  uploadLimit: number | null;
}

/**
 * 格式化限速值
 * @param value 字节/秒
 * @returns 可读文本
 */
const formatLimit = (value: number): string =>
  value > 0 ? `${formatBytes(value, 1)}/s` : '不限';

/**
 * 下载限速徽标
 * 直接读取实时全局配置，缺失时显示未知
 * @param props 徽标属性
 * @returns 徽标元素
 */
export const SpeedLimitBadge: React.FC<SpeedLimitBadgeProps> = ({
  downloadLimit,
  uploadLimit,
}: SpeedLimitBadgeProps) => {
  const known = downloadLimit !== null && uploadLimit !== null;
  const unlimited =
    known && downloadLimit === 0 && uploadLimit === 0;

  return (
    <BadgeBase title="全局下载限速">
      <Gauge aria-hidden="true" />
      {!known ? (
        <span>限速 未知</span>
      ) : unlimited ? (
        <span>不限速</span>
      ) : (
        <SpeedText>
          限速 ↓{formatLimit(downloadLimit)} ↑{formatLimit(uploadLimit)}
        </SpeedText>
      )}
    </BadgeBase>
  );
};
