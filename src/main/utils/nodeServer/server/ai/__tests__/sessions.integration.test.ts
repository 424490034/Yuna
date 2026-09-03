/**
 * @jest-environment node
 */
// info sessions/get 分流集成用例（EdgeAISessionsGet 实际 handler）
// info 覆盖矩阵 #7：agent-session 前缀 → AgentSessionMessageService 线性链读取；
// info edge 会话 → MemoryBackend 行返回；不存在会话 → null 语义保持

import {
  createUnifiedStreamFixture,
  type UnifiedStreamFixture,
} from './helpers/unifiedStreamFixture';

import { getSession } from '../../edge/ai/sessions';
import type { EdgeSessionResponse } from '../../edge/ai/sessions';

// info mock AgentSessionMessageService（立项一交付的 agent_session_message 读取面）
const mockListSessionMessages = jest.fn();
jest.mock('../../../../aiRuntime/agentSession/persistence/AgentSessionSqliteBackend', () => ({
  getAgentSessionMessageService: jest.fn(() => ({
    listSessionMessages: mockListSessionMessages,
  })),
}));

// info 阻断重依赖：各处 handler → win.ts/screenshot.ts → main.ts → nodeServer/index → openclaw ACP
// info（ESM 无法被 jest 转译）；这些为静态 import 链的传递依赖，集成用例不触达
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

// info 构造 handler 请求体（LogicFuncProps 仅需 requestBody.body）
const buildRequest = (body: {
  conversationId?: string;
  topicId?: string;
  featureType?: string;
}): Parameters<typeof getSession>[0] => {
  return {
    requestBody: {
      body,
    },
  } as unknown as Parameters<typeof getSession>[0];
};

// info sessions/get 分流集成用例
describe('sessions/get 分流集成（EdgeAISessionsGet 实际 handler）', () => {
  let fixture: UnifiedStreamFixture;

  beforeEach(async () => {
    fixture = await createUnifiedStreamFixture();
  });

  afterEach(() => {
    fixture?.cleanup();
    mockListSessionMessages.mockReset();
  });

  // 用例 7a: edge 会话 — MemoryBackend 行经 agent.getSessionMessages 返回
  it('edge 会话：落库行经 sessions/get 返回（BranchMessage 格式 + activeNodeId）', async () => {
    const conv = 'conv-sessions-edge';
    // info 经 agent（与统一流写入同一路径）落库 user/assistant 行
    await fixture.agent.appendMessage(
      conv,
      { role: 'user', content: '历史消息一' },
      'complete',
    );
    await fixture.agent.appendMessage(
      conv,
      { role: 'assistant', content: '历史回复' },
      'complete',
      { modelId: 'edge-model-x' },
    );

    const response = (await getSession(
      buildRequest({ featureType: 'edge', conversationId: conv }),
    )) as { data: EdgeSessionResponse };

    // info MemoryBackend 的 topic 主键为生成 id（与 SqliteBackend 主键=conversationId 语义不同），
    // info meta 读取为 null 属已知 backend 差异，非本 change 交付面；消息行走 messages Map（topicId=conversationId）不受影响
    expect(response.data.meta).toBeNull();
    const messages = response.data.messages;
    expect(messages).not.toBeNull();
    expect(messages?.total).toBe(2);
    // info activeNodeId = 最后一个活跃分支行
    expect(messages?.activeNodeId).toBe(messages?.messages[1].message.id);
    const first = messages?.messages[0].message;
    expect(first?.role).toBe('user');
    expect(first?.content).toBe('历史消息一');
    const second = messages?.messages[1].message;
    expect(second?.role).toBe('assistant');
    expect(second?.modelId).toBe('edge-model-x');
  });

  // 用例 7b: agent-session 前缀 — 分流到 AgentSessionMessageService 线性链读取
  it('agent-session 前缀：topicId 分流线性链读取 + 记录映射', async () => {
    mockListSessionMessages.mockResolvedValue([
      {
        id: 'm1',
        sessionId: 'sess-1',
        role: 'user',
        data: { parts: [{ type: 'text', text: '会话问题' }] },
        status: 'success',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'm2',
        sessionId: 'sess-1',
        role: 'assistant',
        data: { parts: [{ type: 'text', text: '会话回答' }] },
        status: 'success',
        modelId: 'claude-x',
        stats: { usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 } },
        createdAt: 2,
        updatedAt: 2,
      },
    ]);

    const response = (await getSession(
      buildRequest({ topicId: 'agent-session:sess-1' }),
    )) as { data: EdgeSessionResponse };

    // info 前缀分流：sessionId 已从 topicId 提取并传入读取面
    expect(mockListSessionMessages).toHaveBeenCalledWith('sess-1');
    expect(response.data.meta).toBeNull();
    const messages = response.data.messages;
    expect(messages?.total).toBe(2);
    // info 线性链无分支，末条即活跃节点
    expect(messages?.activeNodeId).toBe('m2');
    // info 记录映射：text parts 拼接 content、success → complete、stats.usage → tokenUsage
    const first = messages?.messages[0].message;
    expect(first?.content).toBe('会话问题');
    const second = messages?.messages[1].message;
    expect(second?.content).toBe('会话回答');
    expect(second?.status).toBe('complete');
    expect(second?.modelId).toBe('claude-x');
    expect(second?.tokenUsage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      cachedTokens: 0,
      reasoningTokens: 0,
      totalTokens: 30,
    });
  });

  // 用例 7c: agent-session 空链 — meta/messages 为 null
  it('agent-session 空链：meta/messages 为 null', async () => {
    mockListSessionMessages.mockResolvedValue([]);

    const response = (await getSession(
      buildRequest({ topicId: 'agent-session:sess-empty' }),
    )) as { data: EdgeSessionResponse };

    expect(mockListSessionMessages).toHaveBeenCalledWith('sess-empty');
    expect(response.data.meta).toBeNull();
    expect(response.data.messages).toBeNull();
  });

  // 用例 7d: edge 不存在会话 — messages 为 null（既有语义保持）
  it('edge 不存在会话：meta 为 null、messages 为 null', async () => {
    const response = (await getSession(
      buildRequest({ featureType: 'edge', conversationId: 'conv-none' }),
    )) as { data: EdgeSessionResponse };

    expect(response.data.meta).toBeNull();
    expect(response.data.messages).toBeNull();
  });
});
