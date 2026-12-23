/**
 * 分支树交互编排：选中定位、视图切换、键盘导航与确认回退。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  SessionGraphLayout,
  SessionGraphRow,
} from '../../../utils/sessionGraphLayout';
import {
  moveUserTurnRow,
  resolveInitialRowIndex,
} from '../../../utils/sessionGraphNavigation';
import { windowLaneRange } from '../../../utils/sessionGraphWindow';
import type { LaneWindow } from '../../../utils/sessionGraphWindow';
import { useSessionGraphKeydown } from './useSessionGraphKeydown';

/** 横向 lane 最大可视列数（超出以省略列裁剪） */
const MAX_LANE_COLUMNS = 6;

/** 视图模式 */
export type SessionGraphView = 'graph' | 'list';

/** hook 参数 */
export interface UseSessionGraphNavigationParams {
  /** 布局结果 */
  layout: SessionGraphLayout;
  /** 打开时定位的消息 id */
  startMessageId?: string;
  /** 落库中 */
  busy: boolean;
  /** 确认回退 */
  onConfirm: (index: number, messageId: string) => void;
  /** 取消 */
  onCancel: () => void;
}

/** hook 返回值 */
export interface UseSessionGraphNavigationResult {
  /** 面板节点（聚焦与滚动） */
  panelRef: React.MutableRefObject<HTMLDivElement | null>;
  /** 当前视图 */
  view: SessionGraphView;
  /** 可见行 */
  visibleRows: SessionGraphRow[];
  /** 实际选中 id */
  effectiveId: string | null;
  /** 选中行 */
  selectedRow: SessionGraphRow | null;
  /** 横向 lane 窗口 */
  laneWindow: LaneWindow;
  /** 分支总数 */
  totalBranches: number;
  /** 键盘处理 */
  handleKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** 选中行 */
  handleSelect: (rowId: string) => void;
  /** 双击回退 */
  handleRowConfirm: (row: SessionGraphRow) => void;
  /** 切换视图 */
  toggleView: () => void;
  /** 确认选中行 */
  handleConfirmClick: () => void;
  /** 确认按钮是否禁用 */
  confirmDisabled: boolean;
}

/** 分支树交互编排 */
export function useSessionGraphNavigation({
  layout,
  startMessageId,
  busy,
  onConfirm,
  onCancel,
}: UseSessionGraphNavigationParams): UseSessionGraphNavigationResult {
  // info 初始选中：优先定位指定消息，否则当前分支最新项
  const initialId = useMemo(() => {
    const index = resolveInitialRowIndex(layout.rows, startMessageId);
    return index >= 0 ? layout.rows[index]!.id : null;
  }, [layout.rows, startMessageId]);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [view, setView] = useState<SessionGraphView>('graph');
  const lastInitialRef = useRef<string | null>(initialId);
  // info 图数据异步到达或打开目标变化时重新定位（仅初始 id 变化才重置）
  useEffect(() => {
    if (lastInitialRef.current !== initialId) {
      lastInitialRef.current = initialId;
      setSelectedId(initialId);
    }
  }, [initialId]);
  // info 当前视图可见行：图视图含侧分支，列表视图仅当前分支
  const visibleRows = useMemo(() => {
    if (view === 'list') {
      const active = layout.rows.filter((row) => row.active && row.rewindable);
      return active.length > 0 ? active : layout.rows.filter((row) => row.rewindable);
    }
    return layout.rows.filter((row) => row.rewindable);
  }, [layout.rows, view]);
  const effectiveId = useMemo(() => {
    if (selectedId && visibleRows.some((row) => row.id === selectedId)) {
      return selectedId;
    }
    return visibleRows[visibleRows.length - 1]?.id ?? null;
  }, [selectedId, visibleRows]);
  const selectedRow = useMemo(
    () => layout.rows.find((row) => row.id === effectiveId) ?? null,
    [effectiveId, layout.rows]
  );
  const selectedIndex = useMemo(
    () => Math.max(0, visibleRows.findIndex((row) => row.id === effectiveId)),
    [effectiveId, visibleRows]
  );
  // info 横向窗口跟随选中行深度
  const laneWindow = useMemo(
    () => windowLaneRange(layout.laneCount, selectedRow?.depth ?? 0, MAX_LANE_COLUMNS),
    [layout.laneCount, selectedRow]
  );
  const totalBranches = useMemo(
    () => layout.rows.reduce((count, row) => (row.parentId === null ? count + row.branchCount : count), 0),
    [layout.rows]
  );
  const panelRef = useRef<HTMLDivElement | null>(null);
  // info 选中项滚动到可视区
  useEffect(() => {
    panelRef.current
      ?.querySelector<HTMLElement>('.ref-rewind-item.is-active')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [effectiveId]);
  /** 确认选中行 */
  const confirmRow = useCallback(
    (row: SessionGraphRow) => {
      if (busy || !row.rewindable) {
        return;
      }
      onConfirm(row.messageIndex ?? -1, row.id);
    },
    [busy, onConfirm]
  );
  /** 切换视图 */
  const toggleView = useCallback(() => {
    setView((prev) => (prev === 'graph' ? 'list' : 'graph'));
  }, []);
  /** 按可见行移动 */
  const move = useCallback(
    (delta: -1 | 1) => {
      if (visibleRows.length === 0) {
        return;
      }
      const at = Math.min(visibleRows.length - 1, Math.max(0, selectedIndex + delta));
      setSelectedId(visibleRows[at]!.id);
    },
    [selectedIndex, visibleRows]
  );
  /** 跳转用户轮次 */
  const moveTurn = useCallback(
    (delta: -1 | 1) => {
      if (!selectedRow) {
        return;
      }
      const at = layout.rows.findIndex((row) => row.id === selectedRow.id);
      if (at < 0) {
        return;
      }
      if (view === 'list') {
        // info 列表视图只在可见行内跳转，避免选中被隐藏的侧分支
        for (let index = selectedIndex + delta; index >= 0 && index < visibleRows.length; index += delta) {
          if (visibleRows[index]!.node.role === 'user') {
            setSelectedId(visibleRows[index]!.id);
            return;
          }
        }
        return;
      }
      const next = moveUserTurnRow(layout.rows, at, delta);
      const target = layout.rows[next];
      if (target) {
        setSelectedId(target.id);
      }
    },
    [layout.rows, selectedIndex, selectedRow, view, visibleRows]
  );
  // info 键盘处理独立成 hook，保持本编排文件精简
  const handleKeyDown = useSessionGraphKeydown({
    visibleRows,
    selectedRow,
    move,
    moveTurn,
    confirmRow,
    toggleView,
    onCancel,
    setSelectedId,
  });
  /** 选中行 */
  const handleSelect = useCallback((rowId: string) => {
    setSelectedId(rowId);
  }, []);
  /** 双击回退 */
  const handleRowConfirm = useCallback(
    (row: SessionGraphRow) => {
      confirmRow(row);
    },
    [confirmRow]
  );
  /** 点击确认按钮 */
  const handleConfirmClick = useCallback(() => {
    if (selectedRow) {
      confirmRow(selectedRow);
    }
  }, [confirmRow, selectedRow]);
  return {
    panelRef,
    view,
    visibleRows,
    effectiveId,
    selectedRow,
    laneWindow,
    totalBranches,
    handleKeyDown,
    handleSelect,
    handleRowConfirm,
    toggleView,
    handleConfirmClick,
    confirmDisabled: busy || !selectedRow?.rewindable,
  };
}
