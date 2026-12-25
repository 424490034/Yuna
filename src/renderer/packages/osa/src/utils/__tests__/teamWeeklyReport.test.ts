import { currentWeekRange, weeklyReportFileName } from '../teamWeeklyReport'

describe('currentWeekRange', () => {
  it('周三落在本周一 00:00 ~ 下周一 00:00', () => {
    // 2026-12-23 周三 15:30
    const wednesday = new Date(2026, 11, 23, 15, 30).getTime();
    const { from, to } = currentWeekRange(wednesday);
    const start = new Date(from);
    const end = new Date(to);
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(11);
    expect(start.getDate()).toBe(21);
    expect(start.getDay()).toBe(1);
    expect(start.getHours()).toBe(0);
    expect(end.getDate()).toBe(28);
    expect(end.getHours()).toBe(0);
    expect(weeklyReportFileName(from)).toBe('team-weekly-2026-12-21.md');
  });

  it('周日算本周最后一天，周一零点起算新一周', () => {
    const sunday = new Date(2026, 11, 27, 23, 59).getTime();
    expect(new Date(currentWeekRange(sunday).from).getDate()).toBe(21);
    const monday = new Date(2026, 11, 28, 0, 0).getTime();
    expect(new Date(currentWeekRange(monday).from).getDate()).toBe(28);
    expect(new Date(currentWeekRange(monday).to).getDate()).toBe(4);
  });

  it('跨月周（12-28 ~ 01-04）的起始日期正确', () => {
    const friday = new Date(2026, 0, 1, 9, 0).getTime();
    expect(weeklyReportFileName(currentWeekRange(friday).from)).toBe('team-weekly-2025-12-29.md');
  });
});
