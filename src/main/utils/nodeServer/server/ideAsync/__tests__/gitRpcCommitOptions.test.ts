/**
 * git:commit 提交选项契约测试（noVerify / all / amend / signoff）。
 *
 * 覆盖渲染层提交动作下拉的四个一次性动作在真实临时仓库里的行为：
 * - noVerify：跳过提交钩子校验（pre-commit 失败也能提交成功）
 * - all：提交全部（未暂存改动 + 未跟踪文件 + 删除一并进入本次提交）
 * - amend：修补上次提交（消息为空时沿用原信息）
 * - signoff：提交信息追加 Signed-off-by 署名行
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// info 必须先于 gitRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

jest.setTimeout(30000);

// info 隔离重依赖链：gitRpc→workspaceRpc→yunaAppWindow→main.ts→openclaw 会拉起整个主进程（jest 下不可加载）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	getYunaWindowById: jest.fn(() => null),
	broadcastToYunaWindows: jest.fn(),
}));
// info 隔离重依赖链：ideChatService→LspService 依赖主进程侧服务，本测试仅消费 git 提交能力
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
	catalogPromptText: jest.fn(() => ''),
	readAgentSettingsSnapshot: jest.fn(() => ({})),
	resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
}));
jest.mock('../../../../aiRuntime/ide/lsp/LspService', () => ({
	lspService: { syncDocument: jest.fn(() => Promise.resolve()), warm: jest.fn(() => Promise.resolve()) },
}));

import gitRpc from '../gitRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

const execFileAsync = promisify(execFile);

type Props = Parameters<typeof gitRpc>[0];

/** 临时主根（非 git 目录，仅作 workspaceStore 的宿主） */
let mainRoot = '';
/** 被测仓库（独立 git 仓库，配置了提交身份） */
let repoRoot = '';
/** 被测仓库的 rootKey（规范化路径键） */
let repoKey = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
	return {
		requestBody: { body: { action, args } },
	} as unknown as Props;
}

/** 读取某次提交实际包含的文件列表 */
async function filesInHead(repo: string): Promise<string[]> {
	const r = await execFileAsync('git', ['show', '--name-only', '--pretty=format:', 'HEAD'], { cwd: repo });
	return r.stdout
		.split('\n')
		.map((s) => s.trim())
		.filter(Boolean);
}

/** 读取当前提交信息全文 */
async function headMessage(repo: string): Promise<string> {
	const r = await execFileAsync('git', ['log', '-1', '--pretty=%B'], { cwd: repo });
	return r.stdout.trim();
}

/** 读取当前提交信息行 */
async function headSubject(repo: string): Promise<string> {
	const r = await execFileAsync('git', ['log', '-1', '--pretty=%s'], { cwd: repo });
	return r.stdout.trim();
}

/** 写入会失败的 pre-commit 钩子（用于验证 noVerify 是否生效） */
async function writeFailingHook(repo: string): Promise<void> {
	const hookPath = path.join(repo, '.git', 'hooks', 'pre-commit');
	await fs.writeFile(hookPath, '#!/bin/sh\nexit 1\n', 'utf8');
	await fs.chmod(hookPath, 0o755);
}

/** 移除 pre-commit 钩子 */
async function removeHook(repo: string): Promise<void> {
	await fs.rm(path.join(repo, '.git', 'hooks', 'pre-commit'), { force: true });
}

/** 读取工作区当前状态（变更文件列表；剥离 porcelain 状态前缀） */
async function changedPaths(repo: string): Promise<string[]> {
	const r = await execFileAsync('git', ['status', '--porcelain'], { cwd: repo });
	return r.stdout
		.split('\n')
		.map((s) => s.trim())
		.filter(Boolean)
		.map((s) => s.replace(/^..\s+/, ''));
}

beforeAll(async () => {
	const base = await fs.mkdtemp(path.join(os.tmpdir(), 'git-commit-options-'));
	mainRoot = path.join(base, 'main');
	repoRoot = path.join(base, 'repo');
	await fs.mkdir(mainRoot, { recursive: true });
	await fs.mkdir(repoRoot, { recursive: true });
	// info 提交身份与关签名仅作用于本临时仓库，不触碰全局 git 配置
	await execFileAsync('git', ['init', '-q'], { cwd: repoRoot });
	await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoRoot });
	await execFileAsync('git', ['config', 'user.name', 'tester'], { cwd: repoRoot });
	await execFileAsync('git', ['config', 'commit.gpgsign', 'false'], { cwd: repoRoot });
	repoKey = repoRoot.replace(/\\/g, '/').toLowerCase();
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: mainRoot,
		recents: [mainRoot],
		refsByProject: { [mainRoot.replace(/\\/g, '/').toLowerCase()]: [repoRoot] },
		untitledConfigPath: null,
	});
});

