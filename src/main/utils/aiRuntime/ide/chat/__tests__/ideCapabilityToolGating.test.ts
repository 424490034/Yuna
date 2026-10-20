/**
 * buildIdeToolSet 运行时验收：能力工具门控（浏览器引擎互斥 + 电脑操作开关）
 *
 * 覆盖：内置引擎下保留内置三工具且不暴露外置浏览器；外置引擎下移除内置三工具并注册外置浏览器；
 * 电脑操作开关独立控制 computer 工具注册。
 */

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
  McpClientRuntime: { getAllRuntimeInfos: () => ({}) },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../../lsp/LspService', () => ({
  lspService: { getRunningServers: () => ({}) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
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
  resolveYunaWindowHostId: () => 'host-test',
}));

// info ai SDK 保留真实 tool/stepCountIs（工具面为被测对象），仅切断流式入口
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

// info 能力设置读取可控（门控判定的唯一输入）
const mockCapabilitySettings = {
  browserEngine: 'builtin' as 'builtin' | 'external',
  computerEnabled: false,
};
jest.mock('../../settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: () => ({ ...mockCapabilitySettings }),
}));

// info worker 客户端替身（能力工具实际执行在 worker 内完成，主进程只转发）
const mockWorkerCalls: unknown[] = [];
jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    call: async (input: unknown) => {
      mockWorkerCalls.push(input);
      return { content: [{ type: 'text', text: 'worker-ok' }] };
    },
  }),
}));

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

/** 构造临时工作区主根 */
function makeWorkspace(): string {
  return path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-capability-')));
}

/** 构建工具集（仅传工作区与线程） */
async function buildSet(workspaceRoot: string): Promise<Record<string, unknown>> {
  return (await buildIdeToolSet(workspaceRoot, 'thread-capability')) as Record<string, unknown>;
}

describe('buildIdeToolSet — 能力工具门控', () => {
  let workspaceRoot: string;

  beforeAll(() => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
  }, 30_000);

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockCapabilitySettings.browserEngine = 'builtin';
    mockCapabilitySettings.computerEnabled = false;
    mockWorkerCalls.length = 0;
  });

  it('内置引擎：保留内置三工具且不注册外置浏览器', async () => {
    const set = await buildSet(workspaceRoot);
    expect(set['browser_control']).toBeDefined();
    expect(set['browserCapture']).toBeDefined();
    expect(set['playwright']).toBeDefined();
    expect(set['browser']).toBeUndefined();
  });

  it('外置引擎：移除内置三工具并注册外置浏览器', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = await buildSet(workspaceRoot);
    expect(set['browser_control']).toBeUndefined();
    expect(set['browserCapture']).toBeUndefined();
    expect(set['playwright']).toBeUndefined();
    expect(set['browser']).toBeDefined();
  });

  it('电脑操作开关：开启才注册 computer 工具', async () => {
    expect((await buildSet(workspaceRoot))['computer']).toBeUndefined();
    mockCapabilitySettings.computerEnabled = true;
    expect((await buildSet(workspaceRoot))['computer']).toBeDefined();
  });

  it('外置浏览器调用转发至 worker 并转译为模型可见内容', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = await buildSet(workspaceRoot);
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'tabs' });
    expect(output.type).toBe('content');
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect(mockWorkerCalls).toHaveLength(1);
    expect((mockWorkerCalls[0] as { tool: string }).tool).toBe('browser');
  });

  it('电脑操作只读动作直接放行（不挂审批门）', async () => {
    mockCapabilitySettings.computerEnabled = true;
    const set = await buildSet(workspaceRoot);
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'capabilities' });
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect((mockWorkerCalls[0] as { tool: string }).tool).toBe('computer');
  });

  it('无工作区会话同样注册能力工具', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    mockCapabilitySettings.computerEnabled = true;
    const set = (await buildIdeToolSet(undefined, 'thread-capability')) as Record<string, unknown>;
    expect(set['browser']).toBeDefined();
    expect(set['computer']).toBeDefined();
  });
});

describe('buildIdeToolSet — 能力工具审批门', () => {
  let workspaceRoot: string;
  /** 用户拒绝回调计数 */
  const mockNotifyRejection = jest.fn();

  /** 构造交互上下文（权限规则可配；none 表示不配任何规则） */
  function makeInteraction(
    behavior: 'deny' | 'ask' | 'none' | 'allow',
    signal?: AbortSignal,
    toolName = 'computer',
  ): Parameters<typeof buildIdeToolSet>[2] {
    return {
      yunaWinId: 'win-test',
      threadId: 'thread-capability',
      signal: signal ?? new AbortController().signal,
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 3,
      safety: {
        confirmWrites: false,
        mistakeLimitEnabled: false,
        mistakeThreshold: 3,
        shellPermissionMode: 'always',
        skipSafeShellCommandsConfirm: false,
        shouldAvoidPermissionPrompts: false,
        toolPermissionRules:
          behavior === 'none' ? [] : [{ behavior, toolName }],
      },
      notifyUserRejection: mockNotifyRejection,
    };
  }

  beforeAll(() => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
    mockCapabilitySettings.browserEngine = 'builtin';
    mockCapabilitySettings.computerEnabled = true;
  }, 30_000);

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockWorkerCalls.length = 0;
    mockNotifyRejection.mockClear();
  });

  it('执行类动作被权限规则拒绝：返回可读错误且不落到 worker', async () => {
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('deny'),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'click', args: [10, 20] }],
    });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('执行类动作进入审批门：轮次已中止时按拒绝结算且不落到 worker', async () => {
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('ask', controller.signal),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'type', args: ['hello'] }],
    });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('缺少交互上下文时执行类动作按拒绝结算（fail-closed）', async () => {
    const set = (await buildIdeToolSet(workspaceRoot, 'thread-capability')) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'click', args: [1, 2] }],
    });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('无预授权规则时执行类动作逐次询问（不静默放行）', async () => {
    // info 规格：无预授权规则时每个执行动作各自挂起询问，不因无规则而放行
    // info 用「轮次已中止」模拟用户未答复：审批门立即按未批准结算
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none', controller.signal),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'click', args: [1, 2] }],
    });
    // info 未获批准时返回可读错误且不落到 worker
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('只读动作在无预授权规则时仍直接放行', async () => {
    // info 只读动作不进审批门：能力探测直接执行
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none'),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'capabilities' });
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect(mockWorkerCalls).toHaveLength(1);
  });

  it('规则预授权放行执行动作（不挂审批门）', async () => {
    // info 规格：权限规则对该工具配置为允许时，执行动作直接执行
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('allow'),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({
      action: 'call',
      chain: [{ method: 'screenshot', args: [] }],
    });
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect(mockWorkerCalls).toHaveLength(1);
  });

  it('浏览器执行类动作被权限规则拒绝：返回可读错误且不落到 worker', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('deny', undefined, 'browser'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'open', url: 'https://example.com' });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('浏览器标签列举为只读动作：不挂审批门直接放行', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('deny', undefined, 'browser'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'tabs' });
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect((mockWorkerCalls[0] as { tool: string }).tool).toBe('browser');
  });
});
