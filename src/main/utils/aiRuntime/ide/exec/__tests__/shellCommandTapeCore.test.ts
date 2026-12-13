/**
 * shell 命令 tape 分解单测：程序切分、单程序计时与慢调用、多程序链状态与步骤语义。
 */

import { decomposeShellCommandPrograms } from '../shellCommandSplitCore';
import { buildShellCommandTape, SHELL_COMMAND_SLOW_MS } from '../shellCommandTapeCore';

describe('decomposeShellCommandPrograms', () => {
	it('按顶层分隔符拆出各程序名', () => {
		expect(decomposeShellCommandPrograms('cd /tmp && npm run build | tee log')).toEqual([
			{ name: 'cd', label: 'cd /tmp' },
			{ name: 'npm', label: 'npm run build' },
			{ name: 'tee', label: 'tee log' },
		]);
	});

	it('跳过前置赋值并取路径末段为程序名', () => {
		expect(decomposeShellCommandPrograms('FOO=1 /usr/bin/rg -n x src')).toEqual([
			{ name: 'rg', label: 'FOO=1 /usr/bin/rg -n x src' },
		]);
	});

	it('引号内的分隔符不切分，重定向 & 不切分', () => {
		expect(decomposeShellCommandPrograms('echo "a && b; c" 2>&1')).toEqual([
			{ name: 'echo', label: 'echo "a && b; c" 2>&1' },
		]);
	});

	it('空命令与纯重定向返回空', () => {
		expect(decomposeShellCommandPrograms(undefined)).toEqual([]);
		expect(decomposeShellCommandPrograms('   ')).toEqual([]);
		expect(decomposeShellCommandPrograms('2>err')).toEqual([]);
	});
});

describe('buildShellCommandTape', () => {
	it('单程序结算：真实起止、成功状态与耗时', () => {
		const tape = buildShellCommandTape({
			command: 'pnpm test',
			status: 'completed',
			startTime: 1000,
			endTime: 4000,
			now: 5000,
		});
		expect(tape.entries).toHaveLength(1);
		expect(tape.entries[0]).toMatchObject({ name: 'pnpm', state: 'ok', t0: 1000, t1: 4000 });
		expect(tape.entries[0]?.slow).toBeUndefined();
		expect(tape.step).toBe('pnpm');
		expect(tape.stepKind).toBe('last');
	});

	it('单程序运行且超过阈值：慢调用且为当前步骤', () => {
		const tape = buildShellCommandTape({
			command: 'npm run build',
			status: 'running',
			startTime: 1000,
			now: 1000 + SHELL_COMMAND_SLOW_MS + 1,
		});
		expect(tape.entries[0]).toMatchObject({ name: 'npm', state: 'run' });
		expect(tape.entries[0]?.slow).toBe(true);
		expect(tape.entries[0]?.t1).toBeUndefined();
		expect(tape.stepKind).toBe('current');
	});

	it('单程序失败：err 状态', () => {
		const tape = buildShellCommandTape({
			command: 'false',
			status: 'failed',
			startTime: 1000,
			endTime: 1500,
		});
		expect(tape.entries[0]).toMatchObject({ name: 'false', state: 'err' });
	});

	it('多程序链结算：整链成功但逐程序不可归因', () => {
		const tape = buildShellCommandTape({
			command: 'cd /tmp && npm test',
			status: 'completed',
			startTime: 1000,
			endTime: 9000,
		});
		expect(tape.entries).toHaveLength(2);
		expect(tape.entries.map((entry) => entry.name)).toEqual(['cd', 'npm']);
		// 多程序没有逐程序起止，不得编造耗时与慢调用
		expect(tape.entries.every((entry) => entry.t0 === undefined && entry.t1 === undefined)).toBe(true);
		expect(tape.entries.every((entry) => entry.slow === undefined)).toBe(true);
		expect(tape.entries.every((entry) => entry.state === 'ok')).toBe(true);
		expect(tape.step).toBe('npm');
		expect(tape.stepKind).toBe('last');
	});

	it('多程序链运行中：状态不可归因，步骤语义为入口', () => {
		const tape = buildShellCommandTape({
			command: 'cd /tmp && npm test',
			status: 'running',
			startTime: 1000,
			now: 2000,
		});
		expect(tape.entries.every((entry) => entry.state === 'unknown')).toBe(true);
		expect(tape.step).toBe('cd');
		expect(tape.stepKind).toBe('entry');
	});
});
