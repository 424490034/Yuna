// info XPlaceholderBlock 组件 - 四种占位状态 + 计时器 + shimmer 骨架屏动画

import React, { useEffect, useMemo, useState } from 'react';
import { LoadingOutlined, SearchOutlined, ClockCircleOutlined, ApiOutlined } from '@ant-design/icons';
import type { PlaceholderStatus, PlaceholderStatusInfo, PlaceholderIconType } from './XPlaceholderBlock.types';
import type { XPlaceholderBlockProps } from './XPlaceholderBlock.types';
import {
  PlaceholderContainer,
  StatusRow,
  StatusIcon,
  StatusLabel,
  Timer,
  StatusDescription,
  ShimmerContainer,
  ShimmerBar,
} from './XPlaceholderBlock.styles';

/** 默认状态信息映射 */
const DEFAULT_STATUS_INFO: Record<PlaceholderStatus, PlaceholderStatusInfo> = {
  // info 思考中状态
  thinking: {
    label: '思考中',
    description: 'AI 正在思考...',
    icon: 'loading',
  },
  // info 连接中状态
  connecting: {
    label: '连接中',
    description: '正在连接服务器...',
    icon: 'connect',
  },
  // info 等待中状态
  waiting: {
    label: '等待中',
    description: '等待用户输入...',
    icon: 'wait',
  },
  // info 搜索中状态
  searching: {
    label: '搜索中',
    description: '正在搜索相关信息...',
    icon: 'search',
  },
};

/** 图标映射 */
const ICON_MAP: Record<PlaceholderIconType, React.ReactNode> = {
  // info loading 图标自带旋转动画
  loading: <LoadingOutlined />,
  // info 搜索图标
  search: <SearchOutlined />,
  // info 等待图标
  wait: <ClockCircleOutlined />,
  // info 连接图标
  connect: <ApiOutlined />,
};

/** shimmer 条宽度配置 - 模拟不同长度的文本行 */
const SHIMMER_WIDTHS = ['100%', '80%', '60%'];

/**
 * 格式化计时器显示文本
 * @param seconds 已耗时秒数
 * @returns 格式化后的时间文本（Xs 或 Xm Ys）
 */
function formatTimer(seconds: number): string {
  // info 不足 60 秒时只显示秒
  if (seconds < 60) {
    return `${seconds}s`;
  }
  // info 超过 60 秒时显示分秒
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

/** XPlaceholderBlock 组件 - 占位块渲染 */
export const XPlaceholderBlock: React.FC<XPlaceholderBlockProps> = ({
  status,
  showTimer = true,
  statusInfo,
}) => {
  // info 计时器秒数
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // info 每秒更新计时器
  useEffect(() => {
    // info 不显示计时器时不启动定时器
    if (!showTimer) {
      return;
    }

    // info 每秒递增秒数
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    // info 清理定时器
    return () => clearInterval(timer);
  }, [showTimer]);

  // info 合并默认状态信息和自定义覆盖
  const currentStatusInfo = useMemo<PlaceholderStatusInfo>(() => {
    const defaults = DEFAULT_STATUS_INFO[status];
    const overrides = statusInfo?.[status];
    return {
      label: overrides?.label ?? defaults.label,
      description: overrides?.description ?? defaults.description,
      icon: overrides?.icon ?? defaults.icon,
    };
  }, [status, statusInfo]);

  // info 计时器显示文本
  const timerText = useMemo(() => formatTimer(elapsedSeconds), [elapsedSeconds]);

  return (
    <PlaceholderContainer role="status" aria-live="polite">
      {/* 状态行：图标 + 标签 + 计时器 */}
      <StatusRow>
        <StatusIcon data-testid="status-icon">{ICON_MAP[currentStatusInfo.icon]}</StatusIcon>
        <StatusLabel>{currentStatusInfo.label}</StatusLabel>
        {showTimer && <Timer>{timerText}</Timer>}
      </StatusRow>

      {/* 状态描述文本 */}
      <StatusDescription>{currentStatusInfo.description}</StatusDescription>

      {/* shimmer 骨架屏 - 模拟文本加载 */}
      <ShimmerContainer>
        {SHIMMER_WIDTHS.map((width, index) => (
          <ShimmerBar key={index} $width={width} data-testid="shimmer-bar" />
        ))}
      </ShimmerContainer>
    </PlaceholderContainer>
  );
};
