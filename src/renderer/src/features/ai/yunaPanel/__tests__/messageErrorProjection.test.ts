// info 错误消息投影单测：data-error 可见化、错误去重、错误归属与重试锚点
import type { YuanMessagePart } from '../../../../components/ai/shared/types/parts';
import {
  findRetryUserContent,
  projectLegacyMessages,
  toPanelChatMessages,
} from '../messageMapping';
import type { YunaPanelChatMessage } from '../types';

// info data-error part（与内核 chatError 同文案）
const errorPart: YuanMessagePart = {
  id: 'e1',
  type: 'data-error',
  timestamp: 1,
  data: { message: '账户限流', retryable: true },
};

describe('错误消息投影', () => {
  it('仅含 data-error 的 assistant 转为可见错误态，不产生空白气泡', () => {
    const messages: YunaPanelChatMessage[] = [
      { id: 'u1', role: 'user', content: '问题' },
      { id: 'a1', role: 'assistant', content: '', toolParts: [errorPart] },
    ];

    expect(projectLegacyMessages(messages)).toHaveLength(2);

    const { persistedMessages } = toPanelChatMessages({ messages });

    expect(persistedMessages).toHaveLength(2);
    expect(persistedMessages[1]?.content).toContain('账户限流');
    expect(persistedMessages[1]?.status).toBe('failed');
  });

  it('data-error 与 errorMessage 同文案时只出现一次', () => {
    const messages: YunaPanelChatMessage[] = [
      { id: 'u1', role: 'user', content: '问题' },
      { id: 'a1', role: 'assistant', content: '', toolParts: [errorPart] },
    ];

    const { persistedMessages } = toPanelChatMessages({
      messages,
      errorMessage: '账户限流',
    });

    // info 尾部失败 assistant 正文
    const content = persistedMessages[1]?.content ?? '';
    expect(content.match(/账户限流/g)).toHaveLength(1);
    expect(persistedMessages[1]?.status).toBe('failed');
    expect(persistedMessages[1]?.error?.detail).toBe('账户限流');
  });

  it('错误只归属本轮，历史成功回复不被标记 failed', () => {
    const messages: YunaPanelChatMessage[] = [
      { id: 'u1', role: 'user', content: '旧问题' },
      { id: 'a1', role: 'assistant', content: '旧回答' },
      { id: 'u2', role: 'user', content: '新问题' },
    ];

    const { persistedMessages, failedAssistantIndex } = toPanelChatMessages({
      messages,
      errorMessage: '请求超时',
    });

    expect(persistedMessages).toHaveLength(4);
    expect(persistedMessages[1]).toMatchObject({ content: '旧回答' });
    expect(persistedMessages[1]?.status).toBeUndefined();
    expect(persistedMessages[3]).toMatchObject({
      role: 'assistant',
      content: '请求超时',
      status: 'failed',
    });
    expect(failedAssistantIndex).toBe(3);
  });

  it('流式失败映射为失败 assistant + 重试锚点', () => {
    const messages: YunaPanelChatMessage[] = [
      { id: 'u1', role: 'user', content: '问题' },
      { id: 'a1', role: 'assistant', content: '' },
    ];

    const { persistedMessages, failedAssistantIndex } = toPanelChatMessages({
      messages,
      errorMessage: ' 网络失败 ',
    });

    expect(persistedMessages).toHaveLength(2);
    expect(persistedMessages[1]).toMatchObject({
      role: 'assistant',
      content: '网络失败',
      status: 'failed',
    });
    expect(failedAssistantIndex).toBe(1);
    expect(findRetryUserContent(persistedMessages, failedAssistantIndex)).toBe('问题');
  });
});
