/**
 * run_command 能力门控测试 — 能力关闭时参数不暴露、显式传入被拒绝。
 *
 * 覆盖：pty 能力关闭时显式传入 pty 被明确报错；后台化能力关闭时显式传入 async 被明确报错；
 * 能力开启时参数正常暴露在 schema 中。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// info 共享注册表：ideChatService 模块内单例与测试用例同源（factory 引用约定 mock 前缀）
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
	__esModule: true,
	...mockActualSubAgentCore,
	createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / LSP / 快照服务
jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
	dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
	createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
	ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
	getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
	McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
	McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
	buildPendingPatchesForThread: jest.fn(),
	captureShellGitState: jest.fn(),
	recordShellWorkspaceSnapshots: jest.fn(),
	registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
	recordAgentLineDelta: jest.fn(),
}));
// info 切断 yunaAppWindow → main.ts → bootstrapUserData 启动链（app.setPath 副作用）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	getYunaWindowById: () => null,
	// info 会话来源判定（Edge 独立浏览器宿主）：默认非 Edge 窗口
	getYunaWindowKindById: () => null,
	resolveYunaWindowHostId: () => 'host-test',
}));

import { buildIdeToolSet } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../consts';

/** 写入 agent 域设置（与设置面板持久化同构：快照.agent 子对象） */
function writeAgentSettings(patch: Record<string, unknown>): void {
  const store = getIdeYunaSettingsStore();
  const snapshot = (store.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>) ?? {};
  const agent = (snapshot.agent as Record<string, unknown>) ?? {};
  store.set(StoreStorageKey.IdeYunaSettingsStore, {
    ...snapshot,
    agent: { ...agent, ...patch },
  });
}

/** 取出工具定义与执行器 */
function getTool(set: Record<string, unknown>, name: string) {
	return set[name] as {
		inputSchema?: { shape?: Record<string, unknown> };
		execute: (input: unknown) => Promise<string>;
	};
}

describe('run_command 能力门控', () => {
	let workspaceRoot: string;

	beforeAll(() => {
		workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-capgate-'));
	});

	afterAll(() => {
		rmSync(workspaceRoot, { recursive: true, force: true });
	});

	afterEach(() => {
		writeAgentSettings({ ptyChannelEnabled: true, backgroundCommandEnabled: true });
	});

	it('能力开启时 pty 与 async 参数均暴露在 schema 中', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-on')) as Record<string, unknown>;
		const shape = getTool(set, 'run_command').inputSchema?.shape ?? {};
		expect(Object.keys(shape)).toContain('pty');
		expect(Object.keys(shape)).toContain('async');
	});

	it('pty 能力关闭时 schema 不含 pty 且显式传入被拒绝', async () => {
		writeAgentSettings({ ptyChannelEnabled: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-off')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		expect(Object.keys(tool.inputSchema?.shape ?? {})).not.toContain('pty');
		const out = await tool.execute({ command: 'ls', pty: true });
		expect(out).toContain('error');
		expect(out).toContain('pty');
	});

	it('后台化能力关闭时 schema 不含 async 且显式传入被拒绝', async () => {
		writeAgentSettings({ backgroundCommandEnabled: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-off2')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		expect(Object.keys(tool.inputSchema?.shape ?? {})).not.toContain('async');
		const out = await tool.execute({ command: 'ls', async: true });
		expect(out).toContain('error');
		expect(out).toContain('backgroundCommandEnabled');
	});

	it('截止时间参数以秒为单位暴露', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-timeout')) as Record<string, unknown>;
		const shape = getTool(set, 'run_command').inputSchema?.shape ?? {};
		expect(Object.keys(shape)).toContain('timeout');
		expect(Object.keys(shape)).not.toContain('timeoutMs');
	});

	it('能力关闭时显式传入 false 不被拒绝（仅「请求开启」算违规）', async () => {
		writeAgentSettings({ ptyChannelEnabled: false, backgroundCommandEnabled: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-false')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		const out = await tool.execute({ command: 'echo hi', pty: false, async: false });
		expect(out).not.toContain('pty 通道能力未启用');
		expect(out).not.toContain('后台化命令能力未启用');
	});

	it('旧参数 timeoutMs 显式传入时明确报错', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-legacy')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		const out = await tool.execute({ command: 'echo hi', timeoutMs: 5000 });
		expect(out).toContain('error');
		expect(out).toContain('timeoutMs');
		expect(out).toContain('timeout');
	});

	it('pty 与 async 同时指定时给出冲突说明', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-cap-conflict')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		const out = await tool.execute({ command: 'echo hi', pty: true, async: true });
		expect(out).toContain('error');
		expect(out).toContain('cannot be combined');
	});
});
