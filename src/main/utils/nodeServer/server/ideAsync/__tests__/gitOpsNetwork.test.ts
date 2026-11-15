/**
 * gitOpsNetwork：分支/网络类 action 的命令参数、网络标记、远端解析与入参校验。
 */

import { runGit, type GitRunOptions, type GitRunResult } from '../gitRunCore';
import { gitOpsNetworkHandlers } from '../gitOpsNetwork';
import type { GitActionArgs, GitActionContext } from '../gitActionKit';
import type { GitExtendedActionHandler } from '../gitOpsRegistry';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
}));

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;

/** 字段分隔符（与实现保持一致） */
const SEP = '\x1f';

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

/** 取注册表中的处理函数（缺失直接失败） */
function handler(action: string): GitExtendedActionHandler {
	const found = gitOpsNetworkHandlers[action];
	if (!found) {
		throw new Error(`missing handler: ${action}`);
	}
	return found;
}

/** 记录每次 runGit 的 argv */
function recordedArgvs(): unknown[] {
	return runGitMock.mock.calls.map((call) => call[1]);
}

/** 记录指定调用序号的执行选项 */
function recordedOptions(index: number): GitRunOptions {
	const call = runGitMock.mock.calls[index];
	const raw = call ? call[2] : undefined;
	return (typeof raw === 'object' && raw ? raw : {}) as GitRunOptions;
}

/** 统一测试上下文 */
const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

describe('git:listBranchesDetailed', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析分支明细并为有上游的分支计算 ahead/behind', async () => {
		runGitMock
			.mockResolvedValueOnce(
				mkRun({
					stdout:
						`main${SEP}abc1234${SEP}origin/main${SEP}2024-01-01T00:00:00+08:00${SEP}*\n` +
						`feature${SEP}def5678${SEP}${SEP}2024-01-02T00:00:00+08:00${SEP} \n`,
				}),
			)
			.mockResolvedValueOnce(mkRun({ stdout: '3\t5\n' }));

		const resp = await handler('git:listBranchesDetailed')(ctx, ['main']);

		expect(resp.ok).toBe(true);
		expect(resp.branches).toEqual([
			{
				name: 'main',
				hash: 'abc1234',
				upstream: 'origin/main',
				date: '2024-01-01T00:00:00+08:00',
				current: true,
				ahead: 3,
				behind: 5,
			},
			{
				name: 'feature',
				hash: 'def5678',
				upstream: '',
				date: '2024-01-02T00:00:00+08:00',
				current: false,
				ahead: 0,
				behind: 0,
			},
		]);
		expect(recordedArgvs()).toEqual([
			['for-each-ref', expect.stringContaining('%(refname:short)'), 'refs/heads'],
			['rev-list', '--left-right', '--count', 'main...origin/main'],
		]);
		expect(recordedOptions(0).rootKey).toBe('main');
	});

	it('ahead/behind 查询失败按 0/0 返回', async () => {
		runGitMock
			.mockResolvedValueOnce(
				mkRun({
					stdout: `main${SEP}abc1234${SEP}origin/main${SEP}2024-01-01T00:00:00+08:00${SEP}*\n`,
				}),
			)
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: bad revision', exitCode: 128 }));

		const resp = await handler('git:listBranchesDetailed')(ctx, ['main']);

		expect(resp.branches).toEqual([
			{
				name: 'main',
				hash: 'abc1234',
				upstream: 'origin/main',
				date: '2024-01-01T00:00:00+08:00',
				current: true,
				ahead: 0,
				behind: 0,
			},
		]);
	});

	it('最多返回前 200 个分支', async () => {
		const lines = Array.from({ length: 205 }, (_, index) => {
			const upstream = index === 0 ? 'origin/b0' : '';
			const head = index === 0 ? '*' : ' ';
			return `b${index}${SEP}h${index}${SEP}${upstream}${SEP}d${index}${SEP}${head}`;
		}).join('\n');
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: `${lines}\n` }))
			.mockResolvedValueOnce(mkRun({ stdout: '1\t2\n' }));

		const resp = await handler('git:listBranchesDetailed')(ctx, ['main']);

		expect((resp.branches as unknown[]).length).toBe(200);
		expect(recordedArgvs()).toEqual([
			['for-each-ref', expect.stringContaining('%(HEAD)'), 'refs/heads'],
			['rev-list', '--left-right', '--count', 'b0...origin/b0'],
		]);
	});
});

