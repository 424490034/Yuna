import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 磁贴容器 */
const Tile = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 128px;
  min-width: 0;
  padding: 16px;
  border-radius: var(--dl-tile-radius);
  border: 1px solid color-mix(in srgb, var(--dl-foreground) 7%, transparent);
  background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--dl-card) 98%, transparent),
      color-mix(in srgb, var(--dl-card) 93%, transparent)
    ),
    var(--dl-card);
  box-shadow: 0 1px 2px rgb(0 0 0 / 5%);

  body[data-theme='dark'] & {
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
  gap: 8px;
  min-height: 24px;
  margin-top: -4px;
`;

/** 磁贴标签 */
const Label = styled.span`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.micro};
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
  gap: 4px;
  margin-right: -4px;
`;

/** 磁贴内容 */
const Content = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
`;

/** 主数值 */
export const TileMetric = styled.div`
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-size: ${DownloaderTheme.fontSize.metric};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1;
  font-variant-numeric: tabular-nums;
`;

/** 主数值单位 */
export const TileUnit = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.regular};
  color: var(--dl-foreground);
`;

/** 副文本 */
export const TileCaption = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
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
}: DashboardTileProps) => {
  return (
    <Tile>
      <Head>
        <Label>{label}</Label>
        {action ? <Action>{action}</Action> : null}
      </Head>
      <Content>{children}</Content>
    </Tile>
  );
};
