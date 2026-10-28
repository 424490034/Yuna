// info KnowledgeListCard 回归测试
// info 校验列表渲染、空态与删除操作仍走宿主 knowledge 删除/刷新链路

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import type { AIKnowledgeModel } from '../../../../../../apis/ai/knowledge';

// info 宿主知识库列表触发器
const mockListFetch = jest.fn();
// info 宿主知识库分组列表触发器
const mockGroupFetch = jest.fn();
// info 宿主知识库删除触发器
const mockDelFetch = jest.fn();
// info 宿主知识库编辑触发器
const mockEditFetch = jest.fn();
// info 消息提示成功桩
const mockSuccess = jest.fn();

// info 可变列表状态
let mockListState: {
  data?: { list: AIKnowledgeModel[] };
  loading: boolean;
  pagination: { current: number; pageSize: number; total: number };
};

// info 隔离宿主 knowledge API hooks
jest.mock('../../../../../../apis/ai/knowledge', () => ({
  useAIKnowledgeList: () => [mockListState, mockListFetch],
  useAIKnowledgeGroupList: () => [{ loading: false }, mockGroupFetch],
  useAIKnowledgeDel: () => [{ loading: false }, mockDelFetch],
  useAIKnowledgeEdit: () => [{ loading: false }, mockEditFetch],
}));

// info 隔离打开目录接口
jest.mock('../../../../../../apis/basicsOrder', () => ({
  useProjectOpenExplorer: () => [{ loading: false }, jest.fn()],
}));

// info 隔离消息提示
jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: mockSuccess,
    error: jest.fn(),
  }),
}));

// info 隔离窗口容器上下文
jest.mock('../../../../../../providers/windowWrapperConfig', () => ({
  useWindowWrapperConfigContext: () => ({ containerId: undefined }),
}));

import {
  KnowledgeBaseStoreProvider,
} from '../../providers/useKnowledgeBaseStore';
import { KnowledgeListCard } from '../KnowledgeListCard';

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
  mockListFetch.mockResolvedValue({ data: { list: [sampleKnowledge] } });
  mockGroupFetch.mockResolvedValue({ data: [] });
  mockDelFetch.mockResolvedValue({ data: { success: true } });
  mockEditFetch.mockResolvedValue({ data: { success: true } });
  mockListState = {
    data: { list: [sampleKnowledge] },
    loading: false,
    pagination: { current: 1, pageSize: 20, total: 1 },
  };
});

describe('KnowledgeListCard 宿主源回归', () => {
  it('渲染宿主列表数据', () => {
    render(<KnowledgeListCard />, { wrapper });

    expect(screen.getByText('测试知识库')).toBeInTheDocument();
    expect(screen.getByText('测试描述')).toBeInTheDocument();
  });

  it('空列表展示空态', () => {
    mockListState = {
      data: { list: [] },
      loading: false,
      pagination: { current: 1, pageSize: 20, total: 0 },
    };

    render(<KnowledgeListCard />, { wrapper });

    expect(screen.getByText('暂无知识库')).toBeInTheDocument();
  });

  it('删除确认后调用宿主删除接口并刷新列表', async () => {
    render(<KnowledgeListCard />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: /删\s*除/ }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /删\s*除/ })).toHaveLength(2);
    });
    const buttons = screen.getAllByRole('button', { name: /删\s*除/ });
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(
      () => {
        expect(mockDelFetch).toHaveBeenCalledWith({ data: { id: 1 } });
      },
      { timeout: 2000 },
    );

    await waitFor(
      () => {
        expect(mockListFetch).toHaveBeenCalledWith({
          data: { page: 1, pageSize: 20, name: '', groupId: undefined },
        });
      },
      { timeout: 2000 },
    );
    expect(mockSuccess).toHaveBeenCalledWith('删除成功');
  });
});
