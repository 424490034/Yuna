/**
 * waitKernelCore 单测 — 等待内核。
 *
 * 覆盖：空闲等待阶梯（表驱动）、单次等待上限、超时文案（已等待时长与下次额度）、
 * 背靠背提示、投递四态判定、完成/消息/中止路径。
 */

import {
	formatWaitDeliveryLabel,
	formatWaitDuration,
	formatWaitElapsedReport,
	formatWaitIdleNotice,
	formatWaitOutcome,
	hasSettledWaitTarget,
	resolveWaitDeliveryState,
	resolveWaitRung,
	resolveWaitTargets,
	runWaitKernel,
	selectConsumableWaitJobIds,
	WAIT_IDLE_NOTICE_RUNG,
	WAIT_LADDER_MS,
	WAIT_LADDER_RESET_MS,
	waitLadderNextWindowMs,
	waitLadderWindowMs,
	type WaitDeliveryFacts,
	type WaitIdleStreak,
} from '../waitKernelCore';

describe('空闲等待阶梯', () => {
	const cases: Array<{
		name: string;
		streak?: WaitIdleStreak;
		now: number;
		expected: number;
	}> = [
		{ name: '无历史时从起点开始', now: 10_000, expected: 0 },
		{
			name: '背靠背等待升一级',
			streak: { rung: 0, endedAt: 9_000, waitedMs: WAIT_LADDER_MS[0] },
			now: 10_000,
			expected: 1,
		},
		{
			name: '间隔超过复位窗口回到起点',
			streak: { rung: 3, endedAt: 1_000, waitedMs: 60_000 },
			now: 1_000 + WAIT_LADDER_RESET_MS,
			expected: 0,
		},
		{
			name: '到达顶层后保持顶层',
			streak: { rung: 4, endedAt: 9_000, waitedMs: WAIT_LADDER_MS[4] },
			now: 10_000,
			expected: 4,
		},
	];

	it.each(cases)('$name', ({ streak, now, expected }) => {
		expect(resolveWaitRung(streak, now)).toBe(expected);
	});

	it('窗口逐级放宽并封顶', () => {
		expect(waitLadderWindowMs(0)).toBe(5_000);
		expect(waitLadderNextWindowMs(0)).toBe(10_000);
		expect(waitLadderWindowMs(1)).toBe(10_000);
		expect(waitLadderNextWindowMs(1)).toBe(30_000);
		expect(waitLadderWindowMs(4)).toBe(300_000);
		expect(waitLadderNextWindowMs(4)).toBe(300_000);
	});

	it('越界级别收敛到合法范围', () => {
		expect(waitLadderWindowMs(-1)).toBe(WAIT_LADDER_MS[0]);
		expect(waitLadderWindowMs(99)).toBe(WAIT_LADDER_MS[WAIT_LADDER_MS.length - 1]);
	});
});

describe('formatWaitElapsedReport', () => {
	it('同时说明等待对象、已等待时长、档位与下次额度', () => {
		const text = formatWaitElapsedReport({ subject: 'the build command', waitedMs: 5_000, rung: 0 });
		expect(text).toContain('Wait limit reached for the build command after 5.0s');
		expect(text).toContain('(rung 0)');
		expect(text).toContain('call wait again right away to block up to 10.0s');
	});

	it('顶层额度保持顶层', () => {
		const text = formatWaitElapsedReport({ subject: 'the service', waitedMs: 300_000, rung: 4 });
		expect(text).toContain('after 5m');
		expect(text).toContain('up to 5m');
	});

	it('中文文案包含等待对象、已等待时长、档位与建议', () => {
		const text = formatWaitElapsedReport({
			subject: '构建命令',
			waitedMs: 5_000,
			rung: 1,
			locale: 'zh-CN',
		});
		expect(text).toContain('构建命令');
		expect(text).toContain('已等待 5.0s');
		expect(text).toContain('第 1 档');
		expect(text).toContain('再次调用 wait');
	});
});

