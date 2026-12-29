/**
 * buildIdeToolSet 运行时验收：能力工具门控（浏览器引擎互斥）
 *
 * 覆盖：内置引擎下保留内置三工具且不暴露外置浏览器；外置引擎下移除内置三工具并注册外置浏览器；
 * 旧电脑操作工具已下线不再注册。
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
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
// info 切断 yunaAppWindow → main.ts → bootstrapUserData 启动链（app.setPath 副作用）
const mockWindowKindById = new Map<string, string>();
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  // info 会话来源判定（Edge 独立浏览器宿主）：默认非 Edge 窗口
  getYunaWindowKindById: (id: string) => mockWindowKindById.get(id) ?? null,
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
  externalBrowserMode: 'auto' as 'auto' | 'dedicated',
};
jest.mock('../../settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: () => ({ ...mockCapabilitySettings }),
}));

// info 本套用例只验证能力工具注册面：关闭 xd 挂载，保持完整工具集在顶层可断言
jest.mock('../ideXdevSettingsCore', () => ({
  readIdeXdevSettings: () => ({ enabled: false, docsMode: 'catalog', inlineDevices: [] }),
  writeIdeXdevEnabled: jest.fn(),
}));

// info worker 客户端替身（能力工具实际执行在 worker 内完成，主进程只转发）
const mockWorkerCalls: unknown[] = [];
/** worker 调用替身行为（默认成功返回 worker-ok；用例可替换为抛错） */
let mockWorkerCallImpl: (input: unknown) => Promise<unknown> = async () => ({
  content: [{ type: 'text', text: 'worker-ok' }],
});
jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  getIdeToolWorkerClient: () => ({
    call: async (input: unknown) => {
      mockWorkerCalls.push(input);
      return mockWorkerCallImpl(input);
    },
    onHostInvoke: () => () => undefined,
  }),
}));

// info Doctor 服务替身：只验证工具接线与输出转译，不跑真实环境探测
const mockDoctorRun = jest.fn();
jest.mock('../../../../diagnostics/doctor/service', () => ({
  doctorService: {
    run: (tier: 'quick' | 'live') => mockDoctorRun(tier),
  },
}));

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet, setThreadSurfaceOrigin } from '../ideChatService';
import { IDE_READONLY_MODE_STRIP_TOOLS } from '../chatModeCore';
import { IdeToolRpcError } from '../../../../ai/tools/ide/clientTypes';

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
    workspaceRoot = makeWorkspace();
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockCapabilitySettings.browserEngine = 'builtin';
    mockWorkerCalls.length = 0;
    mockWorkerCallImpl = async () => ({ content: [{ type: 'text', text: 'worker-ok' }] });
  });

  it('内置引擎：保留内置三工具且不注册外置浏览器', async () => {
    const set = await buildSet(workspaceRoot);
    expect(set['browser_control']).toBeDefined();
    expect(set['browserCapture']).toBeDefined();
    expect(set['playwright']).toBeDefined();
    expect(set['browser']).toBeUndefined();
    expect(set['computer']).toBeUndefined();
  });

  it('外置引擎：移除内置三工具并注册外置浏览器', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = await buildSet(workspaceRoot);
    expect(set['browser_control']).toBeUndefined();
    expect(set['browserCapture']).toBeUndefined();
    expect(set['playwright']).toBeUndefined();
    expect(set['browser']).toBeDefined();
    expect(set['computer']).toBeUndefined();
  });

  it('旧电脑操作工具已下线：任意设置下均不注册 computer', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = await buildSet(workspaceRoot);
    expect(set['computer']).toBeUndefined();
    expect(set['cua_run_code']).toBeUndefined();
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

  it('无工作区会话同样注册能力工具', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(undefined, 'thread-capability')) as Record<string, unknown>;
    expect(set['browser']).toBeDefined();
    expect(set['computer']).toBeUndefined();
  });

  it('Doctor 工具已接线并返回脱敏报告', async () => {
    mockDoctorRun.mockResolvedValueOnce({
      status: 'completed',
      report: {
        schemaVersion: 1,
        runId: 'run-test',
        tier: 'quick',
        selectedCheckIds: ['runtime-node-version'],
        startedAt: '2026-11-19T00:00:00.000Z',
        finishedAt: '2026-11-19T00:00:01.000Z',
        expiresAt: '2026-11-19T00:10:00.000Z',
        basics: { version: '0.0.3', platform: 'win32', arch: 'x64' },
        results: [{ id: 'runtime-node-version', status: 'pass', durationMs: 5 }],
        summary: { pass: 1, warn: 0, fail: 0, skip: 0, error: 0 },
      },
    });
    const set = await buildSet(workspaceRoot);
    const tool = set['doctor'] as {
      execute: (input: unknown) => Promise<string>;
    };
    expect(tool).toBeDefined();
    const output = await tool.execute({ tier: 'quick' });
    expect(output).toContain('pass=1');
    expect(mockDoctorRun).toHaveBeenCalledWith('quick');
  });
});

