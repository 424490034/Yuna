/**
 * 分支树浮层头部：标题、分支总数与比较/视图切换/关闭操作。
 */
import type { TFunction } from '../../../i18n';
import type { SessionGraphView } from './useSessionGraphNavigation';

/** 头部参数 */
export interface SessionGraphHeaderProps {
  /** 标题 */
  title: string;
  /** 分支总数文案 */
  totalLabel: string;
  /** 当前视图 */
  view: SessionGraphView;
  /** 视图切换按钮提示 */
  viewLabel: string;
  /** 是否处于并排比较 */
  comparing: boolean;
  /** 是否可打开比较 */
  canOpenCompare: boolean;
  /** 翻译函数 */
  t: TFunction;
  /** 切换视图 */
  onToggleView: () => void;
  /** 打开并排比较 */
  onOpenCompare: () => void;
  /** 关闭浮层 */
  onCancel: () => void;
}

/** 分支树浮层头部 */
export function SessionGraphHeader({
  title,
  totalLabel,
  view,
  viewLabel,
  comparing,
  canOpenCompare,
  t,
  onToggleView,
  onOpenCompare,
  onCancel,
}: SessionGraphHeaderProps) {
  const compareLabel = canOpenCompare
    ? t('agent.sessionGraph.compare')
    : t('agent.sessionGraph.compareNeedTarget');
  return (
    <div className="ref-rewind-header">
      <div className="ref-session-graph-heading">
        <span className="ref-rewind-title">{title}</span>
        <span className="ref-session-graph-total">{totalLabel}</span>
      </div>
      <div className="ref-session-graph-header-actions">
        {comparing ? null : (
          <>
            <button
              type="button"
              className="ref-session-graph-row__icon ref-session-graph-compare-open"
              title={compareLabel}
              aria-label={compareLabel}
              disabled={!canOpenCompare}
              onClick={onOpenCompare}
            >
              ⇄
            </button>
            <button
              type="button"
              className="ref-session-graph-toggle"
              title={viewLabel}
              aria-label={viewLabel}
              onClick={onToggleView}
            >
              {view === 'graph'
                ? t('agent.sessionGraph.listShort')
                : t('agent.sessionGraph.graphShort')}
            </button>
          </>
        )}
        <button
          type="button"
          className="ref-rewind-close"
          aria-label={t('agent.rewind.cancel')}
          onClick={onCancel}
        >
          ×
        </button>
      </div>
    </div>
  );
}
