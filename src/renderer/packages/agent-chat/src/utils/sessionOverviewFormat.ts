/** 会话总览分区的状态文案与耗时格式化。 */
import type { AgentLifecycleStatus } from '../types/agentSessionTypes';
import type { AsyncJobStatus } from '../types/asyncJobTypes';
import { formatTokenCount } from './tokenFormat';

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

/** 时间戳 → 本地 HH:mm:ss（无效值返回 —） */
export function formatSessionTime(timestamp: number | null | undefined): string {
	if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
		return '—';
	}
	/** 日期实例 */
	const date = new Date(timestamp);
	if (Number.isNaN(date.getTime())) {
		return '—';
	}
	/** 时 */
	const hours = String(date.getHours()).padStart(2, '0');
	/** 分 */
	const minutes = String(date.getMinutes()).padStart(2, '0');
	/** 秒 */
	const seconds = String(date.getSeconds()).padStart(2, '0');
	return `${hours}:${minutes}:${seconds}`;
}

/** 比例（0-1）→ 百分比文本（无效值返回 —） */
export function formatRatioPercent(ratio: number | null | undefined, fractionDigits = 1): string {
	if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
		return '—';
	}
	return `${(ratio * 100).toFixed(fractionDigits)}%`;
}

/** token 数值 → 缩写文本（null/无效显示 —，0 显示 0） */
export function formatTokenValue(value: number | null | undefined): string {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return '—';
	}
	return formatTokenCount(value, { hideZeroDecimals: true });
}

/** token 数值 → 精确整数文本（无效显示 —） */
export function formatExactTokens(value: number | null | undefined): string {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return '—';
	}
	return Math.round(value).toLocaleString('en-US');
}

/** 带符号增量 token 文本（null/无效显示 —，0 不显示符号） */
export function formatSignedTokens(delta: number | null | undefined): string {
	if (typeof delta !== 'number' || !Number.isFinite(delta)) {
		return '—';
	}
	if (delta === 0) {
		return '0';
	}
	/** 缩写后的绝对值 */
	const value = formatTokenCount(Math.abs(delta), { hideZeroDecimals: true });
	return delta > 0 ? `+${value}` : `-${value}`;
}
