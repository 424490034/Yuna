/**
 * @jest-environment node
 */
// info edgeSteerContinuation 单元测试
// info 覆盖：handler 校验链（存在/归属/role）/ req 构造（D9 modelId 快照+回退）/ carried listener / 幂等注册

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 会话存储（消息查询能力）
const mockSession = {
  getMessage: jest.fn(),
  getActiveBranchMessagesFull: jest.fn(),
};

jest.mock('../../../sessionManager', () => ({
  SessionManager: jest.fn(() => mockSession),
}));

jest.mock('../../../session', () => ({
  getSqliteBackend: jest.fn(() => ({})),
}));

// info mock dispatch（断言 req 构造与 subscriber 选择）
jest.mock('../dispatch', () => ({
  dispatchStreamRequest: jest.fn(),
}));

// info mock stream（getStreamManager）
const mockManager = {
  setSteerContinuationHandler: jest.fn(),
  addListener: jest.fn(),
  getStream: jest.fn(),
};

jest.mock('../../index', () => ({
  getStreamManager: jest.fn(() => mockManager),
}));

import { dispatchStreamRequest } from '../dispatch';
import {
  edgeSteerContinuationHandler,
  registerEdgeSteerContinuation,
} from '../edgeSteerContinuation';
import type { PersistentMessage } from '../../../session/types';
import type { StreamListener } from '../../types';

// info 构造持久化消息行
function makeMessage(overrides: Partial<PersistentMessage> = {}): PersistentMessage {
  return {
    id: 'msg-1',
    topicId: 'chat-1',
    role: 'user',
    content: 'steer 文本',
    status: 'complete',
    createdAt: Date.now(),
    ...overrides,
  };
}

// info 构造 mock carried listener
function makeListener(id: string): StreamListener {
  return {
    id,
    kind: 'ipc',
    onChunk: jest.fn(),
    onDone: jest.fn(),
    onPaused: jest.fn(),
    onError: jest.fn(),
    isAlive: jest.fn(() => true),
  };
}

