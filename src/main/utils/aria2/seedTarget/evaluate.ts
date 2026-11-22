import type {
  SeedTarget,
  SeedTargetAction,
  SeedTargetActionInput,
  SeedTargetEvaluation,
  SeedTargetProgress,
} from './types';

/** 每分钟秒数 */
const SECONDS_PER_MINUTE = 60;

/**
 * 计算当前分享率
 * @param progress 做种进度
 * @returns 分享率，无法计算时为 null
 */
const resolveRatio = (progress: SeedTargetProgress): number | null => {
  if (progress.completedBytes <= 0) {
    return null;
  }
  const ratio = progress.uploadedBytes / progress.completedBytes;
  return Number.isFinite(ratio) && ratio >= 0 ? ratio : null;
};

/**
 * 评估是否达到做种目标
 * @param progress 做种进度
 * @param target 做种目标
 * @returns 评估结果
 */
export const evaluateSeedTarget = (
  progress: SeedTargetProgress,
  target: SeedTarget,
): SeedTargetEvaluation => {
  const ratio = resolveRatio(progress);
  const ratioReached =
    target.seedRatio > 0 && ratio !== null && ratio >= target.seedRatio;
  const seededSeconds =
    progress.seededSeconds !== null && Number.isFinite(progress.seededSeconds)
      ? Math.max(0, progress.seededSeconds)
      : null;
  const timeReached =
    target.seedTime > 0 &&
    seededSeconds !== null &&
    seededSeconds >= target.seedTime * SECONDS_PER_MINUTE;
  return {
    ratio,
    ratioReached,
    timeReached,
    reached: ratioReached || timeReached,
    reason: ratioReached ? 'ratio' : timeReached ? 'time' : null,
  };
};

/**
 * 判定达到目标后的动作
 * 非活动或非做种任务返回 none，避免重复停止
 * @param input 判定入参
 * @returns 停止或不做处理
 */
export const resolveSeedTargetAction = (
  input: SeedTargetActionInput,
): SeedTargetAction => {
  if (!input.reached || !input.isSeeding || input.status !== 'active') {
    return 'none';
  }
  return 'stop';
};
