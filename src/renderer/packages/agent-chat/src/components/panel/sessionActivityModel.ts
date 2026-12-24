/**
 * sessionActivityModel — 会话面板活动列表的纯投影与文案格式化。
 *
 * 分组口径：进行中项（attention → running → waiting，同层按最新时间在前）在前，
 * 已结束项（done/failed/canceled/inactive，最新时间在前）在后；折叠阈值与状态文案
 * 均按会话面板活动契约处理。
 */
import type { TFunction } from '../../i18n';

export type {
  DshSessionPanelActivity as SessionActivity,
  DshSessionPanelActivityItem as SessionActivityItem,
  DshSessionPanelActivityItemAction as SessionActivityItemAction,
  DshSessionPanelActivityItemDetails as SessionActivityItemDetails,
  DshSessionPanelActivityItemStatus as SessionActivityStatus,
  DshSessionPanelActivityItemUsage as SessionActivityItemUsage,
} from '../../extensions/dshRuntime/dshSessionPanelActivityHub';

import type {
  DshSessionPanelActivityItem as ActivityItem,
  DshSessionPanelActivityItemStatus as ActivityStatus,
} from '../../extensions/dshRuntime/dshSessionPanelActivityHub';

/** 折叠时展示的最多活动条数 */
const FOLD_LIMIT = 4;

/** 折叠至少隐藏的条数（避免单行折叠） */
const MIN_FOLD_HIDDEN = 2;

/** 活动状态分组层级（attention 最前，已结束同层） */
const ACTIVE_TIER: Record<ActivityStatus, number> = {
  attention: 0,
  running: 1,
  waiting: 2,
  done: 3,
  failed: 3,
  canceled: 3,
  inactive: 3,
};

/** 状态图标/文案键后缀 */
const STATUS_LABEL_KEY: Record<ActivityStatus, string> = {
  running: 'agent.sessionActivity.status.running',
  attention: 'agent.sessionActivity.status.attention',
  waiting: 'agent.sessionActivity.status.waiting',
  done: 'agent.sessionActivity.status.done',
  failed: 'agent.sessionActivity.status.failed',
  canceled: 'agent.sessionActivity.status.canceled',
  inactive: 'agent.sessionActivity.status.inactive',
};

/** 是否属于进行中状态 */
export function isActivityActiveStatus(status: ActivityStatus): boolean {
  return status === 'attention' || status === 'running' || status === 'waiting';
}

/** 是否属于已结束且展示相对时间 */
export function hasStoppedActivityTime(status: ActivityStatus): boolean {
  return status === 'done' || status === 'failed' || status === 'canceled';
}

/** 条目是否可提供停止操作（有回调且仍在进行中） */
export function isStoppableActivityItem(item: ActivityItem): boolean {
  return item.onStop !== undefined && isActivityActiveStatus(item.status);
}

/** 最新数字时间在前；无数字时间的排在后面 */
function compareByLatest(left: ActivityItem, right: ActivityItem): number {
  const leftAt = typeof left.time === 'number' ? left.time : undefined;
  const rightAt = typeof right.time === 'number' ? right.time : undefined;
  if (leftAt === rightAt) {
    return 0;
  }
  if (leftAt === undefined) {
    return 1;
  }
  if (rightAt === undefined) {
    return -1;
  }
  return rightAt - leftAt;
}

/** 进行中组内排序：attention → running → waiting，同层最新时间在前 */
function compareActive(left: ActivityItem, right: ActivityItem): number {
  const leftTier = ACTIVE_TIER[left.status];
  const rightTier = ACTIVE_TIER[right.status];
  if (leftTier !== rightTier) {
    return leftTier - rightTier;
  }
  return compareByLatest(left, right);
}

