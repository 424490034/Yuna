import { localized, t } from '../../../i18n';
import type {
  BatchReAddTaskResponse,
  BatchStopSeedingResponse,
  MoveTasksResponse,
} from '../../../../../apis/aria2/task';
import type {
  CheckTaskFileExistsResponse,
  GetTaskMagnetResponse,
} from '../../../../../apis/aria2/query';

/** 批量结果状态 */
export type TaskActionResultStatus = 'success' | 'skipped' | 'failed';

/** 批量结果逐项记录 */
export interface TaskActionResultItem {
  /** 任务标识 */
  key: string;
  /** 任务名称 */
  name: string;
  /** 结果状态 */
  status: TaskActionResultStatus;
  /** 结果说明 */
  message: string;
}

/** 反馈色调 */
export type TaskActionFeedbackTone = 'success' | 'info' | 'warning' | 'error';

/** 反馈内容 */
export interface TaskActionFeedback {
  /** 色调 */
  tone: TaskActionFeedbackTone;
  /** 文案 */
  text: string;
  /** 是否需要展示逐项明细 */
  needsDetail: boolean;
}

/** 队列移动失败原因文案 */
const MOVE_FAILURE_TEXT: Record<string, string> = localized({
  'not-waiting': "The task is not in the wait queue and cannot be moved",
  'engine-rejected': "The download engine refused the move",
});

/** 任务名称解析函数 */
type ResolveName = (gid: string) => string;

/**
 * 构造队列移动逐项结果
 * @param response 移动结果
 * @param resolveName 任务名称解析函数
 * @returns 逐项结果
 */
export const buildMoveResultItems = (
  response: MoveTasksResponse,
  resolveName: ResolveName,
): TaskActionResultItem[] => [
  ...response.moved.map((gid) => ({
    key: gid,
    name: resolveName(gid),
    status: 'success' as const,
    message: t("Moved"),
  })),
  ...response.unchanged.map((gid) => ({
    key: gid,
    name: resolveName(gid),
    status: 'skipped' as const,
    message: t("Already at the boundary; position unchanged"),
  })),
  ...response.failed.map((item) => ({
    key: item.gid,
    name: resolveName(item.gid),
    status: 'failed' as const,
    message: MOVE_FAILURE_TEXT[item.reason] ?? t("Move failed"),
  })),
];

/**
 * 汇总队列移动反馈
 * @param response 移动结果
 * @returns 反馈
 */
export const summarizeMoveResult = (
  response: MoveTasksResponse,
): TaskActionFeedback => {
  const moved = response.moved.length;
  const unchanged = response.unchanged.length;
  const failed = response.failed.length;
  const total = moved + unchanged + failed;
  const detail = failed > 0 ? t(", reason: {0}", { "0": MOVE_FAILURE_TEXT[response.failed[0].reason] ?? t("Move failed") }) : '';

  if (total === 0) {
    return { tone: 'info', text: t("No tasks can be moved"), needsDetail: false };
  }
  if (failed === total) {
    return { tone: 'error', text: t("Queue move failed{0}", { "0": detail }), needsDetail: true };
  }
  if (failed > 0) {
    return {
      tone: 'warning',
      text: t("Moved {0} tasks, {1} not moved{2}", { "0": moved, "1": failed, "2": detail }),
      needsDetail: true,
    };
  }
  if (moved === 0 && unchanged > 0) {
    return {
      tone: 'info',
      text: t("The task is already at the boundary; position unchanged"),
      needsDetail: true,
    };
  }
  if (unchanged > 0) {
    return {
      tone: 'warning',
      text: t("Moved {0} tasks, {1} already at the boundary", { "0": moved, "1": unchanged }),
      needsDetail: true,
    };
  }
  return { tone: 'success', text: t("Moved {0} tasks", { "0": moved }), needsDetail: false };
};

/**
 * 构造批量重新添加逐项结果
 * @param response 批量结果
 * @param resolveName 任务名称解析函数
 * @param actionLabel 操作名称
 * @returns 逐项结果
 */
