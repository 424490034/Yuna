/**
 * 分支并排比较视图：展示共同祖先与分叉后左右两条分支的条目差异。
 */
import type { TFunction } from '../../../i18n';
import type { SessionGraphComparison } from '../../../utils/sessionGraphCompare';
import { sessionGraphRoleKey } from '../../../utils/sessionGraphRole';

/** 比较视图参数 */
export interface SessionGraphCompareViewProps {
  /** 比较结果 */
  comparison: SessionGraphComparison;
  /** 翻译函数 */
  t: TFunction;
  /** 返回分支图 */
  onBack: () => void;
}

/** 分支并排比较视图 */
export function SessionGraphCompareView({ comparison, t, onBack }: SessionGraphCompareViewProps) {
  const commonText = comparison.common?.text || t('agent.sessionGraph.compareRoot');
  return (
    <div className="ref-session-graph-compare">
      <div className="ref-session-graph-compare__bar">
        <button
          type="button"
          className="ref-session-graph-row__icon"
          title={t('agent.sessionGraph.compareBack')}
          aria-label={t('agent.sessionGraph.compareBack')}
          onClick={onBack}
        >
          ←
        </button>
        <span className="ref-session-graph-compare__common">
          <span className="ref-session-graph-compare__label">{t('agent.sessionGraph.compareCommon')}</span>
          <span className="ref-session-graph-compare__text">{commonText}</span>
        </span>
      </div>
      <div className="ref-session-graph-compare__columns">
        <div className="ref-session-graph-compare__col">
          <span className="ref-session-graph-compare__label">{t('agent.sessionGraph.compareLeft')}</span>
          {comparison.left.length === 0 ? (
            <span className="ref-session-graph-compare__empty">{t('agent.sessionGraph.compareEmpty')}</span>
          ) : (
            <ol className="ref-session-graph-compare__list">
              {comparison.left.map((entry) => (
                <li
                  key={entry.id}
                  className={`ref-session-graph-compare__entry${entry.active ? ' is-current' : ''}`}
                >
                  <span className="ref-session-graph-compare__role">{t(sessionGraphRoleKey(entry))}</span>
                  <span className="ref-session-graph-compare__text">
                    {entry.text || t('agent.sessionGraph.emptyText')}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="ref-session-graph-compare__col">
          <span className="ref-session-graph-compare__label">{t('agent.sessionGraph.compareRight')}</span>
          {comparison.right.length === 0 ? (
            <span className="ref-session-graph-compare__empty">{t('agent.sessionGraph.compareEmpty')}</span>
          ) : (
            <ol className="ref-session-graph-compare__list">
              {comparison.right.map((entry) => (
                <li
                  key={entry.id}
                  className={`ref-session-graph-compare__entry${entry.active ? ' is-current' : ''}`}
                >
                  <span className="ref-session-graph-compare__role">{t(sessionGraphRoleKey(entry))}</span>
                  <span className="ref-session-graph-compare__text">
                    {entry.text || t('agent.sessionGraph.emptyText')}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
