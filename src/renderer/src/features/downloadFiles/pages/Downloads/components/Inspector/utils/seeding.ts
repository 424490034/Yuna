import { t } from '../../../../../i18n';
import type {
  TaskOptions,
  TaskStatus,
} from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';
import { formatDuration } from '../../../utils';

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
    const hours = minutes / 60;
    return t("{0} hours", { "0": Number.isInteger(hours) ? hours : hours.toFixed(1) });
  }
  return t("{0} minutes", { "0": minutes });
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
  const seedingSeconds =
    task.isSeeding && task.finishedAt > 0
      ? Math.max(0, (now - task.finishedAt) / 1000)
      : null;

  return {
    ratioText: ratio === null ? '—' : ratio.toFixed(2),
    durationText:
      seedingSeconds === null ? '—' : formatDuration(seedingSeconds),
    limitText: formatSeedTimeLimit(options?.['seed-time']),
    ratioTargetText: formatSeedRatioTarget(options?.['seed-ratio']),
  };
};
