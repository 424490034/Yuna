/** 文件列表首屏渲染上限 */
export const FILES_INITIAL_LIMIT = 100;

/** 文件列表每次追加行数 */
export const FILES_LOAD_STEP = 100;

/** 节点列表首屏渲染上限 */
export const PEERS_INITIAL_LIMIT = 100;

/** 节点列表每次追加行数 */
export const PEERS_LOAD_STEP = 100;

/** 分页切片结果 */
export interface LimitedSlice<T> {
  /** 当前切片 */
  items: T[];
  /** 数据总量 */
  total: number;
  /** 是否还有未渲染数据 */
  hasMore: boolean;
  /** 未渲染数量 */
  remaining: number;
  /** 当前生效上限 */
  limit: number;
}

/**
 * 按上限截取列表，避免检查器一次挂载全部行
 * @param items 数据列表
 * @param limit 渲染上限
 * @returns 切片结果
 */
export const limitSlice = <T>(
  items: readonly T[],
  limit: number,
): LimitedSlice<T> => {
  const total = items.length;
  const safeLimit = Math.min(
    total,
    Math.max(0, Number.isFinite(limit) ? Math.floor(limit) : 0),
  );
  return {
    items: items.slice(0, safeLimit),
    total,
    hasMore: safeLimit < total,
    remaining: Math.max(0, total - safeLimit),
    limit: safeLimit,
  };
};
