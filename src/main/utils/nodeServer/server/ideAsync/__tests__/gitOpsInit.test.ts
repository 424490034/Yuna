/**
 * git:initializeRepository 测试（mock runGit）。
 *
 * 覆盖：目录校验、已有仓库短路、init argv（network false）、
 * 分支短名回报与缺省空串、rootKey 透传、注册表登记。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runGit, type GitRunResult } from '../gitRunCore';
import { gitOpsInitHandlers } from '../gitOpsInit';
import { isExtendedGitAction } from '../gitOpsRegistry';
import type { GitActionContext } from '../gitActionKit';

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
	abortGitRun: jest.fn(),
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

/** 临时目录（其中的子目录作为待初始化仓库） */
let baseDir = '';

beforeAll(async () => {
	baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'git-init-'));
});

afterAll(async () => {
	await fs.rm(baseDir, { recursive: true, force: true });
});

beforeEach(() => {
	runGitMock.mockReset();
});

/** 取第 index 次 runGit 调用 */
function callAt(index: number): { cwd: string; args: string[]; options: unknown } {
	const call = runGitMock.mock.calls[index];
	if (!call) {
		throw new Error(`missing runGit call: ${index}`);
	}
	return { cwd: call[0], args: call[1], options: call[2] };
}

describe('git:initializeRepository', () => {
	it('注册表已登记该 action', () => {
		expect(isExtendedGitAction('git:initializeRepository')).toBe(true);
	});

	it('目录不存在时返回 invalid-path 且不执行 git', async () => {
		const ctx: GitActionContext = {
			cwd: path.join(baseDir, 'missing'),
			topLevel: path.join(baseDir, 'missing'),
			rootKey: 'main',
		};
		const resp = await gitOpsInitHandlers['git:initializeRepository'](ctx, []);
		expect(resp).toMatchObject({ ok: false, error: 'invalid-path' });
		expect(runGitMock).not.toHaveBeenCalled();
	});

	it('已是仓库时短路为 already-a-repository，不执行 init', async () => {
		const repo = path.join(baseDir, 'existing');
		await fs.mkdir(repo, { recursive: true });
		runGitMock.mockResolvedValueOnce(mkRun({ stdout: '.git\n' }));
		const resp = await gitOpsInitHandlers['git:initializeRepository'](
			{ cwd: repo, topLevel: repo, rootKey: 'main' },
			[],
		);
		expect(resp).toMatchObject({ ok: false, error: 'already-a-repository' });
		expect(runGitMock).toHaveBeenCalledTimes(1);
		expect(callAt(0).args).toEqual(['rev-parse', '--git-dir']);
	});

	it('初始化成功：init 不联网、回报 symbolic-ref 分支短名', async () => {
		const repo = path.join(baseDir, 'fresh');
		await fs.mkdir(repo, { recursive: true });
		runGitMock
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: not a git repository' }))
			.mockResolvedValueOnce(mkRun({ stdout: 'Initialized empty Git repository' }))
			.mockResolvedValueOnce(mkRun({ stdout: 'trunk\n' }));
		const resp = await gitOpsInitHandlers['git:initializeRepository'](
			{ cwd: repo, topLevel: repo, rootKey: 'main' },
			[],
		);
		expect(resp).toEqual({ ok: true, branch: 'trunk' });
		const initCall = callAt(1);
		expect(initCall.cwd).toBe(repo);
		expect(initCall.args).toEqual(['init']);
		expect(initCall.options).toMatchObject({ network: false, rootKey: 'main' });
		expect(callAt(2).args).toEqual(['symbolic-ref', '--short', 'HEAD']);
	});

	it('首次提交前 symbolic-ref 失败时分支回报空串', async () => {
		const repo = path.join(baseDir, 'unborn');
		await fs.mkdir(repo, { recursive: true });
		runGitMock
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: not a git repository' }))
			.mockResolvedValueOnce(mkRun({}))
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: ref HEAD is not a symbolic ref' }));
		const resp = await gitOpsInitHandlers['git:initializeRepository'](
			{ cwd: repo, topLevel: repo, rootKey: 'main' },
			[],
		);
		expect(resp).toEqual({ ok: true, branch: '' });
	});

	it('init 失败时返回统一失败响应', async () => {
		const repo = path.join(baseDir, 'broken');
		await fs.mkdir(repo, { recursive: true });
		runGitMock
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: not a git repository' }))
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: cannot init' }));
		const resp = await gitOpsInitHandlers['git:initializeRepository'](
			{ cwd: repo, topLevel: repo, rootKey: 'main' },
			[],
		);
		expect(resp.ok).toBe(false);
		expect(resp.detail).toBe('fatal: cannot init');
	});

	it('所有 git 调用透传 ctx.rootKey', async () => {
		const repo = path.join(baseDir, 'refkey');
		await fs.mkdir(repo, { recursive: true });
		runGitMock
			.mockResolvedValueOnce(mkRun({ ok: false, stderr: 'fatal: not a git repository' }))
			.mockResolvedValueOnce(mkRun({}))
			.mockResolvedValueOnce(mkRun({ stdout: 'main\n' }));
		await gitOpsInitHandlers['git:initializeRepository'](
			{ cwd: repo, topLevel: repo, rootKey: 'ref-key' },
			[],
		);
		for (let i = 0; i < 3; i += 1) {
			expect(callAt(i).options).toMatchObject({ rootKey: 'ref-key' });
		}
	});
});
