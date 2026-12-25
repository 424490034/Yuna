import { asyncJobStatusKey, formatCompactDuration, subagentStatusKey } from '../sessionOverviewFormat';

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
});
