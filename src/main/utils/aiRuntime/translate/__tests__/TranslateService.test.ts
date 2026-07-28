// info TranslateService 测试
import { TranslateService } from '../TranslateService';

// info mock AiRuntimeCore
const mockStreamChat = jest.fn();
jest.mock('../../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: jest.fn(() => ({
    streamChat: (...args: unknown[]) => mockStreamChat(...args),
    generate: jest.fn(),
  })),
}));

// info mock resolveRuntimeConfigForAccount
const mockResolveConfig = jest.fn();
jest.mock('../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: (...args: unknown[]) => mockResolveConfig(...args),
}));

// info mock logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStreamChat.mockReset();
  mockResolveConfig.mockReset();
});

describe('TranslateService', () => {
  let service: TranslateService;

  beforeEach(() => {
    service = new TranslateService();
  });

  describe('translate', () => {
    it('成功翻译文本并产出 text-delta 事件', async () => {
      // info 模拟异步生成器
      async function* mockFullStream() {
        yield { type: 'text-delta' as const, text: '你好' };
        yield { type: 'text-delta' as const, text: '世界' };
      }

      mockStreamChat.mockResolvedValueOnce({
        streamResult: { fullStream: mockFullStream() },
      });

      const events: Array<{ type: string; text?: string }> = [];
      for await (const event of service.translate({
        text: 'Hello world',
        targetLanguage: 'zh-cn',
      })) {
        events.push(event);
      }

      expect(events.length).toBe(3);
      // info text-delta events
      expect(events[0]).toEqual({ type: 'text-delta', text: '你好' });
      expect(events[1]).toEqual({ type: 'text-delta', text: '世界' });
      // info done event
      expect(events[2]).toEqual({ type: 'done' });
      expect(mockStreamChat).toHaveBeenCalledTimes(1);
    });

    it('模型 ID 有效时透传 runtimeConfigOverride', async () => {
      mockResolveConfig.mockResolvedValueOnce({ model: 'gpt-4', provider: 'openai' });

      async function* mockFullStream() {
        yield { type: 'text-delta' as const, text: 'Bonjour' };
      }

      mockStreamChat.mockResolvedValueOnce({
        streamResult: { fullStream: mockFullStream() },
      });

      const events: Array<{ type: string; text?: string }> = [];
      for await (const event of service.translate({
        text: 'Hello',
        targetLanguage: 'fr-fr',
        modelId: 'openai/gpt-4',
      })) {
        events.push(event);
      }

      expect(events.length).toBe(2);
      expect(mockResolveConfig).toHaveBeenCalledWith('openai/gpt-4');
      expect(mockStreamChat).toHaveBeenCalledWith(
        expect.objectContaining({
          runtimeConfigOverride: { model: 'gpt-4', provider: 'openai' },
        }),
      );
    });

    it('模型 ID 无效时使用默认模型', async () => {
      mockResolveConfig.mockResolvedValueOnce(null);

      async function* mockFullStream() {
        yield { type: 'text-delta' as const, text: 'Hola' };
      }

      mockStreamChat.mockResolvedValueOnce({
        streamResult: { fullStream: mockFullStream() },
      });

      const events: Array<{ type: string; text?: string }> = [];
      for await (const event of service.translate({
        text: 'Hello',
        targetLanguage: 'es-es',
        modelId: 'invalid/model',
      })) {
        events.push(event);
      }

      expect(events.length).toBe(2);
      expect(mockStreamChat).toHaveBeenCalledWith(
        expect.objectContaining({
          runtimeConfigOverride: undefined,
        }),
      );
    });

    it('流式错误事件被正确传播', async () => {
      async function* mockFullStream() {
        yield { type: 'error' as const, error: 'API 超时' };
      }

      mockStreamChat.mockResolvedValueOnce({
        streamResult: { fullStream: mockFullStream() },
      });

      const events: Array<{ type: string; message?: string; code?: string }> = [];
      for await (const event of service.translate({
        text: 'Hello',
        targetLanguage: 'zh-cn',
      })) {
        events.push(event);
      }

      expect(events.length).toBe(1);
      expect(events[0].type).toBe('error');
      expect(events[0].message).toBe('API 超时');
      expect(events[0].code).toBe('TRANSLATE_STREAM_ERROR');
    });

    it('AbortError 被静默忽略', async () => {
      mockStreamChat.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));

      const events: Array<{ type: string }> = [];
      for await (const event of service.translate({
        text: 'Hello',
        targetLanguage: 'zh-cn',
      })) {
        events.push(event);
      }

      // info AbortError 不应产出任何事件
      expect(events.length).toBe(0);
    });

    it('其他异常产出 error 事件', async () => {
      mockStreamChat.mockRejectedValueOnce(new Error('网络错误'));

      const events: Array<{ type: string; message?: string; code?: string }> = [];
      for await (const event of service.translate({
        text: 'Hello',
        targetLanguage: 'zh-cn',
      })) {
        events.push(event);
      }

      expect(events.length).toBe(1);
      expect(events[0].type).toBe('error');
      expect(events[0].message).toContain('网络错误');
      expect(events[0].code).toBe('TRANSLATE_ERROR');
    });
  });

  describe('detectLanguage', () => {
    it('调用 core.generate 并返回检测结果', async () => {
      const mockGenerate = jest.fn().mockResolvedValueOnce({ text: 'zh-cn' });
      const getAiRuntimeCore = jest.requireMock('../../core/AiRuntimeCore').getAiRuntimeCore;
      getAiRuntimeCore.mockReturnValueOnce({
        generate: mockGenerate,
        streamChat: jest.fn(),
      });

      const result = await service.detectLanguage('Hello world');

      expect(result).toBe('zh-cn');
      expect(mockGenerate).toHaveBeenCalledTimes(1);
    });

    it('检测结果为 unknown 时返回 null', async () => {
      const mockGenerate = jest.fn().mockResolvedValueOnce({ text: 'unknown' });
      const getAiRuntimeCore = jest.requireMock('../../core/AiRuntimeCore').getAiRuntimeCore;
      getAiRuntimeCore.mockReturnValueOnce({
        generate: mockGenerate,
        streamChat: jest.fn(),
      });

      const result = await service.detectLanguage('???');

      expect(result).toBeNull();
    });

    it('AbortError 时返回 null', async () => {
      const mockGenerate = jest.fn().mockRejectedValueOnce(
        Object.assign(new Error('aborted'), { name: 'AbortError' }),
      );
      const getAiRuntimeCore = jest.requireMock('../../core/AiRuntimeCore').getAiRuntimeCore;
      getAiRuntimeCore.mockReturnValueOnce({
        generate: mockGenerate,
        streamChat: jest.fn(),
      });

      const result = await service.detectLanguage('Hello', 'model-id', new AbortController().signal);

      expect(result).toBeNull();
    });
  });
});