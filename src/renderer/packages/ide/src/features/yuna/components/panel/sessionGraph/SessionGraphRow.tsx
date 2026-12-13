/**
 * 分支树单行：lane 缩进、连接符、角色标签、正文预览与分支徽标。
 */
import { useCallback, useMemo, type MouseEvent } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionGraphRow as GraphRow } from '../../../utils/sessionGraphLayout';
import type { LaneWindow } from '../../../utils/sessionGraphWindow';

/** 单行参数 */
export interface SessionGraphRowProps {
  /** 布局行 */
  row: GraphRow;
  /** 是否选中 */
  selected: boolean;
  /** 横向 lane 窗口 */
  laneWindow: LaneWindow;
  /** 翻译函数 */
  t: TFunction;
  /** 选中回调 */
  onSelect: (rowId: string) => void;
  /** 确认回调（双击回退） */
  onConfirm: (row: GraphRow) => void;
}

/** 连接符文本 */
const CONNECTOR_TEXT: Record<GraphRow['connector'], string> = {
  none: '',
  tee: '├─',
  corner: '└─',
};

/** 读取角色标签 key */
function roleLabelKey(row: GraphRow): string {
  if (row.node.kind === 'branch_summary') {
    return 'agent.sessionGraph.roleFork';
  }
  if (row.node.kind === 'compaction') {
    return 'agent.sessionGraph.roleCompaction';
  }
  if (row.node.role === 'user') {
    return 'agent.rewind.user';
  }
  if (row.node.role === 'tool') {
    return 'agent.sessionGraph.roleTool';
  }
  if (row.node.role === 'system') {
    return 'agent.sessionGraph.roleSystem';
  }
  return 'agent.rewind.assistant';
}

/** 构建 lane 列文本 */
function buildLaneCells(row: GraphRow, window: LaneWindow): string[] {
  const cells: string[] = [];
  const total = Math.max(row.depth, row.guides.length);
  for (let index = window.start; index < window.end && index < total; index += 1) {
    const isConnector = row.connector !== 'none' && index === row.depth - 1;
    cells.push(isConnector ? CONNECTOR_TEXT[row.connector] : row.guides[index] ? '│' : ' ');
  }
  return cells;
}

/** 分支树单行 */
export function SessionGraphRow({
  row,
  selected,
  laneWindow,
  t,
  onSelect,
  onConfirm,
}: SessionGraphRowProps) {
  /** lane 列文本（按窗口裁剪） */
  const laneCells = useMemo(() => buildLaneCells(row, laneWindow), [row, laneWindow]);
  /** 分支计数徽标（仅分叉节点展示） */
  const branchBadge = useMemo(
    () => (row.branchCount > 1 ? t('agent.sessionGraph.branchCount', { count: row.branchCount }) : ''),
    [row.branchCount, t]
  );
  /** 点击选中 */
  const handleClick = useCallback(() => {
    onSelect(row.id);
  }, [onSelect, row.id]);
  /** 双击回退 */
  const handleDoubleClick = useCallback(() => {
    if (row.rewindable) {
      onConfirm(row);
    }
  }, [onConfirm, row]);
  /** 点击行内按钮不冒泡 */
  const stop = useCallback((event: MouseEvent<HTMLSpanElement>) => {
    event.stopPropagation();
  }, []);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-disabled={!row.rewindable}
      className={`ref-rewind-item ref-session-graph-row${selected ? ' is-active' : ''}${
        row.active ? ' is-current-path' : ''
      }${row.rewindable ? '' : ' is-marker'}`}
      data-node-id={row.id}
      data-rewind-index={row.messageIndex ?? undefined}
      title={row.node.text || undefined}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
    >
      {laneCells.length > 0 || laneWindow.left || laneWindow.right ? (
        <span className="ref-session-graph-lane" aria-hidden onClick={stop}>
          {laneWindow.left ? <span className="ref-session-graph-lane__elided">…</span> : null}
          {laneCells.map((cell, index) => (
            <span
              key={`${row.id}-lane-${laneWindow.start + index}`}
              className="ref-session-graph-lane__cell"
            >
              {cell}
            </span>
          ))}
          {laneWindow.right ? <span className="ref-session-graph-lane__elided">…</span> : null}
        </span>
      ) : null}
      <span className="ref-session-graph-row__content">
        <span className="ref-rewind-item__role">
          {t(roleLabelKey(row))}
          {row.isFork ? <span className="ref-session-graph-fork">{t('agent.sessionGraph.fork')}</span> : null}
        </span>
        <span className="ref-rewind-item__text">
          {row.node.text || t('agent.sessionGraph.emptyText')}
        </span>
        {branchBadge || row.isCurrentLeaf ? (
          <span className="ref-session-graph-badges">
            {branchBadge ? <span className="ref-session-graph-badge">{branchBadge}</span> : null}
            {row.isCurrentLeaf ? (
              <span className="ref-session-graph-badge is-accent">{t('agent.sessionGraph.current')}</span>
            ) : null}
          </span>
        ) : null}
      </span>
    </button>
  );
}
