import { useCallback, useEffect, useMemo, useState } from 'react';
import { limitSlice, type LimitedSlice } from '../utils/limits';

/** 增量渲染参数 */
export interface UseIncrementalLimitParams<T> {
  /** 数据列表 */
  items: readonly T[];
  /** 首屏上限 */
  initial: number;
  /** 每次追加数量 */
  step: number;
  /** 变化时重置上限，例如筛选值 */
  resetKey?: string;
}

/** 增量渲染结果 */
export interface UseIncrementalLimitResult<T> extends LimitedSlice<T> {
  /** 追加一批数据 */
  loadMore: () => void;
  /** 恢复首屏上限 */
  reset: () => void;
}

/**
 * 管理长列表增量渲染上限
 * 首屏只渲染固定行数，追加时保持已有行与选择状态
 * @param params 增量渲染参数
 * @returns 切片与操作
 */
export const useIncrementalLimit = <T>({
  items,
  initial,
  step,
  resetKey,
}: UseIncrementalLimitParams<T>): UseIncrementalLimitResult<T> => {
  const [limit, setLimit] = useState(initial);

  // 筛选或分组变化时回到首屏上限
  useEffect(() => {
    setLimit(initial);
  }, [initial, resetKey]);

  // 追加一批数据
  const loadMore = useCallback(() => {
    setLimit((previous) =>
      Math.min(items.length, Math.max(initial, previous + step)),
    );
  }, [initial, items.length, step]);

  // 恢复首屏上限
  const reset = useCallback(() => {
    setLimit(initial);
  }, [initial]);

  // 按当前上限切片
  const slice = useMemo(() => limitSlice(items, limit), [items, limit]);

  return { ...slice, loadMore, reset };
};
