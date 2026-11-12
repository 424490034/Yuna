import {
  getSpeedScheduleState,
  isWithinTimeWindow,
  parseClockMinutes,
} from '../speedSchedule';

describe('parseClockMinutes', () => {
  it('解析合法时间并拒绝非法时间', () => {
    expect(parseClockMinutes('00:00')).toBe(0);
    expect(parseClockMinutes('23:59')).toBe(1439);
    expect(parseClockMinutes('24:00')).toBeNull();
    expect(parseClockMinutes('8:30')).toBeNull();
  });
});

describe('isWithinTimeWindow', () => {
  it('支持普通与跨午夜时间段', () => {
    expect(isWithinTimeWindow(600, 480, 720)).toBe(true);
    expect(isWithinTimeWindow(720, 480, 720)).toBe(false);
    expect(isWithinTimeWindow(1380, 1320, 420)).toBe(true);
    expect(isWithinTimeWindow(300, 1320, 420)).toBe(true);
    expect(isWithinTimeWindow(600, 1320, 420)).toBe(false);
  });
});

describe('getSpeedScheduleState', () => {
  const now = new Date(2026, 0, 1, 10, 30);

  it('启用且处于时段内时返回限速', () => {
    const state = getSpeedScheduleState(
      {
        enable: true,
        start: '09:00',
        end: '12:00',
        downloadLimit: 1024,
        uploadLimit: 512,
      },
      now,
    );
    expect(state).toEqual({
      enabled: true,
      active: true,
      downloadLimit: 1024,
      uploadLimit: 512,
    });
  });

  it('时间非法或未启用时不生效', () => {
    expect(
      getSpeedScheduleState(
        {
          enable: true,
          start: '9:00',
          end: '12:00',
          downloadLimit: 1,
          uploadLimit: 1,
        },
        now,
      ).enabled,
    ).toBe(false);
    expect(
      getSpeedScheduleState(
        {
          enable: false,
          start: '09:00',
          end: '12:00',
          downloadLimit: 1,
          uploadLimit: 1,
        },
        now,
      ).active,
    ).toBe(false);
  });
});
