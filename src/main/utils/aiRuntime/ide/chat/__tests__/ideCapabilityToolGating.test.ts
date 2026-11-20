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
  computerEnabled: false,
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
  }),
}));

// info 电脑工具已改走本地桌面后端；此处只验证接线与审批门，不拉起真实显示/输入进程
const mockComputerAction = jest.fn(
  async (
    _request?: unknown,
    _options?: unknown,
  ): Promise<{
    content: Array<{ type: string; text: string }>;
    details?: unknown;
    isError?: boolean;
  }> => ({
    content: [{ type: 'text', text: 'local-ok' }],
  }),
);
jest.mock('../../computer/localToolRuntime', () => ({
  executeComputerToolAction: (request: unknown, options: unknown) =>
    mockComputerAction(request, options),
}));

// info 显示生命周期在接线测试内不启动真实断言进程
jest.mock('../../computer/displayLifecycle', () => ({
  beginComputerDisplayTurn: jest.fn(),
  endComputerDisplayTurn: jest.fn(),
  noteComputerActivity: jest.fn(),
  pauseComputerDisplayForDialog: jest.fn(),
  resumeComputerDisplayAfterDialog: jest.fn(),
  getDisplayLifecycle: jest.fn(),
}));

// info Doctor 服务替身：只验证工具接线与输出转译，不跑真实环境探测
const mockDoctorRun = jest.fn();
jest.mock('../../../../diagnostics/doctor/service', () => ({
  doctorService: {
    run: (tier: 'quick' | 'live') => mockDoctorRun(tier),
  },
}));

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
    mockCapabilitySettings.computerEnabled = false;
    mockWorkerCalls.length = 0;
    mockComputerAction.mockClear();
    mockWorkerCallImpl = async () => ({ content: [{ type: 'text', text: 'worker-ok' }] });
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
    expect(output.value).toEqual([{ type: 'text', text: 'local-ok' }]);
    expect(mockComputerAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'capabilities' }),
      expect.objectContaining({ readOnly: false }),
    );
  });

  it('电脑截图临时路径复制进工作区并改写为可读路径', async () => {
    mockCapabilitySettings.computerEnabled = true;
    const shotDir = mkdtempSync(path.join(tmpdir(), 'yuna-shot-outside-'));
    const shotPath = path.join(shotDir, 'omp-computer-1.png');
    writeFileSync(shotPath, Buffer.from([1, 2, 3]));
    mockComputerAction.mockResolvedValueOnce({
      content: [{ type: 'text', text: `screenshot desktop 1x1 at ${shotPath}` }],
      details: {
        screenshots: [{ path: shotPath, width: 1, height: 1, target: 'desktop' }],
      },
    });
    try {
      const set = await buildSet(workspaceRoot);
      const tool = set['computer'] as {
        execute: (input: unknown) => Promise<{ type: string; value: Array<{ type: string; text?: string }> }>;
      };
      const output = await tool.execute({ action: 'capabilities' });
      const dest = path.join(
        workspaceRoot,
        '.yuna',
        'computer-captures',
        'thread-capability',
        'omp-computer-1.png'
      );
      const text = output.value
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('\n');
      expect(text).toContain(dest);
      expect(existsSync(dest)).toBe(true);
    } finally {
      rmSync(shotDir, { recursive: true, force: true });
    }
  });

  it('无工作区会话同样注册能力工具', async () => {
    mockCapabilitySettings.browserEngine = 'external';
    mockCapabilitySettings.computerEnabled = true;
    const set = (await buildIdeToolSet(undefined, 'thread-capability')) as Record<string, unknown>;
    expect(set['browser']).toBeDefined();
    expect(set['computer']).toBeDefined();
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
  it('只读模式剥离外置浏览器与电脑操作能力工具', () => {
    // info browser 提供 run/call 链中的 evaluate（任意 JS 等同写能力），与 playwright 同级需剥离
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('browser');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('computer');
    expect(IDE_READONLY_MODE_STRIP_TOOLS).toContain('playwright');
  });
});

