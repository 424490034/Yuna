import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { TaskStatus } from '../../../../../../apis/aria2/query';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 40%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 层级 */
const Tier = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 地址 */
const Url = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

/** 空态 */
const Empty = styled.div`
  padding: 12px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** Tracker 页属性 */
export interface TrackersTabProps {
  /** 任务状态 */
  status?: TaskStatus;
}

/**
 * 检查器 Tracker 页
 * @param props Tracker 页属性
 * @returns Tracker 页元素
 */
export const TrackersTab: React.FC<TrackersTabProps> = ({
  status,
}: TrackersTabProps) => {
  // 展开 Tier 列表
  const trackers = useMemo(() => {
    const announceList = status?.bittorrent?.announceList ?? [];
    return announceList.flatMap((tier, tierIndex) =>
      tier.map((url) => ({ url, tierIndex })),
    );
  }, [status?.bittorrent?.announceList]);

  if (trackers.length === 0) {
    return <Empty>暂无 Tracker 信息</Empty>;
  }

  return (
    <List>
      {trackers.map((tracker) => (
        <Row key={`${tracker.tierIndex}-${tracker.url}`}>
          <Tier>Tier {tracker.tierIndex + 1}</Tier>
          <Url>{tracker.url}</Url>
        </Row>
      ))}
    </List>
  );
};