describe('buildIdeToolSet — 只读模式剥离清单', () => {
  it('只读模式剥离外置浏览器与官方桌面控制工具', () => {
    // info browser 提供 run/call 链中的 evaluate（任意 JS 等同写能力），与 playwright 同级需剥离
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('browser');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('cua_run_code');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('cua');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('cua_flow');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('playwright');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).not.toContain('computer');
  });
});

describe('buildIdeToolSet — 能力调用超时与错误转译', () => {
  let workspaceRoot: string;

  beforeAll(() => {
    workspaceRoot = makeWorkspace();
    mockCapabilitySettings.browserEngine = 'external';
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockWorkerCalls.length = 0;
    mockWorkerCallImpl = async () => ({ content: [{ type: 'text', text: 'worker-ok' }] });
  });

  it('能力调用按入参 timeout 秒数换算 RPC 超时', async () => {
    const set = await buildSet(workspaceRoot);
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    await tool.execute({ action: 'tabs' });
    expect((mockWorkerCalls[0] as { timeoutMs?: number }).timeoutMs).toBe(130_000);
  });

  it('工具级失败转为可读结果（不中断整轮对话）', async () => {
    mockWorkerCallImpl = async () => ({
      isError: true,
      content: [{ type: 'text', text: '浏览器执行失败' }],
    });
    const set = await buildSet(workspaceRoot);
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'tabs' });
    expect(output.value).toEqual([{ type: 'text', text: 'error: 浏览器执行失败' }]);
  });

  it('非工具级错误保持上抛语义（超时不被吞掉）', async () => {
    mockWorkerCallImpl = async () => {
      throw new IdeToolRpcError('TIMEOUT', 'IDE 请求超时', true);
    };
    const set = await buildSet(workspaceRoot);
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    await expect(tool.execute({ action: 'tabs' })).rejects.toThrow('IDE 请求超时');
  });
});

