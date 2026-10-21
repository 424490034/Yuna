/**
 * serviceSpawn 单测 — 拉起方案与就绪探测。
 *
 * 覆盖：三种承载的 spawn 参数；脱离模式禁用 PTY；Windows 批处理须经 cmd.exe；
 * 端口探测连通与不通；就绪正则命中、未命中与非法正则。
 */

import net from 'node:net';

import { matchReadinessLog, probePort, resolveServiceSpawnPlan } from '../serviceSpawn';
import type { DaemonSpec } from '../protocolTypes';

/** 构造规格 */
function spec(patch: Partial<DaemonSpec> = {}): DaemonSpec {
	return {
		name: 'svc',
		application: 'node',
		args: ['server.js'],
		env: { PORT: '3000' },
		cwd: '/tmp',
		pty: false,
		restart: 'no',
		persist: false,
		detached: false,
		...patch,
	};
}

describe('resolveServiceSpawnPlan', () => {
	it('管道承载：受监管且标准输入输出走管道', () => {
		const plan = resolveServiceSpawnPlan({ spec: spec(), platform: 'linux' });
		expect(plan.carrier).toBe('pipe');
		expect(plan.options.detached).toBe(false);
		expect(plan.options.stdio).toBe('pipe');
		expect(plan.ptySize).toBeUndefined();
	});

	it('PTY 承载：带尺寸与 TERM', () => {
		const plan = resolveServiceSpawnPlan({ spec: spec({ pty: true }), platform: 'linux' });
		expect(plan.carrier).toBe('pty');
		expect(plan.ptySize).toEqual({ cols: 120, rows: 40 });
		expect(plan.ptyEnv?.TERM).toBe('xterm-256color');
	});

	it('脱离承载：脱离监管且标准输入忽略', () => {
		const plan = resolveServiceSpawnPlan({ spec: spec({ detached: true }), platform: 'linux' });
		expect(plan.carrier).toBe('detached');
		expect(plan.options.detached).toBe(true);
		expect(plan.options.stdio).toBe('ignore');
	});

	it('脱离模式分配 PTY 时报错', () => {
		expect(() =>
			resolveServiceSpawnPlan({
				spec: spec({ detached: true, pty: true }),
				platform: 'linux',
			}),
		).toThrow(/cannot allocate a PTY/);
	});

	it('Windows 下隐藏窗口', () => {
		const plan = resolveServiceSpawnPlan({ spec: spec(), platform: 'win32' });
		expect(plan.options.windowsHide).toBe(true);
	});

	it('非 Windows 平台不隐藏窗口', () => {
		const plan = resolveServiceSpawnPlan({ spec: spec(), platform: 'linux' });
		expect(plan.options.windowsHide).toBe(false);
	});

	it('Windows 下批处理程序被拒绝并提示改用 cmd.exe', () => {
		expect(() =>
			resolveServiceSpawnPlan({ spec: spec({ application: 'C:\\x\\run.bat' }), platform: 'win32' }),
		).toThrow(/cmd\.exe/);
	});

	it('经 cmd.exe 承载命令时按原样传参（否则命令不会执行）', () => {
		const plan = resolveServiceSpawnPlan({
			spec: spec({ application: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/c', 'echo hi'] }),
			platform: 'win32',
		});
		expect(plan.options.windowsVerbatimArguments).toBe(true);
	});

	it('非 cmd.exe 承载时不启用原样传参', () => {
		const plan = resolveServiceSpawnPlan({
			spec: spec({ application: 'C:\\Program Files\\node.exe', args: ['server.js'] }),
			platform: 'win32',
		});
		expect(plan.options.windowsVerbatimArguments).toBeUndefined();
	});

	it('非 Windows 平台允许批处理程序', () => {
		const plan = resolveServiceSpawnPlan({
			spec: spec({ application: '/x/run.sh' }),
			platform: 'linux',
		});
		expect(plan.command).toBe('/x/run.sh');
	});
});

describe('probePort', () => {
	it('端口可连接时返回 true', async () => {
		const server = net.createServer();
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
		const address = server.address();
		const port = typeof address === 'object' && address ? address.port : 0;
		await expect(probePort('127.0.0.1', port, 1000)).resolves.toBe(true);
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('端口不可连接时返回 false', async () => {
		const server = net.createServer();
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
		const address = server.address();
		const port = typeof address === 'object' && address ? address.port : 0;
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await expect(probePort('127.0.0.1', port, 500)).resolves.toBe(false);
	});
});

describe('matchReadinessLog', () => {
	it('命中时返回截断到 500 字符的片段', () => {
		const result = matchReadinessLog('server started on port 3000', 'started');
		expect(result.matched).toBe(true);
		expect(result.match).toBe('started');
	});

	it('未命中时返回未命中', () => {
		expect(matchReadinessLog('nothing here', 'started').matched).toBe(false);
	});

	it('非法正则报错', () => {
		expect(() => matchReadinessLog('x', '([')).toThrow(/invalid readiness regex/);
	});
});
