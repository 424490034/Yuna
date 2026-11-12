/** GoalStatusBar — 线程目标状态条：目标原文、token 预算与运行态。 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { TFunction } from '../../i18n';
import { useGoalState } from '../../hooks/useGoalState';
import type { GoalStatus } from '../../types/goalTypes';

/** 组件参数 */
interface Props {
  /** 当前会话线程 */
  threadId?: string;
}

/** 目标状态文案 */
function statusLabel(t: TFunction, status: GoalStatus): string {
  switch (status) {
    case 'active':
      return t('agent.goal.statusActive');
    case 'budget-limited':
      return t('agent.goal.statusBudgetLimited');
    case 'paused':
      return t('agent.goal.statusPaused');
    case 'complete':
      return t('agent.goal.statusComplete');
    case 'dropped':
      return t('agent.goal.statusDropped');
    default:
      return status;
  }
}

/** 目标状态条（无目标时不占位） */
export function GoalStatusBar({ threadId }: Props) {
  const { t } = useI18n();
  const state = useGoalState(threadId);
  /** 预算展示数据 */
  const budget = useMemo(() => {
    const goal = state?.goal;
    if (!goal) {
      return null;
    }
    const used = Math.max(0, goal.tokensUsed);
    const total = goal.tokenBudget;
    return {
      used,
      total,
      percent:
        total !== undefined && total > 0
          ? Math.min(100, Math.round((used / total) * 100))
          : null,
    };
  }, [state]);

  if (!state || state.goal.status === 'dropped') {
    return null;
  }
  const goal = state.goal;
  return (
    <div
      className="ref-goal-status"
      data-status={goal.status}
      data-enabled={state.enabled ? 'true' : 'false'}
      data-testid="goal-status-bar"
    >
      <div className="ref-goal-status-head">
        <span className="ref-goal-status-title">{t('agent.goal.title')}</span>
        <span className="ref-goal-status-badge">{statusLabel(t, goal.status)}</span>
      </div>
      <div className="ref-goal-status-objective" title={goal.objective}>
        {goal.objective}
      </div>
      {budget ? (
        <div className="ref-goal-status-budget">
          <span className="ref-goal-status-tokens">
            {budget.total !== undefined
              ? t('agent.goal.tokensBudget', {
                  used: budget.used.toLocaleString(),
                  total: budget.total.toLocaleString(),
                  percent: budget.percent ?? 0,
                })
              : t('agent.goal.tokensUnbounded', {
                  used: budget.used.toLocaleString(),
                })}
          </span>
          {budget.percent !== null && budget.total !== undefined ? (
            <progress
              className="ref-goal-status-meter"
              value={budget.used}
              max={budget.total}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