/** 把活动条目分为进行中与已结束两组并排序 */
export function groupActivityItems(items: readonly ActivityItem[]): {
  ongoing: readonly ActivityItem[];
  settled: readonly ActivityItem[];
} {
  const ongoing: ActivityItem[] = [];
  const settled: ActivityItem[] = [];
  for (const item of items) {
    if (isActivityActiveStatus(item.status)) {
      ongoing.push(item);
    } else {
      settled.push(item);
    }
  }
  ongoing.sort(compareActive);
  settled.sort(compareByLatest);
  return { ongoing, settled };
}

/** 计算折叠后应展示的条目及是否可折叠 */
export function foldActivityItems(
  items: readonly ActivityItem[],
  expanded: boolean,
): { visible: readonly ActivityItem[]; foldable: boolean; hiddenCount: number } {
  const { ongoing, settled } = groupActivityItems(items);
  const ordered = [...ongoing, ...settled];
  const defaultShown = Math.min(ongoing.length, FOLD_LIMIT);
  const hiddenCount = ordered.length - defaultShown;
  const foldable = hiddenCount >= MIN_FOLD_HIDDEN;
  return {
    visible: foldable && !expanded ? ordered.slice(0, defaultShown) : ordered,
    foldable,
    hiddenCount,
  };
}

/** 格式化活动耗时为至多两个相邻单位 */
export function formatActivityDuration(ms: number, t: TFunction): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const totalHours = Math.floor(totalMinutes / 60);
  const hours = totalHours % 24;
  const days = Math.floor(totalHours / 24);
  if (days > 0) {
    return t('agent.sessionActivity.duration.days', { days, hours });
  }
  if (totalHours > 0) {
    return t('agent.sessionActivity.duration.hours', { hours: totalHours, minutes });
  }
  if (totalMinutes > 0) {
    return t('agent.sessionActivity.duration.minutes', { minutes: totalMinutes, seconds });
  }
  return t('agent.sessionActivity.duration.seconds', { seconds });
}

/** 格式化已结束活动的紧凑相对时间 */
export function formatActivityRelativeTime(at: number, now: number, t: TFunction): string {
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) {
    return t('agent.sessionActivity.relative.now');
  }
  if (minutes < 60) {
    return t('agent.sessionActivity.relative.minutes', { n: minutes });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t('agent.sessionActivity.relative.hours', { n: hours });
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    return t('agent.sessionActivity.relative.days', { n: days });
  }
  const months = Math.floor(days / 30);
  if (months < 12) {
    return t('agent.sessionActivity.relative.months', { n: months });
  }
  return t('agent.sessionActivity.relative.years', { n: Math.floor(months / 12) });
}

/** 格式化 token 数量（紧凑形式） */
export function formatActivityTokens(tokens: number, t: TFunction): string {
  const value = Math.max(0, Math.round(tokens));
  /** 两位以内有效数字缩放 */
  const scaled = (next: number): string =>
    next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10);
  let compact: string;
  if (value < 1000) {
    compact = String(value);
  } else if (value < 1000000) {
    compact = t('agent.sessionActivity.tokens.thousand', { value: scaled(value / 1000) });
  } else {
    compact = t('agent.sessionActivity.tokens.million', { value: scaled(value / 1000000) });
  }
  return t('agent.sessionActivity.tokens.total', { value: compact });
}

/** 计算条目尾部时间文案（运行中耗时/已结束相对时间/字面标签） */
export function activityRowTime(
  status: ActivityStatus,
  time: number | string | null | undefined,
  now: number,
  t: TFunction,
): string | undefined {
  if (typeof time === 'string') {
    return time;
  }
  if (time === null || time === undefined) {
    return undefined;
  }
  if (status === 'running') {
    return formatActivityDuration(Math.max(0, now - time), t);
  }
  if (hasStoppedActivityTime(status)) {
    return formatActivityRelativeTime(time, now, t);
  }
  return undefined;
}

/** 读取状态文案键对应的译文 */
export function activityStatusLabel(status: ActivityStatus, t: TFunction): string {
  return t(STATUS_LABEL_KEY[status]);
}
