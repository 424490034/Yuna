/**
 * 本地 N-gram 计数工具：整数收敛、扁平/嵌套计数增减、总次数与条目拍平。
 */

/** 整数收敛输入 */
export interface ClampInput {
  /** 原始值 */
  value: number | undefined;
  /** 缺省值 */
  fallback: number;
  /** 下界 */
  min: number;
  /** 上界 */
  max: number;
}

/** 嵌套计数更新输入 */
export interface BumpNestedInput {
  /** 嵌套计数表 */
  nested: Map<string, Map<string, number>>;
  /** 上下文键 */
  context: string;
  /** 候选词 */
  word: string;
  /** 增量 */
  delta: number;
}

/**
 * 将可选数值收敛到 [min, max] 的整数区间。
 * @param input 收敛输入
 * @returns 收敛后的整数
 */
export function clampInt(input: ClampInput): number {
  // info 非有限值一律回落到缺省值
  if (input.value === undefined || !Number.isFinite(input.value)) {
    return input.fallback;
  }
  return Math.min(input.max, Math.max(input.min, Math.floor(input.value)));
}

/**
 * 调整扁平计数值，降到零时删除条目。
 * @param map 计数表
 * @param key 键
 * @param delta 增量
 */
export function bumpCount(map: Map<string, number>, key: string, delta: number): void {
  /** 调整后的计数 */
  const next = (map.get(key) ?? 0) + delta;
  if (next > 0) {
    map.set(key, next);
  } else {
    map.delete(key);
  }
}

/**
 * 调整嵌套计数值。
 * @param input 嵌套计数输入
 */
export function bumpNested(input: BumpNestedInput): void {
  const { nested, context, word, delta } = input;
  /** 上下文候选表 */
  let followers = nested.get(context);
  if (!followers) {
    // info 负增量无条目可减时直接返回
    if (delta <= 0) {
      return;
    }
    followers = new Map<string, number>();
    nested.set(context, followers);
  }
  bumpCount(followers, word, delta);
  // info 空上下文表及时移除
  if (followers.size === 0) {
    nested.delete(context);
  }
}

/**
 * 统计嵌套表的条目总数。
 * @param nested 嵌套计数表
 * @returns 条目总数
 */
export function countPairs(nested: Map<string, Map<string, number>>): number {
  /** 条目总数 */
  let total = 0;
  for (const followers of nested.values()) {
    total += followers.size;
  }
  return total;
}

/**
 * 统计单个上下文的候选总次数。
 * @param followers 候选计数表
 * @returns 总次数
 */
export function contextTotal(followers: Map<string, number> | undefined): number {
  if (!followers) {
    return 0;
  }
  /** 总次数 */
  let total = 0;
  for (const count of followers.values()) {
    total += count;
  }
  return total;
}

/**
 * 将嵌套表序列化为条目数组。
 * @param nested 嵌套计数表
 * @returns 条目数组
 */
export function flattenNested(nested: Map<string, Map<string, number>>): [string, string, number][] {
  /** 扁平条目 */
  const entries: [string, string, number][] = [];
  for (const [context, followers] of nested) {
    for (const [word, count] of followers) {
      entries.push([context, word, count]);
    }
  }
  return entries;
}
