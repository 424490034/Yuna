import React, { useState } from 'react';
import { Calendar, Col, Radio, Row, Select } from 'antd';
import type { CalendarProps } from 'antd';
import styled from 'styled-components';
import dayjs from 'dayjs';
import localeData from 'dayjs/plugin/localeData';
import weekday from 'dayjs/plugin/weekday';
import { useDebouncedCallback } from 'use-debounce';
import { motion, AnimatePresence } from 'framer-motion';
import { HolidayUtil, Lunar } from 'lunar-typescript';

dayjs.extend(localeData);
dayjs.extend(weekday);
import type { Dayjs } from 'dayjs';
import type {
  CalendarMode,

} from '../../types/calendar';

// Styled Components
const CalendarWrapper = styled.div`
  width: 100%;
  background-color: var(--bg2);
  box-sizing: border-box;
  .ant-picker-calendar .ant-picker-panel {
    background-color: var(--bg2);
  }

  .ant-picker-calendar {
    user-select: none;
  }
`;

const DateCell = styled.div<{ isToday: boolean; isSelected: boolean }>`
  position: relative;
  padding: 4px;
  border-radius: 4px;
  background-color: ${({ isSelected }) =>
    isSelected ? '#1890ff' : 'transparent'};
  color: ${({ isSelected }) => (isSelected ? '#fff' : 'inherit')};
  border: ${({ isToday }) => (isToday ? '1px solid #1890ff' : 'none')};
  transition: all 0.5s;
  &:hover {
    background-color: ${({ isSelected }) =>
      isSelected ? '#1890ff' : 'rgba(0, 0, 0, 0.04)'};
  }
`;

const DateNumber = styled.div<{
  isWeekend: boolean;
  isCurrentMonth: boolean;
  isSelected: boolean;
}>`
  color: ${({ isWeekend, isSelected }) =>
    isWeekend ? '#ff4d4f' : isSelected ? '#fff' : 'inherit'};
  opacity: ${({ isCurrentMonth }) => (isCurrentMonth ? 1 : 0.4)};
  transition: all 0.5s;
`;

const LunarText = styled.div<{ isSelected: boolean }>`
  font-size: 12px;
  transition: all 0.5s;
  color: ${({ isSelected }) => (isSelected ? '#fff' : '#999')};
`;

const MonthCell = styled.div<{ isSelected: boolean }>`
  width: 100%;
  padding: 8px 0;
  text-align: center;
  border-radius: 4px;
  background-color: ${({ isSelected }) =>
    isSelected ? '#1890ff' : 'transparent'};
  color: ${({ isSelected }) => (isSelected ? '#fff' : 'inherit')};
  transition: all 0.5s;
  &:hover {
    background-color: ${({ isSelected }) =>
      isSelected ? '#1890ff' : 'rgba(0, 0, 0, 0.04)'};
  }
`;

const ColStyled = styled(Col)`
  .ant-select-selector {
    background-color: var(--bg2) !important;
  }
`;

