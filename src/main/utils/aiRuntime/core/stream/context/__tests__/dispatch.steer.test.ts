// info dispatch.steer.test.ts - dispatch 消费 pendingSteerUserMessageId 测试
// info 覆盖：enqueue 先于 send 的时序（对齐 cherry dispatch L129→L194）；mode=enqueued 透传

// info mock logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 创建 mock Provider
jest.mock('../AgentChatContextProvider', () => ({
  agentChatContextProvider: {
    name: 'agent-session',
    canHandle: jest.fn((topicId: string) =>
      topicId.startsWith('agent-session:'),
    ),
    prepareDispatch: jest.fn(),
  },
}));

jest.mock('../EdgeChatContextProvider', () => ({
  edgeChatContextProvider: {
    name: 'edge',
    canHandle: jest.fn((topicId: string) => !topicId.startsWith('agent-session:')),
    prepareDispatch: jest.fn(),
  },
}));

import { dispatchStreamRequest } from '../dispatch';
import type { SendResult, SendInput } from '../dispatch';
import type { StreamManager } from '../../StreamManager';
import type { StreamListener } from '../../types';
import type { UnifiedStreamRequest } from '../ChatContextProvider';
// info jest.mock hoist 后 import 拿到的是 mock 版本
import { edgeChatContextProvider } from '../EdgeChatContextProvider';

// info mock StreamManager（含 enqueuePendingSteer 调用顺序记录）
type MockStreamManager = StreamManager & {
  hasLiveStream: jest.Mock<boolean, [string]>;
  send: jest.Mock<SendResult, [SendInput]>;
  enqueuePendingSteer: jest.Mock<void, [string, string, string?]>;
};

const getEdgeProvider = () =>
  edgeChatContextProvider as unknown as {
    canHandle: jest.Mock;
    prepareDispatch: jest.Mock;
  };

// info 调用顺序记录（验证 enqueue 先于 send）
const callOrder: string[] = [];

const createMockManager = (): MockStreamManager =>
  ({
    hasLiveStream: jest.fn(() => true),
    enqueuePendingSteer: jest.fn(() => {
      callOrder.push('enqueue');
    }),
    send: jest.fn((): SendResult => {
      callOrder.push('send');
      return { mode: 'enqueued', executionIds: [] };
    }),
  }) as unknown as MockStreamManager;

const createMockSubscriber = (): StreamListener => ({
  id: 'test-subscriber',
  kind: 'ipc',
  onChunk: jest.fn(),
  onDone: jest.fn(),
  onPaused: jest.fn(),
  onError: jest.fn(),
  isAlive: jest.fn(() => true),
});

const baseReq: UnifiedStreamRequest = {
  topicId: 'edge-steer-1',
  trigger: 'submit-message',
  userMessage: '排队消息',
};

describe('dispatch 消费 pendingSteerUserMessageId', () => {
  beforeEach(() => {
    callOrder.length = 0;
    jest.clearAllMocks();
  });

  // 测试用例: enqueue 先于 send（对齐 cherry dispatch L129→L194 时序）
  it('enqueuePendingSteer 先于 send', async () => {
    getEdgeProvider().prepareDispatch.mockResolvedValue({
      topicId: 'edge-steer-1',
      models: [],
      listeners: [],
      isMultiModel: false,
      pendingSteerUserMessageId: 'row-1',
      pendingSteerReasoningEffort: 'high',
    });
    const manager = createMockManager();

    await dispatchStreamRequest(manager, createMockSubscriber(), baseReq);

    expect(manager.enqueuePendingSteer).toHaveBeenCalledWith(
      'edge-steer-1',
      'row-1',
      'high',
    );
    expect(callOrder).toEqual(['enqueue', 'send']);
  });

  // 测试用例: 无 pendingSteerUserMessageId 时不调用 enqueue（普通轮不受影响）
  it('普通轮不调用 enqueue', async () => {
    getEdgeProvider().prepareDispatch.mockResolvedValue({
      topicId: 'edge-normal',
      models: [{ modelId: 'edge-ai', executionId: 'default', start: jest.fn() }],
      listeners: [],
      isMultiModel: false,
    });
    const manager = createMockManager();
    manager.send.mockReturnValue({ mode: 'started', executionIds: ['exec-1'] });

    const res = await dispatchStreamRequest(
      manager,
      createMockSubscriber(),
      baseReq,
    );

    expect(manager.enqueuePendingSteer).not.toHaveBeenCalled();
    expect(res).toMatchObject({ mode: 'started' });
  });

  // 测试用例: mode=enqueued 透传（渲染端据此识别已入队）
  it('mode=enqueued 透传', async () => {
    getEdgeProvider().prepareDispatch.mockResolvedValue({
      topicId: 'edge-steer-1',
      models: [],
      listeners: [],
      isMultiModel: false,
      userMessageId: 'row-1',
      pendingSteerUserMessageId: 'row-1',
      reservedMessages: [{ id: 'row-1', role: 'user', content: '排队消息' }],
    });
    const manager = createMockManager();

    const res = await dispatchStreamRequest(
      manager,
      createMockSubscriber(),
      baseReq,
    );

    expect(res).toMatchObject({
      mode: 'enqueued',
      userMessageId: 'row-1',
      reservedMessages: [{ id: 'row-1', role: 'user', content: '排队消息' }],
    });
  });
});
