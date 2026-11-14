/**
 * gitOpsWorkspace 测试 — 工作树 / 子模块 / 文件历史 / reflog 扩展 action。
 *
 * 覆盖 porcelain 与 status 解析、argv 组装、路径与引用安全校验、次数收敛与 rootKey 透传。
 */

import { runGit, type GitRunResult } from '../gitRunCore';
import { gitOpsWorkspaceHandlers } from '../gitOpsWorkspace';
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

/** 测试上下文（工作区即仓库根） */
const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

/** 按 action 名取得已注册处理器 */
function handler(action: string) {
	const fn = gitOpsWorkspaceHandlers[action];
	if (!fn) {
		throw new Error(`missing handler: ${action}`);
	}
	return fn;
}

/** 取第 index 次 runGit 调用的参数数组 */
function argvOf(index = 0): string[] {
	return runGitMock.mock.calls[index]?.[1] ?? [];
}

describe('git:worktreeList', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析普通分支 / detached+locked / prunable 三类条目', async () => {
		const porcelain = [
			'worktree D:/repo',
			'HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
			'branch refs/heads/main',
			'',
			'worktree D:/repo-detached',
			'HEAD bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
			'detached',
			'locked reason why',
			'',
			'worktree D:/repo-gone',
			'HEAD cccccccccccccccccccccccccccccccccccccccc',
			'branch refs/heads/feature/x',
			'prunable gitdir file points to non-existent location',
			'',
			'worktree D:/repo.git',
			'HEAD dddddddddddddddddddddddddddddddddddddddd',
			'bare',
		].join('\n');
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: porcelain }));

		const resp = await handler('git:worktreeList')(ctx, []);

		expect(resp.ok).toBe(true);
		expect(resp.worktrees).toEqual([
			{
				path: 'D:/repo',
				head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
				branch: 'main',
				bare: false,
				detached: false,
				locked: false,
				prunable: false,
			},
			{
				path: 'D:/repo-detached',
				head: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
				branch: '',
				bare: false,
				detached: true,
				locked: true,
				prunable: false,
			},
			{
				path: 'D:/repo-gone',
				head: 'cccccccccccccccccccccccccccccccccccccccc',
				branch: 'feature/x',
				bare: false,
				detached: false,
				locked: false,
				prunable: true,
			},
			{
				path: 'D:/repo.git',
				head: 'dddddddddddddddddddddddddddddddddddddddd',
				branch: '',
				bare: true,
				detached: false,
				locked: false,
				prunable: false,
			},
		]);
		expect(argvOf()).toEqual(['worktree', 'list', '--porcelain']);
	});

	it('空输出返回空数组，空行之外的孤立字段不产生条目', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'HEAD orphan\nbranch refs/heads/x\n' }));
		const orphan = await handler('git:worktreeList')(ctx, []);
		expect(orphan.worktrees).toEqual([]);

		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));
		const empty = await handler('git:worktreeList')(ctx, []);
		expect(empty.worktrees).toEqual([]);
	});

	it('命令失败时透传失败响应', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: not a git repository' }));
		const resp = await handler('git:worktreeList')(ctx, []);
		expect(resp.ok).toBe(false);
		expect(resp.worktrees).toBeUndefined();
	});
});

