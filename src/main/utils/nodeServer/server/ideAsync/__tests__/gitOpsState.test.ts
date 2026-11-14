/**
 * gitOpsState：仓库操作状态探测、继续与中止命令选择。
 * 覆盖状态优先级、上游同步计数回退、各状态命令分派与 rootKey 透传。
 */

import fs from 'node:fs/promises';
import { runGit } from '../gitRunCore';
import type { GitRunResult } from '../gitRunCore';
import type { GitActionContext } from '../gitActionKit';
import { gitOpsStateHandlers, type GitRepoOperationState } from '../gitOpsState';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
}));

jest.mock('node:fs/promises', () => ({
	access: jest.fn(),
	lstat: jest.fn(),
	readFile: jest.fn(),
}));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;
const accessMock = fs.access as unknown as jest.Mock;
const lstatMock = fs.lstat as unknown as jest.Mock;
const readFileMock = fs.readFile as unknown as jest.Mock;

/** 测试仓库绝对 git 目录 */
const GIT_DIR = 'D:/repo/.git';

/** 动作上下文 */
const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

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

/** 基础只读命令响应：git 目录、分支、HEAD、上游与同步计数 */
function baseGitResult(args: string[]): GitRunResult {
	const key = args.join(' ');
	if (key === 'rev-parse --absolute-git-dir') {
		return mkRun({ stdout: `${GIT_DIR}\n` });
	}
	if (key === 'symbolic-ref -q --short HEAD') {
		return mkRun({ stdout: 'main\n' });
	}
	if (key === 'rev-parse --verify HEAD') {
		return mkRun({ stdout: 'abc123\n' });
	}
	if (key === 'rev-parse --abbrev-ref --symbolic-full-name @{upstream}') {
		return mkRun({ stdout: 'origin/main\n' });
	}
	if (key === 'rev-list --left-right --count HEAD...@{upstream}') {
		return mkRun({ stdout: '2\t5\n' });
	}
	return mkRun({});
}

/** 安装 git 执行 mock（可按参数覆盖单条命令结果） */
function installGit(override?: (args: string[]) => GitRunResult | undefined): void {
	runGitMock.mockImplementation(async (_cwd: string, args: string[]) => override?.(args) ?? baseGitResult(args));
}

/** 安装文件系统 mock：files 走 access、dirs 走 lstat、变基信息走 readFile */
function installFs(files: string[], dirs: string[], message = ''): void {
	const fileSet = new Set(files.map((name) => `${GIT_DIR}/${name}`));
	const dirSet = new Set(dirs.map((name) => `${GIT_DIR}/${name}`));
	accessMock.mockImplementation(async (target: string) => {
		if (!fileSet.has(target)) {
			throw new Error('ENOENT');
		}
	});
	lstatMock.mockImplementation(async (target: string) => {
		if (!dirSet.has(target)) {
			throw new Error('ENOENT');
		}
		return { isDirectory: () => true };
	});
	readFileMock.mockImplementation(async (target: string) => {
		if (target === `${GIT_DIR}/rebase-merge/message`) {
			return message;
		}
		throw new Error('ENOENT');
	});
}

/** 返回最后一次 git 调用的参数 */
function lastArgs(): string[] {
	return runGitMock.mock.calls[runGitMock.mock.calls.length - 1]?.[1] ?? [];
}

/** 状态探测夹具：按优先级覆盖各组合 */
const stateFixtures: Array<{ label: string; state: GitRepoOperationState; files: string[]; dirs: string[] }> = [
	{
		label: 'merge 优先于变基与拣选',
		state: 'merge',
		files: ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'],
		dirs: ['rebase-merge', 'rebase-apply'],
	},
	{
		label: 'rebase-merge 优先于 rebase-apply',
		state: 'rebase-merge',
		files: ['CHERRY_PICK_HEAD', 'REVERT_HEAD'],
		dirs: ['rebase-merge', 'rebase-apply'],
	},
	{
		label: 'rebase-apply 优先于拣选',
		state: 'rebase-apply',
		files: ['CHERRY_PICK_HEAD', 'REVERT_HEAD'],
		dirs: ['rebase-apply'],
	},
	{
		label: 'cherry-pick 优先于 revert',
		state: 'cherry-pick',
		files: ['CHERRY_PICK_HEAD', 'REVERT_HEAD'],
		dirs: [],
	},
	{
		label: 'revert',
		state: 'revert',
		files: ['REVERT_HEAD'],
		dirs: [],
	},
	{
		label: '空闲',
		state: 'none',
		files: [],
		dirs: [],
	},
];

beforeEach(() => {
	runGitMock.mockReset();
	accessMock.mockReset();
	lstatMock.mockReset();
	readFileMock.mockReset();
});

