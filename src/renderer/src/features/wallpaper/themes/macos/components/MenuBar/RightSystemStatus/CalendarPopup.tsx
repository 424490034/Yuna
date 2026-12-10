import { motion, AnimatePresence } from 'framer-motion';
import React, { useRef, useState } from 'react';
import { Calendar, Col, Row, Select } from 'antd';
import type { CalendarProps } from 'antd';
import dayjs from 'dayjs';
import localeData from 'dayjs/plugin/localeData';
import weekday from 'dayjs/plugin/weekday';
import { useDebouncedCallback } from 'use-debounce';
import { HolidayUtil, Lunar } from 'lunar-typescript';
import { useMenubarPopupMutex } from '../../../hooks/useMenubarPopupMutex';
import styled from 'styled-components';
import { useMacOSSettings } from '../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../useMenuBarPopupLayout';
import { MenuBarPill } from '../MenuBarPill';
import type { Dayjs } from 'dayjs';

dayjs.extend(localeData);
dayjs.extend(weekday);

/* MacOS 布局样式覆盖（颜色由 XProvider 统一管控） */
const CalendarContainer = styled.div`
  .ant-picker-calendar {
    background: transparent;
  }

  .ant-picker-panel {
    background: transparent !important;
    border: none;
  }

  .ant-picker-body {
    padding: 8px !important;
  }

  .ant-picker-content {
    width: 100%;
  }

  .ant-picker-cell {
    padding: 0 !important;
    &:hover .ant-picker-cell-inner {
      background: transparent !important;
    }
  }

  .ant-picker-cell-in-view.ant-picker-cell-selected .ant-picker-cell-inner {
    background: transparent !important;
  }

  .ant-select-selector {
    border: none !important;
    border-radius: 6px !important;
  }

  .ant-select-dropdown {
    padding: 4px;

    .ant-select-item {
      border-radius: 4px;
      transition: all 0.2s;
    }
  }
`;

const DateCell = styled.div<{ isToday: boolean; isSelected: boolean }>`
  position: relative;
  padding: 4px;
  border-radius: 6px;
  background-color: ${({ isSelected }) =>
    isSelected ? 'var(--theme-accent)' : 'transparent'};
  color: ${({ isSelected }) =>
    isSelected ? '#fff' : 'var(--theme-text-primary)'};
  border: ${({ isToday }) =>
    isToday ? '1px solid var(--theme-accent)' : 'none'};
  transition: all 0.2s;
  cursor: pointer;
  min-height: 50px;

  &:hover {
    background-color: ${({ isSelected }) =>
      isSelected ? 'var(--theme-accent)' : 'var(--theme-bg-tertiary)'};
  }
`;

const DateNumber = styled.div<{
  isWeekend: boolean;
  isCurrentMonth: boolean;
  isSelected: boolean;
}>`
  font-weight: 500;
  font-size: 14px;
  color: ${({ isWeekend, isSelected }) =>
    isSelected
      ? '#fff'
      : isWeekend
        ? 'var(--theme-accent-red)'
        : 'var(--theme-text-primary)'};
  opacity: ${({ isCurrentMonth }) => (isCurrentMonth ? 1 : 0.4)};
`;

const LunarText = styled.div<{ isSelected: boolean; isCurrentMonth: boolean }>`
  font-size: 10px;
  margin-top: 2px;
  color: ${({ isSelected }) =>
    isSelected ? 'rgba(255,255,255,0.8)' : 'var(--theme-text-secondary)'};
  opacity: ${({ isCurrentMonth }) => (isCurrentMonth ? 1 : 0.4)};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const MonthCell = styled.div<{ isSelected: boolean }>`
  width: 100%;
  padding: 12px 0;
  text-align: center;
  border-radius: 6px;
  background-color: ${({ isSelected }) =>
    isSelected ? 'var(--theme-accent)' : 'transparent'};
  color: ${({ isSelected }) =>
    isSelected ? '#fff' : 'var(--theme-text-primary)'};
  transition: all 0.2s;
  &:hover {
    background-color: ${({ isSelected }) =>
      isSelected ? 'var(--theme-accent)' : 'var(--theme-bg-tertiary)'};
  }
