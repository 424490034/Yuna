/**
 * @jest-environment node
 */
// info 共享 SSE 流式处理器单元测试
// info 覆盖：事件序列化与思考字段剥离 / 审批通过续轮 / 流异常错误事件

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 审批等待
const mockRegisterApprovalWaiter = jest.fn();
jest.mock('../../../../aiRuntime/core/tools/approvalWaiter', () => ({
  registerApprovalWaiter: (...args: unknown[]) => mockRegisterApprovalWaiter(...args),
  unregisterApprovalWaiter: jest.fn(),
}));

// info mock 工具主动执行
const mockExecuteTool = jest.fn();
jest.mock('../../../../aiRuntime/core/tools/toolExecutor', () => ({
  executeToolAndBuildResumeMessage: (...args: unknown[]) => mockExecuteTool(...args),
}));

// info mock 审批缓存标记
jest.mock('../../../../aiRuntime/core/toolAdapter', () => ({
  markToolApproved: jest.fn(),
}));

import type { ServerResponse } from 'http';
import {
  runFeatureChatStream,
  type FeatureStreamChatAgent,
  type FeatureStreamChatEvent,
} from '../shared/streamChat';

// info 构造可观测的 SSE 响应
function createMockResponse(): {
  res: ServerResponse;
  writes: string[];
  end: jest.Mock;
} {
  const writes: string[] = [];
  const state = { writableEnded: false };
  const end = jest.fn(() => {
    state.writableEnded = true;
  });
  const res = {
    get writableEnded() {
      return state.writableEnded;
    },
    write: jest.fn((chunk: string) => {
      writes.push(chunk);
      return true;
    }),
    end,
  } as unknown as ServerResponse;
  return { res, writes, end };
}

// info 构造事件流 Agent
function createAgent(
  chat: (params: { message: string }) => AsyncIterable<FeatureStreamChatEvent>,
): FeatureStreamChatAgent<{ message: string }> {
  return { chat };
}

describe('runFeatureChatStream', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 测试用例: 事件按 SSE 格式写出，思考完整性字段被剥离
  it('写出事件并剥离思考完整性字段', async () => {
    const agent = createAgent(async function* () {
      yield { type: 'think', content: '思考', signature: 'sig' };
      yield { type: 'done', finishReason: 'stop' };
    });
    const { res, writes, end } = createMockResponse();
    const abortController = new AbortController();

    await runFeatureChatStream(
      agent,
      { message: '你好' },
      'conv-1',
      res,
      abortController,
      'test',
    );

    expect(writes).toHaveLength(2);
    expect(writes[0]).toContain('event: think');
    expect(writes[0]).not.toContain('signature');
    expect(writes[0]).toContain('"content":"思考"');
    expect(writes[1]).toContain('event: done');
    expect(end).toHaveBeenCalledTimes(1);
  });

  // 测试用例: 审批通过后主动执行工具并以继续消息进入下一轮
  it('审批通过后执行工具并续轮', async () => {
    const seenMessages: string[] = [];
    let round = 0;
    const agent = createAgent(async function* (params) {
      seenMessages.push(params.message);
      round++;
      if (round === 1) {
        yield {
          type: 'tool-approval-request',
          approvalId: 'a1',
          toolCallId: 't1',
          toolName: 'page_click_element',
          providerMetadata: { args: { selector: '#a' } },
        };
        return;
      }
      yield { type: 'done', finishReason: 'stop' };
    });
    mockRegisterApprovalWaiter.mockResolvedValue({
      approved: true,
      updatedInput: { selector: '#b' },
    });
    mockExecuteTool.mockResolvedValue('继续消息');
    const { res, writes, end } = createMockResponse();

    await runFeatureChatStream(
      agent,
      { message: '点击' },
      'conv-1',
      res,
      new AbortController(),
      'test',
    );

    expect(seenMessages).toEqual(['点击', '继续消息']);
    expect(mockExecuteTool).toHaveBeenCalledWith(
      agent,
      expect.objectContaining({ message: '点击' }),
      'page_click_element',
      { selector: '#a' },
      { selector: '#b' },
    );
    expect(writes.some((chunk) => chunk.includes('event: tool-approval-request'))).toBe(true);
    expect(writes.some((chunk) => chunk.includes('event: done'))).toBe(true);
    expect(end).toHaveBeenCalledTimes(1);
  });

  // 测试用例: 流异常 → 写出 AI_CHAT_FAILED 错误事件并结束
  it('流异常时写出错误事件', async () => {
    // info 手动构造首次迭代即失败的异步流
    const failingStream: AsyncIterable<FeatureStreamChatEvent> = {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('provider down')),
      }),
    };
    const agent = createAgent(() => failingStream);
    const { res, writes, end } = createMockResponse();

    await runFeatureChatStream(
      agent,
      { message: '你好' },
      'conv-1',
      res,
      new AbortController(),
      'test',
    );

    expect(writes.some((chunk) => chunk.includes('AI_CHAT_FAILED'))).toBe(true);
    expect(writes.some((chunk) => chunk.includes('provider down'))).toBe(true);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
