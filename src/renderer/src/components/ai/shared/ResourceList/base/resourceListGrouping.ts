// info ResourceList 分组与排序工具 - 提供时间桶、分组解析器组合与多级排序能力
import type { ResourceListGroup } from './types';

// info 时间桶分类结果 - 按自然时间跨度划分
export type ResourceListTimeBucket = 'today' | 'yesterday' | 'this-week' | 'earlier';

// info 时间桶默认文案 - 未传入自定义 labels 时使用
const DEFAULT_TIME_BUCKET_LABELS: Record<ResourceListTimeBucket, string> = {
  // info 今天的默认文案
  today: '今天',
  // info 昨天的默认文案
  yesterday: '昨天',
  // info 本周的默认文案
  'this-week': '本周',
  // info 更早的默认文案
  earlier: '更早',
};

// info 一天的毫秒数 - 用于时间差值计算
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 根据时间戳判断所属时间桶。
 * 以传入的 now 为基准计算今天零点、昨天零点和本周起点。
 */
export function getResourceTimeBucket(
  // info 待分类的时间戳
  timestamp: number,
  // info 当前基准时间戳
  now: number,
): ResourceListTimeBucket {
  // info 计算当前基准的本地零点时间戳
  const startOfToday = getStartOfDay(now);
  // info 今天的起始时间戳
  const startOfYesterday = startOfToday - ONE_DAY_MS;
  // info 本周的起始时间戳（以周一为起点）
  const startOfThisWeek = getStartOfWeek(now);

  // info 早于本周起点归入更早
  if (timestamp < startOfThisWeek) {
    return 'earlier';
  }

  // info 早于昨天起点归入本周
  if (timestamp < startOfYesterday) {
    return 'this-week';
  }

  // info 早于今天起点归入昨天
  if (timestamp < startOfToday) {
    return 'yesterday';
  }

  // info 其余归入今天
  return 'today';
}

/**
 * 计算给定时间戳所在本地日期的零点时间戳。
 */
function getStartOfDay(timestamp: number): number {
  // info 基于时间戳构造日期对象
  const date = new Date(timestamp);
  // info 重置时分秒毫秒到零点
  date.setHours(0, 0, 0, 0);

  return date.getTime();
}

/**
 * 计算给定时间戳所在自然周的周一零点时间戳。
 */
function getStartOfWeek(timestamp: number): number {
  // info 取当前零点作为基准
  const startOfDay = getStartOfDay(timestamp);
  // info 构造日期对象以读取星期几
  const date = new Date(startOfDay);
  // info getDay 周日为 0，转换为周一为 0 的偏移量
  const dayOfWeek = date.getDay() === 0 ? 6 : date.getDay() - 1;

  // info 回退到本周周一零点
  return startOfDay - dayOfWeek * ONE_DAY_MS;
}

// info 分组解析器 - 将一个条目映射为一个分组，返回 null 表示不处理
export type ResourceListGroupResolver<T> = (item: T) => ResourceListGroup | null;

/**
 * 组合多个分组解析器。
 * 依次调用，返回第一个非 null 的结果；全部返回 null 时返回 null。
 */
export function composeResourceListGroupResolvers<T>(
  // info 需要组合的解析器列表
  ...resolvers: ResourceListGroupResolver<T>[]
): ResourceListGroupResolver<T> {
  // info 返回一个按顺序尝试的解析器
  return (item: T): ResourceListGroup | null => {
    // info 依次尝试每个解析器
    for (const resolver of resolvers) {
      // info 调用当前解析器
      const result = resolver(item);
      // info 命中即返回
      if (result !== null) {
        return result;
      }
    }

    // info 所有解析器都未命中
    return null;
  };
}

/**
 * 创建置顶分组解析器工厂。
 * 满足 isPinned 的条目归入指定 group。
 */
export function createPinnedGroupResolver<T>(options: {
  // info 置顶条目归入的分组
  group: ResourceListGroup;
  // info 判断条目是否置顶
  isPinned: (item: T) => boolean;
}): ResourceListGroupResolver<T> {
  // info 解构配置
  const { group, isPinned } = options;

  // info 返回置顶判定解析器
  return (item: T): ResourceListGroup | null => {
    // info 置顶则返回目标分组
    if (isPinned(item)) {
      return group;
    }

    // info 非置顶交由后续解析器处理
    return null;
  };
}

/**
 * 创建时间桶分组解析器工厂。
 * 根据条目的时间戳映射到对应的时间分组。
 */