describe('git:worktreeAdd', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('仅路径：worktree add <path>', async () => {
		const resp = await handler('git:worktreeAdd')(ctx, [{ path: 'D:/wt/x' }]);
		expect(resp.ok).toBe(true);
		expect(argvOf()).toEqual(['worktree', 'add', 'D:/wt/x']);
	});

	it('createBranch：-b <branch> <path> 顺序', async () => {
		await handler('git:worktreeAdd')(ctx, [
			{ path: 'D:/wt/x', branch: 'feature/x', createBranch: true },
		]);
		expect(argvOf()).toEqual(['worktree', 'add', '-b', 'feature/x', 'D:/wt/x']);
	});

	it('startPoint 追加在路径之后', async () => {
		await handler('git:worktreeAdd')(ctx, [
			{ path: 'D:/wt/x', branch: 'topic', createBranch: true, startPoint: 'origin/main' },
		]);
		expect(argvOf()).toEqual(['worktree', 'add', '-b', 'topic', 'D:/wt/x', 'origin/main']);
	});

	it('createBranch 缺分支名返回 invalid-branch 且不执行命令', async () => {
		const resp = await handler('git:worktreeAdd')(ctx, [{ path: 'D:/wt/x', createBranch: true }]);
		expect(resp).toEqual({ ok: false, error: 'invalid-branch' });
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('相对路径与含 NUL 路径均返回 invalid-path', async () => {
		const relative = await handler('git:worktreeAdd')(ctx, [{ path: 'wt/x' }]);
		expect(relative).toEqual({ ok: false, error: 'invalid-path' });

		const nul = await handler('git:worktreeAdd')(ctx, [{ path: 'D:/wt/x\0y' }]);
		expect(nul).toEqual({ ok: false, error: 'invalid-path' });
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('非法分支名（- 开头）与非法起点（含 ..）各自返回对应错误码', async () => {
		const badBranch = await handler('git:worktreeAdd')(ctx, [
			{ path: 'D:/wt/x', branch: '-evil', createBranch: true },
		]);
		expect(badBranch).toEqual({ ok: false, error: 'invalid-branch' });

		const badStart = await handler('git:worktreeAdd')(ctx, [
			{ path: 'D:/wt/x', startPoint: 'a..b' },
		]);
		expect(badStart).toEqual({ ok: false, error: 'invalid-ref' });
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

describe('git:worktreeRemove', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('force 时插入 --force', async () => {
		await handler('git:worktreeRemove')(ctx, [{ path: 'D:/wt/x', force: true }]);
		expect(argvOf()).toEqual(['worktree', 'remove', '--force', 'D:/wt/x']);
	});

	it('非 force 时不带 --force', async () => {
		await handler('git:worktreeRemove')(ctx, [{ path: 'D:/wt/x' }]);
		expect(argvOf()).toEqual(['worktree', 'remove', 'D:/wt/x']);
	});

	it('相对路径返回 invalid-path 且不执行命令', async () => {
		const resp = await handler('git:worktreeRemove')(ctx, [{ path: 'wt/x' }]);
		expect(resp).toEqual({ ok: false, error: 'invalid-path' });
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

describe('git:submoduleList', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('解析四种状态并剥离版本描述', async () => {
		const stdout = [
			' 1111111111111111111111111111111111111111 a (v1.0)',
			'-2222222222222222222222222222222222222222 b',
			'+3333333333333333333333333333333333333333 c (v2)',
			'U4444444444444444444444444444444444444444 d',
		].join('\n');
		runGitMock.mockResolvedValueOnce(mkRun({ stdout }));

		const resp = await handler('git:submoduleList')(ctx, []);

		expect(resp.ok).toBe(true);
		expect(resp.submodules).toEqual([
			{ state: ' ', sha: '1111111111111111111111111111111111111111', path: 'a' },
			{ state: '-', sha: '2222222222222222222222222222222222222222', path: 'b' },
			{ state: '+', sha: '3333333333333333333333333333333333333333', path: 'c' },
			{ state: 'U', sha: '4444444444444444444444444444444444444444', path: 'd' },
		]);
		expect(argvOf()).toEqual(['submodule', 'status', '--recursive']);
	});

	it('非法行（状态字符未知 / sha 非 40 位）被跳过', async () => {
		const stdout = ['? 1111111111111111111111111111111111111111 x', ' abc123 y', ''].join('\n');
		runGitMock.mockResolvedValueOnce(mkRun({ stdout }));

		const resp = await handler('git:submoduleList')(ctx, []);

		expect(resp.submodules).toEqual([]);
	});
});

describe('git:submoduleInit', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('无路径：submodule init', async () => {
		await handler('git:submoduleInit')(ctx, [{}]);
		expect(argvOf()).toEqual(['submodule', 'init']);
	});

	it('带路径：以 -- 分隔', async () => {
		await handler('git:submoduleInit')(ctx, [{ path: 'vendor/lib' }]);
		expect(argvOf()).toEqual(['submodule', 'init', '--', 'vendor/lib']);
	});

	it('非法路径返回 invalid-path 且不执行命令', async () => {
		const resp = await handler('git:submoduleInit')(ctx, [{ path: '-rf' }]);
		expect(resp).toEqual({ ok: false, error: 'invalid-path' });
		expect(runGitMock).not.toHaveBeenCalled();
	});
});

describe('git:submoduleUpdate', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('全部开关按 --init/--recursive/--remote 顺序输出', async () => {
		await handler('git:submoduleUpdate')(ctx, [
			{ path: 'vendor/lib', init: true, recursive: true, remote: true },
		]);
		expect(argvOf()).toEqual([
			'submodule',
			'update',
			'--init',
			'--recursive',
			'--remote',
			'--',
			'vendor/lib',
		]);
	});

	it('无开关时仅子命令', async () => {
		await handler('git:submoduleUpdate')(ctx, [{}]);
		expect(argvOf()).toEqual(['submodule', 'update']);
	});

	it('仅 recursive 时只带 --recursive', async () => {
		await handler('git:submoduleUpdate')(ctx, [{ recursive: true }]);
		expect(argvOf()).toEqual(['submodule', 'update', '--recursive']);
	});
});

describe('git:submoduleSync', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('带路径：submodule sync -- <path>', async () => {
		await handler('git:submoduleSync')(ctx, [{ path: 'vendor/lib' }]);
		expect(argvOf()).toEqual(['submodule', 'sync', '--', 'vendor/lib']);
	});

	it('递归：submodule sync --recursive', async () => {
		await handler('git:submoduleSync')(ctx, [{ recursive: true }]);
		expect(argvOf()).toEqual(['submodule', 'sync', '--recursive']);
	});
});

describe('git:fileHistory', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('缺省条数 50，路径以 -- 分隔并映射到仓库视角', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));
		const resp = await handler('git:fileHistory')(ctx, [{ rel: 'src/a.ts' }]);

		expect(resp.ok).toBe(true);
		expect(argvOf()).toEqual([
			'log',
			'--follow',
			'--format=%H%x1f%an%x1f%aI%x1f%s',
			'--max-count=50',
			'--',
			'src/a.ts',
		]);
	});

	it('条数收敛：0 → 1，500 → 200，小数向下取整', async () => {
		runGitMock.mockResolvedValue(mkRun({ stdout: '' }));
		await handler('git:fileHistory')(ctx, [{ rel: 'a.ts', limit: 0 }]);
		expect(argvOf(0)).toContain('--max-count=1');

		await handler('git:fileHistory')(ctx, [{ rel: 'a.ts', limit: 500 }]);
		expect(argvOf(1)).toContain('--max-count=200');

		await handler('git:fileHistory')(ctx, [{ rel: 'a.ts', limit: 12.9 }]);
		expect(argvOf(2)).toContain('--max-count=12');
	});

	it('子目录工作区把相对路径映射为仓库相对路径', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '' }));
		const subCtx: GitActionContext = { cwd: 'D:/repo/pkg', topLevel: 'D:/repo', rootKey: 'main' };
		await handler('git:fileHistory')(subCtx, [{ rel: 'src/a.ts' }]);
		expect(argvOf()).toContain('pkg/src/a.ts');
	});

	it('非法路径（穿越 / 选项注入 / 空）均返回 invalid-path', async () => {
		const traversal = await handler('git:fileHistory')(ctx, [{ rel: '../etc/passwd' }]);
		expect(traversal).toEqual({ ok: false, error: 'invalid-path' });

		const inject = await handler('git:fileHistory')(ctx, [{ rel: '-rf' }]);
		expect(inject).toEqual({ ok: false, error: 'invalid-path' });

		const empty = await handler('git:fileHistory')(ctx, [{}]);
		expect(empty).toEqual({ ok: false, error: 'invalid-path' });
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('解析提交行并跳过坏行', async () => {
		const stdout = [
			'abc\x1fAlice\x1f2024-01-02T03:04:05+08:00\x1ffeat: add',
			'bad-line-without-separators',
			'def\x1fBob\x1f2024-02-03T04:05:06+08:00\x1ffix: bug\x1fextra',
			'',
		].join('\n');
		runGitMock.mockResolvedValueOnce(mkRun({ stdout }));

		const resp = await handler('git:fileHistory')(ctx, [{ rel: 'a.ts', limit: 5 }]);

		expect(resp.commits).toEqual([
			{
				hash: 'abc',
				author: 'Alice',
				date: '2024-01-02T03:04:05+08:00',
				subject: 'feat: add',
			},
			{
				hash: 'def',
				author: 'Bob',
				date: '2024-02-03T04:05:06+08:00',
				subject: 'fix: bug\x1fextra',
			},
		]);
	});
});

