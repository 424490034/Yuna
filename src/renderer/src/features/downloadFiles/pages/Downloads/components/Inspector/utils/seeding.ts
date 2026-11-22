import { formatLocalizedPlural, t } from '../../../../../i18n';
import type {
  TaskOptions,
  TaskStatus,
} from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';
import { formatDuration } from '../../../utils';

/** 做种起点异常类型 */
export type SeedingStartAnomaly =
  | 'missing'
  | 'future'
  | 'before-created'
  | null;

/** 做种指标 */
export interface SeedingMetrics {
  /** 分享率文本 */
  ratioText: string;
  /** 已做种时长文本 */
  durationText: string;
  /** 做种时长上限文本 */
  limitText: string;
  /** 分享率目标文本 */
  ratioTargetText: string;
  /** 做种起点时间戳，无数据为 null */
  startAt: number | null;
  /** 做种起点异常 */
  anomaly: SeedingStartAnomaly;
}

/**
 * 格式化做种时长上限
 * aria2 seed-time 单位为分钟，0 表示不限制
 * @param value 原始选项值
 * @returns 可读文本
 */
export const formatSeedTimeLimit = (value?: string): string => {
  const minutes = Number(value);
  if (!value || Number.isNaN(minutes)) {
    return '—';
  }
  if (minutes <= 0) {
    return t("Unlimited");
  }
  if (minutes >= 60) {
    const hours = Number.isInteger(minutes / 60)
      ? minutes / 60
      : Number((minutes / 60).toFixed(1));
    return formatLocalizedPlural({
      count: hours,
      forms: { one: '{0} hour', other: '{0} hours' },
    });
  }
  return formatLocalizedPlural({
    count: minutes,
    forms: { one: '{0} minute', other: '{0} minutes' },
  });
};

/**
 * 格式化分享率目标
 * aria2 seed-ratio 为 0 时表示不限制
 * @param value 原始选项值
 * @returns 可读文本
 */
export const formatSeedRatioTarget = (value?: string): string => {
  const ratio = Number(value);
  if (!value || Number.isNaN(ratio)) {
    return '—';
  }
  if (ratio <= 0) {
    return t("Unlimited");
  }
  return ratio.toFixed(2);
};

/**
 * 解析做种起点异常
 * @param task 任务视图
 * @param startAt 做种起点
 * @param now 当前时间戳
 * @returns 异常类型
 */
export const resolveSeedingAnomaly = (
  task: DownloadTaskView,
  startAt: number | null,
  now: number,
): SeedingStartAnomaly => {
  if (!task.isSeeding) {
    return null;
  }
  if (startAt === null) {
    return 'missing';
  }
  if (startAt > now) {
    return 'future';
  }
  if (task.createdAt > 0 && startAt < task.createdAt) {
    return 'before-created';
  }
  return null;
};

/**
 * 获取做种起点异常提示文案
 * @param anomaly 异常类型
 * @returns 提示文案，无异常返回空字符串
 */
export const getSeedingAnomalyText = (
  anomaly: SeedingStartAnomaly,
): string => {
  switch (anomaly) {
    case 'missing':
      return t(
        'Seeding start is missing; seeding duration cannot be calculated',
      );
    case 'future':
      return t(
        'Seeding start is later than the current time; seeding duration is unavailable',
      );
    case 'before-created':
      return t(
        'Seeding start is earlier than the task creation time; seeding duration is unavailable',
      );
    default:
      return '';
  }
};

/**
 * 构建做种指标
 * 分享率使用上传量与已完成量，做种时长使用完成时间到当前时间的近似值
 * @param task 任务视图
 * @param status 任务状态
 * @param options 任务选项
 * @param now 当前时间戳
 * @returns 做种指标
 */
export const buildSeedingMetrics = (
  task: DownloadTaskView,
  status: TaskStatus | undefined,
  options: TaskOptions | undefined,
  now = Date.now(),
): SeedingMetrics => {
  const completed = Number(status?.completedLength ?? task.completedBytes);
  const uploaded = Number(status?.uploadLength ?? 0);
  const ratio = completed > 0 ? uploaded / completed : null;
  const startAt = task.finishedAt > 0 ? task.finishedAt : null;
  const anomaly = resolveSeedingAnomaly(task, startAt, now);
  const seedingSeconds =
    task.isSeeding && anomaly === null && startAt !== null
      ? Math.max(0, (now - startAt) / 1000)
      : null;

  return {
    ratioText: ratio === null ? '—' : ratio.toFixed(2),
    durationText:
      seedingSeconds === null ? '—' : formatDuration(seedingSeconds),
    limitText: formatSeedTimeLimit(options?.['seed-time']),
    ratioTargetText: formatSeedRatioTarget(options?.['seed-ratio']),
    startAt,
    anomaly,
  };
};
