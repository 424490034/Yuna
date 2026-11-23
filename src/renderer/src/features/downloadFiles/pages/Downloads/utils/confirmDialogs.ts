import { t } from '../../../i18n';
import type { DownloadTaskView } from '../types';
import type {
  ConfirmRequest,
  RemoveRequestState,
} from '../hooks/downloadsPageTypes';

/**
 * 构建确认对话框标题
 * @param request 确认请求
 * @returns 标题
 */
export const buildConfirmTitle = (request: ConfirmRequest | null): string => {
  if (!request) {
    return '';
  }
  switch (request.kind) {
    case 'redownload':
      return t("Re-download");
    case 'batch-redownload':
      return t("Batch re-download");
    case 'stop-seeding':
      return t("Stop seeding");
    case 'purge':
      return t("Clear finished task records");
    default:
      return '';
  }
};

/**
 * 构建确认对话框说明
 * @param request 确认请求
 * @param purgeableCount 可清理任务数量
 * @returns 说明文本
 */
export const buildConfirmContent = (
  request: ConfirmRequest | null,
  purgeableCount: number,
): string => {
  if (!request) {
    return '';
  }
  if (request.kind === 'redownload') {
    const path = request.existingPaths[0];
    return t("The target file already exists{0}. Overwrite and re-download \"{1}\"? Existing files will be replaced.", { "0": path ? `：${path}` : '', "1": request.task.name });
  }
  if (request.kind === 'batch-redownload') {
    const count = request.existingPaths.length;
    return t("{0} target files in the selected tasks already exist. Overwrite and re-download {1} tasks? Existing files will be replaced.", { "0": count, "1": request.gids.length });
  }
  if (request.kind === 'stop-seeding') {
    return t("Stop seeding {0} selected task(s)? Task records and downloaded files will be kept.", {
      "0": request.gids.length,
    });
  }
  if (request.kind === 'purge') {
    return t("{0} completed, failed, and removed task records will be cleared. Downloaded files will be kept. Current filters do not limit this action. This cannot be undone.", {
      "0": purgeableCount,
    });
  }
  return '';
};

/**
 * 构建移除任务确认信息
 * @param request 确认请求
 * @param tasks 当前任务列表
 * @returns 移除请求
 */
export const buildRemoveRequest = (
  request: ConfirmRequest | null,
  tasks: DownloadTaskView[],
): RemoveRequestState | null => {
  if (!request) {
    return null;
  }
  if (request.kind === 'remove' || request.kind === 'remove-files') {
    return {
      tasks: [request.task],
      defaultDeleteFiles: request.kind === 'remove-files',
      batch: false,
    };
  }
  if (
    request.kind === 'batch-remove' ||
    request.kind === 'batch-remove-files'
  ) {
    const idSet = new Set(request.gids);
    return {
      tasks: tasks.filter((task) => idSet.has(task.id)),
      defaultDeleteFiles: request.kind === 'batch-remove-files',
      batch: true,
    };
  }
  return null;
};
