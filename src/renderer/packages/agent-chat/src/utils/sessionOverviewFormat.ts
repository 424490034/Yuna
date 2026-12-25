/** 会话总览分区的状态文案与耗时格式化。 */
import type { AgentLifecycleStatus } from '../types/agentSessionTypes';
import type { AsyncJobStatus } from '../types/asyncJobTypes';

/** 子智能体状态 → 既有文案 key */
export function subagentStatusKey(status: AgentLifecycleStatus): string {
	switch (status) {
		case 'running':
			return 'agent.session.status.running';
		case 'waiting_input':
			return 'agent.session.status.waiting';
		case 'completed':
			return 'agent.session.status.completed';
		case 'failed':
			return 'agent.session.status.failed';
		case 'stopped':
			return 'agent.session.status.stopped';
		case 'closed':
			return 'agent.session.status.closed';
		default:
			return 'agent.session.status.completed';
	}
}

/** 后台任务状态 → 既有文案 key */
export function asyncJobStatusKey(status: AsyncJobStatus): string {
	switch (status) {
		case 'running':
			return 'agent.asyncJobs.statusRunning';
		case 'completed':
			return 'agent.asyncJobs.statusCompleted';
		case 'failed':
			return 'agent.asyncJobs.statusFailed';
		case 'cancelled':
			return 'agent.asyncJobs.statusCancelled';
		default:
			return 'agent.asyncJobs.statusRunning';
	}
}

/** 耗时毫秒 → 紧凑文本（非有限或非正数返回空串） */
export function formatCompactDuration(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) {
		return '';
	}
	/** 总秒数（四舍五入，至少 1 秒） */
	const totalSeconds = Math.max(1, Math.round(ms / 1000));
	if (totalSeconds < 60) {
		return `${totalSeconds}s`;
	}
	/** 总分钟数 */
	const totalMinutes = Math.floor(totalSeconds / 60);
	/** 余秒数 */
	const seconds = totalSeconds % 60;
	if (totalMinutes < 60) {
		return `${totalMinutes}m${seconds}s`;
	}
	/** 总小时数 */
	const hours = Math.floor(totalMinutes / 60);
	return `${hours}h${totalMinutes % 60}m`;
}
