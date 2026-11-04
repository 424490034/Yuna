import dayjs from 'dayjs';
import type { EdgeHistoryModel } from '../../../apis/edge/history';
import type { EdgeHistoryGroup } from '../types';

export const normalizeHistoryUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    urlObj.hash = '';

    return urlObj.toString().replace(/\/$/, '');
  } catch {
    return url.trim().replace(/\/$/, '');
  }
};

export const createHistoryId = (normalizedUrl: string): string => {
  return `history-${btoa(unescape(encodeURIComponent(normalizedUrl))).replace(/[+/=]/g, '')}`;
};

export const isRecordableHistoryUrl = (url: string): boolean => {
  try {
    const urlObj = new URL(url);

    return ['http:', 'https:'].includes(urlObj.protocol);
  } catch {
    return false;
  }
};

export const groupHistoryByDate = (
  items: EdgeHistoryModel[],
): EdgeHistoryGroup<EdgeHistoryModel>[] => {
  const today = dayjs().startOf('day');
  const yesterday = today.subtract(1, 'day');
  const groupMap = new Map<string, EdgeHistoryGroup<EdgeHistoryModel>>();

  items.forEach((item) => {
    const itemDay = dayjs(item.lastVisitedAt).startOf('day');
    const dateKey = itemDay.format('YYYY-MM-DD');
    let title = itemDay.format('YYYY年MM月DD日');

    if (itemDay.isSame(today)) {
      title = '今天';
    } else if (itemDay.isSame(yesterday)) {
      title = '昨天';
    }

    const group = groupMap.get(dateKey) || {
      title,
      dateKey,
      items: [],
    };
    group.items.push(item);
    groupMap.set(dateKey, group);
  });

  return Array.from(groupMap.values());
};

export const formatHistoryTime = (timestamp: number): string => {
  return dayjs(timestamp).format('HH:mm');
};
