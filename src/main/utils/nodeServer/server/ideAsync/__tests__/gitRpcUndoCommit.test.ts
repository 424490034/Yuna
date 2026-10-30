/**
 * undoCommit：撤销上次提交（soft reset）必须在 reset 前捕获被撤销提交的完整信息，
 * 成功响应回传 commitMessage，供渲染层回填提交输入框。
 */

import { runGit } from '../gitRunCore';
import { undoCommit, type GitActionContext } from '../gitRpcWriteActions';
import type { GitRunResult } from '../gitRunCore';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
}));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;

/** 构造完整 GitRunResult（缺省成功空输出） */
function mkRun(partial: Partial<GitRunResult>): GitRunResult {
	return {
		ok: true,
		stdout: '',
		stderr: '',
		exitCode: 0,
		command: 'git',
		args: [],
		durationMs: 1,
		...partial,
	};
}

const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

describe('git:undoCommit commitMessage 回传', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('成功路径：先取 HEAD 提交信息再 reset，响应回传去除尾部空白的 commitMessage', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'abc123\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: 'feat: undone subject\n\nbody details\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: 'Successfully reset\n' }));

		const resp = await undoCommit(ctx);

		expect(resp.ok).toBe(true);
		expect(resp.commitMessage).toBe('feat: undone subject\n\nbody details');
		// info 命令顺序：rev-parse → log（捕获信息）→ reset --soft（不得先 reset 再读）
		expect(runGitMock.mock.calls.map((c) => c[1])).toEqual([
			['rev-parse', '--verify', 'HEAD'],
			['log', '-1', '--format=%B'],
			['reset', '--soft', 'HEAD~1'],
		]);
	});

	it('无提交（HEAD 缺失）：返回 no-commit 且不执行 log/reset', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: ambiguous argument HEAD' }));

		const resp = await undoCommit(ctx);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('no-commit');
		expect(runGitMock).toHaveBeenCalledTimes(1);
	});

	it('reset 失败：返回失败响应且不携带 commitMessage', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'abc123\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: 'feat: subject\n' }))
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: failed to reset', exitCode: 128 }));

		const resp = await undoCommit(ctx);

		expect(resp.ok).toBe(false);
		expect(resp.commitMessage).toBeUndefined();
	});

	it('提交信息读取失败不阻断撤销：reset 成功时 commitMessage 为空串', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'abc123\n' }))
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: bad revision', exitCode: 128 }))
			.mockResolvedValueOnce(mkRun({ stdout: '' }));

		const resp = await undoCommit(ctx);

		expect(resp.ok).toBe(true);
		expect(resp.commitMessage).toBe('');
	});
});
