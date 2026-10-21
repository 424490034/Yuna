/**
 * daemonStateCore 单测 — 状态机、重启退避与持久化序列化。
 *
 * 覆盖：终态判定；退避序列与上限；稳定运行后失败计数归零；重启策略判定；
 * 元数据序列化与反序列化；损坏元数据返回 null。
 */

import {
	DAEMON_RESTART_MAX_DELAY_MS,
	advanceFailureCount,
	computeRestartDelay,
	isTerminalState,
	parseDaemonMeta,
	serializeDaemonMeta,
	serializeDaemonSpec,
	shouldRestart,
	type ManagedDaemon,
} from '../daemonStateCore';
import type { DaemonSnapshot, DaemonSpec } from '../protocolTypes';

/** 构造启动规格 */
function spec(patch: Partial<DaemonSpec> = {}): DaemonSpec {
	return {
		name: 'svc',
		application: 'node',
		args: [],
		env: {},
		cwd: '/tmp',
		pty: false,
		restart: 'no',
		persist: false,
		detached: false,
		...patch,
	};
}

/** 构造运行快照 */
function snapshot(patch: Partial<DaemonSnapshot> = {}): DaemonSnapshot {
	return {
		name: 'svc',
		id: 'inst-1',
		state: 'running',
		createdAt: 1,
		startedAt: 2,
		restartCount: 0,
		outputBytes: 0,
		persist: false,
		detached: false,
		...patch,
	};
}

/** 构造服务记录 */
function record(patch: Partial<ManagedDaemon> = {}): ManagedDaemon {
	return {
		spec: spec(),
		snapshot: snapshot(),
		consecutiveFailures: 0,
		stopRequested: false,
		generation: 1,
		logReady: false,
		portReady: false,
		readinessBuffer: '',
		outputBytes: 0,
		...patch,
	};
}

describe('isTerminalState', () => {
	it('退出与失败为终态', () => {
		expect(isTerminalState('exited')).toBe(true);
		expect(isTerminalState('failed')).toBe(true);
	});

	it('运行中与过渡态不是终态', () => {
		expect(isTerminalState('running')).toBe(false);
		expect(isTerminalState('starting')).toBe(false);
		expect(isTerminalState('restarting')).toBe(false);
		expect(isTerminalState('stopping')).toBe(false);
		expect(isTerminalState('ready')).toBe(false);
	});
});

describe('computeRestartDelay', () => {
	it('按指数退避增长', () => {
		expect(computeRestartDelay(1, 1000)).toBe(2000);
		expect(computeRestartDelay(2, 1000)).toBe(4000);
		expect(computeRestartDelay(3, 1000)).toBe(8000);
	});

	it('不超过上限', () => {
		expect(computeRestartDelay(20, 1000)).toBe(DAEMON_RESTART_MAX_DELAY_MS);
	});

	it('失败次数为 0 时取基线', () => {
		expect(computeRestartDelay(0, 1000)).toBe(1000);
	});
});

describe('advanceFailureCount', () => {
	it('稳定运行满 30 秒后归零', () => {
		expect(advanceFailureCount(5, 30_000)).toBe(0);
	});

	it('未达稳定时长则累加', () => {
		expect(advanceFailureCount(5, 1000)).toBe(6);
	});
});

describe('shouldRestart', () => {
	it('策略为 no 时不重启', () => {
		expect(
			shouldRestart({ policy: 'no', stopRequested: false, exitCode: 1, shuttingDown: false }),
		).toBe(false);
	});

	it('策略为 on-failure 且非零退出码时重启', () => {
		expect(
			shouldRestart({
				policy: 'on-failure',
				stopRequested: false,
				exitCode: 1,
				shuttingDown: false,
			}),
		).toBe(true);
	});

	it('策略为 on-failure 且退出码为零时不重启', () => {
		expect(
			shouldRestart({
				policy: 'on-failure',
				stopRequested: false,
				exitCode: 0,
				shuttingDown: false,
			}),
		).toBe(false);
	});

	it('策略为 always 时即使零退出码也重启', () => {
		expect(
			shouldRestart({
				policy: 'always',
				stopRequested: false,
				exitCode: 0,
				shuttingDown: false,
			}),
		).toBe(true);
	});

	it('已请求停止时不重启', () => {
		expect(
			shouldRestart({
				policy: 'always',
				stopRequested: true,
				exitCode: 0,
				shuttingDown: false,
			}),
		).toBe(false);
	});

	it('守护进程关闭过程中不重启', () => {
		expect(
			shouldRestart({
				policy: 'always',
				stopRequested: false,
				exitCode: 0,
				shuttingDown: true,
			}),
		).toBe(false);
	});
});

describe('持久化序列化', () => {
	it('规格序列化可还原', () => {
		const original = spec({ name: 'x', args: ['a'] });
		expect(JSON.parse(serializeDaemonSpec(original))).toEqual(original);
	});

	it('元数据序列化包含快照与产出字节数', () => {
		const text = serializeDaemonMeta(record({ outputBytes: 42 }));
		const parsed = JSON.parse(text) as { daemon: DaemonSnapshot; outputBytes: number };
		expect(parsed.daemon.name).toBe('svc');
		expect(parsed.outputBytes).toBe(42);
	});

	it('元数据反序列化还原快照', () => {
		const text = serializeDaemonMeta(record({ outputBytes: 7 }));
		const parsed = parseDaemonMeta(text);
		expect(parsed?.snapshot.id).toBe('inst-1');
		expect(parsed?.outputBytes).toBe(7);
	});

	it('损坏的元数据返回 null', () => {
		expect(parseDaemonMeta('not json')).toBeNull();
		expect(parseDaemonMeta('{}')).toBeNull();
	});
});
