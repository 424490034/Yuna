/**
 * run_command 常驻服务能力门控测试。
 *
 * 覆盖：能力关闭时 schema 不含服务参数且显式传入被拒绝；能力开启时服务参数
 * 暴露在 schema 中；工具描述包含常驻服务起法与生命周期模式说明。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// info 共享注册表：ideChatService 模块内单例与测试用例同口径
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
	__esModule: true,
	...mockActualSubAgentCore,
	createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 切断重依赖链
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
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	getYunaWindowById: () => null,
	// info 会话来源判定（Edge 独立浏览器宿主）：默认非 Edge 窗口
	getYunaWindowKindById: () => null,
	resolveYunaWindowHostId: () => 'host-test',
}));

import { buildIdeToolSet } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { writeIdeXdevEnabled } from '../ideXdevSettingsCore';
import { StoreStorageKey } from '../../../../../consts';

/** 写入 agent 域设置（与设置面板持久化同构） */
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
		description?: string;
		inputSchema?: { shape?: Record<string, unknown> };
		execute: (input: unknown) => Promise<string>;
	};
}

describe('run_command 常驻服务能力门控', () => {
	let workspaceRoot: string;

	beforeAll(() => {
		workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-svcgate-'));
	});

	afterAll(() => {
		rmSync(workspaceRoot, { recursive: true, force: true });
	});

	beforeEach(() => {
		// info 关闭 xdev 挂载，保持工具注册在顶层（本用例只验证能力门控）
		writeIdeXdevEnabled(false);
	});

	afterEach(() => {
		writeAgentSettings({
			ptyChannelEnabled: true,
			backgroundCommandEnabled: true,
			serviceChannelEnabled: false,
		});
	});

	it('能力关闭时 schema 不含常驻服务参数', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-off')) as Record<string, unknown>;
		const shape = getTool(set, 'run_command').inputSchema?.shape ?? {};
		expect(Object.keys(shape)).not.toContain('name');
		expect(Object.keys(shape)).not.toContain('ready');
		expect(Object.keys(shape)).not.toContain('mode');
	});

	it('能力开启时 schema 含常驻服务参数', async () => {
		writeAgentSettings({ serviceChannelEnabled: true, xdevTools: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-on')) as Record<string, unknown>;
		const shape = getTool(set, 'run_command').inputSchema?.shape ?? {};
		expect(Object.keys(shape)).toContain('name');
		expect(Object.keys(shape)).toContain('ready');
		expect(Object.keys(shape)).toContain('mode');
	});

	it('能力关闭时显式传入服务参数被拒绝', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-reject')) as Record<string, unknown>;
		const tool = getTool(set, 'run_command');
		const out = await tool.execute({ command: 'npm run dev', name: 'dev-server' });
		expect(out).toContain('error');
		expect(out).toContain('serviceChannelEnabled');
	});

	it('能力开启时提供 service 控制工具', async () => {
		writeAgentSettings({ serviceChannelEnabled: true, xdevTools: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-tools')) as Record<string, unknown>;
		expect(set['service']).toBeDefined();
		expect(set['wait']).toBeDefined();
		expect(set['cancel']).toBeDefined();
	});

	it('工具描述包含常驻服务起法与生命周期模式', async () => {
		writeAgentSettings({ serviceChannelEnabled: true, xdevTools: false });
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-desc')) as Record<string, unknown>;
		const description = getTool(set, 'run_command').description ?? '';
		expect(description).toContain('persistent service');
		expect(description).toContain('session');
		expect(description).toContain('persist');
		expect(description).toContain('detached');
		expect(description).toContain('wait tool');
	});

	it('能力关闭时工具描述不宣传常驻服务', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-svc-desc-off')) as Record<string, unknown>;
		const description = getTool(set, 'run_command').description ?? '';
		expect(description).not.toContain('persistent service');
	});
});