export function createTimeGroupResolver<T>(options: {
  // info 从条目提取时间戳
  getTimestamp: (item: T) => number;
  // info 自定义各桶的展示文案
  labels?: Partial<Record<ResourceListTimeBucket, string>>;
  // info 当前基准时间，默认取调用时刻
  now?: number;
}): ResourceListGroupResolver<T> {
  // info 解构配置
  const { getTimestamp, labels, now } = options;

  // info 返回时间桶解析器
  return (item: T): ResourceListGroup | null => {
    // info 提取条目时间戳
    const timestamp = getTimestamp(item);
    // info 确定基准时间，缺省时取当前时间
    const referenceNow = now ?? Date.now();
    // info 计算所属时间桶
    const bucket = getResourceTimeBucket(timestamp, referenceNow);
    // info 合并默认文案与自定义文案
    const label = labels?.[bucket] ?? DEFAULT_TIME_BUCKET_LABELS[bucket];

    // info 返回时间分组
    return {
      id: bucket,
      label,
    };
  };
}

/**
 * 创建置顶优先排序器。
 * 置顶条目排在非置顶前面，同侧保持原顺序（返回 0）。
 */
export function createPinnedFirstSorter<T>(options: {
  // info 判断条目是否置顶
  isPinned: (item: T) => boolean;
}): (a: T, b: T) => number {
  // info 解构判断函数
  const { isPinned } = options;

  // info 返回比较器
  return (a: T, b: T): number => {
    // info 分别判定置顶状态
    const aPinned = isPinned(a);
    const bPinned = isPinned(b);

    // info a 置顶而 b 未置顶，a 靠前
    if (aPinned && !bPinned) {
      return -1;
    }

    // info b 置顶而 a 未置顶，b 靠前
    if (!aPinned && bPinned) {
      return 1;
    }

    // info 同侧保持稳定
    return 0;
  };
}

/**
 * 按分组 rank 稳定排序。
 * rank 相同的条目保持原始出现顺序。
 */
export function sortByResourceGroupRank<T>(
  // info 待排序的条目数组
  items: T[],
  // info 提取条目的分组 rank
  getGroupRank: (item: T) => number,
): T[] {
  // info 构造带原始索引的元组以实现稳定排序
  const decorated = items.map((item, index) => ({ item, index }));

  // info 按 rank 升序、原始索引升序排序
  decorated.sort((a, b) => {
    // info 提取两侧 rank
    const rankA = getGroupRank(a.item);
    const rankB = getGroupRank(b.item);

    // info rank 不同直接比较
    if (rankA !== rankB) {
      return rankA - rankB;
    }

    // info rank 相同则保持原始顺序
    return a.index - b.index;
  });

  // info 剥离索引返回纯条目
  return decorated.map((entry) => entry.item);
}

/**
 * 四级优先级排序。
 * 依次比较：rank -> 置顶状态 -> 组内比较器 -> 原始 index。
 */
export function sortRankedResourceItems<T>(
  // info 待排序的条目数组
  items: T[],
  options: {
    // info 提取条目的 rank
    getRank: (item: T) => number;
    // info 判断条目是否置顶
    isPinned?: (item: T) => boolean;
    // info 组内比较器
    compareWithinGroup?: (a: T, b: T) => number;
  },
): T[] {
  // info 解构配置
  const { getRank, isPinned, compareWithinGroup } = options;

  // info 当存在置顶判定时构建置顶比较器
  const pinnedSorter =
    isPinned !== undefined ? createPinnedFirstSorter({ isPinned }) : null;

  // info 构造带原始索引的元组以实现稳定排序
  const decorated = items.map((item, index) => ({ item, index }));

  // info 四级优先级排序
  decorated.sort((a, b) => {
    // info 第一级：rank 升序
    const rankA = getRank(a.item);
    const rankB = getRank(b.item);
    if (rankA !== rankB) {
      return rankA - rankB;
    }

    // info 第二级：置顶优先
    if (pinnedSorter !== null) {
      const pinnedResult = pinnedSorter(a.item, b.item);
      if (pinnedResult !== 0) {
        return pinnedResult;
      }
    }

    // info 第三级：组内比较器
    if (compareWithinGroup !== undefined) {
      const compareResult = compareWithinGroup(a.item, b.item);
      if (compareResult !== 0) {
        return compareResult;
      }
    }

    // info 第四级：原始 index 保证稳定
    return a.index - b.index;
  });

  // info 剥离索引返回纯条目
  return decorated.map((entry) => entry.item);
}

/**
 * 创建按时间倒序的比较器。
 * 返回值为正表示 a 应排在 b 之后（b 更新则 b 靠前）。
 */
export function compareResourceRecency<T>(
  // info 从条目提取更新时间戳
  getUpdatedAt: (item: T) => number,
): (a: T, b: T) => number {
  // info 返回倒序比较器
  return (a: T, b: T): number => {
    // info 提取两侧更新时间
    const timeA = getUpdatedAt(a);
    const timeB = getUpdatedAt(b);

    // info 时间大的靠前（倒序）
    return timeB - timeA;
  };
}
