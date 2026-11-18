/**
 * @jest-environment node
 */
import { withinWindow } from '../effectiveLimits';
import type { SpeedLimitSchedule } from '../types';

/**
 * 创建日程
 * @param schedule 覆盖字段
 * @returns 日程
 */
const createSchedule = (
  schedule: Partial<SpeedLimitSchedule> = {},
): SpeedLimitSchedule => ({
  enabled: true,
  from: '07:00',
  to: '09:00',
  days: [],
  ...schedule,
});

describe('限速日程时区与夏令时', () => {
  it('同一时刻按指定时区的本地墙钟判断', () => {
    const instant = new Date('2026-01-05T12:00:00.000Z');
    const schedule = createSchedule();

    expect(withinWindow(instant, schedule, { timeZone: 'America/New_York' })).toBe(
      true,
    );
    expect(withinWindow(instant, schedule, { timeZone: 'Europe/Berlin' })).toBe(
      false,
    );
    expect(withinWindow(instant, schedule, { timeZone: 'Asia/Shanghai' })).toBe(
      false,
    );
  });

  it('时区不同会改变跨午夜日程的命中结果', () => {
    // 上海为 2026-01-05 01:00，纽约为 2026-01-04 12:00
    const instant = new Date('2026-01-04T17:00:00.000Z');
    const schedule = createSchedule({ from: '23:00', to: '07:00' });

    expect(withinWindow(instant, schedule, { timeZone: 'Asia/Shanghai' })).toBe(
      true,
    );
    expect(withinWindow(instant, schedule, { timeZone: 'America/New_York' })).toBe(
      false,
    );

    // 上海本地午夜 00:00，验证跨午夜窗口的凌晨边界
    expect(
      withinWindow(new Date('2026-01-04T16:00:00.000Z'), schedule, {
        timeZone: 'Asia/Shanghai',
      }),
    ).toBe(true);
  });

  it('春季夏令时跳变前后按本地墙钟连续命中', () => {
    const schedule = createSchedule({ from: '01:30', to: '03:30' });

    // 跳变前 01:45 EST
    expect(
      withinWindow(new Date('2026-03-08T06:45:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(true);
    // 跳变后 03:15 EDT，02:00-03:00 本地时间不存在
    expect(
      withinWindow(new Date('2026-03-08T07:15:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(true);
    // 到达结束时刻
    expect(
      withinWindow(new Date('2026-03-08T07:30:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(false);
  });

  it('秋季夏令时重复小时两侧都命中，结束后恢复', () => {
    const schedule = createSchedule({ from: '01:00', to: '02:00' });

    // 第一次 01:30 EDT
    expect(
      withinWindow(new Date('2026-11-01T05:30:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(true);
    // 第二次 01:30 EST
    expect(
      withinWindow(new Date('2026-11-01T06:30:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(true);
    // 02:00 EST 结束
    expect(
      withinWindow(new Date('2026-11-01T07:00:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(false);
  });

  it('跨午夜日程在夏令时切换日仍按开始日归属星期', () => {
    // 2026-03-08 为周日，凌晨部分归属周六
    const schedule = createSchedule({ from: '23:00', to: '07:00', days: [6] });

    expect(
      withinWindow(new Date('2026-03-08T06:30:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(true);
    expect(
      withinWindow(new Date('2026-03-08T11:30:00.000Z'), schedule, {
        timeZone: 'America/New_York',
      }),
    ).toBe(false);
  });
});
