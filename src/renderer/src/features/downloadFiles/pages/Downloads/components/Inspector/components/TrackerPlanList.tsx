import { t } from '../../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { Spinner } from '../../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../../styles/tokens';
import type { TaskTrackerRow } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import { TRACKER_ROLE_LABELS } from '../utils/tracker';

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 300px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 8px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 40%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;

  &:last-child {
    border-bottom: none;
  }
`;

/** 角色标签 */
const RoleBadge = styled.span<{ $role: TaskTrackerRow['role'] }>`
  justify-self: start;
  padding: 1px 6px;
  border: 1px solid var(--dl-border);
  border-radius: 4px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: ${(props) => {
    if (props.$role === 'original') {
      return 'var(--dl-primary)';
    }
    if (props.$role === 'removed' || props.$role === 'excluded') {
      return 'var(--dl-muted-foreground)';
    }
    return 'var(--dl-foreground)';
  }};
  background: ${(props) =>
    props.$role === 'added'
      ? 'color-mix(in srgb, var(--dl-primary) 12%, transparent)'
      : 'transparent'};
`;

/** 地址 */
const Url = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

/** 空态 */
const Empty = styled.div`
  padding: 16px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 加载行 */
const Loading = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** Tracker 行列表属性 */
export interface TrackerPlanListProps {
  /** 展示行 */
  rows: TaskTrackerRow[];
  /** 是否加载中 */
  loading: boolean;
}

/**
 * Tracker 计划行列表
 * @param props 列表属性
 * @returns 列表元素
 */
export const TrackerPlanList: React.FC<TrackerPlanListProps> = ({
  rows,
  loading,
}: TrackerPlanListProps) => {
  if (loading && rows.length === 0) {
    return (
      <Loading>
        <Spinner $size={14} /> {t("Loading tracker plan")}
      </Loading>
    );
  }
  if (rows.length === 0) {
    return <Empty>{t("No tracker information")}</Empty>;
  }
  return (
    <List>
      {rows.map((row) => (
        <Row key={`${row.role}-${row.url}`}>
          <RoleBadge $role={row.role}>
            {TRACKER_ROLE_LABELS[row.role]}
          </RoleBadge>
          <Url title={row.url}>{row.url}</Url>
        </Row>
      ))}
    </List>
  );
};
