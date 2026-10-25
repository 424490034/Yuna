/**
 * 请求前消息变换接线测试
 * 覆盖：重复 id 保留最后一条、内部 id 不泄漏到线格式、tool-call/tool-result 配对保持。
 */

import type { ModelMessage } from 'ai';

import { buildMessages } from '../messageBuilder';
import type { AiRuntimeStreamParams } from '../types';

/** 构造最小请求参数（仅填充 buildMessages 依赖字段） */
function makeParams(contextMessages: ModelMessage[]): AiRuntimeStreamParams {
  return {
    systemPrompt: '',
    userMessage: 'latest',
    contextMessages,
    tools: {},
  };
}

describe('buildMessages — 请求前消息变换', () => {
  it('相同 id 的重复历史只保留最后一条，且不泄漏内部 id', async () => {
    const contextMessages = [
      { id: 'm1', role: 'user', content: '旧问题' },
      { id: 'm2', role: 'assistant', content: '旧回答' },
      { id: 'm1', role: 'user', content: '新问题' },
    ] as unknown as ModelMessage[];
    const result = await buildMessages(makeParams(contextMessages));
    const texts = result.map((message) => message.content);
    expect(texts).toContain('新问题');
    expect(texts).not.toContain('旧问题');
    // info 内部 id 只用于变换，不进入 provider 线格式
    expect(result.some((message) => 'id' in message)).toBe(false);
  });

  it('tool-call 与其 tool-result 在变换后保持配对', async () => {
    const contextMessages = [
      {
        id: 'call-msg',
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 't1', toolName: 'read', input: { path: 'a.ts' } },
        ],
      },
      {
        id: 'result-msg',
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 't1', toolName: 'read', output: { type: 'text', value: 'ok' } },
        ],
      },
    ] as unknown as ModelMessage[];
    const result = await buildMessages(makeParams(contextMessages));
    const assistant = result.find((message) => message.role === 'assistant');
    const toolResult = result.find((message) => message.role === 'tool');
    expect(assistant).toBeDefined();
    expect(toolResult).toBeDefined();
    const callPart = (assistant?.content as Array<{ type?: string; toolCallId?: string }>).find(
      (part) => part.type === 'tool-call',
    );
    const resultPart = (toolResult?.content as Array<{ type?: string; toolCallId?: string }>).find(
      (part) => part.type === 'tool-result',
    );
    expect(callPart?.toolCallId).toBe('t1');
    expect(resultPart?.toolCallId).toBe('t1');
  });
});