describe('formatWaitIdleNotice', () => {
	it('背靠背提示点名禁止用 sleep 延长等待', () => {
		const text = formatWaitIdleNotice(15_000);
		expect(text).toContain('back-to-back');
		expect(text).toContain('NEVER start `sleep` jobs');
		expect(text).toContain('15.0s');
	});

	it('提醒级别从第二级开始', () => {
		expect(WAIT_IDLE_NOTICE_RUNG).toBe(1);
	});

	it('中文提醒同样说明等待不是进展并禁止 sleep 任务', () => {
		const text = formatWaitIdleNotice(15_000, 'zh-CN');
		expect(text).toContain('15.0s');
		expect(text).toContain('等待不是进展');
		expect(text).toContain('sleep');
	});
});

describe('formatWaitDuration', () => {
	const cases: Array<{ name: string; ms: number; expected: string }> = [
		{ name: '毫秒级', ms: 450, expected: '450ms' },
		{ name: '秒级保留一位小数', ms: 5_500, expected: '5.5s' },
		{ name: '整分钟不带秒', ms: 300_000, expected: '5m' },
		{ name: '分钟带秒', ms: 705_000, expected: '11m45s' },
	];

	it.each(cases)('$name', ({ ms, expected }) => {
		expect(formatWaitDuration(ms)).toBe(expected);
	});
});

