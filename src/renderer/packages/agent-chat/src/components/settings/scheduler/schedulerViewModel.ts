/**
 * schedulerViewModel — 自主任务列表展示派生（纯函数）
 */

import type { TFunction } from '../../../i18n';
import type {
  SchedulerPushTargetOption,
  SchedulerPushTargetView,
  SchedulerTaskView,
} from './schedulerClient';

/** 状态色调 */
export type SchedulerStatusTone =
  | 'running'
  | 'ok'
  | 'error'
  | 'warn'
  | 'idle';

/** 两位数补零 */
function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** 格式化时刻列表 */
export function formatTimes(times: readonly string[]): string {
  return times.length > 0 ? times.join(' / ') : '—';
}

/** 站点展示名 */
export function siteLabel(site: string, t: TFunction): string {
  if (site === 'zhihu-hot') {
    return t('settings.scheduler.siteZhihu');
  }
  if (site === 'bilibili-hot') {
    return t('settings.scheduler.siteBilibili');
  }
  return site;
}

/** 格式化站点列表 */
export function formatSites(sites: readonly string[], t: TFunction): string {
  return sites.length > 0
    ? sites.map((site) => siteLabel(site, t)).join('、')
    : '—';
}

/** 格式化本地日期时间 */
export function formatDateTime(
  timestamp: number | null,
  neverLabel: string,
): string {
  if (!timestamp) {
    return neverLabel;
  }
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate(),
  )} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 状态展示 key */
export function statusLabelKey(task: SchedulerTaskView): string {
  if (task.running) {
    return 'settings.scheduler.running';
  }
  if (task.lastStatus === 'completed') {
    return 'settings.scheduler.status.completed';
  }
  if (task.lastStatus === 'failed') {
    return 'settings.scheduler.status.failed';
  }
  if (task.lastStatus === 'missed') {
    return 'settings.scheduler.status.missed';
  }
  return 'settings.scheduler.status.idle';
}

/** 状态色调 */
export function statusTone(task: SchedulerTaskView): SchedulerStatusTone {
  if (task.running) {
    return 'running';
  }
  if (task.lastStatus === 'completed') {
    return 'ok';
  }
  if (task.lastStatus === 'failed') {
    return 'error';
  }
  if (task.lastStatus === 'missed') {
    return 'warn';
  }
  return 'idle';
}

/** 推送状态展示 key */
export function pushStatusLabelKey(status: string): string {
  if (status === 'sent') {
    return 'settings.scheduler.push.sent';
  }
  if (status === 'failed') {
    return 'settings.scheduler.push.failed';
  }
  if (status === 'skipped') {
    return 'settings.scheduler.push.skipped';
  }
  return 'settings.scheduler.push.none';
}

/** 推送目标转下拉 key */
export function buildTargetKey(target: SchedulerPushTargetView): string {
  return `${target.channelType}\u0000${target.accountId}\u0000${target.externalChatId}`;
}

/** 下拉 key 反查推送目标 */
export function findTargetByKey(
  key: string | undefined,
  targets: readonly SchedulerPushTargetOption[],
): SchedulerPushTargetView | null {
  if (!key) {
    return null;
  }
  const target = targets.find((item) => buildTargetKey(item) === key);
  if (!target) {
    return null;
  }
  return {
    channelType: target.channelType,
    accountId: target.accountId,
    externalChatId: target.externalChatId,
  };
}

/** 解析表单推送目标：选项缺失时保留原目标，避免编辑静默清空 */
export function resolvePushTargetSelection(
  key: string | undefined,
  current: SchedulerPushTargetView | null,
  targets: readonly SchedulerPushTargetOption[],
): SchedulerPushTargetView | null {
  const resolved = findTargetByKey(key, targets);
  if (resolved) {
    return resolved;
  }
  return key && current ? current : null;
}
