/** 请求诊断相位与静默提示的纯计算测试 */
import type { AutoRetryStatusSnapshot } from '../../../../../../agent-chat/src/hooks/autoRetryStore';
import type { RequestTraceSnapshot } from '../../../../../../agent-chat/src/types/ipcTypes';
import {
	REQUEST_LINE_DELAY_MS,
	REQUEST_SILENCE_RECORD_MS,
	REQUEST_SILENCE_WARN_MS,
	computeRequestPhase,
	hasRequestNote,
	requestNoteParts,
	shouldShowLiveLine,
} from '../../../../../../agent-chat/src/utils/requestTracePhase';

/** 构造最小请求诊断快照 */
function makeTrace(overrides: Partial<RequestTraceSnapshot> = {}): RequestTraceSnapshot {
	return {
		id: 1,
		provider: 'acme',
		model: 'm1',
		startedAt: 0,
		attempt: 1,
		retries: [],
		frames: 0,
		pings: 0,
		chars: 0,
		longestGapMs: 0,
		...overrides,
	};
}

describe('computeRequestPhase', () => {
	it('无响应无帧：等待响应（携带尝试序号）', () => {
		const phase = computeRequestPhase(makeTrace({ startedAt: 1_000 }), null, 5_000);
		expect(phase).toEqual({ kind: 'sent', sinceMs: 4_000, attempt: 1 });
	});

	it('有响应无帧：等待首事件（携带状态码）', () => {
		const phase = computeRequestPhase(
			makeTrace({ response: { at: 2_000, status: 200, transport: 'http' } }),
			null,
			6_000,
		);
		expect(phase).toEqual({ kind: 'waiting', sinceMs: 4_000, status: 200 });
	});

	it('近期有帧：接收中', () => {
		const phase = computeRequestPhase(makeTrace({ lastFrameAt: 9_000, frames: 3 }), null, 12_000);
		expect(phase).toEqual({ kind: 'receiving', frames: 3 });
	});

	it('帧静默超过门槛：无数据（携带心跳距今）', () => {
		const phase = computeRequestPhase(
			makeTrace({ lastFrameAt: 1_000, lastPingAt: 5_000, frames: 2 }),
			null,
			30_000,
		);
		expect(phase).toMatchObject({ kind: 'silent', silenceMs: 29_000, pingAgoMs: 25_000 });
	});

	it('退避中：重试倒计时优先于其他相位', () => {
		const retry: AutoRetryStatusSnapshot = {
			attempt: 2,
			maxAttempts: 5,
			reason: 'server',
			deadlineEpochMs: 10_000,
		};
		const phase = computeRequestPhase(makeTrace({ lastFrameAt: 1 }), retry, 7_000);
		expect(phase).toEqual({ kind: 'retrying', remainingMs: 3_000, attempt: 2, maxAttempts: 5 });
	});

	it('落定：进入 ended 相位', () => {
		const phase = computeRequestPhase(makeTrace({ endedAt: 5_000 }), null, 9_000);
		expect(phase).toEqual({ kind: 'ended', agoMs: 4_000 });
	});
});

describe('shouldShowLiveLine', () => {
	it('无产出且已过等待门槛才展示', () => {
		const trace = makeTrace({ startedAt: 0 });
		const early = computeRequestPhase(trace, null, REQUEST_LINE_DELAY_MS - 1);
		const due = computeRequestPhase(trace, null, REQUEST_LINE_DELAY_MS + 1);
		expect(shouldShowLiveLine(trace, early, false, REQUEST_LINE_DELAY_MS - 1)).toBe(false);
		expect(shouldShowLiveLine(trace, due, false, REQUEST_LINE_DELAY_MS + 1)).toBe(true);
	});

	it('持续接收中即使无产出也收起', () => {
		const trace = makeTrace({ startedAt: 0, lastFrameAt: 100 });
		const phase = computeRequestPhase(trace, null, 500);
		expect(shouldShowLiveLine(trace, phase, false, 500)).toBe(false);
	});

	it('有产出但已静默超过门槛仍展示', () => {
		const trace = makeTrace({ startedAt: 0, lastFrameAt: 1_000 });
		const now = 1_000 + REQUEST_LINE_DELAY_MS + 1;
		const phase = computeRequestPhase(trace, null, now);
		expect(shouldShowLiveLine(trace, phase, true, now)).toBe(true);
	});
});

describe('落定静默提示', () => {
	it('重试记录生成提示片段', () => {
		const trace = makeTrace({
			endedAt: 5_000,
			retries: [{ attempt: 1, at: 1_000, delayMs: 2_000, status: 503 }],
		});
		expect(requestNoteParts(trace)).toEqual([
			{ kind: 'retries', count: 1, cause: '503' },
		]);
		expect(hasRequestNote(trace)).toBe(true);
	});

	it('长静默生成提示片段（落定推算）', () => {
		const trace = makeTrace({ lastFrameAt: 1_000, endedAt: 1_000 + REQUEST_SILENCE_RECORD_MS + 1 });
		expect(requestNoteParts(trace)).toEqual([
			{ kind: 'silence', ms: REQUEST_SILENCE_RECORD_MS + 1 },
		]);
	});

	it('普通落定无提示', () => {
		const trace = makeTrace({ lastFrameAt: 1_000, endedAt: 2_000 });
		expect(requestNoteParts(trace)).toHaveLength(0);
		expect(hasRequestNote(trace)).toBe(false);
	});

	it('静默告警门槛低于保留门槛', () => {
		expect(REQUEST_SILENCE_WARN_MS).toBeLessThan(REQUEST_SILENCE_RECORD_MS);
	});
});