describe('runWaitKernel', () => {
	it('条件就绪时立即返回已完成', async () => {
		const result = await runWaitKernel({
			limitMs: 1000,
			isReady: () => true,
		});
		expect(result.outcome).toBe('completed');
	});

	it('消息到达时打断等待', async () => {
		const result = await runWaitKernel({
			limitMs: 5000,
			isReady: () => false,
			hasMessage: () => true,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('message');
	});

	it('达到上限时按超时结束并给出阶梯说明', async () => {
		const result = await runWaitKernel({
			limitMs: 30,
			rung: 0,
			isReady: () => false,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('timeout');
		expect(result.text).toContain('after');
		expect(result.text).toContain('call wait again right away to block up to 10.0s');
	});

	it('中止信号触发时按中止结束', async () => {
		const controller = new AbortController();
		controller.abort();
		const result = await runWaitKernel({
			limitMs: 5000,
			isReady: () => false,
			signal: controller.signal,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('aborted');
	});
});

describe('投递四态', () => {
	const cases: Array<{
		name: string;
		facts: WaitDeliveryFacts;
		state: ReturnType<typeof resolveWaitDeliveryState>;
		includes: string[];
	}> = [
		{
			name: '入口已结算且已消费',
			facts: {
				settledAtEntry: true,
				deliveredAtEntry: true,
				deliveryPending: false,
				startedAtMs: 10_000,
			},
			state: 'consumed',
			includes: ['already delivered or recovered'],
		},
		{
			name: '本次调用内完成送达',
			facts: {
				settledAtEntry: false,
				deliveredAtEntry: false,
				deliveryPending: false,
				settledAtMs: 12_000,
				startedAtMs: 10_000,
			},
			state: 'delivered-now',
			includes: ['delivered by this wait', 'finished while you were waiting'],
		},
		{
			name: '本次快照接管并取代队列推送',
			facts: {
				settledAtEntry: true,
				deliveredAtEntry: false,
				deliveryPending: true,
				settledAtMs: 6_000,
				startedAtMs: 10_000,
			},
			state: 'snapshot-handover',
			includes: ['handed over by this snapshot', 'superseded its queued completion push', '4.0s'],
		},
		{
			name: '迟交付且未被自动投递',
			facts: {
				settledAtEntry: true,
				deliveredAtEntry: false,
				deliveryPending: false,
				settledAtMs: 6_000,
				startedAtMs: 10_000,
			},
			state: 'late',
			includes: ['not auto-delivered', 'recovered by this snapshot', '4.0s'],
		},
	];

	it.each(cases)('$name', ({ facts, state, includes }) => {
		expect(resolveWaitDeliveryState(facts)).toBe(state);
		const line = formatWaitDeliveryLabel(facts).line;
		for (const part of includes) {
			expect(line).toContain(part);
		}
	});

	it('迟交付缺少结算时刻时不硬编时长', () => {
		const line = formatWaitDeliveryLabel({
			settledAtEntry: true,
			deliveredAtEntry: false,
			deliveryPending: false,
			startedAtMs: 10_000,
		}).line;
		expect(line).toContain('not auto-delivered');
		expect(line).not.toContain('before this call');
	});
});

describe('wait 目标选择', () => {
	const jobs = [
		{ id: 'j1', status: 'running' as const, label: 'a' },
		{ id: 'j2', status: 'completed' as const, label: 'b', delivered: false },
		{ id: 'j3', status: 'failed' as const, label: 'c', delivered: true },
	];

	it('未指定 jobId：运行中 + 已结算未消费', () => {
		expect(resolveWaitTargets(jobs).map((job) => job.id)).toEqual(['j1', 'j2']);
	});

	it('指定 jobId：即使已消费也返回状态', () => {
		expect(resolveWaitTargets(jobs, 'j3').map((job) => job.id)).toEqual(['j3']);
	});

	it('可消费结果只包含已结算且未投递任务', () => {
		expect(selectConsumableWaitJobIds(jobs)).toEqual(['j2']);
	});

	it('已结算目标判定', () => {
		expect(hasSettledWaitTarget([])).toBe(false);
		expect(hasSettledWaitTarget([jobs[0]])).toBe(false);
		expect(hasSettledWaitTarget([jobs[0], jobs[1]])).toBe(true);
	});
});

describe('formatWaitOutcome', () => {
	it('wait_agent timeout uses subject/elapsed/rung/next guidance without internal ids', () => {
		const english = formatWaitOutcome(
			'timeout',
			'the sub-agent task',
			{ waitedMs: 300_000, rung: 4, nextWindowMs: 300_000 },
			'en',
		);
		expect(english).toContain('the sub-agent task');
		expect(english).toContain('after 5m');
		expect(english).toContain('(rung 4)');
		expect(english).toContain('call wait again');
		expect(english).not.toMatch(/ta-\d+/);
		const chinese = formatWaitOutcome(
			'timeout',
			'the sub-agent task',
			{ waitedMs: 300_000, rung: 4, nextWindowMs: 300_000 },
			'zh-CN',
		);
		expect(chinese).toContain('the sub-agent task');
		expect(chinese).toContain('已等待');
		expect(chinese).toContain('第 4 档');
		expect(chinese).toContain('再次调用 wait');
		expect(chinese).not.toMatch(/ta-\d+/);
	});
	it('各类结束原因有可辨文案', () => {
		expect(formatWaitOutcome('completed', 'the build')).toContain('the build');
		expect(formatWaitOutcome('message')).toContain('message');
		expect(formatWaitOutcome('timeout')).toContain('limit reached');
		expect(formatWaitOutcome('aborted')).toContain('aborted');
	});

	it('超时带阶梯信息时同时说明对象、已等待、档位与建议', () => {
		const text = formatWaitOutcome('timeout', 'the build command', { waitedMs: 5_000, rung: 2 });
		expect(text).toContain('the build command');
		expect(text).toContain('after 5.0s');
		expect(text).toContain('(rung 2)');
		expect(text).toContain('up to 1m');
	});

	it('超时文案不泄露内部任务 id', () => {
		const text = formatWaitOutcome('timeout', 'the test command', { waitedMs: 1_000, rung: 0 });
		expect(text).not.toMatch(/job_\d/);
	});

	it('中文超时文案含对象、时长、档位与建议', () => {
		const text = formatWaitOutcome(
			'timeout',
			'测试命令',
			{ waitedMs: 5_000, rung: 1, nextWindowMs: 30_000 },
			'zh-CN',
		);
		expect(text).toContain('测试命令');
		expect(text).toContain('已等待 5.0s');
		expect(text).toContain('第 1 档');
		expect(text).toContain('再次调用 wait');
	});
});