const DyCalendar: React.FC = () => {
  const [selectedDate, setSelectedDate] = useState<Dayjs>(dayjs());
  const [panelDate, setPanelDate] = useState<Dayjs>(dayjs());
  const [direction, setDirection] = useState(0);
  const [mode, setMode] = useState<CalendarMode>('month');

  /** 面板变化处理 */
  const onPanelChange: CalendarProps<Dayjs>['onPanelChange'] = (
    value,
    newMode,
  ) => {
    if (value.isAfter(panelDate)) {
      setDirection(1);
    } else if (value.isBefore(panelDate)) {
      setDirection(-1);
    }
    setPanelDate(value);
    setMode(newMode as CalendarMode);
  };

  /** 日期选择处理 */
  const onDateChange: CalendarProps<Dayjs>['onSelect'] = (
    value,
    selectInfo,
  ) => {
    if (selectInfo.source === 'date') {
      setSelectedDate(value);
      // Update panelDate if needed to sync with selection, checking if month changed
      if (!value.isSame(panelDate, 'month')) {
        if (value.isAfter(panelDate)) setDirection(1);
        else setDirection(-1);
        setPanelDate(value);
      }
    }
  };

  /** 单元格渲染 */
  const fullCellRender: CalendarProps<Dayjs>['fullCellRender'] = (
    date,
    info,
  ) => {
    const lunarDate = Lunar.fromDate(date.toDate());
    const lunarDay = lunarDate.getDayInChinese();
    const solarTerm = lunarDate.getJieQi();
    const isWeekend = date.day() === 0 || date.day() === 6;
    const holiday = HolidayUtil.getHoliday(
      date.year(),
      date.month() + 1,
      date.date(),
    );
    const holidayName =
      holiday?.getTarget() === holiday?.getDay()
        ? holiday?.getName()
        : undefined;
    const isToday = date.isSame(dayjs(), 'date');
    const isSelected = selectedDate.isSame(date, 'date');
    const isCurrentMonth = panelDate.isSame(date, 'month');

    if (info.type === 'date') {
      return (
        <DateCell isToday={isToday} isSelected={isSelected}>
          <DateNumber
            isSelected={isSelected}
            isWeekend={isWeekend}
            isCurrentMonth={isCurrentMonth}
            className={`data-number ${isWeekend ? 'weekend' : ''}`}
          >
            {date.date()}
          </DateNumber>
          <LunarText isSelected={isSelected}>
            {holidayName || solarTerm || lunarDay}
          </LunarText>
        </DateCell>
      );
    }

    if (info.type === 'month') {
      const lunarMonth = Lunar.fromDate(
        new Date(date.year(), date.month()),
      ).getMonthInChinese();
      const isSelectedMonth = selectedDate.isSame(date, 'month');
      return (
        <MonthCell isSelected={isSelectedMonth}>
          {date.month() + 1}月（{lunarMonth}月）
        </MonthCell>
      );
    }

    return info.originNode;
  };

  const getYearLabel = (year: number) => {
    const d = Lunar.fromDate(new Date(year + 1, 0));
    return `${d.getYear()}-${d.getYearInGanZhi()}${d.getYearShengXiao()}`;
  };

  const getMonthLabel = (month: number, value: Dayjs) => {
    const d = Lunar.fromDate(new Date(value.year(), month));
    const lunar = d.getMonthInChinese();
    return `${month + 1}月（${lunar}月）`;
  };

  // 处理滚轮事件：向下滚动切换下个月，向上滚动切换上个月
  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // 根据 deltaY 的正负判断滚动方向
    if (e.deltaY > 0) {
      setDirection(1);
      setPanelDate(panelDate.clone().add(1, 'month'));
    } else if (e.deltaY < 0) {
      setDirection(-1);
      setPanelDate(panelDate.clone().subtract(1, 'month'));
    }
  };

  const handleDebouncedWheel = useDebouncedCallback(
    async (e) => {
      handleWheel(e);
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? '100%' : '-100%',
      opacity: 0,
    }),
    center: {
      x: 0,
      opacity: 1,
    },
    exit: (direction: number) => ({
      x: direction < 0 ? '100%' : '-100%',
      opacity: 0,
    }),
  };

  const renderHeader = () => {
    const start = 0;
    const end = 12;
    const monthOptions = [];

    for (let i = start; i < end; i++) {
      monthOptions.push({
        label: getMonthLabel(i, panelDate),
        value: i,
      });
    }

    const year = panelDate.year();
    const month = panelDate.month();
    const options = [];
    for (let i = year - 100; i < year + 100; i += 1) {
      options.push({
        label: getYearLabel(i),
        value: i,
      });
    }

    return (
      <Row
        justify="end"
        gutter={8}
        style={{ padding: 8, background: 'var(--bg2)' }}
      >
        <ColStyled
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
        >
          <Select
            size="small"
            popupMatchSelectWidth={false}
            className="my-year-select"
            value={year}
            options={options}
            onChange={(newYear) => {
              const now = panelDate.clone().year(newYear);
              onPanelChange(now, mode);
            }}
            style={{
              background: 'var(--bg2)',
            }}
          />
        </ColStyled>
        <ColStyled
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
        >
          <Select
            size="small"
            popupMatchSelectWidth={false}
            value={month}
            options={monthOptions}
            onChange={(newMonth) => {
              const now = panelDate.clone().month(newMonth);
              onPanelChange(now, mode);
            }}
            style={{
              background: 'var(--bg2)',
            }}
          />
        </ColStyled>
        <Col>
          <Radio.Group
            size="small"
            onChange={(e) => {
              setMode(e.target.value as 'month' | 'year');
            }}
            value={mode}
          >
            <Radio.Button
              value="month"
              style={{
                background: 'var(--bg2)',
              }}
            >
              月
            </Radio.Button>
            <Radio.Button
              value="year"
              style={{
                background: 'var(--bg2)',
              }}
            >
              年
            </Radio.Button>
          </Radio.Group>
        </Col>
      </Row>
    );
  };

  return (
    <CalendarWrapper className="dy-calendar" onWheel={handleDebouncedWheel}>
      {renderHeader()}
      <div className="relative overflow-hidden" style={{ minHeight: '340px' }}>
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={panelDate.format('YYYY-MM') + mode}
            custom={direction}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{
              x: { type: 'spring' as const, stiffness: 300, damping: 30 },
              opacity: { duration: 0.2 },
            }}
            className="w-full"
          >
            <Calendar
              value={panelDate}
              fullscreen={false}
              headerRender={() => null}
              onPanelChange={onPanelChange}
              onSelect={onDateChange}
              fullCellRender={fullCellRender}
              mode={mode}
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </CalendarWrapper>
  );
};

export default DyCalendar;
