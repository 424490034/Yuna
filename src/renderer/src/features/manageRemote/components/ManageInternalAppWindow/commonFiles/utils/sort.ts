import type { CommonFileItem } from '../../../../apis/commonFiles';
import type {
  CommonFilesSortDirection,
  CommonFilesSortKey,
  CommonFilesSortState,
} from '../types';
import { getCommonFileTypeText } from './fileMeta';
import {
  getCommonFileDateGroupMeta,
  type CommonFilesDateGroupMeta,
} from './dateGroup';

// info 字符串比较参数
const compareText = (left: string, right: string): number => {
  return left.localeCompare(right, 'zh-Hans-CN', {
    numeric: true,
    sensitivity: 'base',
  });
};

// info 读取修改时间排序值
const getModifiedAtValue = (item: CommonFileItem): number => {
  if (!item.modifiedAt) return 0;

  const value = Date.parse(item.modifiedAt);

  return Number.isNaN(value) ? 0 : value;
};

// info 读取类型排序值
const getTypeValue = (item: CommonFileItem): string => {
  return getCommonFileTypeText(item);
};

// info 读取大小排序值
const getSizeValue = (item: CommonFileItem): number => {
  return item.size ?? 0;
};

// info 读取排序字段比较结果
const compareByKey = (
  left: CommonFileItem,
  right: CommonFileItem,
  sortKey: CommonFilesSortKey,
): number => {
  if (sortKey === 'name') return compareText(left.name, right.name);
  if (sortKey === 'modifiedAt') return getModifiedAtValue(left) - getModifiedAtValue(right);
  if (sortKey === 'type') return compareText(getTypeValue(left), getTypeValue(right));

  return getSizeValue(left) - getSizeValue(right);
};

// info 计算递增递减系数
const getSortDirectionFactor = (direction: CommonFilesSortDirection): number => {
  return direction === 'asc' ? 1 : -1;
};

// info 排序常用文件项
export const sortCommonFileItems = (
  items: CommonFileItem[],
  sortState: CommonFilesSortState,
): CommonFileItem[] => {
  const nextItems = [...items];
  const referenceDate = new Date();
  const groupMetaCache = new Map<string, CommonFilesDateGroupMeta>();
  const directionFactor = getSortDirectionFactor(sortState.direction);

  // info 缓存读取文件分组元信息
  const getGroupMeta = (item: CommonFileItem): CommonFilesDateGroupMeta => {
    const cachedMeta = groupMetaCache.get(item.id);

    if (cachedMeta) return cachedMeta;

    const nextMeta = getCommonFileDateGroupMeta(item, referenceDate);
    groupMetaCache.set(item.id, nextMeta);

    return nextMeta;
  };

  return nextItems.sort((left, right) => {
    const leftGroupMeta = getGroupMeta(left);
    const rightGroupMeta = getGroupMeta(right);

    if (leftGroupMeta.order !== rightGroupMeta.order) {
      return leftGroupMeta.order - rightGroupMeta.order;
    }

    const compareResult = compareByKey(left, right, sortState.key);

    if (compareResult !== 0) return compareResult * directionFactor;

    const fallbackNameResult = compareText(left.name, right.name);

    if (fallbackNameResult !== 0) return fallbackNameResult;

    return compareText(left.path, right.path);
  });
};
