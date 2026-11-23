/**
 * git:diffPreviews 路径域测试（mock runGit）。
 *
 * 覆盖：按请求路径 pathspec 拉取（不再全仓 diff）、非法路径空预览且不入 pathspec、
 * 大批次 pathspec 分批、二进制占位、diff 失败回退空预览。
 */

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

/** 构造完整 GitRunResult */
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
	return { requestBody: { body: { action, args } } } as unknown as Props;
}

/** 工作区序号 */
let workspaceSeq = 0;
/** 当前工作区根 */
let currentRoot = '';
/** diff 输出回调（按 pathspec 批次生成文本） */
let diffHandler: (pathspecs: string[]) => GitRunResult = () => mkRun({ stdout: '' });
/** 记录的 diff 调用 pathspec 批次 */
let diffBatches: string[][] = [];

/** 设置唯一工作区根 */
function useWorkspace(): void {
	workspaceSeq += 1;
	currentRoot = `D:/fake-ws/diffscope-${workspaceSeq}`;
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: currentRoot,
		recents: [currentRoot],
		refsByProject: {},
		untitledConfigPath: null,
	});
}

beforeEach(() => {
	useWorkspace();
	diffBatches = [];
	diffHandler = () => mkRun({ stdout: '' });
	runGitMock.mockReset();
	runGitMock.mockImplementation(async (cwd: string, args: string[]) => {
		if (args.includes('--show-toplevel')) {
			return mkRun({ stdout: `${cwd}\n${cwd}/.git\n` });
		}
		if (args[0] === 'diff') {
			const sep = args.indexOf('--');
			const rawPathspecs = sep >= 0 ? args.slice(sep + 1) : [];
			diffBatches.push(rawPathspecs);
			// info 剥离 literal 魔法前缀，仅用真实路径生成 diff 文本
			const pathspecs = rawPathspecs.map((p) => p.replace(/^:\(literal\)/, ''));
			return diffHandler(pathspecs);
		}
		return mkRun({});
	});
});

afterAll(() => {
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
});

/** 单文件 unified diff 文本 */
function oneFileDiff(file: string): string {
	return [
		`diff --git a/${file} b/${file}`,
		`--- a/${file}`,
		`+++ b/${file}`,
		'@@ -1 +1,2 @@',
		'-old',
		'+new',
		'+extra',
	].join('\n');
}

describe('git:diffPreviews 路径域', () => {
	it('仅对请求路径做 pathspec 拉取（不全仓 diff）', async () => {
		diffHandler = (pathspecs) => mkRun({ stdout: pathspecs.map(oneFileDiff).join('\n') });
		const r = await gitRpc(makeProps('git:diffPreviews', [['a.ts']]));
		expect(r.ok).toBe(true);
		expect(diffBatches).toEqual([[':(literal)a.ts']]);
		const preview = (r.previews as Record<string, { diff: string; additions: number; deletions: number }>)['a.ts'];
		expect(preview?.additions).toBe(2);
		expect(preview?.deletions).toBe(1);
	});

	it('非法/越界路径返回空预览且不进入 pathspec', async () => {
		const r = await gitRpc(makeProps('git:diffPreviews', [['../evil.ts', '-rf']]));
		expect(r.ok).toBe(true);
		expect(diffBatches).toEqual([]);
		const previews = r.previews as Record<string, { diff: string; isBinary: boolean }>;
		expect(previews['../evil.ts']).toEqual({ diff: '', isBinary: false, additions: 0, deletions: 0 });
		expect(previews['-rf']).toEqual({ diff: '', isBinary: false, additions: 0, deletions: 0 });
	});

	it('大批次 pathspec 按 64 条分批，单批不超限', async () => {
		const paths = Array.from({ length: 130 }, (_, i) => `dir/file-${i}.ts`);
		diffHandler = (pathspecs) => mkRun({ stdout: pathspecs.map(oneFileDiff).join('\n') });
		await gitRpc(makeProps('git:diffPreviews', [paths]));
		expect(diffBatches.length).toBe(3);
		expect(diffBatches.every((batch) => batch.length <= 64)).toBe(true);
		expect(diffBatches.flat().length).toBe(130);
	});

	it('二进制块返回占位预览', async () => {
		diffHandler = (pathspecs) =>
			mkRun({
				stdout: pathspecs
					.map(
						(file) =>
							`diff --git a/${file} b/${file}\nBinary files a/${file} and b/${file} differ\n`
					)
					.join('\n'),
			});
		const r = await gitRpc(makeProps('git:diffPreviews', [['logo.png']]));
		const preview = (r.previews as Record<string, { diff: string; isBinary: boolean }>)['logo.png'];
		expect(preview).toMatchObject({ isBinary: true, diff: 'Binary file not shown.' });
	});

	it('diff 命令失败时回退空预览且不抛错', async () => {
		diffHandler = () => mkRun({ ok: false, stderr: 'boom', exitCode: 128 });
		const r = await gitRpc(makeProps('git:diffPreviews', [['x.ts']]));
		expect(r.ok).toBe(true);
		expect((r.previews as Record<string, { diff: string }>)['x.ts']?.diff).toBe('');
	});
});
