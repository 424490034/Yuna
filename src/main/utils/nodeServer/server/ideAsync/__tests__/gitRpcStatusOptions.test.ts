/**
 * git:status 选项契约测试（mock runGit）。
 *
 * 覆盖：选项 → argv 映射（未跟踪展示方式 / 忽略子模块 / 重命名阈值）、
 * 旧签名 args[rootKey] 兼容、statusLimit 截断计数与缺省参数不变。
 */

import { runGit, type GitRunResult } from '../gitRunCore';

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

/** 本次用例捕获到的 status argv */
let statusArgv: string[] = [];
/** 各用例使用不同工作区根，避免仓库探测缓存串味 */
let workspaceSeq = 0;

beforeEach(() => {
	workspaceSeq += 1;
	const root = `D:/fake-ws/status-options-${workspaceSeq}`;
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root,
		recents: [root],
		refsByProject: {},
		untitledConfigPath: null,
	});
	statusArgv = [];
	runGitMock.mockReset();
	runGitMock.mockImplementation(async (cwd: string, args: string[]) => {
		if (args.includes('--show-toplevel')) {
			return mkRun({ stdout: `${cwd.replace(/\\/g, '/')}\n` });
		}
		if (args.includes('--abbrev-ref')) {
			return mkRun({ stdout: 'main\n' });
		}
		if (args[0] === 'status') {
			statusArgv = args;
			return mkRun({ stdout: [' M a.txt', 'M  b.txt', '?? c.txt', ' M d.txt'].join('\0') });
		}
		return mkRun({});
	});
});

afterAll(() => {
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
});

describe('git:status 默认参数', () => {
	it('缺省选项保持 status -z -uall 且不返回截断字段', async () => {
		const r = await gitRpc(makeProps('git:status', []));
		expect(r).toMatchObject({ ok: true, isRepo: true, branch: 'main' });
		expect(statusArgv).toEqual(['status', '-z', '-uall']);
		expect(r.truncated).toBeUndefined();
		expect(r.truncatedCount).toBeUndefined();
		expect(Array.isArray(r.entries)).toBe(true);
	});
});

describe('git:status 未跟踪展示方式', () => {
	it('hidden 传 -uno', async () => {
		await gitRpc(makeProps('git:status', [{ untrackedChanges: 'hidden' }]));
		expect(statusArgv).toEqual(['status', '-z', '-uno']);
	});

	it('mixed 与 separate 均传 -uall（分组由渲染层处理）', async () => {
		await gitRpc(makeProps('git:status', [{ untrackedChanges: 'mixed' }]));
		expect(statusArgv).toEqual(['status', '-z', '-uall']);
		await gitRpc(makeProps('git:status', [{ untrackedChanges: 'separate' }]));
		expect(statusArgv).toEqual(['status', '-z', '-uall']);
	});
});

describe('git:status 忽略子模块', () => {
	it('ignoreSubmodules 缺省模式为 all', async () => {
		await gitRpc(makeProps('git:status', [{ ignoreSubmodules: true }]));
		expect(statusArgv).toContain('--ignore-submodules=all');
	});

	it('ignoreSubmodulesMode 生效', async () => {
		await gitRpc(makeProps('git:status', [{ ignoreSubmodules: true, ignoreSubmodulesMode: 'dirty' }]));
		expect(statusArgv).toContain('--ignore-submodules=dirty');
	});

	it('未开启 ignoreSubmodules 时不追加子模块参数', async () => {
		await gitRpc(makeProps('git:status', [{ ignoreSubmodulesMode: 'dirty' }]));
		expect(statusArgv.some((arg) => arg.startsWith('--ignore-submodules'))).toBe(false);
	});
});

describe('git:status 重命名选项', () => {
	it('similarityThreshold 大于 0 时传 --find-renames', async () => {
		await gitRpc(makeProps('git:status', [{ similarityThreshold: 60 }]));
		expect(statusArgv).toContain('--find-renames=60%');
	});

	it('renamed 为假时传 --no-renames 且不追加阈值', async () => {
		await gitRpc(makeProps('git:status', [{ renamed: false, similarityThreshold: 60 }]));
		expect(statusArgv).toContain('--no-renames');
		expect(statusArgv.some((arg) => arg.startsWith('--find-renames'))).toBe(false);
	});

	it('renamed 为真且无阈值时启用默认重命名检测', async () => {
		await gitRpc(makeProps('git:status', [{ renamed: true }]));
		expect(statusArgv).toContain('--find-renames');
	});
});

describe('git:status 旧签名兼容', () => {
	it('args[0] 为字符串时按 rootKey 处理并使用缺省选项', async () => {
		const r = await gitRpc(makeProps('git:status', ['main']));
		expect(r).toMatchObject({ ok: true });
		expect(statusArgv).toEqual(['status', '-z', '-uall']);
	});
});

describe('git:status statusLimit 截断', () => {
	it('超出上限时截断条目并回报丢弃数量', async () => {
		const r = await gitRpc(makeProps('git:status', [{ statusLimit: 2 }]));
		expect(r).toMatchObject({ ok: true, truncated: true, truncatedCount: 2 });
		expect((r.entries as unknown[]).length).toBe(2);
		expect((r.changedPaths as string[]).length).toBe(2);
		expect((r.unstagedRels as string[]).length).toBeLessThanOrEqual(2);
		expect(Object.keys(r.pathStatus as Record<string, unknown>).length).toBe(2);
		expect((r.lines as string[]).length).toBe(2);
	});

	it('上限不低于条目数时不标记截断', async () => {
		const r = await gitRpc(makeProps('git:status', [{ statusLimit: 10 }]));
		expect(r.truncated).toBeUndefined();
		expect((r.entries as unknown[]).length).toBe(4);
	});
});
