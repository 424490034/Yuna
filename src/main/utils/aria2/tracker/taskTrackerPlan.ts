import type { TrackerHealthStatus } from './types';

/** 任务 Tracker 行角色 */
export type TaskTrackerRowRole =
  | 'original'
  | 'retained'
  | 'added'
  | 'removed'
  | 'excluded';

/** 任务 Tracker 展示行 */
export interface TaskTrackerRow {
  /** Tracker 地址 */
  url: string;
  /** 行角色 */
  role: TaskTrackerRowRole;
  /** 健康状态 */
  health: TrackerHealthStatus;
  /** 是否纳入应用列表 */
  enabled: boolean;
}

/** Tracker 健康状态查询表 */
export type TaskTrackerHealthLookup = Record<
  string,
  { status: TrackerHealthStatus }
>;

/** 任务 Tracker 计划输入 */
export interface TaskTrackerPlanInput {
  /** 种子原始 announceList */
  original: string[];
  /** 任务当前 bt-tracker */
  effective: string[];
  /** 全局有效 Tracker */
  globalEffective: string[];
  /** 全局黑名单 Tracker */
  blacklist: string[];
  /** 是否私有种子 */
  isPrivate: boolean;
  /** 是否已识别种子隐私属性 */
  privateKnown: boolean;
  /** 任务是否处于活动状态 */
  isActive: boolean;
}

/** 任务级 Tracker 计划 */
export interface TaskTrackerPlan {
  /** 种子原始 announceList */
  original: string[];
  /** 任务当前 bt-tracker */
  effective: string[];
  /** 全局有效 Tracker */
  globalEffective: string[];
  /** 全局黑名单 Tracker */
  blacklist: string[];
  /** 计划新增 Tracker */
  added: string[];
  /** 计划移除 Tracker */
  removed: string[];
  /** 计划保留 Tracker */
  retained: string[];
  /** 计划排除 Tracker */
  excluded: string[];
  /** 应用后的 Tracker 列表 */
  nextTrackers: string[];
  /** 漂移数量 */
  driftCount: number;
  /** 是否需要先暂停任务 */
  requiresPause: boolean;
  /** 是否私有种子 */
  isPrivate: boolean;
  /** 是否已识别种子隐私属性 */
  privateKnown: boolean;
}

/** 判断值是否为有效 Tracker 文本 */
const toTracker = (value: string): string => value.trim();

/** 规范化 Tracker 列表并保持顺序去重 */
export const normalizeTaskTrackerList = (list: readonly string[]): string[] => {
  const result: string[] = [];
  for (const item of list) {
    const url = toTracker(item);
    if (url && !result.includes(url)) {
      result.push(url);
    }
  }
  return result;
};

/** 展平 announceList */
export const flattenAnnounceList = (
  announceList: readonly (readonly string[])[] | undefined,
): string[] => {
  const result: string[] = [];
  for (const tier of announceList ?? []) {
    for (const url of tier) {
      const tracker = toTracker(url);
      if (tracker && !result.includes(tracker)) {
        result.push(tracker);
      }
    }
  }
  return result;
};

/** 计算列表差集 */
const difference = (source: readonly string[], target: readonly string[]): string[] =>
  source.filter((item) => !target.includes(item));

/** 计算列表交集 */
const intersection = (source: readonly string[], target: readonly string[]): string[] =>
  source.filter((item) => target.includes(item));

/**
 * 构建任务级 Tracker 计划
 * 原始 announceList 只保护不删除，全局 Tracker 在非私有任务中按黑名单过滤后追加
 * @param input 计划输入
 * @returns 任务级 Tracker 计划
 */
export const buildTaskTrackerPlan = (
  input: TaskTrackerPlanInput,
): TaskTrackerPlan => {
  const original = normalizeTaskTrackerList(input.original);
  const effective = normalizeTaskTrackerList(input.effective);
  const globalEffective = normalizeTaskTrackerList(input.globalEffective);
  const blacklist = normalizeTaskTrackerList(input.blacklist);
  // 仅展示与当前任务相关的黑名单，避免全局黑名单过长淹没任务信息
  const relevantBlacklist = blacklist.filter(
    (url) => globalEffective.includes(url) || effective.includes(url),
  );
  const excluded = relevantBlacklist.filter((url) => !original.includes(url));
  // 私有种子只保留原始与当前 Tracker，避免全局公开 Tracker 混入
  const removed = input.isPrivate
    ? []
    : intersection(effective, excluded).filter(
        (url) => !original.includes(url),
      );
  const retained = normalizeTaskTrackerList([
    ...intersection(original, effective),
    ...effective.filter(
      (url) => !removed.includes(url) && !original.includes(url),
    ),
  ]);
  const added = input.isPrivate
    ? []
    : difference(
        difference(difference(globalEffective, blacklist), original),
        effective,
      );
  const nextTrackers = normalizeTaskTrackerList([
    ...original,
    ...retained,
    ...added,
  ]);
  const driftCount = added.length + removed.length;

  return {
    original,
    effective,
    globalEffective,
    blacklist,
    added,
    removed,
    retained,
    excluded,
    nextTrackers,
    driftCount,
    requiresPause: input.isActive && driftCount > 0,
    isPrivate: input.isPrivate,
    privateKnown: input.privateKnown,
  };
};

/**
 * 构建展示行
 * 同一 Tracker 按原始、移除、新增、保留、排除的优先级归类
 * @param plan 任务级计划
 * @param healthMap Tracker 健康状态查询表
 * @returns 展示行列表
 */
export const buildTaskTrackerRows = (
  plan: TaskTrackerPlan,
  healthMap?: TaskTrackerHealthLookup,
): TaskTrackerRow[] => {
  const rows: TaskTrackerRow[] = [];
  const push = (
    url: string,
    role: TaskTrackerRowRole,
    enabled: boolean,
  ) => {
    if (!rows.some((row) => row.url === url)) {
      rows.push({
        url,
        role,
        health: healthMap?.[url]?.status ?? 'unknown',
        enabled,
      });
    }
  };

  plan.original.forEach((url) => push(url, 'original', true));
  plan.removed.forEach((url) => push(url, 'removed', false));
  plan.added.forEach((url) => push(url, 'added', true));
  plan.retained.forEach((url) => push(url, 'retained', true));
  plan.excluded.forEach((url) => push(url, 'excluded', false));

  return rows;
};

/**
 * 从 Tracker 列表移除指定地址
 * 同名地址的重复项一并移除，剩余项保持原顺序
 * @param list Tracker 列表
 * @param url 待移除地址
 * @returns 移除后的列表
 */
export const removeTaskTracker = (
  list: readonly string[],
  url: string,
): string[] => {
  const target = toTracker(url);
  return normalizeTaskTrackerList(
    list.filter((item) => toTracker(item) !== target),
  );
};

/**
 * 计算编辑后的应用列表
 * 以计划目标列表为基准剔除用户移除的地址，保持顺序并去重
 * @param plan 任务级计划
 * @param removed 用户移除的地址
 * @returns 应用列表
 */
export const buildTaskTrackerApplyList = (
  plan: TaskTrackerPlan,
  removed: readonly string[],
): string[] =>
  removed.reduce(
    (list, url) => removeTaskTracker(list, url),
    normalizeTaskTrackerList(plan.nextTrackers),
  );
