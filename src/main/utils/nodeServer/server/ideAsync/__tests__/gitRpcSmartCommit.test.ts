/**
 * gitRpc 智能提交（smart commit）契约测试。
 *
 * 覆盖渲染层在「暂存区为空」时发出的两次调用序列：git:stageAll → git:commit，
 * 断言该序列在真实临时仓库里确实把原先未暂存的改动一并提交（等价于 git add -A 后提交），
 * 并断言暂存区已有内容时 stageAll 不会把未暂存文件顺带提进来。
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

/** 智能提交被测仓库（独立 git 仓库，配置了提交身份） */
let smartRoot = '';

/** 智能提交仓库的 rootKey（规范化路径键） */
let smartKey = '';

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

/** 读取某次提交的信息行 */
async function headSubject(repo: string): Promise<string> {
  const r = await execFileAsync('git', ['log', '-1', '--pretty=%s'], { cwd: repo });
  return r.stdout.trim();
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'git-smart-commit-'));
  mainRoot = path.join(base, 'main');
  smartRoot = path.join(base, 'smart');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(smartRoot, { recursive: true });
  // info 提交身份与关签名仅作用于本临时仓库，不触碰全局 git 配置
  await execFileAsync('git', ['init', '-q'], { cwd: smartRoot });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: smartRoot });
  await execFileAsync('git', ['config', 'user.name', 'tester'], { cwd: smartRoot });
  await execFileAsync('git', ['config', 'commit.gpgsign', 'false'], { cwd: smartRoot });
  smartKey = smartRoot.replace(/\\/g, '/').toLowerCase();
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: { [mainRoot.replace(/\\/g, '/').toLowerCase()]: [smartRoot] },
    untitledConfigPath: null,
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('git:stageAll → git:commit 智能提交序列', () => {
  it('暂存区为空时先全量暂存再提交，未暂存与未跟踪改动一并进入提交', async () => {
    // info 前置：一次空提交建立 HEAD，随后制造「已跟踪文件改动 + 全新未跟踪文件」
    await execFileAsync('git', ['commit', '-q', '--allow-empty', '-m', 'base'], { cwd: smartRoot });
    await fs.writeFile(path.join(smartRoot, 'tracked.txt'), 'v1\n');
    await execFileAsync('git', ['add', 'tracked.txt'], { cwd: smartRoot });
    await execFileAsync('git', ['commit', '-q', '-m', 'add tracked'], { cwd: smartRoot });
    // info 现在改 tracked.txt（未暂存）并新建 untracked.txt（未跟踪）
    await fs.writeFile(path.join(smartRoot, 'tracked.txt'), 'v2\n');
    await fs.writeFile(path.join(smartRoot, 'untracked.txt'), 'new\n');

    // info 前置断言：暂存区确实为空（这正是渲染层判定需要自动暂存的前提）
    const before = await gitRpc(makeProps('git:hasStaged', [smartKey]));
    expect(before).toMatchObject({ ok: true, hasStaged: false });

    // info 渲染层实际发出的调用序列
    expect(await gitRpc(makeProps('git:stageAll', [smartKey]))).toMatchObject({ ok: true });
    expect(await gitRpc(makeProps('git:commit', ['feat: smart commit', {}, smartKey]))).toMatchObject({ ok: true });

    // info 断言提交结果：两个文件都在这次提交里，且信息行正确
    const files = await filesInHead(smartRoot);
    expect(files).toEqual(expect.arrayContaining(['tracked.txt', 'untracked.txt']));
    expect(await headSubject(smartRoot)).toBe('feat: smart commit');
    // info 提交后工作区干净，不再残留未暂存改动
    const after = await gitRpc(makeProps('git:statusForRoot', [smartKey]));
    expect(after.changedPaths).toEqual([]);
  });

  it('暂存区已有内容时只提交已暂存文件（不触发自动全量暂存）', async () => {
    // info 前置：制造两个改动，只暂存其中一个
    await fs.writeFile(path.join(smartRoot, 'tracked.txt'), 'v3\n');
    await fs.writeFile(path.join(smartRoot, 'untracked.txt'), 'new2\n');
    await execFileAsync('git', ['add', 'tracked.txt'], { cwd: smartRoot });

    // info 渲染层在暂存区非空时只发 git:commit，不发 git:stageAll
    expect(await gitRpc(makeProps('git:commit', ['fix: staged only', {}, smartKey]))).toMatchObject({ ok: true });

    // info 断言只有已暂存文件进入提交，未暂存文件仍留在工作区
    const files = await filesInHead(smartRoot);
    expect(files).toEqual(['tracked.txt']);
    expect(files).not.toContain('untracked.txt');
    const after = await gitRpc(makeProps('git:statusForRoot', [smartKey]));
    expect(after.changedPaths).toContain('untracked.txt');
  });
});
