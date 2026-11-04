/**
 * TaskCreate 计划 handoff 装配测试。
 *
 * 覆盖：存在活动计划时派发子代理，其 prompt 注入计划摘要块（标题/路径/截断）；
 * 无活动计划时零变化（不注入）。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同源（factory 引用约定 mock 前缀）
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry: SubAgentRegistry =
  mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
	__esModule: true,
	...mockActualSubAgentCore,
	createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / LSP / 快照服务
jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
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
// info 注册表类型标注（requireActual 工厂产物为宽松形态，显式类型供用例内回调推断）
import type { SubAgentRegistry } from '../subAgentCore';

/** 构造放行派发的交互上下文（与 terminalRunInSession 同款最小形态） */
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

/** 构建带 TaskCreate 的工具集（activePlan 经第 14 参透传） */
async function buildWithPlan(
	threadId: string,
	activePlan?: { planTitle?: string; inlineMarkdown?: string; fromAbsPath?: string },
): Promise<Record<string, unknown>> {
	return (await buildIdeToolSet(
		'/ws',
		threadId,
		makeInteraction(threadId),
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		activePlan,
	)) as Record<string, unknown>;
}

/** 取出 TaskCreate 执行器并派发一个子任务 */
async function dispatchTask(
	set: Record<string, unknown>,
	prompt: string,
): Promise<string> {
	const tool = set['TaskCreate'] as {
		execute: (input: unknown, options: { toolCallId: string }) => Promise<string>;
	};
	expect(tool).toBeDefined();
	return tool.execute({ prompt }, { toolCallId: 'call-tc-test' });
}

describe('TaskCreate 计划 handoff 装配', () => {
	it('存在活动计划：子代理 prompt 注入计划摘要块（标题/截断标注）', async () => {
		const set = await buildWithPlan('thread-plan-on', {
			planTitle: '重构计划',
			inlineMarkdown: '# 重构计划\n- 步骤一',
		});
		const out = await dispatchTask(set, '探索代码结构');
		expect(out).toContain('taskId=');
		const task = mockSharedRegistry
			.list('thread-plan-on')
			.find((t) => t.prompt.includes('探索代码结构'));
		expect(task).toBeDefined();
		expect(task!.prompt).toContain('【活动计划');
		expect(task!.prompt).toContain('重构计划');
		expect(task!.prompt).toContain('# 重构计划\n- 步骤一');
	});

	it('正文超上限：注入块按上限截断并标注', async () => {
		const set = await buildWithPlan('thread-plan-cap', {
			planTitle: '大计划',
			inlineMarkdown: 'x'.repeat(9000),
		});
		await dispatchTask(set, '执行切片');
		const task = mockSharedRegistry
			.list('thread-plan-cap')
			.find((t) => t.prompt.includes('执行切片'));
		expect(task).toBeDefined();
		expect(task!.prompt).toContain('【活动计划');
		expect(task!.prompt).toContain('截断');
		expect(task!.prompt.includes('x'.repeat(9000))).toBe(false);
	});

	it('无活动计划：子代理 prompt 不注入计划块（零变化）', async () => {
		const set = await buildWithPlan('thread-plan-off');
		const out = await dispatchTask(set, '独立任务');
		expect(out).toContain('taskId=');
		const task = mockSharedRegistry
			.list('thread-plan-off')
			.find((t) => t.prompt.includes('独立任务'));
		expect(task).toBeDefined();
		expect(task!.prompt).not.toContain('【活动计划');
		expect(task!.prompt).toBe('独立任务');
	});
});
