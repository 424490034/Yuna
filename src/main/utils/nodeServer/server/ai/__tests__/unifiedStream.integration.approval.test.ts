/**
 * @jest-environment node
 */
// info 统一流集成 — 审批全链矩阵用例（AIStreamOpen 实际调用链）
// info 链路：tool-approval-request 广播 → 渲染端 IPC（ai:tool-approval:respond）
// info → aiToolApproval handler 前缀兼容（裸 chatId → edge:<conv> waiter）→ 审批续轮

import {
  createUnifiedStreamFixture,
  payloadsOf,
  IPC_CHANNELS,
  type UnifiedStreamFixture,
} from './helpers/unifiedStreamFixture';

// info 审批 IPC 处理器（真实 handler，模拟渲染端 invoke 路径）
import {
  registerAIToolApprovalHandler,
  AI_TOOL_APPROVAL_RESPOND,
} from '../../../../../ipcRenderer/aiToolApproval';

// info 在项目 electron mock（.erb/mocks/electron.cjs）之上仅覆盖 ipcMain：
// info 捕获 handle 注册的审批 handler；eventNames 为 registerAIToolApprovalHandler
// info 幂等检查所需（项目 mock 未提供）
jest.mock('electron', () => {
  const actual = jest.requireActual('electron') as Record<string, unknown>;
  const actualIpcMain = actual.ipcMain as Record<string, unknown>;
  const capturedHandles: Array<{ channel: string; handler: unknown }> = [];
  const ipcMain = {
    ...actualIpcMain,
    eventNames: () => [],
    handle: (channel: string, handler: unknown) => {
      capturedHandles.push({ channel, handler });
      if (typeof actualIpcMain.handle === 'function') {
        (actualIpcMain.handle as (...args: unknown[]) => void)(channel, handler);
      }
    },
  };
  return { ...actual, ipcMain, __capturedHandles: capturedHandles };
});

