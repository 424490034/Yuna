/**
 * 分支树子项展开状态：按行 id 记录展开集合。
 */
import { useCallback, useState } from 'react';

/** 子项展开 hook 返回值 */
export interface UseSessionGraphExpandedResult {
  /** 已展开行 id 集合 */
  expandedRows: ReadonlySet<string>;
  /** 切换指定行展开状态 */
  toggle: (rowId: string) => void;
}

/** 子项展开状态 */
export function useSessionGraphExpanded(): UseSessionGraphExpandedResult {
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<string>>(() => new Set());
  /** 切换指定行展开状态 */
  const toggle = useCallback((rowId: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  }, []);
  return { expandedRows, toggle };
}
