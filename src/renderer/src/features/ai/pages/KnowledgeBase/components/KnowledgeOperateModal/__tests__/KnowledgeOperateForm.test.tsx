// info KnowledgeOperateForm 回归测试
// info 校验新建知识库提交仍走宿主创建接口，成功后关闭弹窗并刷新列表

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

// info 宿主知识库列表触发器
const mockListFetch = jest.fn();
// info 宿主知识库分组列表触发器
const mockGroupFetch = jest.fn();
// info 宿主知识库创建触发器
const mockCreateFetch = jest.fn();
// info 宿主知识库编辑触发器
const mockEditFetch = jest.fn();
// info 宿主向量模型列表触发器
const mockVectorModelList = jest.fn();
// info 消息提示成功桩
const mockSuccess = jest.fn();

// info 隔离宿主 knowledge API hooks
jest.mock('../../../../../../../apis/ai/knowledge', () => ({
  useAIKnowledgeList: () => [
    {
      data: { list: [] },
      loading: false,
      pagination: { current: 1, pageSize: 20, total: 0 },
    },
    mockListFetch,
  ],
  useAIKnowledgeGroupList: () => [{ loading: false }, mockGroupFetch],
  useAIKnowledgeCreate: () => [{ loading: false }, mockCreateFetch],
  useAIKnowledgeEdit: () => [{ loading: false }, mockEditFetch],
}));

// info 隔离宿主向量模型列表 hook
jest.mock('../../../../../../../apis/ai/vectorModel', () => ({
  useAIKnowledgeVectorModelList: () => [{ loading: false }, mockVectorModelList],
}));

// info 隔离消息提示
jest.mock('../../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({ success: mockSuccess, error: jest.fn() }),
}));

// info 根目录选择改为普通输入，避免弹出系统文件对话框
jest.mock('../../../../../../../components/Form/FolderSelectInput', () => ({
  FolderSelectInput: ({
    value,
    onChange,
    placeholder,
  }: {
    value?: string;
    onChange?: (value?: string) => void;
    placeholder?: string;
  }) => (
    <input
      aria-label="根目录"
      placeholder={placeholder}
      value={value ?? ''}
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
}));

// info 本地嵌入下载按钮与本用例无关
jest.mock('../LocalEmbeddingDownloadButton', () => ({
  __esModule: true,
  default: () => null,
}));

import { KnowledgeBaseStoreProvider } from '../../../providers/useKnowledgeBaseStore';
import { KnowledgeOperateForm } from '../KnowledgeOperateForm';

beforeEach(() => {
  jest.clearAllMocks();
  mockListFetch.mockResolvedValue({ data: { list: [] } });
  mockGroupFetch.mockResolvedValue({ data: [] });
  mockVectorModelList.mockResolvedValue({ data: [] });
  mockCreateFetch.mockResolvedValue({ data: { id: 1 } });
  mockEditFetch.mockResolvedValue({ data: undefined });
});

describe('KnowledgeOperateForm 宿主源回归', () => {
  it('新建知识库提交宿主创建接口并刷新列表', async () => {
    const onClose = jest.fn();
    render(
      <KnowledgeBaseStoreProvider>
        <KnowledgeOperateForm onClose={onClose} />
      </KnowledgeBaseStoreProvider>,
    );

    fireEvent.change(screen.getByLabelText('知识库名称'), {
      target: { value: '新知识库' },
    });
    fireEvent.change(screen.getByLabelText('AI知识库介绍'), {
      target: { value: '知识库介绍' },
    });
    fireEvent.change(screen.getByLabelText('根目录'), {
      target: { value: '/tmp/new-kb' },
    });

    fireEvent.click(screen.getByTestId('confirm-button'));

    await waitFor(() => {
      expect(mockCreateFetch).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: '新知识库',
          description: '知识库介绍',
          rootPath: '/tmp/new-kb',
        }),
      });
    });
    expect(mockEditFetch).not.toHaveBeenCalled();
    expect(mockSuccess).toHaveBeenCalledWith('创建成功');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockListFetch).toHaveBeenCalled();
  });
});