// info 阻断重依赖：各处 handler → win.ts/screenshot.ts → main.ts → nodeServer/index → openclaw ACP
// info（ESM 无法被 jest 转译）；这些为 dispatch providers 静态 import 链的传递依赖，集成用例不触达
jest.mock('../../../../../main', () => ({}));
jest.mock(
  '../../../../routerWin/terminalIntegration/win',
  () => ({
    getReusableTerminalIntegrationWin: jest.fn(),
    openTerminalIntegrationWin: jest.fn(),
  }),
);
// info 断 registerLegacyTools → takeScreenshot → tray → ipcRenderer/openclaw → ACP SDK 链
jest.mock('../../../../aiRuntime/core/tools/registerLegacyTools', () => ({
  registerLegacyTools: jest.fn(),
}));
// info mock p-queue（ESM-only 包无法被 ts-jest 转译）
jest.mock('p-queue', () => ({
  __esModule: true,
  default: class MockPQueue {
    async add<T>(fn: () => Promise<T>): Promise<T> {
      return fn();
    }
    async onIdle(): Promise<void> {}
    clear(): void {}
    get size(): number {
      return 0;
    }
    get pending(): number {
      return 0;
    }
  },
}));
// info 断 SpawnSubagentTool → mastra 链（ESM-only）
jest.mock('../../../../../ai/tools/builtins/SpawnSubagentTool', () => ({
  createSpawnSubagentTool: jest.fn(() => ({})),
}));
// info mock prepareEdgeChatInfra（Playwright 装配在 jest 环境会挂起）；getEdgeAiAgent 保持真实
jest.mock('../../../../aiRuntime/agents/EdgeAiAgent', () => {
  const actual = jest.requireActual('../../../../aiRuntime/agents/EdgeAiAgent');
  return { ...actual, prepareEdgeChatInfra: jest.fn() };
});
// info 断 claudeCodeAgentRegistry → ClaudeCodeRuntimeDriver 链（ESM-only 包）
jest.mock('../../../../aiRuntime/runtimes/claudeCode/claudeCodeAgentRegistry', () => ({
  getOrCreateClaudeCodeAgent: jest.fn(),
  readClaudePermissionMode: jest.fn(async () => 'ask'),
  getClaudeCodeAgent: jest.fn(),
}));
// info 断 sessionNamingService → ipcBroadcast → desktopWindow → tray → ACP SDK 链
jest.mock('../../../utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));
// info 断 claudeCode/dsh runtime drivers 链（ESM-only 包）
jest.mock('../../../../aiRuntime/runtimes/claudeCode/ClaudeCodeAgentSessionDriver', () => ({
  ClaudeCodeAgentSessionDriver: jest.fn(),
}));
jest.mock('../../../../aiRuntime/runtimes/dsh/DshRuntimeDriver', () => ({
  DshRuntimeDriver: jest.fn(),
}));

// info 审批响应载荷类型（与 ToolApprovalRespondPayload 必需面一致）
interface ApprovalRespondPayload {
  approvalId: string;
  approved: boolean;
  topicId?: string;
  reason?: string;
  updatedInput?: Record<string, unknown>;
}

// info 从 electron mock 捕获数组提取审批 handler（模拟渲染端 invoke）
function getApprovalHandler(): (
  event: unknown,
  payload: unknown,
) => Promise<{ ok: boolean; error?: string }> {
  const electronMock = jest.requireMock('electron') as {
    __capturedHandles: Array<{ channel: string; handler: unknown }>;
  };
  const captured = electronMock.__capturedHandles.find(
    (entry) => entry.channel === AI_TOOL_APPROVAL_RESPOND,
  );
  if (!captured) {
    throw new Error('审批 IPC handler 未注册');
  }
  return captured.handler as (
    event: unknown,
    payload: unknown,
  ) => Promise<{ ok: boolean; error?: string }>;
}

// info 统一流审批集成用例
describe('unifiedStream 审批集成（AIStreamOpen 实际调用链）', () => {
  let fixture: UnifiedStreamFixture;

  beforeAll(() => {
    // info 注册真实审批 IPC handler（electron mock 捕获）
    registerAIToolApprovalHandler();
  });

  beforeEach(async () => {
    fixture = await createUnifiedStreamFixture();
  });

  afterEach(() => {
    fixture?.cleanup();
  });

  // 用例 #5: 审批全链 — 请求广播 → 前缀兼容响应 → 续轮执行
  it(
    '审批全链：请求广播 → IPC 前缀兼容响应 → 续轮执行',
    async () => {
    const conv = 'conv-approval';
    const topic = `edge:${conv}`;
    // info 第一轮产出纯审批请求（确认类工具 askUserQuestion — 无真实工具执行）
    // info 第二轮为审批续轮回复
    fixture.setLLMScript([
      {
        parts: [
          {
            type: 'tool-approval-request',
            approvalId: 'appr-1',
            toolCallId: 'call-1',
            toolCall: { toolName: 'askUserQuestion', input: {} },
          },
        ],
      },
      { deltas: ['审批后的回复'] },
    ]);

    const result = await fixture.handleOpen({
      topicId: topic,
      userMessage: '问我一个问题',
      edgeParams: { conversationId: conv },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;

    // info 等 chat 循环走到 streamChat（冷启动较慢，放宽超时）
    await fixture.waitForCondition(
      () => fixture.capturedStreamParams.length >= 1,
      8000,
    );

    // info 审批请求经输出桥接到达 chunk 通道（渲染端可见）
    await fixture.waitForCondition(
      () =>
        payloadsOf(fixture.sentPayloads, IPC_CHANNELS.chunk).some(
          (p) =>
            (p as { chunk: { type: string } }).chunk.type ===
            'tool-approval-request',
        ),
      8000,
    );

    // info 模拟渲染端 invoke：裸 chatId → 前缀兼容命中 edge:<conv> waiter（Task 3 交付面）
    const respond = getApprovalHandler();
    const payload: ApprovalRespondPayload = {
      approvalId: 'appr-1',
      approved: true,
      topicId: conv,
    };
    const ack = await respond(null, payload);
    expect(ack).toEqual({ ok: true });

    // info 续轮启动：确认类工具回退继续消息（"用户已确认"）
    await fixture.waitForCondition(
      () => fixture.capturedStreamParams.length >= 2,
    );
    expect(String(fixture.capturedStreamParams[1].userMessage)).toContain(
      '用户已确认',
    );

    // info 续轮 assistant 行落库 + done 收口
    await fixture.waitForCondition(
      () => payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done).length >= 1,
    );
    const messages = await fixture.agent.getSessionMessages(conv);
    expect((messages ?? []).some((m) => m.content === '审批后的回复')).toBe(
      true,
    );
    },
    20000,
  );
});
