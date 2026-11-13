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
}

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
 * @returns 展示行列表
 */
export const buildTaskTrackerRows = (
  plan: TaskTrackerPlan,
): TaskTrackerRow[] => {
  const rows: TaskTrackerRow[] = [];
  const push = (url: string, role: TaskTrackerRowRole) => {
    if (!rows.some((row) => row.url === url)) {
      rows.push({ url, role });
    }
  };

  plan.original.forEach((url) => push(url, 'original'));
  plan.removed.forEach((url) => push(url, 'removed'));
  plan.added.forEach((url) => push(url, 'added'));
  plan.retained.forEach((url) => push(url, 'retained'));
  plan.excluded.forEach((url) => push(url, 'excluded'));

  return rows;
};