describe('buildIdeToolSet — 能力调用超时与错误转译', () => {
  let workspaceRoot: string;

  beforeAll(() => {
    workspaceRoot = makeWorkspace();
    mockCapabilitySettings.browserEngine = 'external';
    mockCapabilitySettings.computerEnabled = true;
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockWorkerCalls.length = 0;
    mockComputerAction.mockClear();
    mockWorkerCallImpl = async () => ({ content: [{ type: 'text', text: 'worker-ok' }] });
  });

  it('能力调用显式传 timeoutMs（缺省 120s 预算加 10s 余量）', async () => {
    const set = await buildSet(workspaceRoot);
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    await tool.execute({ action: 'capabilities' });
    expect(mockComputerAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'capabilities' }),
      expect.any(Object),
    );
    expect(mockWorkerCalls).toHaveLength(0);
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
    mockComputerAction.mockResolvedValueOnce({
      isError: true,
      content: [{ type: 'text', text: '本地执行失败' }],
    });
    const set = await buildSet(workspaceRoot);
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const output = await tool.execute({ action: 'capabilities' });
    expect(output.value).toEqual([{ type: 'text', text: 'error: 本地执行失败' }]);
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
    toolName = 'computer',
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
    mockCapabilitySettings.computerEnabled = true;
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    mockWorkerCalls.length = 0;
    mockComputerAction.mockClear();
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
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    const result = await tool.execute({
      action: 'call',
      chain: [{ method: 'click', args: [1, 2] }],
    });
    expect(result.value).toEqual([
      { type: 'text', text: 'error: 当前会话缺少可交互界面，无法请求用户批准桌面控制' },
    ]);
    expect(mockWorkerCalls).toHaveLength(0);
    expect(mockComputerAction).not.toHaveBeenCalled();
  });

  it('总是执行档位下电脑控制仍需审批（无交互时按拒绝结算）', async () => {
    // info 规格：电脑控制默认 always-ask，不随 shell 放行策略静默执行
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
    expect(result).toContain('error:');
    expect(mockWorkerCalls).toHaveLength(0);
    expect(mockComputerAction).not.toHaveBeenCalled();
  });

  it('规则档位下无预授权规则时执行类动作逐次询问', async () => {
    // info 规格：仅「总是执行」档放行；rules 档无预授权规则时每个执行动作各自挂起询问
    // info 用「轮次已中止」模拟用户未答复：审批门立即按未批准结算
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none', controller.signal, 'computer', 'rules'),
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
    expect(output.value).toEqual([{ type: 'text', text: 'local-ok' }]);
    expect(mockComputerAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'capabilities' }),
      expect.any(Object),
    );
  });

  it('read_only 的 run 按只读档执行（桌面控制器只读快照）', async () => {
    // info read_only:true 使桌面控制器进入只读快照（阻断输入与变更），因此按只读档免审批
    // info 与 omp 的 computerApproval 口径一致；执行仍走 worker 正常链路
    const controller = new AbortController();
    controller.abort();
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-capability',
      makeInteraction('none', controller.signal, 'computer', 'rules'),
    )) as Record<string, unknown>;
    const tool = set['computer'] as {
      execute: (input: unknown) => Promise<{ type: string; value: unknown[] }>;
    };
    mockComputerAction.mockResolvedValueOnce({
      isError: true,
      content: [{ type: 'text', text: '本地桌面后端不执行任意脚本' }],
    });
    const output = await tool.execute({ action: 'run', code: 'return 1;', read_only: true });
    expect(output.value).toEqual([
      { type: 'text', text: 'error: 本地桌面后端不执行任意脚本' },
    ]);
    expect(mockComputerAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'run', read_only: true }),
      expect.any(Object),
    );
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
    expect(output.value).toEqual([{ type: 'text', text: 'local-ok' }]);
    expect(mockComputerAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'call' }),
      expect.objectContaining({ readOnly: false }),
    );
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
