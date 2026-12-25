/** 会话总览子智能体分区：列出当前线程的一级子智能体并可跳转详情。 */
import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../../i18n';
import type { AgentSessionState } from '../../../hooks/useAgentSession';
import { formatCompactDuration, subagentStatusKey } from '../../../utils/sessionOverviewFormat';

/** 子智能体分区入参 */
export interface SessionOverviewSubagentsSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 子智能体运行态（缺失时显示空态） */
	readonly agentSession: AgentSessionState | null;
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
	agentSession,
	onSelectAgent,
	onOpenAgentsView,
}: SessionOverviewSubagentsSectionProps) {
	/** 一级子智能体（按最近更新时间倒序） */
	const agents = useMemo(() => {
		return Object.values(agentSession?.agentsById ?? {})
			.filter((agent) => agent.parentAgentId === null)
			.sort((a, b) => b.updatedAt - a.updatedAt);
	}, [agentSession]);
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
	return (
		<>
			{agents.slice(0, MAX_ROWS).map((agent) => (
				<button
					key={agent.id}
					type="button"
					className="ref-session-overview-row"
					onClick={() => handleSelect(agent.id)}
					title={agent.title}
				>
					<span className="ref-session-overview-row-title">{agent.title || agent.id}</span>
					<span className={`ref-session-overview-row-status is-${agent.status}`}>
						{t(subagentStatusKey(agent.status))}
					</span>
					<span className="ref-session-overview-row-meta">
						{formatCompactDuration(agent.updatedAt - agent.startedAt)}
					</span>
				</button>
			))}
			<button type="button" className="ref-session-overview-link" onClick={onOpenAgentsView}>
				{t('agent.sessionOverview.subagents.viewAll')}
			</button>
		</>
	);
}
