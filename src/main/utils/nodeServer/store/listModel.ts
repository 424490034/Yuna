import { StoreStorageKey } from '../../../consts';
import { MonthFilterProps } from '../types';
import { BasicsModel } from './basicsModel';
import dayjs from 'dayjs';
import { v4 as uuidV4 } from 'uuid';

type PaginateProps<T> = {
  list: T[];
  page: string | number;
  pageSize: string | number;
};

export class ListModel extends BasicsModel {
  public getList(key: StoreStorageKey) {
    return this.getStore(key);
  }

  // info 分页函数
  public paginate<T>({ list, page, pageSize }: PaginateProps<T>) {
    // info 计算起始和结束索引
    const start = (+page - 1) * +pageSize;
    const end = start + +pageSize;

    // info 返回分页后的数组
    return list.slice(start, end);
  }

  // info 生成id
  public getId() {
    return uuidV4() + `${+new Date()}`;
  }

  // info 获取指定年月周 未传入则获取当前
  public getFilterYear(filters?: MonthFilterProps) {
    return {
      year: filters?.year ?? dayjs().get('year'),
      month: filters?.month ?? dayjs().get('month'),
      week: filters?.week ?? this.getCurrentWeekOfMonth(),
    };
  }

  // info 获取当月当前周
  public getCurrentWeekOfMonth() {
    const currentDate = dayjs();
    const startOfMonth = currentDate.startOf('month');
    const diffInDays = currentDate.diff(startOfMonth, 'day');
    const currentWeekOfMonth = Math.ceil((diffInDays + startOfMonth.day()) / 7);
    return currentWeekOfMonth;
  }

  // info 获取指定年月周区间 月为从1开始
  public getWeekRange(year: number, month: number, week: number) {
    // info 月份转换 外部月份从1开始
    month = month - 1;

    const firstDayOfMonth = dayjs().year(year).month(month).startOf('month');
    const firstDayOfWeek =
      firstDayOfMonth.day() === 0
        ? firstDayOfMonth.subtract(1, 'day')
        : firstDayOfMonth.startOf('week').add(1, 'day');
    const firstDayOfTargetWeek = firstDayOfWeek.add(week - 1, 'week');

    const lastDayOfTargetWeek = firstDayOfTargetWeek.add(6, 'day').endOf('day');

    return {
      start: firstDayOfTargetWeek,
      end: lastDayOfTargetWeek,
      startNum: +firstDayOfTargetWeek,
      endNum: +lastDayOfTargetWeek,
      startStr: firstDayOfTargetWeek.format('YYYY-MM-DD HH:mm:ss'),
      endStr: lastDayOfTargetWeek.format('YYYY-MM-DD HH:mm:ss'),
    };
  }

  // info 获取指定年月区间 月份从1开始
  public getMonthRange(year: number, month: number) {
    const firstDayOfMonth = dayjs().year(year).month(month).startOf('month');
    const lastDayOfMonth = dayjs().year(year).month(month).endOf('month');

    return {
      start: firstDayOfMonth,
      end: lastDayOfMonth,
      startNum: +firstDayOfMonth,
      endNum: +lastDayOfMonth,
      startStr: firstDayOfMonth.format('YYYY-MM-DD'),
      endStr: lastDayOfMonth.format('YYYY-MM-DD'),
    };
  }
}
