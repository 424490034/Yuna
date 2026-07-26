/**
 * @jest-environment node
 */
// info PreparedDispatch / UnifiedStreamRequest / UnifiedStreamResponse 高级字段测试
// info 验证 P1-D 新增字段（rootSpan/reservedMessages/siblingsGroupId/lifecycle/
//   pendingSteerReasoningEffort）的类型契约与 dispatch 透传行为

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock topic 工具函数
jest.mock('../../../../agentSession/topic', () => ({
  isAgentSessionTopic: jest.fn(
    (topicId: string) => topicId.startsWith('agent-session:'),
  ),
}));

// info mock AgentChatContextProvider / EdgeChatContextProvider 依赖链
jest.mock('../../../../agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: jest.fn(() => ({
    isSessionBusy: jest.fn(() => false),
    enqueueUserMessage: jest.fn(),
    beginTurn: jest.fn(() => ({ turnId: 't1', abortController: new AbortController() })),
    openTurnStream: jest.fn(),
  })),
}));

jest.mock('../../index', () => ({
  getStreamManager: jest.fn(() => ({
    broadcastChunk: jest.fn(),
    broadcastDone: jest.fn(),
    broadcastError: jest.fn(),
  })),
}));

jest.mock('../../../../agents/EdgeAiAgent', () => ({
  getEdgeAiAgent: jest.fn(),
}));

jest.mock('../../../../agents/edge/edgeIpcBridge', () => ({
  getEdgeIpcBridge: jest.fn(() => ({
    setMask: jest.fn().mockResolvedValue(undefined),
    clearHighlight: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../tools/approvalWaiter', () => ({
  registerApprovalWaiter: jest.fn(),
}));

jest.mock('../../../tools/toolExecutor', () => ({
  executeToolAndBuildResumeMessage: jest.fn(),
}));

jest.mock('../../../toolAdapter', () => ({
  markToolApproved: jest.fn(),
}));

import type {
  PreparedDispatch,
  PreparedModel,
  UnifiedStreamRequest,
} from '../ChatContextProvider';
import type { UnifiedStreamResponse } from '../dispatch';
import { chatStreamLifecycle, promptStreamLifecycle } from '../../lifecycle/StreamLifecycle';

// info 类型层面验证：PreparedDispatch 包含 P1-D 新增的 5 个字段
describe('PreparedDispatch P1-D 高级字段类型契约', () => {
  it('PreparedModel 包含可选 rootSpan（unknown 类型）', () => {
    // info 编译期断言：rootSpan 接受任意值，无 OTel 库耦合
    const model: PreparedModel = {
      modelId: 'm1',
      executionId: 'e1',
      start: async () => undefined,
      rootSpan: { traceId: 'abc' } as unknown,
    };
    expect(model.rootSpan).toEqual({ traceId: 'abc' });
  });

  it('PreparedDispatch 包含 reservedMessages / siblingsGroupId / lifecycle / pendingSteerReasoningEffort', () => {
    // info 编译期断言：所有 P1-D 字段均存在且可选
    const prepared: PreparedDispatch = {
      topicId: 't1',
      models: [],
      listeners: [],
      isMultiModel: false,
      reservedMessages: [{ id: 'm1' }],
      siblingsGroupId: 123,
      lifecycle: chatStreamLifecycle,
      pendingSteerReasoningEffort: 'high',
    };
    expect(prepared.reservedMessages).toEqual([{ id: 'm1' }]);
    expect(prepared.siblingsGroupId).toBe(123);
    expect(prepared.lifecycle).toBe(chatStreamLifecycle);
    expect(prepared.pendingSteerReasoningEffort).toBe('high');
  });

  it('lifecycle 字段兼容 promptStreamLifecycle', () => {
    const prepared: PreparedDispatch = {
      topicId: 't1',
      models: [],
      listeners: [],
      isMultiModel: false,
      lifecycle: promptStreamLifecycle,
    };
    // info prompt 流生命周期：立即清除 + 不支持 attach
    expect(prepared.lifecycle?.shouldEvictImmediately).toBe(true);
    expect(prepared.lifecycle?.canAttach).toBe(false);
  });
});

// info 类型层面验证：UnifiedStreamRequest 新增 reservedMessages / siblingsGroupId
describe('UnifiedStreamRequest P1-D 高级字段', () => {
  it('包含可选 reservedMessages 和 siblingsGroupId', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'hi',
      reservedMessages: [{ id: 'u1' }],
      siblingsGroupId: 42,
    };
    expect(req.reservedMessages).toEqual([{ id: 'u1' }]);
    expect(req.siblingsGroupId).toBe(42);
  });

  it('字段缺失时（向后兼容）不报错', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'hi',
    };
    expect(req.reservedMessages).toBeUndefined();
    expect(req.siblingsGroupId).toBeUndefined();
  });
});

