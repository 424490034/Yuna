// info useDetectLang Hook 测试
import { renderHook, act, waitFor } from '@testing-library/react';
import { useDetectLang } from '../useDetectLang';

// info mock 工具模块，避免真实网络请求
const mockDetectLanguageByRange = jest.fn<string | null, [string]>();
mockDetectLanguageByRange.mockReturnValue(null);
jest.mock('../../utils/language', () => ({
  detectLanguageByRange: (text: string) => mockDetectLanguageByRange(text),
}));

// info mock fetch
const mockFetch = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
global.fetch = mockFetch as unknown as typeof fetch;

// info 辅助函数：创建符合 Response 类型的 mock 响应
function createMockResponse(overrides: Partial<Response>): Response {
  return {
    headers: new Headers(),
    ok: true,
    redirected: false,
    status: 200,
    statusText: 'OK',
    type: 'basic' as ResponseType,
    url: '',
    clone: () => createMockResponse(overrides),
    body: null,
    bodyUsed: false,
    arrayBuffer: async () => new ArrayBuffer(0),
    blob: async () => new Blob(),
    formData: async () => new FormData(),
    json: async () => ({}),
    text: async () => '',
    ...overrides,
  } as Response;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDetectLanguageByRange.mockReset();
  mockDetectLanguageByRange.mockReturnValue(null);
  mockFetch.mockReset();
});

describe('useDetectLang', () => {
  it('初始状态：detectedLanguage 为 null、isDetecting 为 false', () => {
    const { result } = renderHook(() => useDetectLang());

    expect(result.current.detectedLanguage).toBeNull();
    expect(result.current.isDetecting).toBe(false);
  });

  it('空文本直接返回 null 且不触发检测', async () => {
    const { result } = renderHook(() => useDetectLang());

    let detected: string | null = 'unset';
    await act(async () => {
      detected = await result.current.detect('   ');
    });

    expect(detected).toBeNull();
    expect(result.current.detectedLanguage).toBeNull();
    expect(mockDetectLanguageByRange).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  describe('range 检测模式', () => {
    it('range 模式成功时返回检测结果', async () => {
      mockDetectLanguageByRange.mockReturnValueOnce('zh-cn');

      const { result } = renderHook(() => useDetectLang({ method: 'range' }));

      let detected: string | null = null;
      await act(async () => {
        detected = await result.current.detect('这是一段中文文本用于测试语言检测');
      });

      expect(detected).toBe('zh-cn');
      expect(result.current.detectedLanguage).toBe('zh-cn');
      expect(mockDetectLanguageByRange).toHaveBeenCalledTimes(1);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('range 模式失败时返回 null', async () => {
      mockDetectLanguageByRange.mockReturnValueOnce(null);

      const { result } = renderHook(() => useDetectLang({ method: 'range' }));

      let detected: string | null = 'unset';
      await act(async () => {
        detected = await result.current.detect('Some short text');
      });

      expect(detected).toBeNull();
      expect(result.current.detectedLanguage).toBeNull();
    });
  });

  describe('LLM 检测模式', () => {
    it('LLM 检测成功时返回结果', async () => {
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        text: async () => 'zh-cn',
      }));

      const { result } = renderHook(() => useDetectLang({ method: 'llm' }));

      let detected: string | null = null;
      await act(async () => {
        detected = await result.current.detect('This is a test text');
      });

      expect(detected).toBe('zh-cn');
      expect(result.current.detectedLanguage).toBe('zh-cn');
      expect(mockDetectLanguageByRange).not.toHaveBeenCalled();
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('LLM 检测失败时返回 null', async () => {
      mockFetch.mockResolvedValueOnce(createMockResponse({ ok: false }));

      const { result } = renderHook(() => useDetectLang({ method: 'llm' }));

      let detected: string | null = 'unset';
      await act(async () => {
        detected = await result.current.detect('Test');
      });

      expect(detected).toBeNull();
      expect(result.current.detectedLanguage).toBeNull();
    });
  });

  describe('auto 模式', () => {
    it('长文本优先使用 range 检测', async () => {
      // info 构建超过 100 token 的长文本
      const longText = '这是一段很长的中文文本。'.repeat(30);
      mockDetectLanguageByRange.mockReturnValueOnce('zh-cn');

      const { result } = renderHook(() => useDetectLang({ method: 'auto' }));

      let detected: string | null = null;
      await act(async () => {
        detected = await result.current.detect(longText);
      });

      expect(detected).toBe('zh-cn');
      expect(mockDetectLanguageByRange).toHaveBeenCalledTimes(1);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('长文本 range 检测失败时回退 LLM', async () => {
      const longText = '这是一段很长的中文文本。'.repeat(30);
      mockDetectLanguageByRange.mockReturnValueOnce(null);
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        text: async () => 'zh-cn',
      }));

      const { result } = renderHook(() => useDetectLang({ method: 'auto' }));

      let detected: string | null = null;
      await act(async () => {
        detected = await result.current.detect(longText);
      });

      expect(detected).toBe('zh-cn');
      expect(mockDetectLanguageByRange).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('isDetecting 状态', () => {
    it('LLM 检测执行期间 isDetecting 为 true', async () => {
      // info 使用 LLM 模式（异步 fetch），确保 isDetecting 在检测期间可观测
      let resolveFetch: (value: Response) => void;
      const fetchPromise = new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
      mockFetch.mockReturnValueOnce(fetchPromise);

      const { result } = renderHook(() => useDetectLang({ method: 'llm' }));

      const detectPromise = result.current.detect('This is a test');

      // info 等待 React 处理 setIsDetecting(true) 的 state 更新
      await waitFor(() => {
        expect(result.current.isDetecting).toBe(true);
      });

      await act(async () => {
        resolveFetch!(createMockResponse({ ok: true, text: async () => 'en-us' }));
        await detectPromise;
      });

      expect(result.current.isDetecting).toBe(false);
    });
  });

  describe('reset', () => {
    it('reset 清空 detectedLanguage', async () => {
      const { result } = renderHook(() => useDetectLang());

      act(() => {
        result.current.reset();
      });

      expect(result.current.detectedLanguage).toBeNull();
      expect(result.current.isDetecting).toBe(false);
    });
  });
});