afterAll(async () => {
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
	await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('git:commit noVerify 选项', () => {
	it('pre-commit 钩子失败时，普通提交被拒绝（改动留在工作区）', async () => {
		await execFileAsync('git', ['commit', '-q', '--allow-empty', '-m', 'base'], { cwd: repoRoot });
		await fs.writeFile(path.join(repoRoot, 'a.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'a.txt'], { cwd: repoRoot });
		await writeFailingHook(repoRoot);

		const r = await gitRpc(makeProps('git:commit', ['feat: hooked', {}, repoKey]));
		expect(r.ok).toBe(false);
		// info 提交未发生：HEAD 仍是 base
		expect(await headSubject(repoRoot)).toBe('base');
		// info 改动仍留在暂存区（未丢失）
		expect(await changedPaths(repoRoot)).toContain('a.txt');
	});

	it('noVerify 为真时跳过钩子校验，提交成功', async () => {
		await writeFailingHook(repoRoot);
		const r = await gitRpc(makeProps('git:commit', ['feat: skip hook', { noVerify: true }, repoKey]));
		expect(r).toMatchObject({ ok: true });
		expect(await headSubject(repoRoot)).toBe('feat: skip hook');
		// info 提交后工作区干净
		expect(await changedPaths(repoRoot)).toEqual([]);
		await removeHook(repoRoot);
	});
});

describe('git:commit all 选项', () => {
	it('all 为真时，未暂存改动与未跟踪文件一并进入提交', async () => {
		await execFileAsync('git', ['commit', '-q', '--allow-empty', '-m', 'base2'], { cwd: repoRoot });
		await fs.writeFile(path.join(repoRoot, 'tracked.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'tracked.txt'], { cwd: repoRoot });
		await execFileAsync('git', ['commit', '-q', '-m', 'add tracked'], { cwd: repoRoot });
		// info 现在制造「已跟踪文件改动（未暂存）+ 未跟踪文件」
		await fs.writeFile(path.join(repoRoot, 'tracked.txt'), 'v2\n');
		await fs.writeFile(path.join(repoRoot, 'fresh.txt'), 'new\n');

		const r = await gitRpc(makeProps('git:commit', ['feat: commit all', { all: true }, repoKey]));
		expect(r).toMatchObject({ ok: true });
		const files = await filesInHead(repoRoot);
		expect(files).toEqual(expect.arrayContaining(['tracked.txt', 'fresh.txt']));
		// info 提交后工作区干净
		expect(await changedPaths(repoRoot)).toEqual([]);
	});

	it('all 为假时，未暂存改动不进入提交（仅提交暂存区）', async () => {
		await execFileAsync('git', ['commit', '-q', '--allow-empty', '-m', 'base3'], { cwd: repoRoot });
		await fs.writeFile(path.join(repoRoot, 'staged.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'staged.txt'], { cwd: repoRoot });
		await fs.writeFile(path.join(repoRoot, 'unstaged.txt'), 'v1\n');

		const r = await gitRpc(makeProps('git:commit', ['fix: staged only', {}, repoKey]));
		expect(r).toMatchObject({ ok: true });
		const files = await filesInHead(repoRoot);
		expect(files).toEqual(['staged.txt']);
		expect(files).not.toContain('unstaged.txt');
		// info 未暂存文件仍留在工作区
		expect(await changedPaths(repoRoot)).toContain('unstaged.txt');
	});
});

describe('git:commit signoff 选项', () => {
	it('signoff 为真时提交信息追加 Signed-off-by 署名行', async () => {
		// info 前置：制造一份待提交内容（无变更时 git 会拒绝空提交）
		await fs.writeFile(path.join(repoRoot, 'signed.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'signed.txt'], { cwd: repoRoot });
		const r = await gitRpc(makeProps('git:commit', ['feat: signed', { signoff: true }, repoKey]));
		expect(r).toMatchObject({ ok: true });
		expect(await headMessage(repoRoot)).toContain('Signed-off-by:');
	});
});

describe('git:commit amend 选项', () => {
	it('amend 为真且消息为空时沿用原提交信息', async () => {
		// info 前置：建立一份有内容的提交（空提交被 amend 会导致提交变空而失败）
		await fs.writeFile(path.join(repoRoot, 'amend.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'amend.txt'], { cwd: repoRoot });
		await execFileAsync('git', ['commit', '-q', '-m', 'original subject'], { cwd: repoRoot });
		const before = await headSubject(repoRoot);
		const r = await gitRpc(makeProps('git:commit', ['', { amend: true }, repoKey]));
		expect(r).toMatchObject({ ok: true });
		expect(await headSubject(repoRoot)).toBe(before);
	});

	it('amend 为真且消息非空时替换原提交信息', async () => {
		await fs.writeFile(path.join(repoRoot, 'amend2.txt'), 'v1\n');
		await execFileAsync('git', ['add', 'amend2.txt'], { cwd: repoRoot });
		await execFileAsync('git', ['commit', '-q', '-m', 'old subject'], { cwd: repoRoot });
		const r = await gitRpc(makeProps('git:commit', ['new subject', { amend: true }, repoKey]));
		expect(r).toMatchObject({ ok: true });
		expect(await headSubject(repoRoot)).toBe('new subject');
	});
});
