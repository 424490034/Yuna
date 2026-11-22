import { t } from '../../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { Trash2 } from 'lucide-react';
import { DownloaderButton } from '../../../../../components/ui/Button';
import { DownloaderTheme } from '../../../../../styles/tokens';
import type {
  TaskTrackerRow,
  TaskTrackerRowRole,
} from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TrackerHealthStatus } from '../../../../../../../../../main/utils/aria2/tracker/types';
import {
  TRACKER_HEALTH_LABELS,
  TRACKER_ROLE_LABELS,
} from '../utils/tracker';

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 260px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 网格列 */
const GRID_COLUMNS = 'minmax(0, 1fr) 96px 32px';

/** 表头行 */
const HeaderRow = styled.div`
  display: grid;
  grid-template-columns: ${GRID_COLUMNS};
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dl-border);
  background: var(--dl-muted);
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  text-transform: uppercase;
`;

/** 数据行 */
const Row = styled.div<{ $enabled: boolean }>`
  display: grid;
  grid-template-columns: ${GRID_COLUMNS};
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 40%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  opacity: ${(props) => (props.$enabled ? 1 : 0.65)};

  &:last-child {
    border-bottom: none;
  }
`;

/** URL 区域 */
const UrlBlock = styled.span`
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
`;

/** 角色标签 */
const RoleBadge = styled.span<{ $role: TaskTrackerRowRole }>`
  flex-shrink: 0;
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
const Url = styled.span<{ $removed: boolean }>`
  min-width: 0;
  overflow-wrap: anywhere;
  text-decoration: ${(props) => (props.$removed ? 'line-through' : 'none')};
`;

/** 健康状态单元 */
const HealthCell = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

/** 健康圆点 */
const HealthDot = styled.span<{ $status: TrackerHealthStatus }>`
  display: inline-block;
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;
  background: ${(props) => {
    switch (props.$status) {
      case 'healthy':
        return 'hsl(var(--dl-chart-1))';
      case 'slow':
        return 'hsl(var(--dl-chart-2))';
      case 'unreachable':
        return 'var(--dl-destructive)';
      default:
        return 'var(--dl-muted-foreground)';
    }
  }};
`;

/** 健康状态文本 */
const HealthText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 操作单元 */
const ActionCell = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
`;

/** 已移除文本 */
const RemovedText = styled.span`
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  padding: 16px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 预览列表行 */
export interface TrackerPreviewListRow extends TaskTrackerRow {
  /** 是否被用户移除 */
  removedByUser: boolean;
}

/** Tracker 预览列表属性 */
export interface TrackerPreviewListProps {
  /** 展示行 */
  rows: TrackerPreviewListRow[];
  /** 是否应用中 */
  applying: boolean;
  /** 移除单行 */
  onRemove: (url: string) => void;
}

/**
 * Tracker 预览列表
 * 展示健康状态与启用状态，并支持逐行移除
 * @param props 列表属性
 * @returns 列表元素
 */
export const TrackerPreviewList: React.FC<TrackerPreviewListProps> = ({
  rows,
  applying,
  onRemove,
}: TrackerPreviewListProps) => {
  return (
    <List>
      <HeaderRow>
        <span>{t("Tracker URL")}</span>
        <span>{t("Status")}</span>
        <span />
      </HeaderRow>
      {rows.length === 0 ? (
        <Empty>{t("No trackers will be applied")}</Empty>
      ) : (
        rows.map((row) => (
          <Row key={row.url} $enabled={row.enabled}>
            <UrlBlock>
              <RoleBadge $role={row.role}>
                {TRACKER_ROLE_LABELS[row.role]}
              </RoleBadge>
              <Url title={row.url} $removed={row.removedByUser}>
                {row.url}
              </Url>
            </UrlBlock>
            <HealthCell>
              <HealthDot $status={row.health} />
              <HealthText>{TRACKER_HEALTH_LABELS[row.health]}</HealthText>
            </HealthCell>
            <ActionCell>
              {row.enabled ? (
                <DownloaderButton
                  size="icon-sm"
                  variant="ghost"
                  disabled={applying}
                  title={t("Remove tracker")}
                  aria-label={`${t("Remove tracker")} ${row.url}`}
                  onClick={() => onRemove(row.url)}
                >
                  <Trash2 size={12} />
                </DownloaderButton>
              ) : row.removedByUser ? (
                <RemovedText>{t("Removed")}</RemovedText>
              ) : null}
            </ActionCell>
          </Row>
        ))
      )}
    </List>
  );
};
