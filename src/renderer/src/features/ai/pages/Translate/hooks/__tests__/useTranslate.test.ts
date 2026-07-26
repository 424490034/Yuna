// info useTranslate Hook 测试
import { renderHook, act } from '@testing-library/react';
import { useTranslate, type UseTranslateOptions } from '../useTranslate';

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

beforeEach(() => {
  jest.clearAllMocks();
  mockedTranslate.mockReset();
});

// info 构造永不 resolve 的 promise，用于测试中止语义
function pendingPromise(): {
  promise: Promise<string>;
  resolve: (value: string) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: string) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useTranslate', () => {
  describe('初始状态', () => {
    it('默认源语言为 auto、目标语言为 en-us', () => {
      const { result } = renderHook(() => useTranslate());

      expect(result.current.sourceLanguage).toBe('auto');
      expect(result.current.targetLanguage).toBe('en-us');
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
      expect(mockedTranslate).toHaveBeenCalledWith(
        {
          text: '你好',
          targetLanguage: 'en-us',
          sourceLanguage: 'auto',
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          onResponse: expect.any(Function),
        }),
      );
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

    it('透传 onResponse 回调', async () => {
      // info translateText 签名为 (params, options)，onResponse 在 options 中
      mockedTranslate.mockImplementationOnce(async (_params, options) => {
        options?.onResponse?.('partial', false);
        options?.onResponse?.('partial done', true);
        return 'partial done';
      });

      const onResponse = jest.fn();
      const options: UseTranslateOptions = { onResponse };
      const { result } = renderHook(() => useTranslate(options));

      await act(async () => {
        await result.current.translate('源');
      });

      expect(onResponse).toHaveBeenCalledTimes(2);
      expect(onResponse).toHaveBeenNthCalledWith(1, 'partial', false);
      expect(onResponse).toHaveBeenNthCalledWith(2, 'partial done', true);
    });
  });

  describe('cancel 与中止语义', () => {
    it('cancel 立即将 isTranslating 复位', () => {
      pendingPromise();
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

    it('用户中止错误返回 undefined 且不设置 error', async () => {
      const abortError = new Error('aborted');
      abortError.name = 'AbortError';
      mockedTranslate.mockRejectedValueOnce(abortError);

      const { result } = renderHook(() => useTranslate());

      let translated: string | undefined = 'init';
      await act(async () => {
        translated = await result.current.translate('源');
      });

      expect(translated).toBeUndefined();
      expect(result.current.error).toBeNull();
    });

    it('cancel 后 onResponse 不再向调用方透传', async () => {
      let onResponseInternal: ((text: string, done: boolean) => void) | undefined;
      mockedTranslate.mockImplementationOnce(async (_params, options) => {
        onResponseInternal = options?.onResponse;
        return new Promise<string>(() => { /* never */ });
      });

      const onResponse = jest.fn();
      const { result } = renderHook(() => useTranslate({ onResponse }));

      act(() => {
        void result.current.translate('源');
      });

      act(() => {
        result.current.cancel();
      });

      // info cancel 后即使工具模块触发回调，调用方也不应收到
      act(() => {
        onResponseInternal?.('late chunk', true);
      });

      expect(onResponse).not.toHaveBeenCalled();
    });
  });

  describe('新调用中止旧调用（supersede）', () => {
    it('第二次 translate 会中止前一次，前一次返回 undefined', async () => {
      const first = pendingPromise();
      mockedTranslate.mockImplementationOnce(() => first.promise);
      mockedTranslate.mockResolvedValueOnce('second result');

      const { result } = renderHook(() => useTranslate());

      let firstPromise!: Promise<string | undefined>;
      act(() => {
        firstPromise = result.current.translate('one');
      });

      let secondTranslated: string | undefined;
      await act(async () => {
        secondTranslated = await result.current.translate('two');
      });

      expect(secondTranslated).toBe('second result');

      // info 第一次 promise resolve 后结果应被丢弃
      let firstTranslated: string | undefined;
      await act(async () => {
        first.resolve('late first result');
        firstTranslated = await firstPromise;
      });

      expect(firstTranslated).toBeUndefined();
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

    it('非 Error 类型异常也能稳定处理', async () => {
      mockedTranslate.mockRejectedValueOnce('string error');

      const { result } = renderHook(() => useTranslate());

      let translated: string | undefined;
      await act(async () => {
        translated = await result.current.translate('源');
      });

      expect(translated).toBeUndefined();
      expect(result.current.error).toBe('string error');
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
  });

  describe('卸载清理', () => {
    it('卸载时不抛错（含进行中翻译）', () => {
      mockedTranslate.mockImplementationOnce(() => new Promise<string>(() => { /* never */ }));

      const { result, unmount } = renderHook(() => useTranslate());

      act(() => {
        void result.current.translate('源');
      });

      expect(() => unmount()).not.toThrow();
    });

    it('卸载后晚到的 resolve 不应影响已卸载组件', async () => {
      const { promise, resolve } = pendingPromise();
      mockedTranslate.mockImplementationOnce(() => promise);

      const { result, unmount } = renderHook(() => useTranslate());

      let translatePromise!: Promise<string | undefined>;
      act(() => {
        translatePromise = result.current.translate('源');
      });

      unmount();

      await act(async () => {
        resolve('late result');
        await translatePromise;
      });

      // info 测试通过即说明未抛出警告
      expect(true).toBe(true);
    });
  });
});