export const buildBatchReAddItems = (
  response: BatchReAddTaskResponse,
  resolveName: ResolveName,
  actionLabel: string,
): TaskActionResultItem[] =>
  response.results.map((item) => ({
    key: item.gid,
    name: resolveName(item.gid),
    status: item.success ? 'success' : 'failed',
    message: item.success ? t("{0} completed", { "0": actionLabel }) : item.error || t("{0} failed", { "0": actionLabel }),
  }));

/**
 * 汇总批量重新添加反馈
 * @param response 批量结果
 * @param actionLabel 操作名称
 * @returns 反馈
 */
export const summarizeBatchReAdd = (
  response: BatchReAddTaskResponse,
  actionLabel: string,
): TaskActionFeedback => {
  const firstError =
    response.results.find((item) => !item.success)?.error || t("Operation failed");
  if (response.failedCount === 0) {
    return {
      tone: 'success',
      text: t("{0} {1} tasks", { "0": actionLabel, "1": response.successCount }),
      needsDetail: false,
    };
  }
  if (response.successCount === 0) {
    return {
      tone: 'error',
      text: t("{0} failed: {1}", { "0": actionLabel, "1": firstError }),
      needsDetail: true,
    };
  }
  return {
    tone: 'warning',
    text: t("{0} {1} tasks, {2} failed: {3}", { "0": actionLabel, "1": response.successCount, "2": response.failedCount, "3": firstError }),
    needsDetail: true,
  };
};

/**
 * 构造批量停止做种逐项结果
 * @param response 批量结果
 * @param resolveName 任务名称解析函数
 * @returns 逐项结果
 */
export const buildBatchStopSeedingItems = (
  response: BatchStopSeedingResponse,
  resolveName: ResolveName,
): TaskActionResultItem[] =>
  response.results.map((item) => ({
    key: item.gid,
    name: resolveName(item.gid),
    status: item.success ? 'success' : 'failed',
    message: item.success
      ? item.stopped
        ? t("Stopped seeding")
        : t("No need to stop seeding")
      : item.error || t("Failed to stop seeding"),
  }));

/**
 * 汇总批量停止做种反馈
 * @param response 批量结果
 * @returns 反馈
 */
export const summarizeBatchStopSeeding = (
  response: BatchStopSeedingResponse,
): TaskActionFeedback => {
  const firstError =
    response.results.find((item) => !item.success)?.error || t("Failed to stop seeding");
  if (response.failedCount === 0) {
    return {
      tone: 'success',
      text: t("Stopped seeding {0} tasks", { "0": response.successCount }),
      needsDetail: false,
    };
  }
  if (response.successCount === 0) {
    return {
      tone: 'error',
      text: t("Failed to stop seeding: {0}", { "0": firstError }),
      needsDetail: true,
    };
  }
  return {
    tone: 'warning',
    text: t("Stopped seeding {0} tasks, {1} failed: {2}", { "0": response.successCount, "1": response.failedCount, "2": firstError }),
    needsDetail: true,
  };
};

/**
 * 解析重新下载覆盖保护结果
 * @param target 目标文件检查结果
 * @returns 是否需要覆盖确认与已存在路径
 */
export const resolveRedownloadGuard = (
  target: CheckTaskFileExistsResponse | null | undefined,
): { requiresConfirm: boolean; existingPaths: string[] } => {
  const existingPaths = (target?.paths ?? [])
    .filter((item) => item.exists)
    .map((item) => item.path);
  return {
    requiresConfirm: Boolean(target?.exists),
    existingPaths,
  };
};

/**
 * 汇总多个任务的已存在目标路径
 * @param targets 任务与检查结果
 * @returns 已存在路径
 */
export const collectExistingRedownloadPaths = (
  targets: Array<{
    target: CheckTaskFileExistsResponse | null | undefined;
  }>,
): string[] => {
  const paths = targets.flatMap(
    (item) => resolveRedownloadGuard(item.target).existingPaths,
  );
  return [...new Set(paths)];
};

/**
 * 解析磁力链接复制结果
 * @param response 磁力链接响应
 * @returns 复制文本与失败原因
 */
export const resolveMagnetCopy = (
  response: GetTaskMagnetResponse | null | undefined,
): { text: string; error: string } => {
  if (response?.magnet) {
    return { text: response.magnet, error: '' };
  }
  return {
    text: '',
    error: response?.reason || t("Unable to generate magnet link"),
  };
};
