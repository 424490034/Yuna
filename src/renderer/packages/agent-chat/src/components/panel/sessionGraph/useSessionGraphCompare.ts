/**
 * 分支并排比较状态：记录比较基准行，选中另一行后生成并排比较结果。
 */
import { useCallback, useMemo, useState } from 'react';
import { buildBranchComparison, type SessionGraphComparison } from '../../../utils/sessionGraphCompare';
import type { SessionGraphRow } from '../../../utils/sessionGraphLayout';

/** hook 参数 */
export interface UseSessionGraphCompareParams {
  /** 全部布局行 */
  rows: readonly SessionGraphRow[];
  /** 当前选中行 id */
  selectedId: string | null;
}

/** hook 返回值 */
export interface UseSessionGraphCompareResult {
  /** 比较基准行 id */
  anchorId: string | null;
  /** 是否处于并排比较视图 */
  comparing: boolean;
  /** 比较结果（未打开或基准失效时为 null） */
  comparison: SessionGraphComparison | null;
  /** 是否可打开比较（基准与选中均存在且不同） */
  canOpen: boolean;
  /** 设置/取消比较基准（再次点击同一行取消） */
  markAnchor: (rowId: string) => void;
  /** 打开并排比较 */
  openCompare: () => void;
  /** 关闭并排比较 */
  closeCompare: () => void;
}

/** 分支并排比较状态 */
export function useSessionGraphCompare({
  rows,
  selectedId,
}: UseSessionGraphCompareParams): UseSessionGraphCompareResult {
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const canOpen = anchorId !== null && selectedId !== null && selectedId !== anchorId;
  // info 打开且基准有效时计算结果；选中变化时实时刷新右侧分支
  const comparison = useMemo(
    () => (open && anchorId && selectedId && canOpen ? buildBranchComparison(rows, anchorId, selectedId) : null),
    [open, anchorId, selectedId, canOpen, rows]
  );
  /** 设置/取消比较基准 */
  const markAnchor = useCallback((rowId: string) => {
    setOpen(false);
    setAnchorId((prev) => (prev === rowId ? null : rowId));
  }, []);
  /** 打开并排比较 */
  const openCompare = useCallback(() => {
    if (canOpen) {
      setOpen(true);
    }
  }, [canOpen]);
  /** 关闭并排比较 */
  const closeCompare = useCallback(() => {
    setOpen(false);
  }, []);
  return {
    anchorId,
    comparing: open && comparison !== null,
    comparison,
    canOpen,
    markAnchor,
    openCompare,
    closeCompare,
  };
}
