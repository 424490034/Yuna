import { useEffect, useState } from 'react';
import { t } from '../../../i18n';

/** 相对时间刷新间隔（毫秒） */
const RELATIVE_TIME_INTERVAL = 60 * 1000;

/**
 * 格式化相对时间
 * @param time 时间戳
 * @param now 当前时间戳
 * @returns 相对时间文本
 */
export const formatRelativeTime = (time: number, now: number): string => {
  const diff = now - time;
  if (diff < 60 * 1000) {
    return t('Just now');
  }
  if (diff < 60 * 60 * 1000) {
    return t('{0} minutes ago', { '0': Math.floor(diff / 60000) });
  }
  if (diff < 24 * 60 * 60 * 1000) {
    return t('{0} hours ago', { '0': Math.floor(diff / 3600000) });
  }
  return new Date(time).toLocaleDateString();
};

/**
 * 分钟级刷新当前时间
 * @returns 当前时间戳
 */
export const useRelativeTime = (): number => {
  // 当前时间戳
  const [now, setNow] = useState(() => Date.now());

  // 定时刷新相对时间基准
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, RELATIVE_TIME_INTERVAL);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return now;
};
