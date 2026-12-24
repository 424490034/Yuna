import type { TFunction } from '../../i18n';
import type { AgentSessionSnapshotAgent } from '../../types/agentSessionTypes';
import { summarizeSubAgentStatuses } from '../../utils/subAgentStatusTally';

interface SubAgentTaskTallyProps {
	/** 当前卡片组的子代理条目 */
	agents: readonly AgentSessionSnapshotAgent[];
	/** 当前语言的翻译函数 */
	t: TFunction;
}

/** 子代理卡片组完成度摘要：总数与完成比例，并在存在运行中/失败时追加计数 */
export function SubAgentTaskTally({ agents, t }: SubAgentTaskTallyProps) {
	// info 空卡片组不渲染摘要行，保持原有空态外观
	const summary = summarizeSubAgentStatuses(agents);
	if (summary.total === 0) {
		return null;
	}
	// info 主摘要始终展示总数与完成比例
	const summaryText = t('agent.session.tally.summary', {
		total: summary.total,
		completion: summary.completionText,
	});
	// info 仅在有失败或运行中条目时追加对应计数，避免全完成时出现噪音
	const hasFailed = summary.failed > 0;
	const hasRunning = summary.running > 0;
	return (
		<div className="ref-sub-agent-task-tally">
			<span className="ref-sub-agent-task-tally-summary">{summaryText}</span>
			{hasFailed ? (
				<span className="ref-sub-agent-task-tally-failed">
					{t('agent.session.tally.failed', { count: summary.failed })}
				</span>
			) : null}
			{hasRunning ? (
				<span className="ref-sub-agent-task-tally-running">
					{t('agent.session.tally.running', { count: summary.running })}
				</span>
			) : null}
		</div>
	);
}
