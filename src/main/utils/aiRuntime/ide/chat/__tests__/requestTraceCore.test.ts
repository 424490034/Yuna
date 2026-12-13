/**
 * @jest-environment node
 */
// info 请求实时诊断核心测试：追踪记录（响应/帧/心跳/重试/尝试边界）与宿主里程碑推送节流、
// info 重试承接、采集关闭零开销
import {
	REQUEST_SILENCE_RECORD_MS,
	RequestTrace,
	type RequestTraceSnapshot,
} from '../requestTraceCore';
import {
	beginRequestTrace,
	isRequestTraceEnabled,
	noteRequestRetry,
	setRequestTraceEnabled,
} from '../requestTraceHost';

describe('RequestTrace（记录）', () => {
	it('记录响应头（剔除 set-cookie 并小写化）与请求身份', () => {
		const trace = new RequestTrace({ provider: 'acme', model: 'm1', host: 'api.acme.test' }, 1_000);
		trace.noteResponse({
			at: 1_100,
			requestId: 'rid-1',
			headers: { 'X-Request-Id': 'rid-1', 'Set-Cookie': 'secret=1' },
		});
		const snap = trace.snapshot();
		expect(snap).toMatchObject({
			provider: 'acme',
			model: 'm1',
			host: 'api.acme.test',
			startedAt: 1_000,
			attempt: 1,
		});
		expect(snap.response).toMatchObject({ at: 1_100, requestId: 'rid-1', transport: 'http' });
		expect(snap.response?.headers).toEqual({ 'x-request-id': 'rid-1' });
	});

	it('累计帧/字符/心跳并结算最长帧间静默', () => {
		const trace = new RequestTrace({ provider: 'acme', model: 'm1' }, 0);
		trace.noteFrame('text-delta', 3, 100);
		trace.noteFrame('text-delta', 5, 500);
		trace.notePing(600);
		const snap = trace.snapshot();
		expect(snap.frames).toBe(2);
		expect(snap.chars).toBe(8);
		expect(snap.pings).toBe(1);
		expect(snap.firstFrameAt).toBe(100);
		expect(snap.lastFrameAt).toBe(500);
		expect(snap.lastPingAt).toBe(600);
		// info 相邻帧间隔 400ms 记为最长静默
		expect(snap.longestGapMs).toBe(400);
	});

	it('尝试边界重置响应/帧事实但保留累计计数与重试', () => {
		const trace = new RequestTrace({ provider: 'acme', model: 'm1' }, 0);
		trace.noteResponse({ at: 50 });
		trace.noteFrame('think', 2, 80);
		trace.noteRetry({ attempt: 1, maxAttempts: 3, at: 200, delayMs: 1_000, status: 503 });
		expect(trace.snapshot().attempt).toBe(1);
		trace.beginAttempt();
		const snap = trace.snapshot();
		expect(snap.attempt).toBe(2);
		expect(snap.response).toBeUndefined();
		expect(snap.lastFrameAt).toBeUndefined();
		expect(snap.frames).toBe(1);
		expect(snap.retries).toHaveLength(1);
	});

	it('end 封存后不再接受新记录', () => {
		const trace = new RequestTrace({ provider: 'acme', model: 'm1' }, 0);
		trace.end(777);
		trace.noteFrame('text-delta', 1, 800);
		trace.notePing(900);
		const snap = trace.snapshot();
		expect(snap.endedAt).toBe(777);
		expect(snap.frames).toBe(0);
		expect(snap.pings).toBe(0);
	});

	it('静默记录门槛常量为 60 秒', () => {
		expect(REQUEST_SILENCE_RECORD_MS).toBe(60_000);
	});
});

describe('请求诊断宿主（里程碑推送）', () => {
	// 收集推送到渲染层的快照
	let snapshots: RequestTraceSnapshot[];

	beforeEach(() => {
		snapshots = [];
		setRequestTraceEnabled(true);
		jest.useFakeTimers();
		jest.setSystemTime(0);
	});

	afterEach(() => {
		jest.useRealTimers();
		setRequestTraceEnabled(true);
	});

	it('起始即推一次快照，帧/心跳按秒节流', () => {
		const handle = beginRequestTrace({
			threadId: 't1',
			provider: 'acme',
			model: 'm1',
			emit: (state) => snapshots.push(state),
		});
		// info 起始快照
		expect(snapshots).toHaveLength(1);
		// info 同秒内的帧与心跳不推快照
		handle.noteFrame('text-delta', 1);
		handle.notePing();
		expect(snapshots).toHaveLength(1);
		// info 推进 1.5s 后帧触发一次快照
		jest.setSystemTime(1_500);
		handle.noteFrame('text-delta', 2);
		expect(snapshots).toHaveLength(2);
		expect(snapshots[1].frames).toBe(2);
		expect(snapshots[1].pings).toBe(1);
	});

	it('响应头为里程碑：强制推送并携带响应', () => {
		const handle = beginRequestTrace({
			threadId: 't1',
			provider: 'acme',
			model: 'm1',
			emit: (state) => snapshots.push(state),
		});
		handle.noteResponse({ at: 0, requestId: 'r1', headers: { 'x-a': 'b' } });
		expect(snapshots).toHaveLength(2);
		expect(snapshots[1].response).toMatchObject({ requestId: 'r1' });
	});

	it('退避期间登记的重试在下一次建追踪时承接', () => {
		noteRequestRetry('t1', {
			attempt: 1,
			maxAttempts: 3,
			at: 0,
			delayMs: 2_000,
			status: 503,
		});
		const handle = beginRequestTrace({
			threadId: 't1',
			provider: 'acme',
			model: 'm1',
			emit: (state) => snapshots.push(state),
		});
		handle.end();
		expect(snapshots[0].retries).toHaveLength(1);
		expect(snapshots[0].retries[0]).toMatchObject({ attempt: 1, status: 503 });
	});

	it('采集关闭时零推送零副作用', () => {
		setRequestTraceEnabled(false);
		expect(isRequestTraceEnabled()).toBe(false);
		const handle = beginRequestTrace({
			threadId: 't1',
			provider: 'acme',
			model: 'm1',
			emit: (state) => snapshots.push(state),
		});
		handle.noteFrame('text-delta', 1);
		handle.noteResponse({ at: 1 });
		handle.notePing();
		handle.end();
		noteRequestRetry('t1', { attempt: 1, at: 0, delayMs: 1 });
		expect(snapshots).toHaveLength(0);
	});
});
