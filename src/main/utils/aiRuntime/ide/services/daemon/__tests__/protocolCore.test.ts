/**
 * protocolCore 单测 — 协议校验器。
 *
 * 覆盖：合法载荷解析；必填字段缺失报错且消息指名字段；未知键一律拒绝；
 * 枚举越界报错；端口与超时越界报错；未知操作报错；嵌套规格错误透传。
 */

import { parseDaemonSpec, parseDaemonSnapshot, parseDaemonWireRequest } from '../protocolCore';
import type { DaemonSpec, DaemonSnapshot } from '../protocolTypes';

/** 构造合法的启动规格 */
function validSpec(): DaemonSpec {
	return {
		name: 'dev-server',
		application: 'node',
		args: ['server.js'],
		env: { PORT: '3000' },
		cwd: '/tmp',
		pty: false,
		ready: { port: 3000, timeoutMs: 30_000 },
		restart: 'no',
		persist: false,
		detached: false,
	};
}

/** 构造合法的运行快照 */
function validSnapshot(): DaemonSnapshot {
	return {
		name: 'dev-server',
		id: 'inst-1',
		state: 'running',
		pid: 4242,
		createdAt: 1,
		startedAt: 2,
		restartCount: 0,
		outputBytes: 128,
		persist: false,
		detached: false,
	};
}

describe('parseDaemonSpec', () => {
	it('解析合法规格', () => {
		expect(parseDaemonSpec(validSpec())).toEqual(validSpec());
	});

	it('缺少 name 时报错并指名字段', () => {
		const raw = { ...validSpec(), name: '' };
		expect(() => parseDaemonSpec(raw)).toThrow(/name/);
	});

	it('缺少 application 时报错', () => {
		const raw = { ...validSpec(), application: undefined };
		expect(() => parseDaemonSpec(raw)).toThrow(/application/);
	});

	it('args 非字符串数组时报错', () => {
		const raw = { ...validSpec(), args: [1, 2] };
		expect(() => parseDaemonSpec(raw)).toThrow(/args/);
	});

	it('env 值非字符串时报错', () => {
		const raw = { ...validSpec(), env: { PORT: 3000 } };
		expect(() => parseDaemonSpec(raw)).toThrow(/env/);
	});

	it('未知键被拒绝', () => {
		const raw = { ...validSpec(), extra: 1 };
		expect(() => parseDaemonSpec(raw)).toThrow(/unknown key "extra"/);
	});

	it('restart 取值非法时报错', () => {
		const raw = { ...validSpec(), restart: 'sometimes' };
		expect(() => parseDaemonSpec(raw)).toThrow(/restart/);
	});

	it('就绪端口越界时报错', () => {
		expect(() =>
			parseDaemonSpec({ ...validSpec(), ready: { port: 0, timeoutMs: 1000 } }),
		).toThrow(/port/);
		expect(() =>
			parseDaemonSpec({ ...validSpec(), ready: { port: 70000, timeoutMs: 1000 } }),
		).toThrow(/port/);
	});

	it('就绪超时非正数时报错', () => {
		expect(() => parseDaemonSpec({ ...validSpec(), ready: { port: 80, timeoutMs: 0 } })).toThrow(
			/timeoutMs/,
		);
	});

	it('非对象载荷报错', () => {
		expect(() => parseDaemonSpec('x')).toThrow(/must be an object/);
	});
});

describe('parseDaemonSnapshot', () => {
	it('解析合法快照', () => {
		expect(parseDaemonSnapshot(validSnapshot())).toEqual(validSnapshot());
	});

	it('状态越界时报错', () => {
		expect(() => parseDaemonSnapshot({ ...validSnapshot(), state: 'nope' })).toThrow(/state/);
	});

	it('restartCount 为负时报错', () => {
		expect(() => parseDaemonSnapshot({ ...validSnapshot(), restartCount: -1 })).toThrow(
			/restartCount/,
		);
	});

	it('未知键被拒绝', () => {
		expect(() => parseDaemonSnapshot({ ...validSnapshot(), nope: true })).toThrow(
			/unknown key "nope"/,
		);
	});

	it('就绪待办条件含非法项时报错', () => {
		expect(() => parseDaemonSnapshot({ ...validSnapshot(), readyPending: ['x'] })).toThrow(
			/readyPending/,
		);
	});
});

describe('parseDaemonWireRequest', () => {
	it('解析合法请求', () => {
		const request = {
			id: 'req-1',
			token: 'tok',
			operation: { op: 'start', spec: validSpec() },
		};
		expect(parseDaemonWireRequest(request)).toEqual(request);
	});

	it('缺少 token 时报错', () => {
		expect(() =>
			parseDaemonWireRequest({ id: 'r', operation: { op: 'ping' } }),
		).toThrow(/token/);
	});

	it('未知 op 时报错', () => {
		expect(() =>
			parseDaemonWireRequest({ id: 'r', token: 't', operation: { op: 'nope' } }),
		).toThrow(/unknown op/);
	});

	it('操作载荷缺少必填字段时报错', () => {
		expect(() =>
			parseDaemonWireRequest({ id: 'r', token: 't', operation: { op: 'logs', lines: 10 } }),
		).toThrow(/name/);
	});

	it('wait 的 for 取值非法时报错', () => {
		expect(() =>
			parseDaemonWireRequest({
				id: 'r',
				token: 't',
				operation: { op: 'wait', name: 'x', for: 'nope', timeoutMs: 1000 },
			}),
		).toThrow(/for/);
	});

	it('start 嵌套规格非法时透传字段名', () => {
		expect(() =>
			parseDaemonWireRequest({
				id: 'r',
				token: 't',
				operation: { op: 'start', spec: { ...validSpec(), cwd: '' } },
			}),
		).toThrow(/cwd/);
	});

	it('操作载荷含未知键时报错', () => {
		expect(() =>
			parseDaemonWireRequest({
				id: 'r',
				token: 't',
				operation: { op: 'stop', name: 'x', timeoutMs: 1000, extra: 1 },
			}),
		).toThrow(/unknown key "extra"/);
	});

	it('请求信封含未知键时报错', () => {
		expect(() =>
			parseDaemonWireRequest({ id: 'r', token: 't', operation: { op: 'ping' }, extra: 1 }),
		).toThrow(/unknown key "extra"/);
	});
});