describe('buildIdeToolSet — 能力工具审批门', () => {
  let workspaceRoot: string;
  /** 用户拒绝回调计数 */
  const mockNotifyRejection = jest.fn();

  /** 构造交互上下文（权限规则与执行策略档位可配；none 表示不配任何规则） */
  function makeInteraction(
    behavior: 'deny' | 'ask' | 'none' | 'allow',
    signal?: AbortSignal,
    toolName = 'browser',
    shellPermissionMode: 'always' | 'rules' | 'ask_every_time' = 'always',
    ruleContent?: string,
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
        shellPermissionMode,
        skipSafeShellCommandsConfirm: false,
        shouldAvoidPermissionPrompts: false,
        toolPermissionRules:
          behavior === 'none'
            ? []
            : [
                {
                  behavior,
                  toolName,
                  // info 可选内容约束：验证审批门以真实调用入参做 ruleContent 级命中
                  ...(ruleContent !== undefined ? { ruleContent } : {}),
                },
              ],
      },
      notifyUserRejection: mockNotifyRejection,
    };
  }

  beforeAll(() => {
    workspaceRoot = makeWorkspace();
    mockCapabilitySettings.browserEngine = 'builtin';
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockCapabilitySettings.browserEngine = 'builtin';
    mockWorkerCalls.length = 0;
    mockWorkerCallImpl = async () => ({ content: [{ type: 'text', text: 'worker-ok' }] });
    mockNotifyRejection.mockClear();
    mockWindowKindById.clear();
    // info 线程来源登记跨用例清零（避免来源判定串用）
    setThreadSurfaceOrigin('thread-capability', null);
  });

  it('Edge 独立浏览器宿主：移除 playwright 工具且保留内置 browser_control', async () => {
    mockWindowKindById.set('win-test', 'edgeBrowser');
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none'),
    )) as Record<string, unknown>;
    expect(set['playwright']).toBeUndefined();
    expect(set['browser_control']).toBeDefined();
  });

  it('Edge 窗口 + 全局外置引擎：仍强制内置 browser_control，不注册外置 browser', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    mockWindowKindById.set('win-test', 'edgeBrowser');
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none'),
    )) as Record<string, unknown>;
    expect(set['browser_control']).toBeDefined();
    expect(set['browserCapture']).toBeDefined();
    expect(set['playwright']).toBeUndefined();
    expect(set['browser']).toBeUndefined();
  });

  it('Edge 窗口已关闭：线程来源登记仍走 Edge 分流并诚实报错（不回落内置浏览器）', async () => {
    // info 模拟会话由 Edge 窗口建立（窗口登记在），随后窗口关闭（登记移除）
    mockWindowKindById.set('win-test', 'edgeBrowser');
    const before = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none'),
    )) as Record<string, unknown>;
    expect(before['playwright']).toBeUndefined();
    setThreadSurfaceOrigin('thread-capability', 'edgeBrowser');
    mockWindowKindById.clear();
    const after = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none'),
    )) as Record<string, unknown>;
    // info playwright 依旧按 Edge 宿主移除
    expect(after['playwright']).toBeUndefined();
    // info browser_control 动作诚实失败，且不触发内置浏览器链路
    const tool = after['browser_control'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'getState' });
    expect(result).toContain('edge-browser-window-closed');
  });

  it('执行类动作进入审批门：轮次已中止时按拒绝结算且不落到 worker', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('ask', controller.signal),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'open', url: 'https://example.com' });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('缺少交互上下文时执行类动作按拒绝结算（fail-closed）', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = await buildSet(workspaceRoot);
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'open', url: 'https://example.com' });
    expect(result).toContain('error: 当前会话缺少交互上下文');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('规则档位下无预授权规则时执行类动作逐次询问', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none', controller.signal, 'browser', 'rules'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'open', url: 'https://example.com' });
    // info 未获批准时返回可读错误且不落到 worker
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('规则预授权放行执行动作（不挂审批门）', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('allow'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'open', url: 'https://example.com' });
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

  it('浏览器带 ruleContent 的 deny 规则按真实入参命中：入参含该 URL 即拒绝', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('deny', undefined, 'browser', 'always', 'https://example.com'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<string>;
    };
    const result = await tool.execute({ action: 'open', url: 'https://example.com/x' });
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
  });

  it('浏览器带 ruleContent 的 deny 规则入参不匹配：规则不生效，always 档放行到 worker', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('deny', undefined, 'browser', 'always', 'https://blocked.example'),
    )) as Record<string, unknown>;
    const tool = set['browser'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'open', url: 'https://example.com' });
    expect(output.value).toEqual([{ type: 'text', text: 'worker-ok' }]);
    expect(mockWorkerCalls).toHaveLength(1);
  });

  it('浏览器标签列表为只读动作：不挂审批门直接放行', async () => {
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
