/**
 * 分支树单行：lane 缩进、连接符、角色标签、正文预览、分支徽标、子项展开与比较标记。
 */
import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionGraphRow as GraphRow } from '../../../utils/sessionGraphLayout';
import { sessionGraphRoleKey } from '../../../utils/sessionGraphRole';
import type { LaneWindow } from '../../../utils/sessionGraphWindow';
import { SessionGraphRowItems } from './SessionGraphRowItems';

/** 单行参数 */
export interface SessionGraphRowProps {
  /** 布局行 */
  row: GraphRow;
  /** 是否选中 */
  selected: boolean;
  /** 横向 lane 窗口 */
  laneWindow: LaneWindow;
  /** 是否展开子项 */
  expanded: boolean;
  /** 是否为比较基准 */
  compareAnchor: boolean;
  /** 翻译函数 */
  t: TFunction;
  /** 选中回调 */
  onSelect: (rowId: string) => void;
  /** 确认回调（双击回退） */
  onConfirm: (row: GraphRow) => void;
  /** 切换子项展开 */
  onToggleExpand: (rowId: string) => void;
  /** 切换比较基准 */
  onToggleCompare: (rowId: string) => void;
  /** 按项回退 */
  onRewindItem: (row: GraphRow) => void;
}

/** 连接符文本 */
const CONNECTOR_TEXT: Record<GraphRow['connector'], string> = {
  none: '',
  tee: '├─',
  corner: '└─',
};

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
  expanded,
  compareAnchor,
  t,
  onSelect,
  onConfirm,
  onToggleExpand,
  onToggleCompare,
  onRewindItem,
}: SessionGraphRowProps) {
  /** lane 列文本（按窗口裁剪） */
  const laneCells = useMemo(() => buildLaneCells(row, laneWindow), [row, laneWindow]);
  /** 子项数量 */
  const itemCount = useMemo(() => row.node.blocks?.length ?? 0, [row.node.blocks]);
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
  const stop = useCallback((event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  }, []);
  /** 切换子项展开 */
  const handleToggleExpand = useCallback(() => {
    onToggleExpand(row.id);
  }, [onToggleExpand, row.id]);
  /** 切换比较基准 */
  const handleToggleCompare = useCallback(() => {
    onToggleCompare(row.id);
  }, [onToggleCompare, row.id]);
  const expandLabel = expanded
    ? t('agent.sessionGraph.collapseItems')
    : t('agent.sessionGraph.expandItems');
  const compareLabel = compareAnchor
    ? t('agent.sessionGraph.unmarkCompare')
    : t('agent.sessionGraph.markCompare');
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-disabled={!row.rewindable}
      className={`ref-rewind-item ref-session-graph-row${selected ? ' is-active' : ''}${
        row.active ? ' is-current-path' : ''
      }${row.rewindable ? '' : ' is-marker'}${compareAnchor ? ' is-compare-anchor' : ''}`}
      data-node-id={row.id}
      data-rewind-index={row.messageIndex ?? undefined}
      title={row.node.text || undefined}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
    >
      <div className="ref-session-graph-row__top">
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
            {t(sessionGraphRoleKey(row.node))}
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
        <span className="ref-session-graph-row__actions">
          {itemCount > 0 ? (
            <button
              type="button"
              className="ref-session-graph-row__icon"
              title={expandLabel}
              aria-label={expandLabel}
              aria-expanded={expanded}
              onClick={(event) => {
                stop(event);
                handleToggleExpand();
              }}
            >
              {expanded ? '▾' : '▸'}
            </button>
          ) : null}
          <button
            type="button"
            className={`ref-session-graph-row__icon${compareAnchor ? ' is-on' : ''}`}
            title={compareLabel}
            aria-label={compareLabel}
            aria-pressed={compareAnchor}
            onClick={(event) => {
              stop(event);
              handleToggleCompare();
            }}
          >
            ⧉
          </button>
        </span>
      </div>
      {expanded && itemCount > 0 ? (
        <SessionGraphRowItems row={row} t={t} onRewind={onRewindItem} />
      ) : null}
    </div>
  );
}
