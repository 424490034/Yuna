/**
 * @jest-environment node
 */
// gitRunCore 用例：timeoutMs 显式透传、无超时语义保持、并发命令中止键互不覆盖。
import type { ChildProcess } from 'node:child_process';

/** 捕获的 execFile 调用参数 */
type ExecCall = {
	file: string;
	args: string[];
	options: Record<string, unknown>;
	callback: (error: Error | null, stdout?: string, stderr?: string) => void;
	child: { kill: jest.Mock; once: jest.Mock };
};

/** 每次 execFile 调用的记录 */
const execCalls: ExecCall[] = [];

/** 模拟通过 execFile 触发命令结束 */
function finishCall(call: ExecCall, error: Error | null = null, stdout = '', stderr = ''): void {
	call.callback(error, stdout, stderr);
}

jest.mock('node:child_process', () => ({
	execFile: (
		file: string,
		args: string[],
		options: Record<string, unknown>,
		callback: (error: Error | null, stdout?: string, stderr?: string) => void,
	) => {
		const child = { kill: jest.fn(), once: jest.fn() };
		execCalls.push({ file, args, options, callback, child });
		return child as unknown as ChildProcess;
	},
}));

jest.mock('../../../../binary/binaryEnv', () => ({
	getMinGitCmdDirIfExists: () => null,
}));

jest.mock('../gitLogBuffer', () => ({
	appendGitLogEntry: jest.fn(),
}));

jest.mock('../gitProbeCache', () => ({
	invalidateGitProbeCache: jest.fn(),
}));

import { abortGitRun, runGit } from '../gitRunCore';

describe('gitRunCore 超时与并发中止', () => {
	beforeEach(() => {
		execCalls.length = 0;
	});

	it('未指定 timeoutMs 时不向 execFile 传递 timeout（网络命令保持无超时语义）', async () => {
		const pending = runGit('D:/repo', ['fetch'], { network: true, rootKey: 'D:/repo' });
		expect(execCalls).toHaveLength(1);
		expect(execCalls[0]!.options.timeout).toBeUndefined();
		finishCall(execCalls[0]!);
		await expect(pending).resolves.toMatchObject({ ok: true });
	});

	it('显式正整数 timeoutMs 透传为 execFile timeout，非正数按未指定处理', async () => {
		const pendingA = runGit('D:/repo', ['status'], { timeoutMs: 1500, silent: true });
		const pendingB = runGit('D:/repo', ['status'], { timeoutMs: 0, silent: true });
		expect(execCalls[0]!.options.timeout).toBe(1500);
		expect(execCalls[1]!.options.timeout).toBeUndefined();
		finishCall(execCalls[0]!);
		finishCall(execCalls[1]!);
		await Promise.all([pendingA, pendingB]);
	});

	it('并发非静默命令各自登记独立中止句柄，abortGitRun 只中止目标键', async () => {
		const pendingA = runGit('D:/a', ['status'], { rootKey: 'D:/a' });
		const pendingB = runGit('D:/b', ['status'], { rootKey: 'D:/b' });
		expect(execCalls).toHaveLength(2);
		expect(abortGitRun('D:/b')).toBe(true);
		expect(execCalls[1]!.child.kill).toHaveBeenCalledTimes(1);
		expect(execCalls[0]!.child.kill).not.toHaveBeenCalled();
		finishCall(execCalls[0]!);
		finishCall(execCalls[1]!, Object.assign(new Error('aborted'), { code: 1 }));
		await Promise.all([pendingA, pendingB]);
	});
});