describe('edgeSteerContinuation handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockManager.getStream.mockReturnValue({});
    // info 默认空历史，避免未设置回退分支时读取 undefined
    mockSession.getActiveBranchMessagesFull.mockResolvedValue([]);
  });

  // 测试用例: 消息存在且归属正确 → dispatch 被调用且 req 字段正确（D9 行上 modelId 优先）
  it('构造 steer-continuation req 并 dispatch', async () => {
    mockSession.getMessage.mockResolvedValue(
      makeMessage({ id: 'msg-1', topicId: 'chat-1', modelId: 'model-x' }),
    );
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      topicId: 'edge:chat-1',
      mode: 'started',
      executionIds: ['default'],
    });

    const listener = makeListener('ipc-1');
    await edgeSteerContinuationHandler('edge:chat-1', 'msg-1', 'high', [listener]);

    expect(dispatchStreamRequest).toHaveBeenCalledTimes(1);
    const [, subscriber, req] = (dispatchStreamRequest as jest.Mock).mock
      .calls[0];
    // info carried listener 作为 subscriber
    expect(subscriber).toBe(listener);
    expect(req).toMatchObject({
      topicId: 'edge:chat-1',
      trigger: 'steer-continuation',
      userMessage: 'steer 文本',
      steerUserMessageId: 'msg-1',
      reasoningEffort: 'high',
      edgeParams: {
        conversationId: 'chat-1',
        steerExcludeMessageId: 'msg-1',
        modelId: 'model-x',
      },
    });
  });

  // 测试用例: D9 模型缺失回退旧轮（会话最近带 modelId 的 assistant 行）
  it('行上无 modelId 时从会话最近 assistant 行继承', async () => {
    mockSession.getMessage.mockResolvedValue(
      makeMessage({ id: 'msg-2', modelId: undefined }),
    );
    mockSession.getActiveBranchMessagesFull.mockResolvedValue([
      makeMessage({ id: 'a1', role: 'assistant', modelId: 'model-prev' }),
      makeMessage({ id: 'a2', role: 'assistant', modelId: undefined }),
      makeMessage({ id: 'msg-2' }),
    ]);
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      topicId: 'edge:chat-1',
      mode: 'started',
      executionIds: ['default'],
    });

    await edgeSteerContinuationHandler('edge:chat-1', 'msg-2');

    const [, , req] = (dispatchStreamRequest as jest.Mock).mock.calls[0];
    expect(req.edgeParams.modelId).toBe('model-prev');
  });

  // 测试用例: 消息不存在 → throw（由 failChatContinuation 收口）
  it('消息不存在时抛错', async () => {
    mockSession.getMessage.mockResolvedValue(null);

    await expect(
      edgeSteerContinuationHandler('edge:chat-1', 'msg-missing'),
    ).rejects.toThrow('不存在');
    expect(dispatchStreamRequest).not.toHaveBeenCalled();
  });

  // 测试用例: 跨 topic → throw
  it('steer 行跨会话时抛错', async () => {
    mockSession.getMessage.mockResolvedValue(
      makeMessage({ topicId: 'chat-other' }),
    );

    await expect(
      edgeSteerContinuationHandler('edge:chat-1', 'msg-1'),
    ).rejects.toThrow('跨会话');
    expect(dispatchStreamRequest).not.toHaveBeenCalled();
  });

  // 测试用例: role 非 user → throw
  it('steer 行角色非 user 时抛错', async () => {
    mockSession.getMessage.mockResolvedValue(makeMessage({ role: 'assistant' }));

    await expect(
      edgeSteerContinuationHandler('edge:chat-1', 'msg-1'),
    ).rejects.toThrow('角色');
    expect(dispatchStreamRequest).not.toHaveBeenCalled();
  });

  // 测试用例: carriedListeners 为空时使用合成 listener
  it('无 carried listener 时使用合成 ipc listener', async () => {
    mockSession.getMessage.mockResolvedValue(makeMessage());
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      topicId: 'edge:chat-1',
      mode: 'started',
      executionIds: ['default'],
    });

    await edgeSteerContinuationHandler('edge:chat-1', 'msg-1');

    const [, subscriber] = (dispatchStreamRequest as jest.Mock).mock.calls[0];
    expect(subscriber).toMatchObject({
      kind: 'ipc',
      id: expect.stringContaining('steer-continuation'),
    });
  });

  // 测试用例: 多窗口补挂 — 其余 carried listener 挂回新流（流存在时）
  it('多个 carried listener 时其余补挂到新流', async () => {
    mockSession.getMessage.mockResolvedValue(makeMessage());
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      topicId: 'edge:chat-1',
      mode: 'started',
      executionIds: ['default'],
    });

    const first = makeListener('ipc-1');
    const second = makeListener('ipc-2');
    await edgeSteerContinuationHandler('edge:chat-1', 'msg-1', undefined, [
      first,
      second,
    ]);

    expect(mockManager.addListener).toHaveBeenCalledWith('edge:chat-1', second);
  });

  // 测试用例: 流已终态清除时跳过补挂（避免 createStream 悬挂空流）
  it('新流已清除时不补挂', async () => {
    mockSession.getMessage.mockResolvedValue(makeMessage());
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      topicId: 'edge:chat-1',
      mode: 'started',
      executionIds: ['default'],
    });
    mockManager.getStream.mockReturnValue(undefined);

    const first = makeListener('ipc-1');
    const second = makeListener('ipc-2');
    await edgeSteerContinuationHandler('edge:chat-1', 'msg-1', undefined, [
      first,
      second,
    ]);

    expect(mockManager.addListener).not.toHaveBeenCalled();
  });

  // 测试用例: dispatch 返回错误结果 → throw（触发 failChatContinuation）
  it('dispatch 返回错误结果时抛错', async () => {
    mockSession.getMessage.mockResolvedValue(makeMessage());
    (dispatchStreamRequest as jest.Mock).mockResolvedValue({
      success: false,
      error: 'provider boom',
    });

    await expect(
      edgeSteerContinuationHandler('edge:chat-1', 'msg-1'),
    ).rejects.toThrow('provider boom');
  });
});

describe('registerEdgeSteerContinuation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 测试用例: 幂等注册 — 多次调用只注册一次
  it('多次调用只注册一次', () => {
    registerEdgeSteerContinuation();
    registerEdgeSteerContinuation();

    expect(mockManager.setSteerContinuationHandler).toHaveBeenCalledTimes(1);
    expect(mockManager.setSteerContinuationHandler).toHaveBeenCalledWith(
      edgeSteerContinuationHandler,
    );
  });
});
