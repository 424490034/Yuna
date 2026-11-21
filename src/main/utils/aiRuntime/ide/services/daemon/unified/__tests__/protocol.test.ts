/**
 * protocol 单测 — 作用域键、构建比较与默认策略。
 */

import {
	compareDaemonBuilds,
	defaultProcPolicy,
	identityKey,
	parseDaemonBuild,
	scopeKey,
} from '../protocol';
import type { ProcSpec } from '../protocol';

/** 构造进程规格 */
function proc(patch: Partial<ProcSpec> = {}): ProcSpec {
	return {
		application: process.execPath,
		args: ['-e', ''],
		env: {},
		cwd: process.cwd(),
		pty: false,
		...patch,
	};
}

describe('统一守护进程协议', () => {
	it('作用域文本稳定且身份包含三元组', () => {
		expect(scopeKey({ kind: 'global' })).toBe('global');
		expect(scopeKey({ kind: 'project', dir: 'C:/a' })).toBe('project:C:/a');
		expect(scopeKey({ kind: 'session', id: 's1' })).toBe('session:s1');
		expect(identityKey('proc', { kind: 'global' }, 'x')).toBe('proc\u0000global\u0000x');
	});

	it('构建标识按版本与时间戳比较', () => {
		expect(parseDaemonBuild('19.1.0+120')).toEqual({ version: '19.1.0', stamp: 120 });
		expect(parseDaemonBuild('dev')).toEqual({ version: 'dev', stamp: 0 });
		expect(compareDaemonBuilds('19.1.0+1', '18.20.2+99')).toBeGreaterThan(0);
		expect(compareDaemonBuilds('19.1.0+1', '19.1.0+2')).toBeLessThan(0);
		expect(compareDaemonBuilds('19.1.0', '19.1.0')).toBe(0);
	});

	it('进程默认策略：租约存活，脱离单位跨换届存活', () => {
		expect(defaultProcPolicy(proc(), undefined)).toMatchObject({
			hold: 'leases',
			restart: 'no',
			survive: 'none',
		});
		expect(defaultProcPolicy(proc(), 'detached')).toMatchObject({
			hold: 'detached',
			survive: 'detached',
		});
	});
});
