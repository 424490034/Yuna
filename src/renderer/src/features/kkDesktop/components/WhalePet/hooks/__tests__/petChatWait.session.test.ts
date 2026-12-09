/**
 * petChatWait 会话终态判定测试。
 *
 * 会话快照 agents 表同时含宿主条目与历史子 agent 条目，
 * 只有宿主条目失败才算本轮失败；历史子任务失败必须被忽略。
 */

import { readSessionFailure, waitAssistantReply } from '../petChatWait';

/** 构造 threads:messages 响应外壳 */
const makeResponse = (agents: Record<string, unknown>) =>
  ({ data: { agentSession: { agents } } }) as never;

describe('readSessionFailure 宿主条目判定', () => {
  it('宿主失败返回真实错误', () => {
    expect(
      readSessionFailure(
        makeResponse({ host: { status: 'failed', lastError: '模型不可用', background: false } }),
      ),
    ).toBe('模型不可用');
  });

  it('历史后台子任务失败不影响本轮判定', () => {
    const response = makeResponse({
      host: { status: 'running', background: false },
      'sub-old': { status: 'failed', lastError: '子任务失败', background: true },
    });
    expect(readSessionFailure(response)).toBeNull();
  });

  it('宿主正常但子任务 stopped 时仍视为未失败', () => {
    const response = makeResponse({
      host: { status: 'completed', background: false },
      'sub-1': { status: 'stopped', lastError: '子任务中止', background: true },
    });
    expect(readSessionFailure(response)).toBeNull();
  });

  it('宿主 stopped 返回中止文案', () => {
    expect(
      readSessionFailure(makeResponse({ host: { status: 'stopped', background: false } })),
    ).toBe('对话已中止');
  });

  it('宿主 failed 无错误文案时回落默认失败文案', () => {
    expect(
      readSessionFailure(makeResponse({ host: { status: 'failed', background: false } })),
    ).toBe('对话失败');
  });

  it('无 agents 表返回 null', () => {
    expect(readSessionFailure({ data: {} } as never)).toBeNull();
  });
});

/** 构造带助手消息的会话快照响应 */
const makeFailureWithAssistant = (content: string, lastError?: string) =>
  ({
    data: {
      messages: [{ role: 'assistant', content }],
      agentSession: {
        agents: { host: { status: 'failed', lastError, background: false } },
      },
    },
  }) as never;

describe('waitAssistantReply 失败优先于助手消息', () => {
  it('模型错误已写入助手消息且宿主失败时上报真实原因而非报错正文', async () => {
    const chatFetch = jest.fn().mockResolvedValue(makeFailureWithAssistant('429 配额超限', '模型不可用'));
    await expect(waitAssistantReply(chatFetch as never, 'thread-1', 0)).rejects.toThrow('模型不可用');
  });

  it('宿主失败无错误文案时回落默认失败文案', async () => {
    const chatFetch = jest.fn().mockResolvedValue(makeFailureWithAssistant('429 配额超限'));
    await expect(waitAssistantReply(chatFetch as never, 'thread-1', 0)).rejects.toThrow('对话失败');
  });
});
