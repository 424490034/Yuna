/**
 * 分支树键盘处理：方向键、Home/End、Enter、Esc 与 Alt+B 切换。
 */
import { useCallback, type KeyboardEvent } from 'react';
import type { SessionGraphRow } from '../../../utils/sessionGraphLayout';

/** hook 参数 */
export interface UseSessionGraphKeydownParams {
  /** 可见行 */
  visibleRows: readonly SessionGraphRow[];
  /** 选中行 */
  selectedRow: SessionGraphRow | null;
  /** 上下移动 */
  move: (delta: -1 | 1) => void;
  /** 左右跳转用户轮次 */
  moveTurn: (delta: -1 | 1) => void;
  /** 确认回退 */
  confirmRow: (row: SessionGraphRow) => void;
  /** 切换视图 */
  toggleView: () => void;
  /** 取消 */
  onCancel: () => void;
  /** 直接设置选中 id */
  setSelectedId: (id: string | null) => void;
}

/** 键盘处理 hook */
export function useSessionGraphKeydown({
  visibleRows,
  selectedRow,
  move,
  moveTurn,
  confirmRow,
  toggleView,
  onCancel,
  setSelectedId,
}: UseSessionGraphKeydownParams): (event: KeyboardEvent<HTMLDivElement>) => void {
  return useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.altKey && (event.key === 'b' || event.key === 'B')) {
        event.preventDefault();
        toggleView();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (selectedRow) {
          confirmRow(selectedRow);
        }
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        move(-1);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        move(1);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveTurn(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveTurn(1);
        return;
      }
      if (event.key === 'Home' && visibleRows.length > 0) {
        event.preventDefault();
        setSelectedId(visibleRows[0]!.id);
        return;
      }
      if (event.key === 'End' && visibleRows.length > 0) {
        event.preventDefault();
        setSelectedId(visibleRows[visibleRows.length - 1]!.id);
      }
    },
    [confirmRow, move, moveTurn, onCancel, selectedRow, setSelectedId, toggleView, visibleRows]
  );
}