describe('git:repoState 状态探测', () => {
	it.each(stateFixtures)('$label → $state', async ({ state, files, dirs }) => {
		installFs(files, dirs);
		installGit();

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp.ok).toBe(true);
		expect(resp.state).toBe(state);
	});

	it('返回分支、HEAD 与上游同步信息', async () => {
		installFs([], []);
		installGit();

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp).toMatchObject({
			ok: true,
			branch: 'main',
			headSha: 'abc123',
			hasHead: true,
			isDetached: false,
			upstream: 'origin/main',
			ahead: 2,
			behind: 5,
			state: 'none',
			rebaseCommitMessage: '',
		});
	});

	it('rebase-merge 时读取变基提交信息并去除尾部空白', async () => {
		installFs([], ['rebase-merge'], 'feat: rebasing\n');
		installGit();

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp.state).toBe('rebase-merge');
		expect(resp.rebaseCommitMessage).toBe('feat: rebasing');
	});

	it('分支读取失败视为 detached，HEAD 缺失时 hasHead 为 false', async () => {
		installFs([], []);
		installGit((args) => {
			const key = args.join(' ');
			if (key === 'symbolic-ref -q --short HEAD') {
				return mkRun({ ok: false, stderr: 'fatal: ref HEAD is not a symbolic ref', exitCode: 128 });
			}
			if (key === 'rev-parse --verify HEAD') {
				return mkRun({ ok: false, stderr: 'fatal: ambiguous argument HEAD', exitCode: 128 });
			}
			return undefined;
		});

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp.branch).toBe('');
		expect(resp.isDetached).toBe(true);
		expect(resp.hasHead).toBe(false);
		expect(resp.headSha).toBe('');
	});

	it('上游读取失败时 upstream 为空且同步计数回退 0/0', async () => {
		installFs([], []);
		installGit((args) => {
			const key = args.join(' ');
			if (key === 'rev-parse --abbrev-ref --symbolic-full-name @{upstream}') {
				return mkRun({ ok: false, stderr: 'fatal: no upstream configured', exitCode: 128 });
			}
			if (key === 'rev-list --left-right --count HEAD...@{upstream}') {
				return mkRun({ ok: false, stderr: 'fatal: no upstream configured', exitCode: 128 });
			}
			return undefined;
		});

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp.upstream).toBe('');
		expect(resp.ahead).toBe(0);
		expect(resp.behind).toBe(0);
	});

	it('非仓库时返回 not-a-repo 且不再继续探测', async () => {
		installFs([], []);
		installGit((args) => {
			if (args.join(' ') === 'rev-parse --absolute-git-dir') {
				return mkRun({ ok: false, stderr: 'fatal: not a git repository', exitCode: 128 });
			}
			return undefined;
		});

		const resp = await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('not-a-repo');
		expect(resp.message).toBe('fatal: not a git repository');
		expect(runGitMock).toHaveBeenCalledTimes(1);
	});

	it('所有只读命令透传 rootKey', async () => {
		installFs([], []);
		installGit();

		await gitOpsStateHandlers['git:repoState'](ctx, ['main']);

		const keys = runGitMock.mock.calls.map((call) =>
			typeof call[2] === 'object' && call[2] ? call[2].rootKey : undefined,
		);
		expect(keys.length).toBeGreaterThan(0);
		expect(keys.every((key) => key === 'main')).toBe(true);
	});
});

describe('git:continueOperation 命令选择', () => {
	const cases: Array<{ state: GitRepoOperationState; files: string[]; dirs: string[]; expected: string[] }> = [
		{ state: 'merge', files: ['MERGE_HEAD'], dirs: [], expected: ['commit', '--no-edit'] },
		{ state: 'rebase-merge', files: [], dirs: ['rebase-merge'], expected: ['rebase', '--continue'] },
		{ state: 'rebase-apply', files: [], dirs: ['rebase-apply'], expected: ['rebase', '--continue'] },
		{ state: 'cherry-pick', files: ['CHERRY_PICK_HEAD'], dirs: [], expected: ['cherry-pick', '--continue'] },
		{ state: 'revert', files: ['REVERT_HEAD'], dirs: [], expected: ['revert', '--continue'] },
	];

	it.each(cases)('$state → $expected', async ({ files, dirs, expected }) => {
		installFs(files, dirs);
		installGit();

		const resp = await gitOpsStateHandlers['git:continueOperation'](ctx, ['main']);

		expect(resp.ok).toBe(true);
		expect(lastArgs()).toEqual(expected);
	});

	it('空闲时返回 no-operation-in-progress 且不执行操作命令', async () => {
		installFs([], []);
		installGit();

		const resp = await gitOpsStateHandlers['git:continueOperation'](ctx, ['main']);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('no-operation-in-progress');
		expect(runGitMock).toHaveBeenCalledTimes(1);
	});

	it('操作命令透传 rootKey', async () => {
		installFs(['MERGE_HEAD'], []);
		installGit();

		await gitOpsStateHandlers['git:continueOperation'](ctx, ['main']);

		expect(lastArgs()).toEqual(['commit', '--no-edit']);
		const lastCall = runGitMock.mock.calls[runGitMock.mock.calls.length - 1];
		const lastOpts = lastCall?.[2];
		expect(typeof lastOpts === 'object' && lastOpts ? lastOpts.rootKey : undefined).toBe('main');
	});
});

describe('git:abortOperation 命令选择', () => {
	const cases: Array<{ state: GitRepoOperationState; files: string[]; dirs: string[]; expected: string[] }> = [
		{ state: 'merge', files: ['MERGE_HEAD'], dirs: [], expected: ['merge', '--abort'] },
		{ state: 'rebase-merge', files: [], dirs: ['rebase-merge'], expected: ['rebase', '--abort'] },
		{ state: 'rebase-apply', files: [], dirs: ['rebase-apply'], expected: ['rebase', '--abort'] },
		{ state: 'cherry-pick', files: ['CHERRY_PICK_HEAD'], dirs: [], expected: ['cherry-pick', '--abort'] },
		{ state: 'revert', files: ['REVERT_HEAD'], dirs: [], expected: ['revert', '--abort'] },
	];

	it.each(cases)('$state → $expected', async ({ files, dirs, expected }) => {
		installFs(files, dirs);
		installGit();

		const resp = await gitOpsStateHandlers['git:abortOperation'](ctx, ['main']);

		expect(resp.ok).toBe(true);
		expect(lastArgs()).toEqual(expected);
	});

	it('空闲时返回 no-operation-in-progress 且不执行操作命令', async () => {
		installFs([], []);
		installGit();

		const resp = await gitOpsStateHandlers['git:abortOperation'](ctx, ['main']);

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('no-operation-in-progress');
		expect(runGitMock).toHaveBeenCalledTimes(1);
	});
});
