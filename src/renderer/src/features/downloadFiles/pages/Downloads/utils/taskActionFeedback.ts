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
const MOVE_FAILURE_TEXT: Record<string, string> = {
  'not-waiting': '任务不在等待队列中，无法移动',
  'engine-rejected': '下载引擎拒绝移动',
};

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
    message: '已移动',
  })),
  ...response.unchanged.map((gid) => ({
    key: gid,
    name: resolveName(gid),
    status: 'skipped' as const,
    message: '已在边界，位置未变化',
  })),
  ...response.failed.map((item) => ({
    key: item.gid,
    name: resolveName(item.gid),
    status: 'failed' as const,
    message: MOVE_FAILURE_TEXT[item.reason] ?? '移动失败',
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
  const detail = failed > 0 ? `，原因：${MOVE_FAILURE_TEXT[response.failed[0].reason] ?? '移动失败'}` : '';

  if (total === 0) {
    return { tone: 'info', text: '没有可移动的任务', needsDetail: false };
  }
  if (failed === total) {
    return { tone: 'error', text: `队列移动失败${detail}`, needsDetail: true };
  }
  if (failed > 0) {
    return {
      tone: 'warning',
      text: `已移动 ${moved} 个任务，${failed} 个未移动${detail}`,
      needsDetail: true,
    };
  }
  if (moved === 0 && unchanged > 0) {
    return {
      tone: 'info',
      text: '任务已在边界，位置未变化',
      needsDetail: true,
    };
  }
  if (unchanged > 0) {
    return {
      tone: 'warning',
      text: `已移动 ${moved} 个任务，${unchanged} 个已在边界`,
      needsDetail: true,
    };
  }
  return { tone: 'success', text: `已移动 ${moved} 个任务`, needsDetail: false };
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
    message: item.success ? `已${actionLabel}` : item.error || `${actionLabel}失败`,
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
    response.results.find((item) => !item.success)?.error || '操作失败';
  if (response.failedCount === 0) {
    return {
      tone: 'success',
      text: `已${actionLabel} ${response.successCount} 个任务`,
      needsDetail: false,
    };
  }
  if (response.successCount === 0) {
    return {
      tone: 'error',
      text: `${actionLabel}失败：${firstError}`,
      needsDetail: true,
    };
  }
  return {
    tone: 'warning',
    text: `已${actionLabel} ${response.successCount} 个任务，${response.failedCount} 个失败：${firstError}`,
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
        ? '已停止做种'
        : '无需停止做种'
      : item.error || '停止做种失败',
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
    response.results.find((item) => !item.success)?.error || '停止做种失败';
  if (response.failedCount === 0) {
    return {
      tone: 'success',
      text: `已停止做种 ${response.successCount} 个任务`,
      needsDetail: false,
    };
  }
  if (response.successCount === 0) {
    return {
      tone: 'error',
      text: `停止做种失败：${firstError}`,
      needsDetail: true,
    };
  }
  return {
    tone: 'warning',
    text: `已停止做种 ${response.successCount} 个任务，${response.failedCount} 个失败：${firstError}`,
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
    error: response?.reason || '无法生成磁力链接',
  };
};
