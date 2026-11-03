import { formatRelativeTime, formatRunningDuration } from '../taskTime';

/** 测试基准时间（2026-01-01 12:00:00） */
const NOW = new Date('2026-01-01T12:00:00Z').getTime();
/** 一分钟毫秒数 */
const MINUTE = 60_000;
/** 一小时毫秒数 */
const HOUR = 60 * MINUTE;
/** 一天毫秒数 */
const DAY = 24 * HOUR;

describe('formatRelativeTime', () => {
  test('一分钟内显示刚刚', () => {
    expect(formatRelativeTime(NOW - 30_000, NOW)).toBe('刚刚');
  });

  test('分钟级显示', () => {
    expect(formatRelativeTime(NOW - 5 * MINUTE, NOW)).toBe('5 分钟前');
  });

  test('小时级显示', () => {
    expect(formatRelativeTime(NOW - 3 * HOUR, NOW)).toBe('3 小时前');
  });

  test('天级显示', () => {
    expect(formatRelativeTime(NOW - 2 * DAY, NOW)).toBe('2 天前');
  });

  test('超过 30 天显示月/日', () => {
    const timestamp = new Date('2025-11-15T12:00:00Z').getTime();
    expect(formatRelativeTime(timestamp, NOW)).toBe('11/15');
  });
});

describe('formatRunningDuration', () => {
  test('一分钟内显示刚刚开始', () => {
    expect(formatRunningDuration(NOW - 20_000, NOW)).toBe('刚刚开始');
  });

  test('分钟级显示', () => {
    expect(formatRunningDuration(NOW - 12 * MINUTE, NOW)).toBe('已运行 12 分钟');
  });

  test('小时级显示（含余分钟）', () => {
    expect(formatRunningDuration(NOW - (2 * HOUR + 5 * MINUTE), NOW)).toBe('已运行 2 小时 5 分钟');
  });

  test('整小时不显示余分钟', () => {
    expect(formatRunningDuration(NOW - 3 * HOUR, NOW)).toBe('已运行 3 小时');
  });
});
