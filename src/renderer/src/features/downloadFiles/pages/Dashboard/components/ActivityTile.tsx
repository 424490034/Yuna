import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { Aria2TaskDay } from '../../../../../../../main/utils/aria2/types/monitor';
import { DownloaderTheme } from '../../../styles/tokens';
import { DashboardTile, TileCaption } from './DashboardTile';

/** 日历画布 */
const Calendar = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(53, minmax(0, 1fr));
  grid-template-rows: repeat(7, minmax(6px, 1fr));
  gap: 2px;
  width: 100%;
  margin-top: 12px;
  direction: ltr;
  overflow: hidden;
`;

/** 日期单元 */
const Cell = styled.span<{ $depth: number }>`
  width: 100%;
  aspect-ratio: 1;
  min-height: 6px;
  border-radius: 2px;
  background: ${(props) => {
    if (props.$depth <= 0) {
      return 'var(--dl-muted)';
    }
    const alpha = [0.25, 0.45, 0.7, 1][Math.min(3, props.$depth - 1)];
    return `hsl(var(--dl-chart-1) / ${alpha})`;
  }};
`;

/** 图例单元 */
const LegendCell = styled.span<{ $depth: number }>`
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: ${(props) => {
    if (props.$depth <= 0) {
      return 'var(--dl-muted)';
    }
    const alpha = [0.25, 0.45, 0.7, 1][Math.min(3, props.$depth - 1)];
    return `hsl(var(--dl-chart-1) / ${alpha})`;
  }};
`;

/** 图例 */
const Legend = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 活动磁贴属性 */
export interface ActivityTileProps {
  /** 每日任务统计 */
  days: Aria2TaskDay[];
}

/**
 * 活动日历磁贴
 * @param props 活动属性
 * @returns 活动磁贴
 */
export const ActivityTile: React.FC<ActivityTileProps> = ({
  days,
}: ActivityTileProps) => {
  // 构建最近 371 天日历
  const calendar = useMemo(() => {
    const map = new Map(days.map((day) => [day.dateKey, day]));
    const result: Array<{ dateKey: string; depth: number; title: string }> = [];
    const today = new Date();

    for (let offset = 370; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const year = date.getFullYear();
      const month = `${date.getMonth() + 1}`.padStart(2, '0');
      const day = `${date.getDate()}`.padStart(2, '0');
      const dateKey = `${year}-${month}-${day}`;
      const entry = map.get(dateKey);
      const count = entry
        ? entry.added + entry.completed + entry.failed
        : 0;
      const depth =
        count <= 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : count <= 7 ? 3 : 4;
      result.push({
        dateKey,
        depth,
        title: `${dateKey}：新增 ${entry?.added ?? 0}，完成 ${
          entry?.completed ?? 0
        }，失败 ${entry?.failed ?? 0}`,
      });
    }

    return result;
  }, [days]);

  const total = days.reduce(
    (sum, day) => sum + day.added + day.completed + day.failed,
    0,
  );

  return (
    <DashboardTile label="活动">
      <Calendar>
        {calendar.map((day) => (
          <Cell key={day.dateKey} $depth={day.depth} title={day.title} />
        ))}
      </Calendar>
      <Legend>
        <TileCaption>共 {total} 次任务活动</TileCaption>
        <LegendCell $depth={0} />
        <LegendCell $depth={1} />
        <LegendCell $depth={2} />
        <LegendCell $depth={3} />
        <LegendCell $depth={4} />
        <span>活跃度</span>
      </Legend>
    </DashboardTile>
  );
};