describe('git:listRemoteBranches', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析远端分支并跳过符号引用行', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({
				stdout:
					`origin/main${SEP}abc123${SEP}2024-01-01T00:00:00+08:00\n` +
					`upstream/dev${SEP}def456${SEP}2024-01-02T00:00:00+08:00\n` +
					'origin/HEAD -> origin/main\n',
			}),
		);

		const resp = await handler('git:listRemoteBranches')(ctx, ['main']);

		expect(resp).toEqual({
			ok: true,
			branches: [
				{
					name: 'origin/main',
					remote: 'origin',
					hash: 'abc123',
					date: '2024-01-01T00:00:00+08:00',
				},
				{
					name: 'upstream/dev',
					remote: 'upstream',
					hash: 'def456',
					date: '2024-01-02T00:00:00+08:00',
				},
			],
		});
		expect(recordedArgvs()).toEqual([
			['branch', '-r', expect.stringContaining('%(committerdate:iso-strict)')],
		]);
	});
});

describe('git:deleteRemoteBranch', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('删除远端分支并标记网络操作', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		const resp = await handler('git:deleteRemoteBranch')(ctx, [
			{ remote: 'origin', branch: 'feature/x' },
			'main',
		]);

		expect(resp).toEqual({ ok: true });
		expect(recordedArgvs()).toEqual([['push', 'origin', '--delete', 'feature/x']]);
		expect(recordedOptions(0).network).toBe(true);
	});
});

describe('git:setBranchUpstream', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('remoteBranch 优先、缺省沿用分支名、branch 参数可选', async () => {
		runGitMock.mockResolvedValue(mkRun({}));

		await handler('git:setBranchUpstream')(ctx, [
			{ remote: 'origin', remoteBranch: 'main', branch: 'feat' },
			'main',
		]);
		await handler('git:setBranchUpstream')(ctx, [{ remote: 'origin', branch: 'feat' }]);
		await handler('git:setBranchUpstream')(ctx, [{ remote: 'origin', remoteBranch: 'main' }]);

		expect(recordedArgvs()).toEqual([
			['branch', '--set-upstream-to=origin/main', 'feat'],
			['branch', '--set-upstream-to=origin/feat', 'feat'],
			['branch', '--set-upstream-to=origin/main'],
		]);
		expect(recordedOptions(0).network).not.toBe(true);
	});
});

describe('git:publishBranch', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('显式 remote 优先且不查询远端列表', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		const resp = await handler('git:publishBranch')(ctx, [
			{ remote: 'upstream', branch: 'feat' },
			'main',
		]);

		expect(resp).toEqual({ ok: true });
		expect(recordedArgvs()).toEqual([['push', '-u', 'upstream', 'feat']]);
		expect(recordedOptions(0).network).toBe(true);
	});

	it('未指定 remote 时优先选择 origin', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'upstream\norigin\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:publishBranch')(ctx, [{ branch: 'feat' }, 'main']);

		expect(recordedArgvs()).toEqual([
			['remote'],
			['push', '-u', 'origin', 'feat'],
		]);
	});

	it('无 origin 时选择首个远端', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'alpha\nbeta\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:publishBranch')(ctx, [{ branch: 'feat' }, 'main']);

		expect(recordedArgvs()).toEqual([
			['remote'],
			['push', '-u', 'alpha', 'feat'],
		]);
	});

	it('无任何远端时返回 no-remote 且不执行推送', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		const resp = await handler('git:publishBranch')(ctx, [{ branch: 'feat' }, 'main']);

		expect(resp).toMatchObject({ ok: false, error: 'no-remote' });
		expect(recordedArgvs()).toEqual([['remote']]);
	});

	it('未指定 branch 时通过 symbolic-ref 解析当前分支', async () => {
		runGitMock
			.mockResolvedValueOnce(mkRun({ stdout: 'topic\n' }))
			.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:publishBranch')(ctx, [{ remote: 'origin' }, 'main']);

		expect(recordedArgvs()).toEqual([
			['symbolic-ref', '-q', '--short', 'HEAD'],
			['push', '-u', 'origin', 'topic'],
		]);
	});
});

describe('git:pushTo', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('按选项拼接 force-with-lease/set-upstream/tags', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:pushTo')(ctx, [
			{
				remote: 'origin',
				branch: 'feat',
				forceWithLease: true,
				setUpstream: true,
				tags: true,
			},
			'main',
		]);

		expect(recordedArgvs()).toEqual([
			['push', '--force-with-lease', '--set-upstream', '--tags', 'origin', 'feat'],
		]);
		expect(recordedOptions(0).network).toBe(true);
	});

	it('仅指定远端时不追加分支与开关', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:pushTo')(ctx, [{ remote: 'origin' }, 'main']);

		expect(recordedArgvs()).toEqual([['push', 'origin']]);
	});
});

