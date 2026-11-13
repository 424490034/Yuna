import type {
  Aria2ActivityDay,
  Aria2ActivityKind,
  Aria2ActivitySnapshot,
} from '../types/monitor';

/** 活动事件保留天数 */
export const ACTIVITY_RETENTION_DAYS = 371;
/** 活动日历最大天数 */
export const MAX_ACTIVITY_DAYS = 371;

/** 活动日边界 */
export interface ActivityDayBoundary {
  /** 日期键，格式 YYYY-MM-DD */
  dateKey: string;
  /** 起始时间戳（含） */
  fromMs: number;
  /** 结束时间戳（不含） */
  toMs: number;
}

/** 活动事件最小结构 */
export interface ActivityEventLike {
  /** 任务标识 */
  gid: string;
  /** 事件类型 */
  kind: Aria2ActivityKind;
  /** 事件发生时间 */
  occurredAt: number;
  /** 事件精度 */
  accuracy: 'exact' | 'recovered';
}

/**
 * 格式化本地日期键
 * @param time 时间戳（毫秒）
 * @returns YYYY-MM-DD
 */
export const formatLocalDateKey = (time: number): string => {
  const date = new Date(time);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * 构建最近若干天的本地日期边界
 * @param now 当前时间戳
 * @param dayCount 天数
 * @returns 从旧到新的日边界
 */
export const buildActivityDayBoundaries = (
  now: number,
  dayCount = ACTIVITY_RETENTION_DAYS,
): ActivityDayBoundary[] => {
  const safeDayCount = Math.min(
    MAX_ACTIVITY_DAYS,
    Math.max(1, Math.floor(dayCount)),
  );
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const boundaries: ActivityDayBoundary[] = [];

  for (let offset = safeDayCount - 1; offset >= 0; offset -= 1) {
    const from = new Date(today);
    from.setDate(today.getDate() - offset);
    const to = new Date(from);
    to.setDate(from.getDate() + 1);
    boundaries.push({
      dateKey: formatLocalDateKey(from.getTime()),
      fromMs: from.getTime(),
      toMs: to.getTime(),
    });
  }

  return boundaries;
};

/**
 * 把事件聚合到日边界
 * @param boundaries 日边界
 * @param events 事件列表
 * @returns 日聚合
 */
export const aggregateActivityDays = (
  boundaries: ActivityDayBoundary[],
  events: ActivityEventLike[],
): Aria2ActivityDay[] => {
  const days = boundaries.map<Aria2ActivityDay>((boundary) => ({
    dateKey: boundary.dateKey,
    submitted: 0,
    downloadCompleted: 0,
    recoveredDownloadCompleted: 0,
  }));
  const indexByDateKey = new Map(
    boundaries.map((boundary, index) => [boundary.dateKey, index]),
  );

  events.forEach((event) => {
    const index = indexByDateKey.get(formatLocalDateKey(event.occurredAt));
    if (index === undefined) {
      return;
    }
    const day = days[index];
    if (!day) {
      return;
    }
    if (event.kind === 'submitted') {
      day.submitted += 1;
      return;
    }
    day.downloadCompleted += 1;
    if (event.accuracy === 'recovered') {
      day.recoveredDownloadCompleted += 1;
    }
  });

  return days;
};

/**
 * 构建活动快照
 * @param input 快照输入
 * @returns 活动快照
 */
export const buildActivitySnapshot = (input: {
  generation: string;
  revision: number;
  trackingStartedAt: number;
  coverageGapAt: number | null;
  boundaries: ActivityDayBoundary[];
  events: ActivityEventLike[];
}): Aria2ActivitySnapshot => ({
  generation: input.generation,
  revision: input.revision,
  coverage: {
    trackingStartedAt: input.trackingStartedAt,
    coverageGapAt: input.coverageGapAt,
  },
  days: aggregateActivityDays(input.boundaries, input.events),
  accuracy: 'exact',
});

/**
 * 解析旧版活动动作
 * @param action 旧版动作
 * @returns 新事件类型，无法映射时返回 null
 */
export const mapLegacyActivityAction = (
  action: string,
): Aria2ActivityKind | null => {
  if (action === 'add') {
    return 'submitted';
  }
  if (action === 'complete') {
    return 'download_completed';
  }
  return null;
};
