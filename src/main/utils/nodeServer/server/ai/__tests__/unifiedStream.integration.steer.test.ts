/**
 * @jest-environment node
 */
// info 统一流集成 — steer inject / D8 上下文过滤 / abort 矩阵用例（AIStreamOpen 实际调用链）
// info 边界：仅 LLM（AiRuntimeCore.streamChat）mock 受控脚本；持久化 MemoryBackend 隔离

import {
  createUnifiedStreamFixture,
  payloadsOf,
  IPC_CHANNELS,
  type UnifiedStreamFixture,
  type LLMStreamTurn,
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

// info steer 场景常量（steer 行文本 / 行 ID / 模型快照）
const STEER_TEXT = '插话：请继续输出字母 B';
const STEER_ROW_ID = 'steer-row-1';
const STEER_MODEL_ID = 'edge-model-x';

// info 创建挂起门（测试侧手动释放，控制第一轮流保持打开）
function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// info 已收到的 chunk 类型序列
function chunkTypes(fixture: UnifiedStreamFixture): string[] {
  return payloadsOf(fixture.sentPayloads, IPC_CHANNELS.chunk).map(
    (p) => (p as { chunk: { type: string } }).chunk.type,
  );
}

// info 启动挂起的首轮 + steer 入队（返回挂起门与 enqueued 结果）
async function startSteerPending(
  fixture: UnifiedStreamFixture,
  conv: string,
): Promise<{
  topic: string;
  gate: { promise: Promise<void>; resolve: () => void };
  second: { data: { mode: string; userMessageId?: string; reservedMessages?: unknown[] } };
}> {
  const topic = `edge:${conv}`;
  const gate = createDeferred();
  const script: LLMStreamTurn[] = [
    { deltas: ['A'], holdUntil: gate.promise },
    { deltas: ['B'] },
  ];
  fixture.setLLMScript(script);

  const first = await fixture.handleOpen({
    topicId: topic,
    userMessage: '你好',
    edgeParams: { conversationId: conv },
  });
  expect(first.success).toBe(true);
  if (!first.success) throw new Error('首轮调度失败');
  expect(first.data.mode).toBe('started');
  // info 等首轮进入流式（chunk 已产出 → streaming 状态生效）
  await fixture.waitForCondition(() => chunkTypes(fixture).length > 0);

  const second = await fixture.handleOpen({
    topicId: topic,
    userMessage: STEER_TEXT,
    edgeParams: {
      conversationId: conv,
      clientMessageId: STEER_ROW_ID,
      modelId: STEER_MODEL_ID,
    },
  });
  expect(second.success).toBe(true);
  if (!second.success) throw new Error('steer 调度失败');
  return { topic, gate, second };
}

// info 释放首轮挂起并等待链式续跑完成（两轮 streamChat + 两次 done 收口）
async function releaseAndChain(
  fixture: UnifiedStreamFixture,
  gate: { resolve: () => void },
): Promise<void> {
  gate.resolve();
  await fixture.waitForCondition(
    () => fixture.capturedStreamParams.length >= 2,
  );
  await fixture.waitForCondition(
    () => payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done).length >= 2,
  );
}

// info 统一流 steer/abort 集成用例
describe('unifiedStream steer/abort 集成（AIStreamOpen 实际调用链）', () => {
  let fixture: UnifiedStreamFixture;

  beforeEach(async () => {
    fixture = await createUnifiedStreamFixture();
  });

  afterEach(() => {
    fixture?.cleanup();
  });

  // 用例 #2: steer inject — 活跃流中第二条 submit-message 入队 + 链式续跑
  it('steer inject：活跃流中第二条消息入队 + 链式续跑', async () => {
    const conv = 'conv-steer-inject';
    const { gate, second } = await startSteerPending(fixture, conv);

    // info enqueued ack：渲染端乐观回显骨架（user 行）
    expect(second.data.mode).toBe('enqueued');
    expect(second.data.userMessageId).toBe(STEER_ROW_ID);
    const reserved = second.data.reservedMessages as
      | Array<{ role: string }>
      | undefined;
    expect(reserved?.[0]?.role).toBe('user');

    // info steer 行落库快照（入队即持久化 + clientMessageId/modelId 快照）
    const steerRow = await fixture.mustGetMessage(STEER_ROW_ID);
    expect(steerRow?.role).toBe('user');
    expect(steerRow?.topicId).toBe(conv);
    expect(steerRow?.modelId).toBe(STEER_MODEL_ID);

    // info 挂起期间续跑未启动（仅首轮 streamChat 调用）
    expect(fixture.capturedStreamParams.length).toBe(1);

    await releaseAndChain(fixture, gate);

    // info D9 模型快照：续跑轮继承 steer 行 modelId（账户配置解析已 spy）
    expect(fixture.capturedStreamParams[1].runtimeConfigOverride).toBeDefined();

    // info user 行不重复（skipUserPersist）：仅首轮 + steer 两行 user
    const messages = await fixture.agent.getSessionMessages(conv);
    const userRows = (messages ?? []).filter((m) => m.role === 'user');
    expect(userRows.map((m) => m.content)).toEqual(['你好', STEER_TEXT]);

    // info 续跑 assistant 行落库
    expect((messages ?? []).some((m) => m.content === 'B')).toBe(true);
  });

  // 用例 #3: steer 续跑上下文 — D8 过滤排除 steer 行
  it('steer 续跑上下文：D8 过滤排除 steer 行（模型只看到一次）', async () => {
    const conv = 'conv-steer-d8';
    const { gate } = await startSteerPending(fixture, conv);
    await releaseAndChain(fixture, gate);

    const params = fixture.capturedStreamParams[1];
    // info steer 文本经 userMessage 参数注入
    expect(String(params.userMessage)).toContain(STEER_TEXT);
    // info contextMessages 排除 steer 行（首轮历史仍在）
    const texts = (params.contextMessages ?? []).map((m) =>
      typeof m.content === 'string' ? m.content : '',
    );
    expect(texts).toContain('你好');
    expect(texts.some((t) => t.includes(STEER_TEXT))).toBe(false);
  });

  // 用例 #4: abort — 流式中止 → paused 收口 + steer 队列丢弃 + 行保留
  it('abort：流式中止 paused 收口 + steer 队列丢弃 + 行保留', async () => {
    const conv = 'conv-abort';
    const { topic, gate } = await startSteerPending(fixture, conv);

    await fixture.handleAbort(topic);

    // info paused 广播（done 通道 paused 标记）
    await fixture.waitForCondition(() =>
      payloadsOf(fixture.sentPayloads, IPC_CHANNELS.done).some(
        (p) => p.paused === true,
      ),
    );
    expect(fixture.manager.getStream(topic)?.status).toBe('aborted');

    // info steer 队列已丢弃：释放挂起后续跑不发生
    gate.resolve();
    await fixture.flushAsync();
    await fixture.flushAsync();
    await fixture.flushAsync();
    expect(fixture.capturedStreamParams.length).toBe(1);

    // info 已落库行保留（steer 行可重发）
    const steerRow = await fixture.mustGetMessage(STEER_ROW_ID);
    expect(steerRow?.role).toBe('user');
    expect(steerRow?.content).toBe(STEER_TEXT);
  });
});
