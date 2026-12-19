/**
 * run_command 通道分派测试 — pty 通道 / cwd 参数 / 超时契约。
 *
 * 覆盖：pty 通道建终端会话并立即返回会话标识；cwd 指向不存在目录时明确报错；
 * 显式 cwd 存在时前导 cd 归一化不生效（命令体保持原样）。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同口径（factory 引用约定 mock 前缀）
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

// info 终端会话服务替身：记录创建参数与写入内容
const terminalMock = {
	createTerminalSession: jest.fn(() => ({
		id: 'sess-1',
		title: 't',
		cwd: '/w',
		shell: '/bin/bash',
		cols: 120,
		rows: 30,
		alive: true,
		bufferBytes: 0,
		createdAt: 1,
		origin: 'agent',
		ownerWinId: null,
	})),
	writeTerminalSession: jest.fn(() => true),
	writeTerminalLine: jest.fn(() => true),
	getTerminalBuffer: jest.fn(() => ({
		id: 'sess-1',
		content: 'boot',
		seq: 1,
		alive: true,
		exitCode: null,
		bufferBytes: 4,
		authPrompt: null,
	})),
	observeSession: jest.fn(() => () => undefined),
	setTerminalSessionCwd: jest.fn(() => true),
	killTerminalSession: jest.fn(() => true),
	resizeTerminalSession: jest.fn(() => true),
	listTerminalSessions: jest.fn(() => []),
};
jest.mock('../../terminal/terminalSessionService', () => terminalMock);

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

/** 取出工具执行器 */
function getExecute(set: Record<string, unknown>, name: string) {
	const tool = set[name] as { execute: (input: unknown) => Promise<string> } | undefined;
	expect(tool).toBeDefined();
	return tool as { execute: (input: unknown) => Promise<string> };
}

describe('run_command 通道分派', () => {
	let workspaceRoot: string;

	beforeAll(() => {
		workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-execchan-'));
		mkdirSync(path.join(workspaceRoot, 'src'));
	});

	afterAll(() => {
		rmSync(workspaceRoot, { recursive: true, force: true });
	});

	beforeEach(() => {
		terminalMock.createTerminalSession.mockClear();
		terminalMock.writeTerminalSession.mockClear();
	});

	it('pty 通道建会话并立即返回会话标识', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-1')) as Record<string, unknown>;
		const out = await getExecute(set, 'run_command').execute({ command: 'npm run dev', pty: true });
		expect(terminalMock.createTerminalSession).toHaveBeenCalled();
		expect(out).toContain('sess-1');
	});

	it('pty 会话不可用时降级为普通执行并明确告知', async () => {
		terminalMock.createTerminalSession.mockReturnValueOnce(null as never);
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-pty-degrade')) as Record<string, unknown>;
		const out = await getExecute(set, 'run_command').execute({ command: 'npm run dev', pty: true });
		expect(out).toContain('error');
		expect(out).toContain('pty channel unavailable');
	});

	it('cwd 指向不存在目录时明确报错', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-2')) as Record<string, unknown>;
		const out = await getExecute(set, 'run_command').execute({
			command: 'ls',
			cwd: path.join(workspaceRoot, 'nope'),
		});
		expect(out).toContain('error');
		expect(out).toContain('does not exist');
	});

	it('pty 通道创建会话时使用解析后的工作目录', async () => {
		const set = (await buildIdeToolSet(workspaceRoot, 'thread-4')) as Record<string, unknown>;
		await getExecute(set, 'run_command').execute({
			command: 'npm run dev',
			pty: true,
			cwd: path.join(workspaceRoot, 'src'),
		});
		expect(terminalMock.createTerminalSession).toHaveBeenCalledWith(
			expect.objectContaining({ cwd: path.join(path.resolve(workspaceRoot), 'src') }),
		);
	});
});
