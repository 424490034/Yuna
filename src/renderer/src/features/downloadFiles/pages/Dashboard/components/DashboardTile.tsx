import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 磁贴容器 */
const Tile = styled.div<{ $compact?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: ${(props) => (props.$compact ? '8px' : '12px')};
  min-height: ${(props) => (props.$compact ? '120px' : '144px')};
  min-width: 0;
  padding: ${(props) => (props.$compact ? '14px' : '20px')};
  overflow: hidden;
  border-radius: var(--dl-tile-radius);
  border: 1px solid color-mix(in srgb, var(--dl-foreground) 7%, transparent);
  background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--dl-card) 98%, transparent),
      color-mix(in srgb, var(--dl-card) 93%, transparent)
    ),
    var(--dl-card);
  box-shadow: 0 1px 2px
    color-mix(in srgb, var(--dl-foreground) 5%, transparent);

  .download-center-root[data-theme='dark'] & {
    border-color: color-mix(in srgb, var(--dl-foreground) 10%, transparent);
    background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--dl-card) 95%, transparent),
        color-mix(in srgb, var(--dl-card) 90%, transparent)
      ),
      var(--dl-card);
  }
`;

/** 磁贴头部 */
const Head = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-height: 30px;
`;

/** 磁贴标签 */
const Label = styled.span<{ $compact?: boolean }>`
  min-width: 0;
  font-size: ${(props) =>
    props.$compact
      ? DownloaderTheme.fontSize.micro
      : DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 16px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: none;
`;

/** 磁贴操作区 */
const Action = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 磁贴内容 */
const Content = styled.div<{ $scrollable?: boolean }>`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: ${(props) => (props.$scrollable ? 'auto' : 'hidden')};
`;

/** 主数值 */
export const TileMetric = styled.div<{ $compact?: boolean; $summary?: boolean }>`
  display: inline-flex;
  align-items: baseline;
  flex-shrink: 0;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  font-size: ${(props) =>
    props.$summary
      ? DownloaderTheme.fontSize.title
      : props.$compact
        ? DownloaderTheme.fontSize.panel
        : DownloaderTheme.fontSize.metric};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** 主数值单位 */
export const TileUnit = styled.span<{ $compact?: boolean }>`
  font-size: ${(props) =>
    props.$compact
      ? DownloaderTheme.fontSize.tiny
      : DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.regular};
  color: var(--dl-foreground);
`;

/** 副文本 */
export const TileCaption = styled.span<{ $compact?: boolean }>`
  min-width: 0;
  max-width: 100%;
  flex-shrink: 0;
  line-height: 1.2;
  font-size: ${(props) =>
    props.$compact
      ? DownloaderTheme.fontSize.micro
      : DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 磁贴属性 */
export interface DashboardTileProps {
  /** 标签 */
  label: string;
  /** 操作区 */
  action?: React.ReactNode;
  /** 内容 */
  children: React.ReactNode;
  /** 是否紧凑 */
  compact?: boolean;
  /** 内容超出时是否滚动 */
  scrollable?: boolean;
}

/**
 * 仪表盘磁贴
 * @param props 磁贴属性
 * @returns 磁贴元素
 */
export const DashboardTile: React.FC<DashboardTileProps> = ({
  label,
  action,
  children,
  compact = false,
  scrollable = false,
}: DashboardTileProps) => {
  return (
    <Tile
      $compact={compact}
      data-testid="dashboard-tile"
      data-compact={compact}
    >
      <Head>
        <Label $compact={compact}>{label}</Label>
        {action ? <Action>{action}</Action> : null}
      </Head>
      <Content $scrollable={scrollable}>{children}</Content>
    </Tile>
  );
};
