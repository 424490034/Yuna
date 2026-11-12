/**
 * gitOpsDiffStash：diff / stash / 未跟踪文件丢弃 action 的入参与副作用校验。
 */

import path from 'node:path';
import { runGit } from '../gitRunCore';
import type { GitRunResult } from '../gitRunCore';
import { gitOpsDiffStashHandlers } from '../gitOpsDiffStash';
import type { GitActionContext } from '../gitActionKit';
import type { IdeGitRpcResp } from '../gitRpc';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
}));

jest.mock('electron', () => ({ shell: { trashItem: jest.fn() } }));

jest.mock('node:fs/promises', () => ({ __esModule: true, default: { rm: jest.fn() } }));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;
const trashItemMock = (jest.requireMock('electron') as { shell: { trashItem: jest.Mock } }).shell
	.trashItem;
const rmMock = (jest.requireMock('node:fs/promises') as { default: { rm: jest.Mock } }).default.rm;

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

/** 取处理器（缺失直接报错） */
function handler(action: string): (ctx: GitActionContext, args: unknown[]) => Promise<IdeGitRpcResp> {
	const fn = gitOpsDiffStashHandlers[action];
	if (!fn) {
		throw new Error(`missing handler ${action}`);
	}
	return fn;
}

/** 按约定以 rootKey 作为末位参数调用 */
function call(action: string, opts?: Record<string, unknown>): Promise<IdeGitRpcResp> {
	return handler(action)(ctx, opts === undefined ? ['main'] : [opts, 'main']);
}

describe('gitOpsDiffStash diff actions', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		trashItemMock.mockReset();
		rmMock.mockReset();
		trashItemMock.mockResolvedValue(undefined);
		rmMock.mockResolvedValue(undefined);
	});

	it('diffStaged：携带 rel 并透传 rootKey', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'diff-body' }));

		const resp = await call('git:diffStaged', { rel: 'src/a.ts' });

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['diff', '--cached', '--no-ext-diff', '-U3', '--', 'src/a.ts'],
			{ rootKey: 'main' },
		);
		expect(resp).toMatchObject({
			ok: true,
			diff: 'diff-body',
			isBinary: false,
			truncated: false,
		});
	});

	it('diffStaged：缺省 rel 时不追加路径分隔符', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await call('git:diffStaged');

		expect(runGitMock).toHaveBeenCalledWith('D:/repo', ['diff', '--cached', '--no-ext-diff', '-U3'], {
			rootKey: 'main',
		});
	});

	it('diffWorktree：工作区 diff 参数', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await call('git:diffWorktree', { rel: 'a.ts' });

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['diff', '--no-ext-diff', '-U3', '--', 'a.ts'],
			{ rootKey: 'main' },
		);
	});

	it('diffRefs：基引用与目标引用参数', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await call('git:diffRefs', { base: 'main', target: 'feature/x', rel: 'src/a.ts' });

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['diff', 'main', 'feature/x', '--no-ext-diff', '-U3', '--', 'src/a.ts'],
			{ rootKey: 'main' },
		);
	});

	it('diffRefs：拒绝以 - 开头或含 .. 的引用', async () => {
		await expect(call('git:diffRefs', { base: '-bad', target: 'main' })).rejects.toThrow(
			'Invalid ref',
		);
		await expect(call('git:diffRefs', { base: 'main', target: 'a..b' })).rejects.toThrow(
			'Invalid ref',
		);
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('rel 安全校验：拒绝路径穿越', async () => {
		await expect(call('git:diffStaged', { rel: '../secret' })).rejects.toThrow('Invalid path');
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('超长 diff 截断并附带截断后缀', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'a'.repeat(200_001) }));

		const resp = await call('git:diffWorktree');

		const diff = String(resp.diff);
		expect(resp.truncated).toBe(true);
		expect(diff.endsWith('\n... (truncated)')).toBe(true);
		expect(diff.length).toBe(200_000 + '\n... (truncated)'.length);
	});

	it.each([
		['Binary files a/x and b/x differ\n'],
		['head\0tail'],
	])('二进制检测：stdout=%j', async (stdout) => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout }));

		const resp = await call('git:diffWorktree');

		expect(resp.isBinary).toBe(true);
	});

	it('diff 命令失败时返回统一失败响应', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({ ok: false, stderr: 'fatal: bad revision', exitCode: 128 }),
		);

		const resp = await call('git:diffWorktree');

		expect(resp.ok).toBe(false);
		expect(resp.error).toBe('git command failed');
	});
});

