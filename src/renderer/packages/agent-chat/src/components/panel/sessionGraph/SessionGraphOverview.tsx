/**
 * 分支概览缩略地图：右侧竖排标记全部分支行，可点击定位（超宽图辅助导航）。
 */
import { useCallback } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionGraphRow } from '../../../utils/sessionGraphLayout';
import { sessionGraphRoleKey } from '../../../utils/sessionGraphRole';

/** 概览参数 */
export interface SessionGraphOverviewProps {
  /** 可见行（与列表一致） */
  rows: readonly SessionGraphRow[];
  /** 当前选中行 id */
  selectedId: string | null;
  /** 翻译函数 */
  t: TFunction;
  /** 点击定位到指定行 */
  onJump: (rowId: string) => void;
}

/** 分支概览缩略地图 */
export function SessionGraphOverview({ rows, selectedId, t, onJump }: SessionGraphOverviewProps) {
  /** 点击标记定位 */
  const handleJump = useCallback(
    (rowId: string) => () => {
      onJump(rowId);
    },
    [onJump]
  );
  return (
    <div className="ref-session-graph-overview" role="navigation" aria-label={t('agent.sessionGraph.overview')}>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          className={`ref-session-graph-overview__marker${row.id === selectedId ? ' is-active' : ''}${
            row.active ? ' is-current' : ''
          }`}
          title={row.node.text || t(sessionGraphRoleKey(row.node))}
          aria-label={t('agent.sessionGraph.overviewJump')}
          aria-current={row.id === selectedId ? 'true' : undefined}
          onClick={handleJump(row.id)}
        />
      ))}
    </div>
  );
}