describe('git:reflog', () => {
	beforeEach(() => {
		runGitMock.mockReset();
	});

	it('缺省 50 条并解析选择器字段', async () => {
		const stdout = 'abc\x1fHEAD@{0}\x1fAlice\x1f2024-01-02T03:04:05+08:00\x1fcommit: feat: add';
		runGitMock.mockResolvedValueOnce(mkRun({ stdout }));

		const resp = await handler('git:reflog')(ctx, [{}]);

		expect(resp.ok).toBe(true);
		expect(resp.entries).toEqual([
			{
				hash: 'abc',
				selector: 'HEAD@{0}',
				author: 'Alice',
				date: '2024-01-02T03:04:05+08:00',
				subject: 'commit: feat: add',
			},
		]);
		expect(argvOf()).toEqual([
			'reflog',
			'--format=%H%x1f%gd%x1f%an%x1f%aI%x1f%gs',
			'--max-count=50',
		]);
	});

	it('条数收敛到上限 200 且坏行跳过', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: 'broken\n\n' }));

		const resp = await handler('git:reflog')(ctx, [{ limit: 1000 }]);

		expect(resp.entries).toEqual([]);
		expect(argvOf()).toContain('--max-count=200');
	});

	it('命令失败时透传失败响应', async () => {
		runGitMock.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: bad revision' }));
		const resp = await handler('git:reflog')(ctx, []);
		expect(resp.ok).toBe(false);
		expect(resp.entries).toBeUndefined();
	});
});

describe('rootKey 透传', () => {
	beforeEach(() => {
		runGitMock.mockReset();
		runGitMock.mockResolvedValue(mkRun({}));
	});

	it('读操作与写操作均把 rootKey 传给 runGit', async () => {
		const refCtx: GitActionContext = { cwd: 'D:/ref', topLevel: 'D:/ref', rootKey: 'ref-1' };

		await handler('git:worktreeList')(refCtx, []);
		await handler('git:submoduleList')(refCtx, []);
		await handler('git:worktreeRemove')(refCtx, [{ path: 'D:/wt/x' }]);
		await handler('git:submoduleUpdate')(refCtx, [{}]);

		expect(runGitMock).toHaveBeenCalledTimes(4);
		for (const call of runGitMock.mock.calls) {
			expect(call[2]).toMatchObject({ rootKey: 'ref-1' });
		}
	});
});
