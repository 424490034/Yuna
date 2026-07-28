// info useTranslateHistory Hook 测试
import { renderHook, act, waitFor } from '@testing-library/react';
import { useTranslateHistory } from '../useTranslateHistory';

// info mock 外部依赖
jest.mock('../../../../../../../setupAxios', () => ({
  getServePort: jest.fn(() => 13114),
}));

jest.mock('../../../../../../consts/request', () => ({
  NodeIPCServerUrl: {
    TranslateHistoryList: '/translate/history/list',
    TranslateHistoryAdd: '/translate/history/add',
    TranslateHistoryDelete: '/translate/history/delete',
    TranslateHistoryClear: '/translate/history/clear',
  },
}));

// info mock fetch
const mockFetch = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
global.fetch = mockFetch as unknown as typeof fetch;

// info 辅助函数：创建符合 Response 类型的 mock 响应
function createMockResponse(overrides: Partial<Response> & { json?: () => Promise<unknown> }): Response {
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
  mockFetch.mockReset();
});

describe('useTranslateHistory', () => {
  describe('初始状态', () => {
    it('初始 items 为空数组，初始化完成后 loading 为 false', async () => {
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [] } }),
      }));

      const { result } = renderHook(() => useTranslateHistory());

      expect(result.current.items).toEqual([]);

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });

    it('初始化时自动调用 refresh 加载列表', async () => {
      const mockList = [
        {
          id: '1',
          sourceText: 'Hello',
          targetText: '你好',
          sourceLanguage: 'en-us',
          targetLanguage: 'zh-cn',
          createdAt: '2024-01-01T00:00:00Z',
        },
      ];

      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: mockList } }),
      }));

      const { result } = renderHook(() => useTranslateHistory());

      await waitFor(() => {
        expect(result.current.items).toEqual(mockList);
      });
    });
  });

  describe('add', () => {
    it('添加成功后 items 包含新记录', async () => {
      // info 第一次调用：初始化加载（空列表）
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [] } }),
      }));

      const { result } = renderHook(() => useTranslateHistory());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // info 第二次调用：add 请求
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { success: true } }),
      }));

      // info 第三次调用：add 后的 refresh
      const newItem = {
        id: '1',
        sourceText: 'Hello',
        targetText: '你好',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
        createdAt: '2024-01-01T00:00:00Z',
      };
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [newItem] } }),
      }));

      await act(async () => {
        await result.current.add({
          sourceText: 'Hello',
          targetText: '你好',
          sourceLanguage: 'en-us',
          targetLanguage: 'zh-cn',
        });
      });

      expect(result.current.items).toHaveLength(1);
      expect(result.current.items[0].sourceText).toBe('Hello');
    });
  });

  describe('remove', () => {
    it('删除后 items 不再包含该记录', async () => {
      const existingItem = {
        id: '1',
        sourceText: 'Hello',
        targetText: '你好',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
        createdAt: '2024-01-01T00:00:00Z',
      };
      const secondItem = {
        id: '2',
        sourceText: 'Hi',
        targetText: '嗨',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
        createdAt: '2024-01-01T00:00:00Z',
      };

      // info 第一次调用：初始化加载（包含 1 条记录）
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [existingItem, secondItem] } }),
      }));

      const { result } = renderHook(() => useTranslateHistory());

      await waitFor(() => {
        expect(result.current.items).toHaveLength(2);
      });

      // info 第二次调用：删除请求
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { success: true } }),
      }));

      // info 第三次调用：删除后的 refresh
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [secondItem] } }),
      }));

      await act(async () => {
        await result.current.remove('1');
      });

      // info 等待 refresh 完成
      await waitFor(() => {
        expect(result.current.items).toHaveLength(1);
      });
      expect(result.current.items[0].id).toBe('2');
    });
  });

  describe('clear', () => {
    it('清空后 items 为空数组', async () => {
      const existingItem = {
        id: '1',
        sourceText: 'Hello',
        targetText: '你好',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
        createdAt: '2024-01-01T00:00:00Z',
      };

      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [existingItem] } }),
      }));

      const { result } = renderHook(() => useTranslateHistory());

      await waitFor(() => {
        expect(result.current.items).toHaveLength(1);
      });

      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { success: true } }),
      }));

      // info 第二次调用：clear 后的 refresh（返回空列表）
      mockFetch.mockResolvedValueOnce(createMockResponse({
        ok: true,
        json: async () => ({ data: { list: [] } }),
      }));

      await act(async () => {
        await result.current.clear();
      });

      // info 等待 refresh 完成
      await waitFor(() => {
        expect(result.current.items).toHaveLength(0);
      });
    });
  });
});