describe('gitOpsDiffStash showIndexFile', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		trashItemMock.mockReset();
		rmMock.mockReset();
	});

	it('返回索引文件内容', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'file-content\n' }));

		const resp = await call('git:showIndexFile', { rel: 'src/a.ts' });

		expect(runGitMock).toHaveBeenCalledWith('D:/repo', ['show', ':src/a.ts'], { rootKey: 'main' });
		expect(resp).toEqual({ ok: true, content: 'file-content\n', isBinary: false });
	});

	it('索引中不存在时返回 file-not-found', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({
				ok: false,
				stderr: "fatal: path 'a.ts' exists on disk, but not in 'HEAD'",
				exitCode: 128,
			}),
		);

		const resp = await call('git:showIndexFile', { rel: 'a.ts' });

		expect(resp).toEqual({ ok: false, error: 'file-not-found' });
	});

	it('二进制内容标记 isBinary', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'a\0b' }));

		const resp = await call('git:showIndexFile', { rel: 'a.bin' });

		expect(resp).toMatchObject({ ok: true, isBinary: true });
	});
});

describe('gitOpsDiffStash stash actions', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		trashItemMock.mockReset();
		rmMock.mockReset();
	});

	const cases: Array<[string, Record<string, unknown> | undefined, string[]]> = [
		['git:stashApply', undefined, ['stash', 'apply', 'stash@{0}']],
		['git:stashApply', { index: 2 }, ['stash', 'apply', 'stash@{2}']],
		['git:stashIncludeUntracked', undefined, ['stash', 'push', '-u']],
		['git:stashIncludeUntracked', { message: 'save' }, ['stash', 'push', '-u', '-m', 'save']],
		['git:stashStaged', undefined, ['stash', 'push', '--staged']],
		['git:stashStaged', { message: 'save' }, ['stash', 'push', '--staged', '-m', 'save']],
		['git:stashDropAll', undefined, ['stash', 'clear']],
	];

	it.each(cases)('%s opts=%j 生成参数 %j', async (action, opts, argv) => {
		runGitMock.mockResolvedValueOnce(mkRun({}));

		await call(action, opts);

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			argv,
			expect.objectContaining({ rootKey: 'main' }),
		);
	});

	it('stashShow：返回补丁文本', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'stash-diff' }));

		const resp = await call('git:stashShow', { index: 1 });

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['stash', 'show', '-p', 'stash@{1}'],
			{ rootKey: 'main' },
		);
		expect(resp).toEqual({ ok: true, diff: 'stash-diff' });
	});
});

describe('gitOpsDiffStash discardUntracked', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		trashItemMock.mockReset();
		rmMock.mockReset();
	});

	it('拒绝已跟踪路径', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: ' M a.ts\0' }));

		const resp = await call('git:discardUntracked', { rels: ['a.ts'] });

		expect(runGitMock).toHaveBeenCalledWith(
			'D:/repo',
			['status', '--porcelain', '-z', '-uall'],
			{ rootKey: 'main' },
		);
		expect(resp.trashed).toEqual([]);
		expect(resp.failed).toEqual([{ rel: 'a.ts', error: 'not-untracked' }]);
		expect(trashItemMock).not.toHaveBeenCalled();
	});

	it('将未跟踪文件移入回收站', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '?? dir/a.ts\0' }));

		const resp = await call('git:discardUntracked', { rels: ['dir/a.ts'] });

		expect(trashItemMock).toHaveBeenCalledWith(path.resolve('D:/repo', 'dir/a.ts'));
		expect(resp.trashed).toEqual(['dir/a.ts']);
		expect(resp.failed).toEqual([]);
	});

	it('正确跳过 -z 输出中重命名条目的原路径', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'R  new.ts\0old.ts\0?? u.ts\0' }));

		const resp = await call('git:discardUntracked', { rels: ['u.ts'] });

		expect(resp.trashed).toEqual(['u.ts']);
		expect(resp.failed).toEqual([]);
	});

	it('逐文件隔离：回收站与回退删除均失败时仅该文件失败', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '?? a.ts\0?? b.ts\0' }));
		trashItemMock
			.mockRejectedValueOnce(new Error('trash failed'))
			.mockResolvedValueOnce(undefined);
		rmMock.mockRejectedValueOnce(new Error('rm failed'));

		const resp = await call('git:discardUntracked', { rels: ['a.ts', 'b.ts'] });

		expect(resp.trashed).toEqual(['b.ts']);
		expect(resp.failed).toEqual([{ rel: 'a.ts', error: 'trash failed' }]);
		expect(rmMock).toHaveBeenCalledWith(path.resolve('D:/repo', 'a.ts'), {
			recursive: true,
			force: true,
		});
	});

	it('回收站失败时回退永久删除成功视为完成', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '?? a.ts\0' }));
		trashItemMock.mockRejectedValueOnce(new Error('trash failed'));
		rmMock.mockResolvedValueOnce(undefined);

		const resp = await call('git:discardUntracked', { rels: ['a.ts'] });

		expect(resp.trashed).toEqual(['a.ts']);
		expect(resp.failed).toEqual([]);
	});

	it('空 rels 直接返回空结果且不执行 status', async () => {
		const resp = await call('git:discardUntracked', { rels: [] });

		expect(resp).toEqual({ ok: true, trashed: [], failed: [] });
		expect(runGitMock).not.toHaveBeenCalled();
	});
});
