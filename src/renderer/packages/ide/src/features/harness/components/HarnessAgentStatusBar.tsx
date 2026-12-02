/**
 * 底部智能体状态条：GET state 轮询，展示执行器负载 / 暂停态 / 待人数量
 * 仅展示不操作；点击「控制台」交由外层跳转
 */
import React from 'react';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';

/** 状态条 Props */
export interface HarnessAgentStatusBarProps {
	/** 打开控制台执行页（可选；未传时不渲染入口） */
	onOpenExecution?: () => void;
	/** 新增工作区文件夹（可选；未传时不渲染入口） */
	onAddWorkspace?: () => void;
}

/** 状态条 */
export const HarnessAgentStatusBar: React.FC<HarnessAgentStatusBarProps> = ({
	onOpenExecution,
	onAddWorkspace,
}) => {
	/** 全局状态轮询（5s） */
	const state = useSuperAgentPoll('GET state', { intervalMs: 5_000 });
	/** 执行器负载摘要 */
	const executor = state.data?.executor;
	/** 负载文案（running/queued/maxWorkers，数据未就绪时不展示） */
	const loadLabel =
		executor && typeof executor.running === 'number' && typeof executor.maxWorkers === 'number'
			? `执行器 ${executor.running}/${executor.maxWorkers}${executor.queued ? ` · 队列 ${executor.queued}` : ''}`
			: null;
	/** 待人文案 */
	const personLabel =
		typeof state.data?.personCount === 'number' && state.data.personCount > 0
			? `待人 ${state.data.personCount}`
			: null;

	return (
		<div className="harness-agent-status">
			<span className="harness-agent-status-dot" aria-hidden="true" />
			<span className="harness-agent-status-label">Super-agent 主会话</span>
			{loadLabel ? <span className="harness-chip is-muted">{loadLabel}</span> : null}
			{state.data?.paused ? <span className="harness-chip is-warn">已暂停</span> : null}
			{personLabel ? <span className="harness-chip is-muted">{personLabel}</span> : null}
			{state.error ? <span className="harness-agent-status-error">状态不可达</span> : null}
			<span className="harness-agent-status-spacer" />
			{onAddWorkspace ? (
				<button type="button" className="harness-agent-status-link" onClick={onAddWorkspace}>
					新增工作区
				</button>
			) : null}
			{onOpenExecution ? (
				<button type="button" className="harness-agent-status-link" onClick={onOpenExecution}>
					控制台
				</button>
			) : null}
		</div>
	);
};
