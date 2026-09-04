/**
 * @jest-environment node
 */
// info 统一流集成测试 — 真实调用链（handler → dispatch → Provider → StreamManager → IpcWebContentsListener）
// info 边界：仅 LLM（agent.chat）mock 受控事件流；持久化 MemoryBackend 隔离（design D8 修正）

import {
  createUnifiedStreamFixture,
  payloadsOf,
  IPC_CHANNELS,
  type UnifiedStreamFixture,
} from './helpers/unifiedStreamFixture';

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
// info（chat 已 spy，工具注册不在集成用例触达面内）
jest.mock('../../../../aiRuntime/core/tools/registerLegacyTools', () => ({
  registerLegacyTools: jest.fn(),
}));
// info mock p-queue（ESM-only 包无法被 ts-jest 转译；仅 InferenceServiceBase 使用，集成链不触达推理）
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
// info 断 SpawnSubagentTool → mastra 链（ESM-only；chat 已 spy，工具构造不在触达面内）
jest.mock('../../../../../ai/tools/builtins/SpawnSubagentTool', () => ({
  createSpawnSubagentTool: jest.fn(() => ({})),
}));
// info mock prepareEdgeChatInfra（Playwright 装配在 jest 环境会挂起）；getEdgeAiAgent 保持真实
jest.mock('../../../../aiRuntime/agents/EdgeAiAgent', () => {
  const actual = jest.requireActual('../../../../aiRuntime/agents/EdgeAiAgent');
  return { ...actual, prepareEdgeChatInfra: jest.fn() };
});
// info 断 claudeCodeAgentRegistry → ClaudeCodeRuntimeDriver 链（ESM-only 包；Plan 分支用，chat 已 spy 不触达）
jest.mock('../../../../aiRuntime/runtimes/claudeCode/claudeCodeAgentRegistry', () => ({
  getOrCreateClaudeCodeAgent: jest.fn(),
  readClaudePermissionMode: jest.fn(async () => 'ask'),
  getClaudeCodeAgent: jest.fn(),
}));
// info 断 sessionNamingService → ipcBroadcast → desktopWindow → tray → ACP SDK 链
// info（broadcastToAllWindows 对集成链仅为通知副作用，mock 后无害）
jest.mock('../../../utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));
// info 断 claudeCode/dsh runtime drivers 链（ESM-only 包；agent-session runtime 体系，集成用例不触达）
jest.mock('../../../../aiRuntime/runtimes/claudeCode/ClaudeCodeAgentSessionDriver', () => ({
  ClaudeCodeAgentSessionDriver: jest.fn(),
}));
jest.mock('../../../../aiRuntime/runtimes/dsh/DshRuntimeDriver', () => ({
  DshRuntimeDriver: jest.fn(),
}));

// info 统一流集成用例
describe('unifiedStream 集成（AIStreamOpen 实际调用链）', () => {
  let fixture: UnifiedStreamFixture;

  beforeEach(async () => {
    fixture = await createUnifiedStreamFixture();
  });

  afterEach(() => {
    fixture?.cleanup();
  });

  // 测试用例（夹具冒烟）: 正常轮 — POST 启动 → 流事件 → 落库 → done 收口
  it('正常轮端到端：事件广播 + user/assistant 行落库', async () => {
    fixture.setLLMScript([['你', '好']]);

    const result = await fixture.handleOpen({
      topicId: 'edge:conv-smoke',
      userMessage: '你好',
      edgeParams: { conversationId: 'conv-smoke' },
    });

    // info 调度成功：started 模式
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.mode).toBe('started');
    expect(result.data.topicId).toBe('edge:conv-smoke');

    // info 等待 chat 循环完成（done 通道收到即终态）
    await fixture.waitForCondition(() =>
      payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done).some(
        (payload) => payload.topicId === 'edge:conv-smoke',
      ),
    );

    // info chunk 通道：text-start/text-delta（IPC 转换后）
    const chunks = payloadsOf(fixture.sentPayloads, IPC_CHANNELS.chunk).map(
      (payload) => (payload as { chunk: { type: string } }).chunk.type,
    );
    expect(chunks).toContain('text-start');
    expect(chunks).toContain('text-delta');
    expect(chunks).toContain('text-end');

    // info done 通道收口（含 paused 标记缺省）
    // info A12 语义：done finalMessage 承载最终 assistant 全文（供 attach 终态恢复）
    const donePayload = payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done)[0];
    expect(donePayload.topicId).toBe('edge:conv-smoke');
    const doneFinal = (
      donePayload as unknown as { finalMessage?: { content?: string } }
    ).finalMessage;
    expect(doneFinal?.content).toContain('你好');

    // info 落库：user 行 + assistant 行（MemoryBackend 经 agent sessionManager 写入）
    const messages = await fixture.agent.getSessionMessages('conv-smoke');
    expect(messages).not.toBeNull();
    const roles = (messages ?? []).map((m) => m.role);
    expect(roles).toContain('user');
    expect(roles).toContain('assistant');
  });

  // 用例 #6: edge 全参数透传 — 引用上下文注入 + webSearch 提示 + clientMessageId 统一
  it('edge 全参数：引用注入 + webSearch 提示 + clientMessageId 统一落库', async () => {
    const conv = 'conv-full-params';
    // info 引用会话造数（MemoryBackend 直写，buildReferenceContext 经 getSqliteBackend spy 读取）
    await fixture.memory.createMessage({
      topicId: 'ref-conv-1',
      role: 'user',
      content: '引用原文内容',
      status: 'complete',
    });

    fixture.setLLMScript([['全参数回复']]);
    const result = await fixture.handleOpen({
      topicId: `edge:${conv}`,
      userMessage: '全参数消息',
      edgeParams: {
        conversationId: conv,
        clientMessageId: 'client-full-1',
        tabId: 'tab-1',
        tabUrl: 'https://example.com',
        skillFilter: ['skill-a'],
        permissionMode: 'ask',
        temperature: 0.5,
        maxTokens: 1024,
        webSearch: true,
        references: [{ id: 'ref-conv-1', promptText: '参考对话' }],
        files: [
          { name: 'a.txt', type: 'text/plain', size: 1, uid: 'u1', path: 'D:/fake/a.txt' },
        ],
        planModelId: 'plan-model',
        smallModelId: 'small-model',
        fastMode: true,
        cwd: 'D:/workspace',
        elementContext: {
          selector: '#btn',
          tagName: 'BUTTON',
        } as never,
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.mode).toBe('started');

    // info 等 chat 循环走到 streamChat（后台异步链，handleOpen 返回时尚未到达）
    await fixture.waitForCondition(
      () => fixture.capturedStreamParams.length >= 1,
    );

    const params = fixture.capturedStreamParams[0];
    // info webSearch 开关注入系统提示
    expect(params.systemPrompt).toContain('网络搜索');
    // info 引用对话上下文注入用户消息
    expect(String(params.userMessage)).toContain('引用原文内容');
    // info 采样参数透传
    expect(params.temperature).toBe(0.5);
    expect(params.maxTokens).toBe(1024);

    // info clientMessageId 统一两套 ID 体系：DB user 行直接采用渲染端 ID
    const row = await fixture.mustGetMessage('client-full-1');
    expect(row?.role).toBe('user');
    expect(row?.content).toContain('全参数消息');

    // info done 收口 + 文本 chunk 到达
    await fixture.waitForCondition(() =>
      payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done).some(
        (p) => p.topicId === `edge:${conv}`,
      ),
    );
    const chunks = payloadsOf(fixture.sentPayloads, IPC_CHANNELS.chunk).map(
      (payload) => (payload as { chunk: { type: string } }).chunk.type,
    );
    expect(chunks).toContain('text-delta');
  });
});