describe('git:pullFrom', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('按 rebase 选项选择拉取策略', async () => {
		runGitMock.mockResolvedValue(mkRun({ stdout: '' }));

		await handler('git:pullFrom')(ctx, [{ remote: 'origin', branch: 'main', rebase: true }, 'main']);
		await handler('git:pullFrom')(ctx, [{ remote: 'origin' }, 'main']);

		expect(recordedArgvs()).toEqual([
			['pull', '--rebase', 'origin', 'main'],
			['pull', '--no-rebase', 'origin'],
		]);
		expect(recordedOptions(0).network).toBe(true);
		expect(recordedOptions(1).network).toBe(true);
	});
});

describe('合并/变基与中止', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('merge/rebase 与四类中止命令参数正确', async () => {
		runGitMock.mockResolvedValue(mkRun({ stdout: '' }));

		await handler('git:merge')(ctx, [{ ref: 'origin/main' }, 'main']);
		await handler('git:rebase')(ctx, [{ ref: 'main' }, 'main']);
		await handler('git:mergeAbort')(ctx, ['main']);
		await handler('git:rebaseAbort')(ctx, ['main']);
		await handler('git:cherryPickAbort')(ctx, ['main']);
		await handler('git:revertAbort')(ctx, ['main']);

		expect(recordedArgvs()).toEqual([
			['merge', '--no-edit', 'origin/main'],
			['rebase', 'main'],
			['merge', '--abort'],
			['rebase', '--abort'],
			['cherry-pick', '--abort'],
			['revert', '--abort'],
		]);
		expect(recordedOptions(0).network).not.toBe(true);
	});
});

describe('git:mergeBaseRef', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('返回两个 ref 的合并基哈希（首行 trim）', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'abc1234def\n' }));

		const resp = await handler('git:mergeBaseRef')(ctx, [{ a: 'feat', b: '@{u}' }, 'main']);

		expect(resp).toEqual({ ok: true, sha: 'abc1234def' });
		expect(recordedArgvs()).toEqual([['merge-base', 'feat', '@{u}']]);
		expect(recordedOptions(0).network).not.toBe(true);
	});

	it('非法 ref 在执行 git 前被拒绝', async () => {
		await expect(handler('git:mergeBaseRef')(ctx, [{ a: '-x', b: 'main' }])).rejects.toThrow();
		await expect(handler('git:mergeBaseRef')(ctx, [{ a: 'main', b: 'a..b' }])).rejects.toThrow();
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('无共同祖先时返回 no-merge-base 结构化错误码', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, exitCode: 1, stdout: '', stderr: '' }));

		const resp = await handler('git:mergeBaseRef')(ctx, [{ a: 'a', b: 'b' }]);

		expect(resp).toMatchObject({ ok: false, code: 'no-merge-base' });
	});

	it('其他 git 失败（如无上游）透传原始失败响应', async () => {
		runGitMock.mockResolvedValueOnce(
			mkRun({ ok: false, exitCode: 128, stdout: '', stderr: 'fatal: no upstream' }),
		);

		const resp = await handler('git:mergeBaseRef')(ctx, [{ a: 'a', b: '@{u}' }]);

		expect(resp).toMatchObject({ ok: false });
		expect(resp.code).toBeUndefined();
	});
});

describe('入参安全与 rootKey 传播', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('非法分支/ref 在执行 git 前被拒绝', async () => {
		const cases: Array<{ action: string; args: GitActionArgs }> = [
			{ action: 'git:merge', args: [{ ref: '--force' }, 'main'] },
			{ action: 'git:rebase', args: [{ ref: 'a..b' }, 'main'] },
			{ action: 'git:deleteRemoteBranch', args: [{ remote: 'origin', branch: '-x' }, 'main'] },
			{ action: 'git:pushTo', args: [{ remote: '-origin' }, 'main'] },
			{ action: 'git:setBranchUpstream', args: [{ remote: 'origin' }, 'main'] },
		];

		for (const item of cases) {
			await expect(handler(item.action)(ctx, item.args)).rejects.toThrow();
		}
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('末位 rootKey 入参传播到 runGit 选项', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:merge')(ctx, [{ ref: 'main' }, 'folder-2']);

		expect(recordedOptions(0).rootKey).toBe('folder-2');
	});

	it('未提供 rootKey 入参时回退上下文 rootKey', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));

		await handler('git:merge')(ctx, [{ ref: 'main' }]);

		expect(recordedOptions(0).rootKey).toBe('main');
	});
});
