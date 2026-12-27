import {
	asyncJobStatusKey,
	formatCompactDuration,
	formatExactTokens,
	formatRatioPercent,
	formatSessionTime,
	formatSignedTokens,
	formatTokenValue,
	subagentStatusKey,
} from '../sessionOverviewFormat';

describe('sessionOverviewFormat', () => {
	it('子智能体状态映射到既有文案 key', () => {
		expect(subagentStatusKey('running')).toBe('agent.session.status.running');
		expect(subagentStatusKey('waiting_input')).toBe('agent.session.status.waiting');
		expect(subagentStatusKey('completed')).toBe('agent.session.status.completed');
		expect(subagentStatusKey('failed')).toBe('agent.session.status.failed');
		expect(subagentStatusKey('stopped')).toBe('agent.session.status.stopped');
		expect(subagentStatusKey('closed')).toBe('agent.session.status.closed');
	});

	it('后台任务状态映射到既有文案 key', () => {
		expect(asyncJobStatusKey('running')).toBe('agent.asyncJobs.statusRunning');
		expect(asyncJobStatusKey('completed')).toBe('agent.asyncJobs.statusCompleted');
		expect(asyncJobStatusKey('failed')).toBe('agent.asyncJobs.statusFailed');
		expect(asyncJobStatusKey('cancelled')).toBe('agent.asyncJobs.statusCancelled');
	});

	it('耗时格式化为紧凑文本', () => {
		expect(formatCompactDuration(12500)).toBe('13s');
		expect(formatCompactDuration(125000)).toBe('2m5s');
		expect(formatCompactDuration(3720000)).toBe('1h2m');
		expect(formatCompactDuration(0)).toBe('');
		expect(formatCompactDuration(-5)).toBe('');
		expect(formatCompactDuration(Number.NaN)).toBe('');
		expect(formatCompactDuration(Number.POSITIVE_INFINITY)).toBe('');
	});

	it('时间、比例与 token 明细格式化对无效值返回 —', () => {
		expect(formatSessionTime(new Date(2026, 0, 1, 9, 5, 7).getTime())).toBe('09:05:07');
		expect(formatSessionTime(null)).toBe('—');
		expect(formatRatioPercent(0.125)).toBe('12.5%');
		expect(formatRatioPercent(null)).toBe('—');
		expect(formatTokenValue(0)).toBe('0');
		expect(formatTokenValue(200000)).toBe('200K');
		expect(formatTokenValue(null)).toBe('—');
		expect(formatExactTokens(200000)).toBe('200,000');
		expect(formatExactTokens(Number.NaN)).toBe('—');
		expect(formatSignedTokens(0)).toBe('0');
		expect(formatSignedTokens(1500)).toBe('+1.5K');
		expect(formatSignedTokens(-1500)).toBe('-1.5K');
		expect(formatSignedTokens(null)).toBe('—');
	});
});
