/* eslint-disable no-console */
import { net } from 'electron';
import ChineseHolidays from 'chinese-holidays';
import dayjs from 'dayjs';

type Holiday = {
  name: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  daysLeft: number;
  workdaysLeft: number; // 剩余工作日
};

type Weekend = {
  day: string;
  date: string;
  daysLeft: number;
  workdaysLeft: number; // 距离下一个周末还剩多少工作日
};

export type ChineseHolidaysResult = {
  nextHolidays: Holiday[];
  closestWeekend: Weekend | null;
};

interface HolidayType {
  name: string;
  days: () => Date[]; // 节假日的日期数组
}
/**
 * 检测网络是否畅通
 * @returns {Promise<boolean>} 是否有网络连接
 */
function isNetworkAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const request = net.request('https://www.baidu.com');
    request.on('response', (response) => {
      if (response.statusCode === 200) {
        resolve(true);
      } else {
        resolve(false);
      }
    });
    request.on('error', () => resolve(false));
    request.end();
  });
}

/**
 * 获取指定时间段的工作日数量
 * @param startDate 开始日期
 * @param endDate 结束日期
 * @param book ChineseHolidays 实例
 * @returns 工作日数量
 */
function countWorkdays(
  startDate: dayjs.Dayjs,
  endDate: dayjs.Dayjs,
  book: { isWorkingday: (data: Date) => boolean }
): number {
  let workdays = 0;

  for (
    let date = startDate.add(1, 'day');
    date.isBefore(endDate, 'day');
    date = date.add(1, 'day')
  ) {
    if (book.isWorkingday(date.toDate())) {
      workdays++;
    }
  }

  return workdays;
}

/**
 * 获取距离下一个周末的工作日数量
 * @param today 当前日期
 * @param book ChineseHolidays 实例
 * @returns 距离下一个周末的工作日数量
 */
function countWorkdaysToWeekend(
  today: dayjs.Dayjs,
  book: { isWorkingday: (data: Date) => boolean }
): number {
  let workdays = 0;
  let futureDate = today;

  // 查找下一个周末
  let foundWeekend = false;
  while (!foundWeekend) {
    futureDate = futureDate.add(1, 'day');
    const dayOfWeek = futureDate.day(); // 0: Sunday, 6: Saturday

    // 找到下一个周末
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      foundWeekend = true;
    }

    // 如果是工作日
    if (!foundWeekend && book.isWorkingday(futureDate.toDate())) {
      workdays++;
    }
  }

  return workdays;
}

/**
 * 获取后续指定数量的节假日和最近的周末时间
 * @param dateStr 当前日期字符串，格式 'YYYY-MM-DD'
 * @param n 需要获取的节假日数量
 * @returns 返回节假日和最近的周末信息
 */
async function getUpcomingHolidaysAndWeekend(
  dateStr: string,
  n: number
): Promise<ChineseHolidaysResult> {
  const hasNetwork = await isNetworkAvailable();
  const options = { offline: !hasNetwork }; // 根据网络状态设置 offline 模式
  console.log(
    `network: ${hasNetwork ? 'onLine' : 'offLine'}, isOffLine: ${!hasNetwork}`
  );

  const book = await ChineseHolidays.ready(options);

  if (!book) {
    throw new Error('Failed to load holiday data.');
  }

  const today = dayjs(dateStr);
  const upcomingHolidays: Holiday[] = [];
  let closestWeekend: Weekend | null = null;

  // 合并节假日并计算总放假天数
  book.all().forEach((holiday: HolidayType) => {
    const holidayDays = holiday.days().map((date: Date) => dayjs(date));
    const holidayStart = holidayDays[0];
    const holidayEnd = holidayDays[holidayDays.length - 1];
    const diffDays = holidayStart.diff(today, 'day');

    if (diffDays >= 0) {
      upcomingHolidays.push({
        name: holiday.name,
        startDate: holidayStart.format('YYYY-MM-DD'),
        endDate: holidayEnd.format('YYYY-MM-DD'),
        totalDays: holidayDays.length - 1,
        daysLeft: diffDays,
        workdaysLeft: countWorkdays(today, holidayStart, book),
      });
    }
  });

  // 按距离天数排序
  upcomingHolidays.sort((a, b) => a.daysLeft - b.daysLeft);

  // 查找最近周末及距离的工作日
  for (let i = 0; i <= 7; i++) {
    const futureDate = today.add(i, 'day');
    const dayOfWeek = futureDate.day(); // 0: Sunday, 6: Saturday
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      closestWeekend = {
        day: dayOfWeek === 0 ? '周日' : '周六',
        date: futureDate.format('YYYY-MM-DD'),
        daysLeft: i,
        workdaysLeft: countWorkdaysToWeekend(today, book),
      };
      break;
    }
  }

  return {
    nextHolidays: upcomingHolidays.slice(0, n), // 返回指定数量的节假日
    closestWeekend,
  };
}

export async function getNowChineseHolidays(count?: number, date?: string) {
  const today = date ?? dayjs().format('YYYY-MM-DD'); // 当前日期字符串
  const holidayCount = count ?? 3; // 获取后面 3 个节假日

  const result = await getUpcomingHolidaysAndWeekend(today, holidayCount);

  return result;
}
