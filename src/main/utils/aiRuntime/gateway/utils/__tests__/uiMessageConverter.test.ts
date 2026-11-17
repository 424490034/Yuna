// info uiMessageConverter 单元测试
// info 覆盖：多轮历史转换、多模态透传、工具调用/结果转换、system/reasoning part

import {
  uiMessagesToModelMessages,
  uiMessageToUserContent,
} from '../uiMessageConverter';
import type { UIMessage } from 'ai';

describe('uiMessageConverter', () => {
  describe('uiMessageToUserContent', () => {
    it('纯文本消息 → 返回字符串', () => {
      const msg: UIMessage = {
        id: 'u1',
        role: 'user',
        parts: [{ type: 'text', text: '你好' }],
      };
      expect(uiMessageToUserContent(msg)).toBe('你好');
    });

    it('多模态消息（文本 + 图片 URL）→ 返回 UserContent 数组', () => {
      const msg: UIMessage = {
        id: 'u1',
        role: 'user',
        parts: [
          { type: 'text', text: '看看这张图' },
          {
            type: 'file',
            mediaType: 'image/png',
            url: 'data:image/png;base64,AAAA',
          },
        ],
      };
      const content = uiMessageToUserContent(msg);
      expect(Array.isArray(content)).toBe(true);
      const arr = content as { type: string }[];
      expect(arr).toHaveLength(2);
      expect(arr[0]).toEqual({ type: 'text', text: '看看这张图' });
      expect(arr[1]).toEqual({
        type: 'file',
        data: 'data:image/png;base64,AAAA',
        mediaType: 'image/png',
      });
    });

    it('空 parts 消息 → 返回空字符串', () => {
      const msg: UIMessage = { id: 'u1', role: 'user', parts: [] };
      expect(uiMessageToUserContent(msg)).toBe('');
    });
  });

  describe('uiMessagesToModelMessages', () => {
    it('system 消息 → { role: system, content: 文本 }', () => {
      const messages: UIMessage[] = [
        {
          id: 's1',
          role: 'system',
          parts: [{ type: 'text', text: '你是助手' }],
        },
      ];
      const result = uiMessagesToModelMessages(messages);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({ role: 'system', content: '你是助手' });
    });

    it('多轮 user/assistant 历史 → 完整保留（含中间 user 消息）', () => {
      const messages: UIMessage[] = [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: '第一问' }] },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: '第一答' }],
        },
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: '第二问' }] },
      ];
      const result = uiMessagesToModelMessages(messages);
      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({ role: 'user', content: '第一问' });
      expect(result[1]).toEqual({ role: 'assistant', content: '第一答' });
      expect(result[2]).toEqual({ role: 'user', content: '第二问' });
    });

    it('assistant 工具调用（input-available）→ tool-call part', () => {
      const messages: UIMessage[] = [
        {
          id: 'a1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              state: 'input-available',
              toolName: 'search',
              toolCallId: 'call_1',
              input: { query: '测试' },
            },
          ],
        },
      ];
      const result = uiMessagesToModelMessages(messages);
      const content = result[0].content as { type: string }[];
      expect(content[0]).toEqual({
        type: 'tool-call',
        toolCallId: 'call_1',
        toolName: 'search',
        input: { query: '测试' },
      });
    });

    it('assistant 工具结果（output-available）→ tool-result part', () => {
      const messages: UIMessage[] = [
        {
          id: 'a1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              state: 'output-available',
              toolName: 'search',
              toolCallId: 'call_1',
              input: { query: '测试' },
              output: { type: 'text', value: '结果' },
            },
          ],
        },
      ];
      const result = uiMessagesToModelMessages(messages);
      const content = result[0].content as { type: string }[];
      expect(content[0].type).toBe('tool-result');
      expect(content[0]).toMatchObject({
        toolCallId: 'call_1',
        toolName: 'search',
      });
    });

    it('reasoning part → ReasoningPart', () => {
      const messages: UIMessage[] = [
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'reasoning', text: '思考过程' }],
        },
      ];
      const result = uiMessagesToModelMessages(messages);
      const content = result[0].content as { type: string }[];
      expect(content[0]).toEqual({ type: 'reasoning', text: '思考过程' });
    });

    it('空 parts 消息被过滤', () => {
      const messages: UIMessage[] = [
        { id: 'u1', role: 'user', parts: [] },
        { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: '答' }] },
      ];
      const result = uiMessagesToModelMessages(messages);
      expect(result).toHaveLength(1);
      expect(result[0].role).toBe('assistant');
    });

    it('原生回放开启时保留 provider 元数据为 providerOptions', () => {
      const messages: UIMessage[] = [
        {
          id: 'a1',
          role: 'assistant',
          parts: [
            {
              type: 'reasoning',
              text: '思考',
              providerMetadata: { google: { thoughtSignature: 'SIG' } },
            },
          ],
        },
      ];
      const result = uiMessagesToModelMessages(messages, {
        preserveProviderOptions: true,
      });
      const content = result[0].content as {
        type: string;
        providerOptions?: unknown;
      }[];
      expect(content[0]).toEqual({
        type: 'reasoning',
        text: '思考',
        providerOptions: { google: { thoughtSignature: 'SIG' } },
      });
    });
  });
});
