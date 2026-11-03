/** 相对时间格式化（列表行更新时间） */
export const formatRelativeTime = (timestamp: number, now: number = Date.now()): string => {
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  if (diff < minute) {
    return '刚刚';
  }
  if (diff < 60 * minute) {
    return `${Math.floor(diff / minute)} 分钟前`;
  }
  if (diff < 24 * 60 * minute) {
    return `${Math.floor(diff / (60 * minute))} 小时前`;
  }
  if (diff < 30 * 24 * 60 * minute) {
    return `${Math.floor(diff / (24 * 60 * minute))} 天前`;
  }
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

/** 运行时长格式化（分钟粒度，避免每秒重渲染） */
export const formatRunningDuration = (startedAt: number, now: number = Date.now()): string => {
  const diff = Math.max(0, now - startedAt);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) {
    return '刚刚开始';
  }
  if (minutes < 60) {
    return `已运行 ${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `已运行 ${hours} 小时 ${rest} 分钟` : `已运行 ${hours} 小时`;
};
