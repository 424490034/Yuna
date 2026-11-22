import { localized, t } from '../../../../../i18n';
import type { TaskTrackerRowRole } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TrackerHealthStatus } from '../../../../../../../../../main/utils/aria2/tracker/types';
import type { DownloadTaskView } from '../../../types';

/** Tracker 行角色文案 */
export const TRACKER_ROLE_LABELS: Record<TaskTrackerRowRole, string> = localized({
  original: "Original",
  retained: "Keep",
  added: "Pending add",
  removed: "Pending removal",
  excluded: "Blocklist",
});

/** Tracker 健康状态文案 */
export const TRACKER_HEALTH_LABELS: Record<TrackerHealthStatus, string> =
  localized({
    healthy: "Healthy",
    slow: "Slow",
    unreachable: "Unreachable",
    unknown: "Unknown",
  });

/** Tracker 草稿解析结果 */
export interface TrackerDraftResult {
  /** 有效 Tracker */
  valid: string[];
  /** 丢弃的行数 */
  dropped: number;
}

/** 判断任务是否为 Tracker 终态 */
export const isTerminalTrackerStatus = (status: string): boolean =>
  status === 'complete' || status === 'error' || status === 'removed';

/**
 * 获取 Tracker 只读原因
 * 终态任务与已移除任务不允许编辑，避免直接触发 GID not found
 * @param task 任务视图
 * @param isBt 是否为 BT 任务
 * @returns 只读原因，可编辑时返回空字符串
 */
export const getTrackerReadOnlyReason = (
  task: DownloadTaskView,
  isBt: boolean,
): string => {
  if (!isBt) {
    return t("Tracker editing is only available for BT tasks");
  }
  if (task.status === 'complete') {
    return t("The task has completed; trackers are read-only");
  }
  if (task.status === 'error') {
    return t("The task failed; trackers are read-only and can be edited after retrying");
  }
  if (task.status === 'removed') {
    return t("The task was removed; trackers are read-only");
  }
  return '';
};

/**
 * 解析 Tracker 草稿
 * 过滤空行与不受支持的协议，并保持顺序去重
 * @param text 草稿文本
 * @returns 解析结果
 */
export const parseTrackerDraft = (text: string): TrackerDraftResult => {
  const valid: string[] = [];
  let dropped = 0;
  for (const line of text.split(/\r?\n/g)) {
    const url = line.trim();
    if (!url) {
      continue;
    }
    if (!/^(https?|udp|wss?):\/\/\S+$/i.test(url)) {
      dropped += 1;
      continue;
    }
    if (!valid.includes(url)) {
      valid.push(url);
    }
  }
  return { valid, dropped };
};
