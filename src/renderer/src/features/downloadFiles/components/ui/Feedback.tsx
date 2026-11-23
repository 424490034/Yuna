import { localized } from '../../i18n';
import React from 'react';
import { Empty } from 'antd';
import styled, { css, keyframes } from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 任务状态标签色调 */
export type DownloaderTone =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error'
  | 'seeding'
  | 'neutral';

/** 状态文本映射 */
export const DOWNLOADER_STATUS_TEXT: Record<DownloaderTone, string> = localized({
  queued: "Queued",
  downloading: "Downloading",
  paused: "Paused",
  completed: "Completed",
  error: "Error",
  seeding: "Seeding",
  neutral: "Unknown",
});

/** 色调样式 */
const toneStyles: Record<DownloaderTone, ReturnType<typeof css>> = {
  queued: css`
    background: #dbeafe;
    color: #1e40af;
  `,
  downloading: css`
    background: #dbeafe;
    color: #1e40af;
  `,
  paused: css`
    background: #fef3c7;
    color: #b45309;
  `,
  completed: css`
    background: #f1f5f9;
    color: #475569;
  `,
  error: css`
    background: #fee2e2;
    color: #b91c1c;
  `,
  seeding: css`
    background: #dcfce7;
    color: #15803d;
  `,
  neutral: css`
    background: var(--dl-muted);
    color: var(--dl-muted-foreground);
  `,
};

/** 状态标签 */
export const StatusPill = styled.span<{ $tone: DownloaderTone; $compact?: boolean }>`
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  flex-shrink: 0;
  min-height: ${(props) => (props.$compact ? '22px' : '24px')};
  border-radius: ${(props) => (props.$compact ? '5px' : '999px')};
  padding: ${(props) => (props.$compact ? '3px 8px' : '3px 10px')};
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.4;
  font-weight: ${(props) =>
    props.$compact
      ? DownloaderTheme.fontWeight.regular
      : DownloaderTheme.fontWeight.medium};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  ${(props) => toneStyles[props.$tone]}

  .download-center-root[data-theme='dark'] & {
    filter: brightness(0.9) saturate(0.9);
  }
`;

/** 徽标 */
export const Badge = styled.span<{ $variant?: 'outline' | 'secondary' }>`
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
  border: 1px solid var(--dl-border);
  color: var(--dl-muted-foreground);
  background: ${(props) =>
    props.$variant === 'secondary' ? 'var(--dl-secondary)' : 'transparent'};
`;

/** 进度轨道 */
const ProgressTrack = styled.div`
  position: relative;
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: var(--dl-muted);
  overflow: hidden;
`;

/** 进度填充 */
const ProgressFill = styled.div<{ $percent: number; $tone: DownloaderTone }>`
  height: 100%;
  border-radius: 999px;
  transition: width 160ms ease;
  width: ${(props) => `${Math.min(100, Math.max(0, props.$percent))}%`};
  background: ${(props) => {
    switch (props.$tone) {
      case 'completed':
      case 'seeding':
        return '#22c55e';
      case 'paused':
        return '#f59e0b';
      case 'error':
        return '#ef4444';
      case 'neutral':
        return '#94a3b8';
      default:
        return '#3b82f6';
    }
  }};
`;

/** 进度属性 */
export interface DownloaderProgressProps {
  /** 百分比 0-100 */
  percent: number;
  /** 状态色调 */
  tone?: DownloaderTone;
  /** 无障碍标签 */
  ariaLabel?: string;
}

/**
 * 下载进度条
 * @param props 进度属性
 * @returns 进度条元素
 */
export const DownloaderProgress: React.FC<DownloaderProgressProps> = ({
  percent,
  tone = 'downloading',
  ariaLabel,
}: DownloaderProgressProps) => {
  return (
    <ProgressTrack
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      aria-label={ariaLabel}
    >
      <ProgressFill $percent={percent} $tone={tone} />
    </ProgressTrack>
  );
};

/** 警告容器 */
export const Alert = styled.div<{ $tone?: 'error' | 'warning' | 'info' }>`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid
    ${(props) => {
      switch (props.$tone) {
        case 'error':
          return 'color-mix(in srgb, var(--dl-destructive) 40%, transparent)';
        case 'warning':
          return 'rgb(245 158 11 / 40%)';
        default:
          return 'var(--dl-border)';
      }
    }};
  background: ${(props) => {
    switch (props.$tone) {
      case 'error':
        return 'color-mix(in srgb, var(--dl-destructive) 10%, transparent)';
      case 'warning':
        return 'rgb(245 158 11 / 12%)';
      default:
        return 'var(--dl-muted)';
    }
  }};
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-foreground);
`;

/** 空态容器 */
const EmptyRoot = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 24px;

  .ant-empty {
    margin: 0;
  }

  .ant-empty-image {
    height: 44px;
    margin-bottom: 8px;
  }

  .ant-empty-footer {
    margin-top: 8px;
  }
`;

/** 空态内容 */
const EmptyContent = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
`;

/** 空态标题 */
const EmptyTitle = styled.div`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  letter-spacing: -0.01em;
  color: var(--dl-foreground);
`;

/** 空态描述 */
const EmptyDescription = styled.div`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 空态属性 */
export interface DownloaderEmptyProps {
  /** 标题 */
  title: string;
  /** 描述 */
  description?: string;
  /** 附加内容 */
  children?: React.ReactNode;
}

/**
 * 下载中心空态
 * @param props 空态属性
 * @returns 空态元素
 */
export const DownloaderEmpty: React.FC<DownloaderEmptyProps> = ({
  title,
  description,
  children,
}: DownloaderEmptyProps) => {
  return (
    <EmptyRoot>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <EmptyContent>
            <EmptyTitle>{title}</EmptyTitle>
            {description ? (
              <EmptyDescription>{description}</EmptyDescription>
            ) : null}
          </EmptyContent>
        }
      >
        {children}
      </Empty>
    </EmptyRoot>
  );
};

/** 旋转动画 */
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`;

/** 加载指示器 */
export const Spinner = styled.span<{ $size?: number }>`
  display: inline-block;
  width: ${(props) => `${props.$size ?? 16}px`};
  height: ${(props) => `${props.$size ?? 16}px`};
  border-radius: 50%;
  border: 2px solid currentColor;
  border-top-color: transparent;
  animation: ${spin} 700ms linear infinite;
`;

/** 纯文本占位 */
export const Muted = styled.span`
  color: var(--dl-muted-foreground);
`;
