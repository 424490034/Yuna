import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';

// info 常用文件日期分组键
export type CommonFilesDateGroupKey =
  | 'today'
  | 'yesterday'
  | 'lastWeek'
  | 'thisMonthEarlier'
  | 'lastMonth'
  | 'older';

// info 常用文件日期分组元信息
export type CommonFilesDateGroupMeta = {
  key: CommonFilesDateGroupKey;
  label: string;
  order: number;
};

// info 常用文件日期分组项
export type CommonFilesDateGroupSection = {
  key: CommonFilesDateGroupKey;
  label: string;
  items: CommonFileItem[];
};

// info 每日毫秒数
const DayMilliseconds = 24 * 60 * 60 * 1000;

// info 日期分组标签映射
const CommonFilesDateGroupLabelMap: Record<CommonFilesDateGroupKey, string> = {
  today: '今天',
  yesterday: '昨天',
  lastWeek: '上周',
  thisMonthEarlier: '这个月早些时候',
  lastMonth: '上月',
  older: '更早',
};

// info 日期分组顺序映射
const CommonFilesDateGroupOrderMap: Record<CommonFilesDateGroupKey, number> = {
  today: 0,
  yesterday: 1,
  lastWeek: 2,
  thisMonthEarlier: 3,
  lastMonth: 4,
  older: 5,
};

// info 规范化到日期零点
const startOfDay = (date: Date): Date => {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

// info 获取日期差值
const getDayDiff = (referenceDate: Date, targetDate: Date): number => {
  const referenceDay = startOfDay(referenceDate).getTime();
  const targetDay = startOfDay(targetDate).getTime();

  return Math.floor((referenceDay - targetDay) / DayMilliseconds);
};

// info 判断是否为上个月
const isLastMonth = (referenceDate: Date, targetDate: Date): boolean => {
  const previousMonth = referenceDate.getMonth() - 1;
  const previousYear = previousMonth < 0
    ? referenceDate.getFullYear() - 1
    : referenceDate.getFullYear();
  const normalizedPreviousMonth = previousMonth < 0 ? 11 : previousMonth;

  return (
    targetDate.getFullYear() === previousYear &&
    targetDate.getMonth() === normalizedPreviousMonth
  );
};

// info 生成常用文件日期分组元信息
const createCommonFilesDateGroupMeta = (
  key: CommonFilesDateGroupKey,
): CommonFilesDateGroupMeta => {
  return {
    key,
    label: CommonFilesDateGroupLabelMap[key],
    order: CommonFilesDateGroupOrderMap[key],
  };
};

// info 获取常用文件日期分组元信息
export const getCommonFileDateGroupMeta = (
  item: CommonFileItem,
  referenceDate = new Date(),
): CommonFilesDateGroupMeta => {
  if (!item.modifiedAt) return createCommonFilesDateGroupMeta('older');

  const timestamp = Date.parse(item.modifiedAt);

  if (!Number.isFinite(timestamp)) return createCommonFilesDateGroupMeta('older');

  const targetDate = new Date(timestamp);
  const dayDiff = getDayDiff(referenceDate, targetDate);

  if (dayDiff <= 0) return createCommonFilesDateGroupMeta('today');
  if (dayDiff === 1) return createCommonFilesDateGroupMeta('yesterday');
  if (dayDiff <= 7) return createCommonFilesDateGroupMeta('lastWeek');

  if (
    targetDate.getFullYear() === referenceDate.getFullYear() &&
    targetDate.getMonth() === referenceDate.getMonth()
  ) {
    return createCommonFilesDateGroupMeta('thisMonthEarlier');
  }

  if (isLastMonth(referenceDate, targetDate)) {
    return createCommonFilesDateGroupMeta('lastMonth');
  }

  return createCommonFilesDateGroupMeta('older');
};

// info 按日期分组整理常用文件项
export const buildCommonFilesDateSections = (
  items: CommonFileItem[],
  referenceDate = new Date(),
): CommonFilesDateGroupSection[] => {
  const sections: CommonFilesDateGroupSection[] = [];

  for (const item of items) {
    const meta = getCommonFileDateGroupMeta(item, referenceDate);
    const currentSection = sections[sections.length - 1];

    if (currentSection?.key === meta.key) {
      currentSection.items.push(item);
      continue;
    }

    sections.push({
      key: meta.key,
      label: meta.label,
      items: [item],
    });
  }

  return sections;
};
