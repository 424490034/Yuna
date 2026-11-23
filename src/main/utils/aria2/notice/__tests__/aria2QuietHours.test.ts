import {
  DEFAULT_QUIET_HOURS,
  isWithinQuietHours,
  normalizeQuietHours,
  timeToMinutes,
} from '../aria2QuietHours';

/** 构造本地时间 */
const at = (hour: number, minute: number): Date => {
  const date = new Date(2026, 0, 1, hour, minute, 0, 0);
  return date;
};

describe('桌面通知静默时段', () => {
  it('未启用时不处于静默时段', () => {
    expect(
      isWithinQuietHours(
        { enabled: false, start: '23:00', end: '07:00' },
        at(23, 30),
      ),
    ).toBe(false);
  });

  it('跨午夜时段覆盖午夜前后', () => {
    const settings = { enabled: true, start: '23:00', end: '07:00' };
    expect(isWithinQuietHours(settings, at(23, 0))).toBe(true);
    expect(isWithinQuietHours(settings, at(23, 59))).toBe(true);
    expect(isWithinQuietHours(settings, at(0, 0))).toBe(true);
    expect(isWithinQuietHours(settings, at(6, 59))).toBe(true);
    expect(isWithinQuietHours(settings, at(7, 0))).toBe(false);
    expect(isWithinQuietHours(settings, at(12, 0))).toBe(false);
  });

  it('普通时段按开始包含、结束排除判断', () => {
    const settings = { enabled: true, start: '09:00', end: '17:00' };
    expect(isWithinQuietHours(settings, at(9, 0))).toBe(true);
    expect(isWithinQuietHours(settings, at(16, 59))).toBe(true);
    expect(isWithinQuietHours(settings, at(17, 0))).toBe(false);
    expect(isWithinQuietHours(settings, at(8, 59))).toBe(false);
  });

  it('开始等于结束视为未配置窗口', () => {
    expect(
      isWithinQuietHours(
        { enabled: true, start: '08:00', end: '08:00' },
        at(8, 0),
      ),
    ).toBe(false);
  });

  it('非法时间回退默认值', () => {
    const normalized = normalizeQuietHours({
      enabled: true,
      start: '25:00',
      end: '7:00',
    });
    expect(normalized).toEqual({
      enabled: true,
      start: DEFAULT_QUIET_HOURS.start,
      end: DEFAULT_QUIET_HOURS.end,
    });
  });

  it('时间文本转换为分钟数', () => {
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('23:59')).toBe(1439);
    expect(timeToMinutes('24:00')).toBeNull();
    expect(timeToMinutes('12:60')).toBeNull();
  });
});
