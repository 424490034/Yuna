/**
 * gitOpsMerge：校验冲突阶段读取、来源标签识别、缺失阶段容错与标记已解决命令。
 */

import { runGit, type GitRunResult } from '../gitRunCore';
import { gitOpsMergeHandlers } from '../gitOpsMerge';
import type { GitActionContext } from '../gitActionKit';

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

/** 按 git 参数分发 mock 返回值，便于断言调用契约 */
function mockGit(handler: (args: string[]) => GitRunResult): void {
	runGitMock.mockImplementation(async (_cwd, args) => handler(args));
}

/** 构造三方阶段读取的 mock（rev-parse 全部失败） */
function mockStages(
	stages: Partial<Record<':1:src/a.ts' | ':2:src/a.ts' | ':3:src/a.ts', string>>,
): void {
	mockGit((args) => {
		if (args[0] === 'rev-parse') {
			return mkRun({ ok: false, stderr: 'fatal: Needed a single revision', exitCode: 128 });
		}
		if (args[0] === 'show') {
			const key = args[1] as ':1:src/a.ts' | ':2:src/a.ts' | ':3:src/a.ts';
			const content = stages[key];
			return content === undefined
				? mkRun({ ok: false, stderr: 'fatal: Path not in index', exitCode: 128 })
				: mkRun({ stdout: content });
		}
		return mkRun({});
	});
}

const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

describe('git:mergeStages', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('merge 冲突：读取三方内容并返回 BASE/HEAD/MERGE_HEAD 标签', async () => {
		mockGit((args) => {
			if (args[0] === 'rev-parse') {
				return args[2] === 'MERGE_HEAD'
					? mkRun({ stdout: 'abc123\n' })
					: mkRun({ ok: false, stderr: 'fatal: Needed a single revision', exitCode: 128 });
			}
			if (args[0] === 'show') {
				if (args[1] === ':1:src/a.ts') {
					return mkRun({ stdout: 'base\n' });
				}
				if (args[1] === ':2:src/a.ts') {
					return mkRun({ stdout: 'ours\n' });
				}
				return mkRun({ stdout: 'theirs\n' });
			}
			return mkRun({});
		});

		const resp = await gitOpsMergeHandlers['git:mergeStages'](ctx, [{ rel: 'src/a.ts' }, 'main']);

		expect(resp.ok).toBe(true);
		expect(resp.base).toBe('base\n');
		expect(resp.ours).toBe('ours\n');
		expect(resp.theirs).toBe('theirs\n');
		expect(resp.baseLabel).toBe('BASE');
		expect(resp.oursLabel).toBe('HEAD');
		expect(resp.theirsLabel).toBe('MERGE_HEAD');
		expect(resp.operation).toBe('Merge');
		expect(resp.hasBase).toBe(true);
		expect(resp.hasOurs).toBe(true);
		expect(resp.hasTheirs).toBe(true);
		expect(
			runGitMock.mock.calls.every((call) => {
				const options = call[2];
				return typeof options === 'object' && options !== null && options.rootKey === 'main';
			}),
		).toBe(true);
	});

	it.each([
		['CHERRY_PICK_HEAD', 'Cherry-pick'],
		['REVERT_HEAD', 'Revert'],
		['REBASE_HEAD', 'Rebase'],
	])('识别 %s 为 %s 并作为传入侧标签', async (marker, operation) => {
		mockGit((args) => {
			if (args[0] === 'rev-parse') {
				return args[2] === marker
					? mkRun({ stdout: 'abc123\n' })
					: mkRun({ ok: false, stderr: 'fatal: Needed a single revision', exitCode: 128 });
			}
			if (args[0] === 'show') {
				if (args[1] === ':1:src/a.ts') {
					return mkRun({ stdout: 'base\n' });
				}
				if (args[1] === ':2:src/a.ts') {
					return mkRun({ stdout: 'ours\n' });
				}
				return mkRun({ stdout: 'theirs\n' });
			}
			return mkRun({});
		});

		const resp = await gitOpsMergeHandlers['git:mergeStages'](ctx, [{ rel: 'src/a.ts' }, 'main']);

		expect(resp.ok).toBe(true);
		expect(resp.operation).toBe(operation);
		expect(resp.theirsLabel).toBe(marker);
	});

	it('缺失阶段：返回空串且 has* 为 false，不抛错', async () => {
		mockStages({ ':2:src/a.ts': 'ours\n', ':3:src/a.ts': 'theirs\n' });

		const resp = await gitOpsMergeHandlers['git:mergeStages'](ctx, [{ rel: 'src/a.ts' }, 'main']);

		expect(resp.ok).toBe(true);
		expect(resp.base).toBe('');
		expect(resp.hasBase).toBe(false);
		expect(resp.hasOurs).toBe(true);
		expect(resp.hasTheirs).toBe(true);
		expect(resp.operation).toBe('');
		expect(resp.theirsLabel).toBe('');
	});

	it('非法路径：直接返回 invalid-path 且不执行 git', async () => {
		const resp = await gitOpsMergeHandlers['git:mergeStages'](ctx, [{ rel: '../escape' }, 'main']);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('invalid-path');
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

describe('git:markResolved', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('暂存已解决文件：执行 git add -- <repoRel> 并透传 rootKey', async () => {
		mockGit(() => mkRun({ stdout: '' }));

		const resp = await gitOpsMergeHandlers['git:markResolved'](ctx, [{ rel: 'src/a.ts' }, 'main']);

		expect(resp.ok).toBe(true);
		expect(runGitMock).toHaveBeenCalledWith('D:/repo', ['add', '--', 'src/a.ts'], {
			network: false,
			rootKey: 'main',
		});
	});

	it('非法路径：返回 invalid-path 且不执行 git', async () => {
		const resp = await gitOpsMergeHandlers['git:markResolved'](ctx, [{ rel: '' }, 'main']);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('invalid-path');
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

