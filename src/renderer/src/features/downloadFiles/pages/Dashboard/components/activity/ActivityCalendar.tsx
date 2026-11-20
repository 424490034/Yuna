import { t } from '../../../../i18n';
import React, { useCallback, useMemo, useRef } from 'react';
import { Tooltip } from 'antd';
import styled from 'styled-components';
import type { ActivityCalendarCell } from '../../utils/activityCalendar';
import { useActivityCalendarKeyboard } from '../../hooks/useActivityCalendarKeyboard';
import { useWindowWrapperConfigContext } from '../../../../../../providers/windowWrapperConfig';

/** 日历框架 */
const CalendarFrame = styled.div`
  display: flex;
  flex: 1;
  gap: 6px;
  min-height: 106px;
  min-width: 0;
  margin-top: 10px;
`;

/** 星期标签列 */
const WeekdayColumn = styled.div`
  display: grid;
  grid-template-rows: repeat(7, minmax(10px, 1fr));
  gap: 3px;
  flex-shrink: 0;
  width: 16px;
  padding-top: 18px;
`;

/** 星期标签 */
const WeekdayLabel = styled.span<{ $row: number }>`
  grid-row: ${(props) => props.$row};
  display: flex;
  align-items: center;
  font-size: 10px;
  line-height: 1.2;
  color: var(--dl-muted-foreground);
  user-select: none;
`;

/** 日历主体 */
const CalendarArea = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 2px;
`;

/** 月份标签行 */
const MonthRow = styled.div`
  display: grid;
  grid-template-columns: repeat(53, minmax(0, 1fr));
  gap: 3px;
  min-width: 640px;
  height: 14px;
  margin-bottom: 4px;
  overflow: hidden;
`;

/** 月份标签槽 */
const MonthSlot = styled.span`
  position: relative;
  z-index: 1;
  min-width: 0;
  font-size: 10px;
  line-height: 14px;
  color: var(--dl-muted-foreground);
  white-space: nowrap;
  overflow: visible;
  user-select: none;
`;

/** 日历网格 */
const Calendar = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(53, minmax(0, 1fr));
  grid-template-rows: repeat(7, minmax(10px, 1fr));
  gap: 2px;
  flex: 1;
  min-width: 640px;
  min-height: 0;
  direction: ltr;
  overflow: visible;
`;

/** 日期单元 */
const Cell = styled.button<{
  $depth: number;
  $untracked?: boolean;
  $selected?: boolean;
}>`
  width: 100%;
  min-height: 10px;
  padding: 0;
  border: none;
  aspect-ratio: 1;
  border-radius: 3px;
  opacity: ${(props) => (props.$untracked ? 0.35 : 1)};
  cursor: pointer;
  background: ${(props) => {
    if (props.$depth <= 0) {
      return 'var(--dl-muted)';
    }
    const alpha = [0.25, 0.45, 0.7, 1][Math.min(3, props.$depth - 1)];
    return `hsl(var(--dl-chart-1) / ${alpha})`;
  }};
  outline: ${(props) =>
    props.$selected ? '1px solid var(--dl-focus-ring)' : 'none'};
  outline-offset: 1px;

  &:hover {
    outline: 1px solid var(--dl-ring);
    outline-offset: 1px;
  }

  &:focus-visible {
    outline: 1px solid var(--dl-focus-ring);
    outline-offset: 1px;
  }
`;

/** 日历属性 */
export interface ActivityCalendarProps {
  /** 日期单元 */
  calendar: ActivityCalendarCell[];
  /** 月份标签 */
  monthLabels: Map<number, string>;
  /** 选中日期 */
  selectedKey: string;
  /** 选择日期 */
  onSelect: (dateKey: string) => void;
}

/**
 * 活动日历
 * 支持悬停说明、点击选择与键盘方向键导航
 * @param props 日历属性
 * @returns 活动日历
 */
export const ActivityCalendar: React.FC<ActivityCalendarProps> = ({
  calendar,
  monthLabels,
  selectedKey,
  onSelect,
}: ActivityCalendarProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { containerId } = useWindowWrapperConfigContext();

  /** 获取浮层挂载容器 */
  const getPopupContainer = useCallback(
    () =>
      (containerId ? document.getElementById(containerId) : null) ??
      document.body,
    [containerId],
  );

  // 键盘导航
  const handleKeyDown = useActivityCalendarKeyboard({
    calendar,
    selectedKey,
    onSelect,
    containerRef,
  });
  // 按日历首日计算星期一/三/五所在行
  const weekdayLabels = useMemo(() => {
    const dateKey = calendar[0]?.dateKey;
    if (!dateKey) {
      return [];
    }
    const [year, month, day] = dateKey.split('-').map(Number);
    if (!year || !month || !day) {
      return [];
    }
    const firstDay = new Date(year, month - 1, day).getDay();
    return Array.from({ length: 7 }, (_, row) => ({
      row: row + 1,
      weekday: (firstDay + row) % 7,
    }))
      .filter((item) => [1, 3, 5].includes(item.weekday))
      .map((item) => ({
        row: item.row,
        label:
          item.weekday === 1
            ? t('Mon')
            : item.weekday === 3
              ? t('Wed')
              : t('Fri'),
      }));
  }, [calendar]);

  return (
    <CalendarFrame>
      <WeekdayColumn aria-hidden="true" data-testid="activity-weekday-labels">
        {weekdayLabels.map((item) => (
          <WeekdayLabel key={item.row} $row={item.row}>
            {item.label}
          </WeekdayLabel>
        ))}
      </WeekdayColumn>
      <CalendarArea>
        <MonthRow aria-hidden="true" data-testid="activity-month-labels">
          {Array.from({ length: 53 }, (_, weekIndex) => (
            <MonthSlot key={weekIndex}>
              {monthLabels.get(weekIndex) ?? ''}
            </MonthSlot>
          ))}
        </MonthRow>
        <Calendar
          ref={containerRef}
          role="grid"
          aria-label={t('Task activity calendar')}
          aria-rowcount={7}
          aria-colcount={53}
          onKeyDown={handleKeyDown}
        >
          {calendar.map((day) => {
            const selected = day.dateKey === selectedKey;
            return (
              <Tooltip
                key={day.dateKey}
                title={day.title}
                placement="top"
                trigger={['hover', 'focus']}
                classNames={{ root: 'dl-tooltip' }}
                getPopupContainer={getPopupContainer}
              >
                <Cell
                  type="button"
                  role="gridcell"
                  data-date-key={day.dateKey}
                  $depth={day.depth}
                  $untracked={day.untracked}
                  $selected={selected}
                  aria-label={day.title}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onSelect(day.dateKey)}
                />
              </Tooltip>
            );
          })}
        </Calendar>
      </CalendarArea>
    </CalendarFrame>
  );
};
