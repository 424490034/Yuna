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

export type FileToolChineseHolidaysRequest = {
  date?: string;
  count?: number;
};

export type FileToolChineseHolidaysResponse = {
  data: ChineseHolidaysResult;
};
