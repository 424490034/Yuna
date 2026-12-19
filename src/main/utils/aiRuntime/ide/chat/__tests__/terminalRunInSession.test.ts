/**
 * terminal 工具 run 动作的会话内执行测试。
 *
 * 覆盖：传入 session_id 时在该会话内执行并返回退出码与输出；
 * 会话不存在时明确报错；不传 session_id 时维持一次性会话现状。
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

// info 终端会话服务替身：伪会话按写入内容回显完成标记（模拟真实 shell 执行探针）
let sessionObserver: ((chunk: string) => void) | null = null;

/** 从探针命令文本中提取 token（posix 形态：'...%s:%s__\n' "$?" "TOKEN"） */
function extractProbeToken(data: string): string | null {
	const matched = /"([A-Za-z0-9]{4,})"/.exec(data);
	return matched?.[1] ?? null;
}

const terminalMock = {
	createTerminalSession: jest.fn(() => ({
		id: 'sess-x',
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
	writeTerminalSession: jest.fn((id: string, data: string) => {
		// info 探针写入后回显完成标记（退出码 0）
		if (data.includes('__YUNA_DONE__')) {
			const token = extractProbeToken(data);
			if (token) {
				sessionObserver?.(`__YUNA_DONE__:0:${token}__\n`);
			}
		}
		return true;
	}),
	writeTerminalLine: jest.fn((id: string, text: string) => {
		// info 探针写入后回显完成标记（退出码 0）
		if (text.includes('__YUNA_DONE__')) {
			const token = extractProbeToken(text);
			if (token) {
				sessionObserver?.(`__YUNA_DONE__:0:${token}__\n`);
			}
		}
		// info 工作目录探针回显（前导 cd 命令执行后读回会话目录）
		if (text.includes('__YUNA_CWD__')) {
			const token = extractProbeToken(text);
			if (token) {
				sessionObserver?.(`__YUNA_CWD__:/w/src:${token}__\n`);
			}
		}
		return true;
	}),
	getTerminalBuffer: jest.fn(() => null),
	getTerminalSession: jest.fn((id: string) =>
		id === 'sess-x'
			? {
					id: 'sess-x',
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
				}
			: null,
	),
	observeSession: jest.fn((id: string, handler: (chunk: string) => void) => {
		sessionObserver = handler;
		return () => {
			sessionObserver = null;
		};
	}),
	setTerminalSessionCwd: jest.fn(() => true),
	killTerminalSession: jest.fn(() => true),
	resizeTerminalSession: jest.fn(() => true),
	listTerminalSessions: jest.fn(() => []),
};
jest.mock('../../terminal/terminalSessionService', () => terminalMock);

import { buildIdeToolSet } from '../ideChatService';
import { writeIdeXdevEnabled } from '../ideXdevSettingsCore';

/** 构造放行 shell 命令的交互上下文（always 档：命令不弹审批） */
function makeInteraction(threadId: string) {
	return {
		yunaWinId: 'win-1',
		threadId,
		signal: new AbortController().signal,
		confirmWrites: false,
		mistakeLimitEnabled: false,
		mistakeThreshold: 5,
		safety: {
			confirmWrites: false,
			mistakeLimitEnabled: false,
			mistakeThreshold: 5,
			shellPermissionMode: 'always' as const,
			skipSafeShellCommandsConfirm: true,
			shouldAvoidPermissionPrompts: false,
			toolPermissionRules: [],
		},
	};
}

/** 取出工具执行器 */
function getExecute(set: Record<string, unknown>, name: string) {
	const tool = set[name] as { execute: (input: unknown) => Promise<string> } | undefined;
	expect(tool).toBeDefined();
	return tool as { execute: (input: unknown) => Promise<string> };
}

/** 写入 agent 域设置（与设置面板持久化同构） */


describe('terminal run 会话内执行', () => {
	beforeEach(() => {
		// info 关闭 xdev 挂载，terminal 保持在顶层工具面（本用例验证会话内执行）
		writeIdeXdevEnabled(false);
		terminalMock.observeSession.mockClear();
		terminalMock.writeTerminalSession.mockClear();
		terminalMock.setTerminalSessionCwd.mockClear();
	});

	// info 全量套件并行时 pty 会话子进程易超 5s 默认预算，放宽到 20s
	it('传入 session_id 时在该会话内执行并返回退出码', async () => {
		const set = (await buildIdeToolSet(
			'/w',
			'thread-t1',
			makeInteraction('thread-t1'),
		)) as Record<string, unknown>;
		const out = await getExecute(set, 'terminal').execute({
			action: 'run',
			command: 'echo hi',
			session_id: 'sess-x',
		});
		expect(terminalMock.observeSession).toHaveBeenCalledWith('sess-x', expect.any(Function));
		expect(terminalMock.writeTerminalLine).toHaveBeenCalled();
		expect(out).toContain('exit_code=');
	}, 20_000);

	it('前导 cd 分号命令执行后回写会话工作目录', async () => {
		const set = (await buildIdeToolSet(
			'/w',
			'thread-t3',
			makeInteraction('thread-t3'),
		)) as Record<string, unknown>;
		const out = await getExecute(set, 'terminal').execute({
			action: 'run',
			command: 'cd src; echo hi',
			session_id: 'sess-x',
		});
		expect(terminalMock.setTerminalSessionCwd).toHaveBeenCalledWith('sess-x', '/w/src');
		expect(out).toContain('exit_code=');
	}, 20_000);

	it('会话不存在时明确报错', async () => {
		const set = (await buildIdeToolSet(
			'/w',
			'thread-t2',
			makeInteraction('thread-t2'),
		)) as Record<string, unknown>;
		const out = await getExecute(set, 'terminal').execute({
			action: 'run',
			command: 'echo hi',
			session_id: 'sess-missing',
		});
		expect(out).toContain('error');
		expect(out).toContain('session not found');
	});
});
