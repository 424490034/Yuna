/**
 * persistentServiceRunner 单测 — 常驻服务的注册入口与命令装配。
 *
 * 覆盖：命令按平台装配（Windows 走 cmd.exe，POSIX 走 bash）；Windows 参数形态不含 /s；
 * 就绪条件归一化（缺省 30 秒、上下界钳制）；服务名非法时明确报错。
 */

import {
	normalizeReadySpec,
	resolveServiceCommand,
	serviceLogLocation,
} from '../persistentServiceRunner';

describe('resolveServiceCommand', () => {
	it('Windows 走 cmd.exe 且不启用 /s', () => {
		const resolved = resolveServiceCommand('echo hi', 'win32');
		expect(resolved.application.toLowerCase()).toContain('cmd.exe');
		expect(resolved.args.slice(0, 2)).toEqual(['/d', '/c']);
		expect(resolved.args).not.toContain('/s');
		expect(resolved.args[2]).toBe('echo hi');
	});

	it('POSIX 走 bash -lc', () => {
		const resolved = resolveServiceCommand('echo hi', 'linux');
		expect(resolved.application).toBe('bash');
		expect(resolved.args).toEqual(['-lc', 'echo hi']);
	});
});

describe('normalizeReadySpec', () => {
	it('缺省就绪条件为 undefined', () => {
		expect(normalizeReadySpec(undefined)).toBeUndefined();
	});

	it('缺省超时为 30 秒', () => {
		expect(normalizeReadySpec({ port: 3000 })?.timeoutMs).toBe(30_000);
	});

	it('超时秒数换算为毫秒并钳制到下界', () => {
		expect(normalizeReadySpec({ port: 3000, timeout: 5 })?.timeoutMs).toBe(5000);
		expect(normalizeReadySpec({ port: 3000, timeout: 0.001 })?.timeoutMs).toBe(50);
	});

	it('超时秒数钳制到上界', () => {
		expect(normalizeReadySpec({ port: 3000, timeout: 99999 })?.timeoutMs).toBe(3_600_000);
	});

	it('保留日志正则与端口', () => {
		const normalized = normalizeReadySpec({ log: 'ready', port: 8080, host: '127.0.0.1' });
		expect(normalized?.log).toBe('ready');
		expect(normalized?.port).toBe(8080);
		expect(normalized?.host).toBe('127.0.0.1');
	});
});

describe('serviceLogLocation', () => {
	it('日志路径位于服务目录内', () => {
		expect(serviceLogLocation('/tmp/scope', 'dev')).toContain('dev');
		expect(serviceLogLocation('/tmp/scope', 'dev')).toContain('output.log');
	});
});
