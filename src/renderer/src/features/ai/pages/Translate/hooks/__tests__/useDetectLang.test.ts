// info useDetectLang Hook 测试
import { renderHook, act } from '@testing-library/react';
import { useDetectLang } from '../useDetectLang';

// info mock translate 工具模块，避免真实网络请求
jest.mock('../../utils/translate', () => ({
  detectTextLanguage: jest.fn(),
  isAbortError: jest.fn((err: unknown) => {
    if (!err) return false;
    if (err instanceof Error && err.name === 'AbortError') return true;
    return false;
  }),
}));

import { detectTextLanguage } from '../../utils/translate';

const mockedDetect = detectTextLanguage as jest.MockedFunction<typeof detectTextLanguage>;

beforeEach(() => {
  jest.clearAllMocks();
  mockedDetect.mockReset();
});

describe('useDetectLang', () => {
  it('初始状态：detectedLanguage 为 null、isDetecting 为 false', () => {
    const { result } = renderHook(() => useDetectLang());

    expect(result.current.detectedLanguage).toBeNull();
    expect(result.current.isDetecting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('空文本直接返回 null 且不触发检测', async () => {
    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = 'unset';
    await act(async () => {
      detected = await result.current.detect('   ');
    });

    expect(detected).toBeNull();
    expect(mockedDetect).not.toHaveBeenCalled();
    expect(result.current.detectedLanguage).toBeNull();
  });

  it('检测成功：返回语言代码并更新状态', async () => {
    mockedDetect.mockResolvedValueOnce('en-us');

    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = null;
    await act(async () => {
      detected = await result.current.detect('Hello world');
    });

    expect(mockedDetect).toHaveBeenCalledTimes(1);
    expect(mockedDetect).toHaveBeenCalledWith(
      { text: 'Hello world' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(detected).toBe('en-us');
    expect(result.current.detectedLanguage).toBe('en-us');
    expect(result.current.isDetecting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('空结果回退为 unknown', async () => {
    mockedDetect.mockResolvedValueOnce('');

    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = null;
    await act(async () => {
      detected = await result.current.detect('xxx');
    });

    expect(detected).toBe('unknown');
    expect(result.current.detectedLanguage).toBe('unknown');
  });

  it('检测失败：设置 error 并返回 null', async () => {
    mockedDetect.mockRejectedValueOnce(new Error('网络错误'));

    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = 'unset';
    await act(async () => {
      detected = await result.current.detect('Hello');
    });

    expect(detected).toBeNull();
    expect(result.current.error).toBe('网络错误');
    expect(result.current.isDetecting).toBe(false);
  });

  it('用户中止：返回 null 且不设置 error', async () => {
    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    mockedDetect.mockRejectedValueOnce(abortError);

    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = 'unset';
    await act(async () => {
      detected = await result.current.detect('Hello');
    });

    expect(detected).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('reset：清空 detectedLanguage 与 error', async () => {
    mockedDetect.mockResolvedValueOnce('zh-cn');

    const { result } = renderHook(() => useDetectLang());

    await act(async () => {
      await result.current.detect('你好');
    });
    expect(result.current.detectedLanguage).toBe('zh-cn');

    act(() => {
      result.current.reset();
    });

    expect(result.current.detectedLanguage).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.isDetecting).toBe(false);
  });

  it('新调用会中止前一次进行中的检测', async () => {
    // info 第一次：永不 resolve（模拟挂起）
    let resolveFirst!: (value: string) => void;
    mockedDetect.mockImplementationOnce(() => new Promise<string>((resolve) => {
      resolveFirst = resolve;
    }));
    mockedDetect.mockResolvedValueOnce('en-us');

    const { result } = renderHook(() => useDetectLang());

    act(() => {
      void result.current.detect('first');
    });
    expect(result.current.isDetecting).toBe(true);

    let secondDetected: string | null = null;
    await act(async () => {
      secondDetected = await result.current.detect('second');
    });

    expect(secondDetected).toBe('en-us');

    // info 第一次挂起的 promise resolve 后不应污染状态
    await act(async () => {
      resolveFirst('zh-cn');
      // info 让微任务落地
      await Promise.resolve();
    });

    // info 状态保持第二次的结果
    expect(result.current.detectedLanguage).toBe('en-us');
  });

  it('卸载时中止进行中的检测', () => {
    // info 挂起 promise
    mockedDetect.mockImplementationOnce(() => new Promise<string>(() => { /* never */ }));

    const { result, unmount } = renderHook(() => useDetectLang());

    act(() => {
      void result.current.detect('Hello');
    });

    // info 卸载不应抛错
    expect(() => unmount()).not.toThrow();
  });
});