`;

const CalendarTimeText = React.memo(function CalendarTimeText() {
  const [currentTime, setCurrentTime] = React.useState(new Date());

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const displayTimeText = React.useMemo(
    () =>
      currentTime.toLocaleString('zh-CN', {
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [currentTime],
  );

  return <>{displayTimeText}</>;
});

export const CalendarPopup = () => {
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close, popupRef } = useMenubarPopupMutex(
    'calendar-popup',
    { keepOpenOnInsideClick: true },
  );
  const [selectedDate, setSelectedDate] = useState<Dayjs>(dayjs());
  const [panelDate, setPanelDate] = useState<Dayjs>(dayjs());
  const [direction, setDirection] = useState(0);

  /** 面板变化处理 */
  const onPanelChange: CalendarProps<Dayjs>['onPanelChange'] = (value) => {
    if (value.isAfter(panelDate)) {
      setDirection(1);
    } else {
      setDirection(-1);
    }
    setPanelDate(value);
  };

  /** 日期选择处理 */
  const onDateChange: CalendarProps<Dayjs>['onSelect'] = (
    value,
    selectInfo,
  ) => {
    if (selectInfo.source === 'date') {
      setSelectedDate(value);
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
          >
            {date.date()}
          </DateNumber>
          <LunarText isSelected={isSelected} isCurrentMonth={isCurrentMonth}>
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

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.stopPropagation();
    if (e.deltaY > 0) {
      setDirection(1);
      setPanelDate(panelDate.clone().add(1, 'month'));
    } else if (e.deltaY < 0) {
      setDirection(-1);
      setPanelDate(panelDate.clone().subtract(1, 'month'));
    }
  };

  const handleDebouncedWheel = useDebouncedCallback(
    (e) => {
      handleWheel(e);
    },
    300,
    { leading: false, trailing: true },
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

  const monthOptions = [];
  for (let i = 0; i < 12; i++) {
    monthOptions.push({
      label: getMonthLabel(i, panelDate),
      value: i,
    });
  }

  const yearOptions = [];
  const year = panelDate.year();
  for (let i = year - 10; i < year + 10; i += 1) {
    yearOptions.push({
      label: getYearLabel(i),
      value: i,
    });
  }

  return (
    <div className="relative">
      <MenuBarPill
        anchorRef={anchorRef}
        active={isOpen}
        ariaLabel="日期与时间"
        onClick={() => {
          popupLayout.updateAnchorRect();
          toggle();
        }}
      >
        <CalendarTimeText />
      </MenuBarPill>

      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            <motion.div
              ref={popupRef}
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                /* info 菜单栏面板锚点在菜单栏：缩放原点顶部（central.rs:636 面板锚定规格） */
                transformOrigin: '50% 0%',
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
            >
              <CalendarContainer onWheel={handleDebouncedWheel}>
                {/* Header Section */}
                <Row
                  justify="space-between"
                  align="middle"
                  className="mb-2"
                  gutter={8}
                >
                  <Col>
                    <div
                      className="text-lg font-bold"
                      style={{ color: 'var(--theme-text-primary)' }}
                    >
                      {panelDate.format('YYYY年 M月')}
                    </div>
                  </Col>
                  <Col>
                    <Row gutter={8} onWheel={(e) => e.stopPropagation()}>
                      <Col>
                        <Select
                          size="small"
                          popupMatchSelectWidth={false}
                          value={year}
                          options={yearOptions}
                          onChange={(newYear) => {
                            const now = panelDate.clone().year(newYear);
                            onPanelChange(now, 'month');
                          }}
                          getPopupContainer={(triggerNode) =>
                            triggerNode.parentNode
                          }
                        />
                      </Col>
                      <Col>
                        <Select
                          size="small"
                          popupMatchSelectWidth={false}
                          value={panelDate.month()}
                          options={monthOptions}
                          onChange={(newMonth) => {
                            const now = panelDate.clone().month(newMonth);
                            onPanelChange(now, 'month');
                          }}
                          getPopupContainer={(triggerNode) =>
                            triggerNode.parentNode
                          }
                        />
                      </Col>
                    </Row>
                  </Col>
                </Row>

                {/* Calendar Body Section with Animation */}
                <div
                  className="relative overflow-hidden"
                  style={{ minHeight: '340px' }}
                >
                  <AnimatePresence
                    initial={false}
                    custom={direction}
                    mode="popLayout"
                  >
                    <motion.div
                      key={panelDate.format('YYYY-MM')}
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
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>
              </CalendarContainer>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
