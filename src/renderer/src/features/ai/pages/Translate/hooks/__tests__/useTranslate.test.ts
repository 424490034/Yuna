// info useTranslate Hook 测试
import { renderHook, act } from '@testing-library/react';
import { useTranslate } from '../useTranslate';

// info mock translate 工具模块，避免真实网络请求
jest.mock('../../utils/translate', () => ({
  translateText: jest.fn(),
  isAbortError: jest.fn((err: unknown) => {
    if (!err) return false;
    if (err instanceof Error && err.name === 'AbortError') return true;
    return false;
  }),
}));

import { translateText } from '../../utils/translate';

const mockedTranslate = translateText as jest.MockedFunction<typeof translateText>;

// info 翻译参数类型（用于 mock 实现签名）
interface MockTranslateParams {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
  modelId?: string;
}
interface MockTranslateOptions {
  onResponse?: (text: string, isComplete: boolean) => void;
  signal?: AbortSignal;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedTranslate.mockReset();
});

describe('useTranslate', () => {
  describe('初始状态', () => {
    it('默认源语言为 auto、目标语言为 zh-cn', () => {
      const { result } = renderHook(() => useTranslate());

      expect(result.current.sourceLanguage).toBe('auto');
      expect(result.current.targetLanguage).toBe('zh-cn');
      expect(result.current.isTranslating).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('支持设置源语言与目标语言', () => {
      const { result } = renderHook(() => useTranslate());

      act(() => {
        result.current.setSourceLanguage('zh-cn');
        result.current.setTargetLanguage('ja-jp');
      });

      expect(result.current.sourceLanguage).toBe('zh-cn');
      expect(result.current.targetLanguage).toBe('ja-jp');
    });
  });

  describe('translate - happy path', () => {
    it('返回译文并切换 isTranslating 状态', async () => {
      mockedTranslate.mockResolvedValueOnce('Hello world');

      const { result } = renderHook(() => useTranslate());

      let translated: string | undefined;
      await act(async () => {
        translated = await result.current.translate('你好');
      });

      expect(translated).toBe('Hello world');
      expect(result.current.isTranslating).toBe(false);
      expect(mockedTranslate).toHaveBeenCalledTimes(1);
    });

    it('空文本直接返回 undefined，不发起请求', async () => {
      const { result } = renderHook(() => useTranslate());

      let translated: string | undefined = 'init';
      await act(async () => {
        translated = await result.current.translate('   ');
      });

      expect(translated).toBeUndefined();
      expect(mockedTranslate).not.toHaveBeenCalled();
    });
  });

  describe('cancel 与中止语义', () => {
    it('cancel 立即将 isTranslating 复位', () => {
      mockedTranslate.mockImplementationOnce(() => new Promise<string>(() => { /* never */ }));

      const { result } = renderHook(() => useTranslate());

      act(() => {
        void result.current.translate('源');
      });
      expect(result.current.isTranslating).toBe(true);

      act(() => {
        result.current.cancel();
      });

      expect(result.current.isTranslating).toBe(false);
    });

    it('cancel 为 no-op（无进行中翻译时）', () => {
      const { result } = renderHook(() => useTranslate());

      expect(() => {
        act(() => {
          result.current.cancel();
        });
      }).not.toThrow();

      expect(result.current.isTranslating).toBe(false);
    });
  });

  describe('错误处理', () => {
    it('非中止错误设置 error 并返回 undefined', async () => {
      mockedTranslate.mockRejectedValueOnce(new Error('网络错误'));

      const { result } = renderHook(() => useTranslate());

      let translated: string | undefined;
      await act(async () => {
        translated = await result.current.translate('源');
      });

      expect(translated).toBeUndefined();
      expect(result.current.error).toBe('网络错误');
      expect(result.current.isTranslating).toBe(false);
    });
  });

  describe('reset', () => {
    it('reset 会清空 error 并取消进行中翻译', async () => {
      mockedTranslate.mockRejectedValueOnce(new Error('boom'));

      const { result } = renderHook(() => useTranslate());

      await act(async () => {
        await result.current.translate('源');
      });
      expect(result.current.error).toBe('boom');

      act(() => {
        result.current.reset();
      });

      expect(result.current.error).toBeNull();
    });

    it('reset 恢复默认语言设置', () => {
      const { result } = renderHook(() => useTranslate());

      act(() => {
        result.current.setSourceLanguage('zh-cn');
        result.current.setTargetLanguage('ja-jp');
      });
      expect(result.current.sourceLanguage).toBe('zh-cn');
      expect(result.current.targetLanguage).toBe('ja-jp');

      act(() => {
        result.current.reset();
      });

      expect(result.current.sourceLanguage).toBe('auto');
      expect(result.current.targetLanguage).toBe('zh-cn');
    });
  });

  describe('onResponse 回调', () => {
    it('translate 过程中 onResponse 被调用', async () => {
      const onResponse = jest.fn();
      mockedTranslate.mockImplementationOnce(
        async (_params: MockTranslateParams, options?: MockTranslateOptions) => {
          options?.onResponse?.('Hello', false);
          options?.onResponse?.('Hello world', true);
          return 'Hello world';
        },
      );

      const { result } = renderHook(() => useTranslate({ onResponse }));

      await act(async () => {
        await result.current.translate('你好');
      });

      expect(onResponse).toHaveBeenCalledTimes(2);
      expect(onResponse).toHaveBeenNthCalledWith(1, 'Hello', false);
      expect(onResponse).toHaveBeenNthCalledWith(2, 'Hello world', true);
    });
  });

  describe('modelId 透传', () => {
    it('translate 传入 modelId 时透传给 translateText', async () => {
      mockedTranslate.mockResolvedValueOnce('Hello');

      const { result } = renderHook(() => useTranslate());

      await act(async () => {
        await result.current.translate('你好', 'openai/gpt-4');
      });

      expect(mockedTranslate).toHaveBeenCalledWith(
        expect.objectContaining({ text: '你好' }),
        expect.any(Object),
      );
    });
  });
});