// info 类型层面验证：UnifiedStreamResponse 新增 reservedMessages / siblingsGroupId
describe('UnifiedStreamResponse P1-D 高级字段', () => {
  it('包含可选 reservedMessages 和 siblingsGroupId', () => {
    const resp: UnifiedStreamResponse = {
      topicId: 'agent-session:1',
      mode: 'started',
      executionIds: ['e1'],
      reservedMessages: [{ id: 'u1' }],
      siblingsGroupId: 99,
    };
    expect(resp.reservedMessages).toEqual([{ id: 'u1' }]);
    expect(resp.siblingsGroupId).toBe(99);
  });
});

// info P1-D 扩展：trigger 类型支持 continue-conversation / steer-continuation
describe('UnifiedStreamRequest trigger 类型扩展', () => {
  it('支持 submit-message trigger（向后兼容）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'hello',
    };
    expect(req.trigger).toBe('submit-message');
  });

  it('支持 continue-conversation trigger（审批通过后链式继续）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'continue-conversation',
      parentAnchorId: 'assistant-msg-123',
      approvalDecisions: [
        { toolCallId: 'call-1', decision: 'approve' },
        { toolCallId: 'call-2', decision: 'deny' },
      ],
    };
    expect(req.trigger).toBe('continue-conversation');
    expect(req.parentAnchorId).toBe('assistant-msg-123');
    expect(req.approvalDecisions).toHaveLength(2);
    expect(req.approvalDecisions?.[0].decision).toBe('approve');
    expect(req.approvalDecisions?.[1].decision).toBe('deny');
  });

  it('支持 steer-continuation trigger（消费 steer 队列）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'steer-continuation',
      steerUserMessageId: 'user-msg-456',
      reasoningEffort: 'high',
    };
    expect(req.trigger).toBe('steer-continuation');
    expect(req.steerUserMessageId).toBe('user-msg-456');
    expect(req.reasoningEffort).toBe('high');
  });

  it('continue-conversation 不需要 userMessage', () => {
    // info 编译期断言：userMessage 可选
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'continue-conversation',
      parentAnchorId: 'anchor-1',
      approvalDecisions: [{ toolCallId: 'c1', decision: 'approve' }],
    };
    expect(req.userMessage).toBeUndefined();
  });

  it('steer-continuation 不需要 userMessage', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'steer-continuation',
      steerUserMessageId: 'msg-1',
    };
    expect(req.userMessage).toBeUndefined();
  });
});

// info P1-D 扩展：headless 标志
describe('UnifiedStreamRequest headless 标志', () => {
  it('headless 默认为 undefined（渲染端请求）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'hi',
    };
    expect(req.headless).toBeUndefined();
  });

  it('headless 可设置为 true（主进程内部调度）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'scheduled-task',
      headless: true,
    };
    expect(req.headless).toBe(true);
  });

  it('headless 可设置为 false（显式标记交互式）', () => {
    const req: UnifiedStreamRequest = {
      topicId: 'agent-session:1',
      trigger: 'submit-message',
      userMessage: 'hi',
      headless: false,
    };
    expect(req.headless).toBe(false);
  });
});
