/** 宽抽屉子智能体详情：完整层级树、状态、耗时、用量与异常摘要。 */
import { useCallback } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import {
	formatCompactDuration,
	formatTokenValue,
	subagentStatusKey,
} from '../../../utils/sessionOverviewFormat';

/** 子智能体详情入参 */
export interface SessionOverviewSubagentsDetailProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 选中子智能体回调 */
	readonly onSelectAgent?: (agentId: string) => void;
	/** 打开子智能体标签页 */
	readonly onOpenAgentsView: () => void;
}

/** 子智能体完整详情列表 */
export function SessionOverviewSubagentsDetail({
	t,
	diagnostics,
	onSelectAgent,
	onOpenAgentsView,
}: SessionOverviewSubagentsDetailProps) {
	/** 点击某行：同步选中并打开既有详情标签页 */
	const handleSelect = useCallback(
		(agentId: string) => {
			onSelectAgent?.(agentId);
			onOpenAgentsView();
		},
		[onOpenAgentsView, onSelectAgent],
	);
	if (diagnostics.agents.length === 0) {
		return <div className="ref-session-overview-empty">{t('agent.sessionOverview.subagents.empty')}</div>;
	}
	const summary = diagnostics.agentSummary;
	return (
		<>
			<div className="ref-session-overview-count-line">
				{t('agent.sessionOverview.agents.summary', {
					running: summary.running,
					waiting: summary.waitingInput,
					completed: summary.completed,
					failed: summary.failed,
				})}
			</div>
			<div className="ref-session-overview-detail-list">
				{diagnostics.agents.map(({ key, agent, depth, durationMs, totalTokens }) => (
					<button
						key={key}
						type="button"
						className="ref-session-overview-detail-item ref-session-overview-agent-item"
						data-depth={Math.min(depth, 4)}
						onClick={() => handleSelect(agent.id)}
						title={agent.title || agent.id}
					>
						<span className="ref-session-overview-row-head">
							<span className="ref-session-overview-row-title">{agent.title || agent.id}</span>
							<span className={`ref-session-overview-row-status is-${agent.status}`}>
								{t(subagentStatusKey(agent.status))}
							</span>
						</span>
						<span className="ref-session-overview-row-meta">
							<span>{agent.subagentType || agent.runProfile}</span>
							<span>{` · ${formatCompactDuration(durationMs ?? Number.NaN) || '—'}`}</span>
							{totalTokens !== null ? (
								<span>{` · ${formatTokenValue(totalTokens)} tokens`}</span>
							) : null}
							{agent.status === 'running' &&
							typeof agent.completionPercent === 'number' &&
							Number.isFinite(agent.completionPercent) ? (
								<span>{` · ${Math.round(agent.completionPercent)}%`}</span>
							) : null}
						</span>
						{agent.lastError ? (
							<span className="ref-session-overview-detail-error">
								{`${t('agent.sessionOverview.detail.agents.error')}: ${agent.lastError}`}
							</span>
						) : null}
					</button>
				))}
			</div>
		</>
	);
}
