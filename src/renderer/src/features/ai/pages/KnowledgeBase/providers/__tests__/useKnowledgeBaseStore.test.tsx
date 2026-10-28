// info KnowledgeBase 列表 Store 回归测试
// info 校验列表/分组仍走宿主 knowledge hooks，并覆盖 loading、搜索、分页与刷新参数

import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AIKnowledgeModel } from '../../../../../../apis/ai/knowledge';

// info 宿主知识库列表触发器
const mockListFetch = jest.fn();
// info 宿主知识库分组列表触发器
const mockGroupFetch = jest.fn();

// info 可变列表状态，用于覆盖 loading 与数据场景
let mockListState: {
  data?: { list: AIKnowledgeModel[] };
  loading: boolean;
  pagination: { current: number; pageSize: number; total: number };
};

// info 隔离宿主 knowledge API hooks
jest.mock('../../../../../../apis/ai/knowledge', () => ({
  useAIKnowledgeList: () => [mockListState, mockListFetch],
  useAIKnowledgeGroupList: () => [{ loading: false }, mockGroupFetch],
}));

import {
  KnowledgeBaseStoreProvider,
  useKnowledgeBaseStoreContext,
} from '../useKnowledgeBaseStore';

// info 知识库样例
const sampleKnowledge: AIKnowledgeModel = {
  id: 1,
  name: '测试知识库',
  description: '测试描述',
  rootPath: '/tmp/kb',
  createTime: 1,
  updateTime: 1,
  chunkSize: 1024,
  chunkOverlap: 128,
  chunkStrategy: 'structured',
  chunkSeparator: '\n\n',
  embeddingModelId: '',
  dimensions: 0,
  rerankModelId: '',
  threshold: 0.5,
  documentCount: 5,
  searchMode: 'keyword',
  hybridAlpha: 0.5,
  status: 'completed',
};

// info Provider 包装器
const wrapper = ({ children }: { children: ReactNode }) => (
  <KnowledgeBaseStoreProvider>{children}</KnowledgeBaseStoreProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  mockListFetch.mockResolvedValue({ data: { list: [] } });
  mockGroupFetch.mockResolvedValue({ data: [] });
  mockListState = {
    data: { list: [sampleKnowledge] },
    loading: false,
    pagination: { current: 1, pageSize: 20, total: 1 },
  };
});

describe('KnowledgeBaseStoreProvider 宿主源回归', () => {
  it('读取宿主列表数据与分页信息', () => {
    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    expect(result.current.list).toEqual([sampleKnowledge]);
    expect(result.current.total).toBe(1);
    expect(result.current.page).toBe(1);
    expect(result.current.pageSize).toBe(20);
  });

  it('透传列表 loading 状态', () => {
    mockListState = {
      data: undefined,
      loading: true,
      pagination: { current: 1, pageSize: 20, total: 0 },
    };

    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    expect(result.current.loading).toBe(true);
    expect(result.current.list).toEqual([]);
  });

  it('初始化时加载宿主分组列表', async () => {
    mockGroupFetch.mockResolvedValueOnce({
      data: [{ id: 'g1', name: '分组一', createdAt: 1, updatedAt: 1 }],
    });

    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    expect(mockGroupFetch).toHaveBeenCalledWith({ data: undefined });
  });

  it('搜索时携带关键词与当前分组重新请求列表', async () => {
    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    act(() => {
      result.current.onSelectGroup('g1');
    });
    mockListFetch.mockClear();

    act(() => {
      result.current.onUpdateSearchName('alpha');
    });

    expect(result.current.searchName).toBe('alpha');
    expect(mockListFetch).toHaveBeenCalledWith({
      data: { page: 1, pageSize: 20, name: 'alpha', groupId: 'g1' },
    });
  });

  it('翻页时携带页码与当前搜索条件', () => {
    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    act(() => {
      result.current.onUpdateSearchName('beta');
    });
    mockListFetch.mockClear();

    act(() => {
      result.current.onPageChange(2, 10);
    });

    expect(mockListFetch).toHaveBeenCalledWith({
      data: { page: 2, pageSize: 10, name: 'beta', groupId: undefined },
    });
  });

  it('刷新时使用当前页与筛选条件', () => {
    mockListState = {
      data: { list: [sampleKnowledge] },
      loading: false,
      pagination: { current: 3, pageSize: 50, total: 101 },
    };

    const { result } = renderHook(() => useKnowledgeBaseStoreContext(), {
      wrapper,
    });

    act(() => {
      result.current.onUpdateSearchName('gamma');
    });
    mockListFetch.mockClear();

    act(() => {
      result.current.refresh();
    });

    expect(mockListFetch).toHaveBeenCalledWith({
      data: { page: 3, pageSize: 50, name: 'gamma', groupId: undefined },
    });
  });
});
