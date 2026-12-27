/** 会话总览子智能体分区：摘要计数 + 当前线程一级子智能体列表。 */
import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionOverviewDiagnostics } from '../../../utils/sessionOverviewDiagnostics';
import {
	formatCompactDuration,
	formatTokenValue,
	subagentStatusKey,
} from '../../../utils/sessionOverviewFormat';

/** 子智能体分区入参 */
export interface SessionOverviewSubagentsSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 共享诊断模型 */
	readonly diagnostics: SessionOverviewDiagnostics;
	/** 选中某个子智能体（用于跳转前同步既有面板选中态） */
	readonly onSelectAgent?: (agentId: string) => void;
	/** 打开既有「子智能体」标签页 */
	readonly onOpenAgentsView: () => void;
}

/** 单次最多列出的子智能体行数 */
const MAX_ROWS = 5;

/** 子智能体分区：空态/行列表/查看全部。 */
export function SessionOverviewSubagentsSection({
	t,
	diagnostics,
	onSelectAgent,
	onOpenAgentsView,
}: SessionOverviewSubagentsSectionProps) {
	/** 一级子智能体（按最近更新时间倒序） */
	const agents = useMemo(
		() => diagnostics.agents.filter((row) => row.depth === 0),
		[diagnostics.agents],
	);
	/** 点击某行：同步选中态并打开子智能体标签页 */
	const handleSelect = useCallback(
		(agentId: string) => {
			onSelectAgent?.(agentId);
			onOpenAgentsView();
		},
		[onSelectAgent, onOpenAgentsView]
	);
	if (agents.length === 0) {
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
			{agents.slice(0, MAX_ROWS).map((agent) => (
				<button
					key={agent.key}
					type="button"
					className="ref-session-overview-row ref-session-overview-entity-row"
					onClick={() => handleSelect(agent.agent.id)}
					title={agent.agent.title}
				>
					<span className="ref-session-overview-row-head">
						<span className="ref-session-overview-row-title">{agent.agent.title || agent.agent.id}</span>
						<span className={`ref-session-overview-row-status is-${agent.agent.status}`}>
							{t(subagentStatusKey(agent.agent.status))}
						</span>
					</span>
					<span className="ref-session-overview-row-meta">
						<span>{formatCompactDuration(agent.durationMs ?? Number.NaN) || '—'}</span>
						{agent.totalTokens !== null ? (
							<span>{` · ${formatTokenValue(agent.totalTokens)} tokens`}</span>
						) : null}
						{agent.agent.status === 'running' &&
						typeof agent.agent.completionPercent === 'number' &&
						Number.isFinite(agent.agent.completionPercent) ? (
							<span>{` · ${Math.round(agent.agent.completionPercent)}%`}</span>
						) : null}
					</span>
				</button>
			))}
			<button type="button" className="ref-session-overview-link" onClick={onOpenAgentsView}>
				{t('agent.sessionOverview.subagents.viewAll')}
			</button>
		</>
	);
}
