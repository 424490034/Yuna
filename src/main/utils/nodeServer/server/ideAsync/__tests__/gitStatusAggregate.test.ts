/**
 * git:statusAggregate 契约测试（mock runGit）。
 *
 * 覆盖：一次 status 内同时取分支/上游/领先落后、分支列表可选、操作状态零 spawn 探测、
 * 瘦身响应（不含 lines/pathStatus/changedPaths）、spawn 数量收敛、失败与未知根回退。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 gitRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	getYunaWindowById: jest.fn(() => null),
	broadcastToYunaWindows: jest.fn(),
}));

jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
	catalogPromptText: jest.fn(() => ''),
	readAgentSettingsSnapshot: jest.fn(() => ({})),
	resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
}));

jest.mock('../gitRunCore', () => ({
	runGit: jest.fn(),
	readableError: (stderr: string) => String(stderr ?? '').trim(),
	abortGitRun: jest.fn(),
}));

import gitRpc from '../gitRpc';
import { runGit, type GitRunResult } from '../gitRunCore';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

const runGitMock = runGit as jest.MockedFunction<typeof runGit>;

type Props = Parameters<typeof gitRpc>[0];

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

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
	return {
		requestBody: { body: { action, args } },
	} as unknown as Props;
}

/** 工作区序号（每个用例唯一根，避免探测缓存串味） */
let workspaceSeq = 0;
/** 当前用例的仓库顶层（= 工作区根） */
let currentRoot = '';
/** 当前用例 rev-parse 返回的 git 目录（默认 .git 拼接路径） */
let currentGitDir = '';
/** status 输出（含分支头 + NUL 记录） */
let statusStdout = '';
/** status 是否失败 */
let statusFails = false;
/** 分支列表输出 */
let branchesStdout = '';
/** 实际执行的 git 参数记录 */
let gitCalls: string[][] = [];

/** 设置当前用例工作区根 */
function useWorkspace(): void {
	workspaceSeq += 1;
	currentRoot = `D:/fake-ws/aggregate-${workspaceSeq}`;
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: currentRoot,
		recents: [currentRoot],
		refsByProject: {},
		untitledConfigPath: null,
	});
}

beforeEach(() => {
	useWorkspace();
	currentGitDir = `${currentRoot}/.git`;
	// info 缺省：分支 main 领先 1、一个暂存一个工作区修改、一个未跟踪
	statusStdout = [
		'## main...origin/main [ahead 1, behind 2]',
		'M  staged.txt',
		' M work.txt',
		'?? untracked.txt',
	].join('\0');
	statusFails = false;
	branchesStdout = '* main\n  dev\n  feature/x\n';
	gitCalls = [];
	runGitMock.mockReset();
	runGitMock.mockImplementation(async (cwd: string, args: string[]) => {
		gitCalls.push([...args]);
		if (args.includes('--show-toplevel')) {
			return mkRun({ stdout: `${cwd}\n${currentGitDir}\n` });
		}
		if (args[0] === 'status') {
			return statusFails
				? mkRun({ ok: false, stdout: '', stderr: 'fatal: index locked', exitCode: 128 })
				: mkRun({ stdout: statusStdout });
		}
		if (args.includes('branch') && args.includes('--list')) {
			return mkRun({ stdout: branchesStdout });
		}
		return mkRun({});
	});
});

afterAll(() => {
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
});

describe('git:statusAggregate 聚合', () => {
	it('一次 status 同时返回分支/同步/分区，且响应不含冗余字段', async () => {
		const r = await gitRpc(makeProps('git:statusAggregate', [{ statusLimit: 10000 }]));
		expect(r).toMatchObject({
			ok: true,
			aggregated: true,
			isRepo: true,
			branch: 'main',
			sync: { branch: 'main', hasUpstream: true, ahead: 1, behind: 2 },
			repoState: 'none',
		});
		expect(r.stagedRels).toEqual(['staged.txt']);
		expect(r.unstagedRels).toEqual(['work.txt']);
		expect(r.untrackedRels).toEqual(['untracked.txt']);
		expect(r.branches).toEqual(['main', 'dev', 'feature/x']);
		// info 瘦身：不再重复 lines/pathStatus/changedPaths
		expect(r.lines).toBeUndefined();
		expect(r.pathStatus).toBeUndefined();
		expect(r.changedPaths).toBeUndefined();
		expect((r.entries as unknown[]).length).toBe(3);
	});

	it('spawn 收敛：probe + status + 分支列表 = 3，且 status 带 --branch', async () => {
		await gitRpc(makeProps('git:statusAggregate', [{}]));
		expect(gitCalls.length).toBe(3);
		const statusCall = gitCalls.find((args) => args[0] === 'status');
		expect(statusCall).toContain('--branch');
		expect(statusCall).toContain('-z');
	});

	it('includeBranches=false 时跳过分支列表 spawn（参考根只读场景）', async () => {
		await gitRpc(makeProps('git:statusAggregate', [{}, 'main', false]));
		expect(gitCalls.length).toBe(2);
		expect(gitCalls.some((args) => args.includes('--list'))).toBe(false);
	});

	it('进行中操作状态由 git 目录标记零 spawn 探测', async () => {
		const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'git-aggregate-state-'));
		try {
			await fs.writeFile(path.join(tmp, 'MERGE_HEAD'), 'abc\n');
			currentGitDir = tmp.replace(/\\/g, '/');
			const r = await gitRpc(makeProps('git:statusAggregate', [{}]));
			expect(r.repoState).toBe('merge');
		} finally {
			await fs.rm(tmp, { recursive: true, force: true });
		}
	});

	it('status 失败时返回 aggregated 失败响应（渲染层不回退旧接口）', async () => {
		statusFails = true;
		const r = await gitRpc(makeProps('git:statusAggregate', [{}]));
		expect(r).toMatchObject({
			ok: false,
			aggregated: true,
			error: 'fatal: index locked',
		});
	});

	it('未知 rootKey 返回 unknown-root 且保留 aggregated 标记', async () => {
		const r = await gitRpc(makeProps('git:statusAggregate', [{}, 'd:/nowhere', false]));
		expect(r).toMatchObject({ ok: false, aggregated: true, error: 'unknown-root' });
	});
});
