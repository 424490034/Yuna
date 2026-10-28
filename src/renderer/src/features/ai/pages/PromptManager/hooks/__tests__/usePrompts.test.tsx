// info PromptManager Hook 回归测试
// info 校验列表/创建/更新/删除仍通过宿主 API hooks，且保存态与刷新链路正常

import { act, renderHook } from '@testing-library/react';
import type { Prompt } from '../../types';

// info 宿主列表请求触发器
const mockListFetch = jest.fn();
// info 宿主创建请求触发器
const mockCreateFetch = jest.fn();
// info 宿主更新请求触发器
const mockUpdateFetch = jest.fn();
// info 宿主删除请求触发器
const mockDeleteFetch = jest.fn();
// info antd 静态确认框
const mockConfirm = jest.fn();

// info 列表 hook 返回的固定状态
const mockListResult = {
  data: { data: [] as Prompt[] },
  loading: false,
  error: null,
};

// info 隔离宿主 API hooks，记录页面实际发出的调用
jest.mock('../../../../../../apis/aiRuntime/prompt', () => ({
  usePromptList: jest.fn(() => [mockListResult, mockListFetch]),
  usePromptCreate: jest.fn(() => [{ loading: false }, mockCreateFetch]),
  usePromptUpdate: jest.fn(() => [{ loading: false }, mockUpdateFetch]),
  usePromptDelete: jest.fn(() => [{ loading: false }, mockDeleteFetch]),
}));

// info usePrompts 仅依赖 antd Modal.confirm，单独隔离
jest.mock('antd', () => ({
  Modal: {
    confirm: (config: unknown) => mockConfirm(config),
  },
}));

import { usePrompts } from '../usePrompts';
import { usePromptList } from '../../../../../../apis/aiRuntime/prompt';

// info 测试用 Prompt
const samplePrompt: Prompt = {
  id: 'p1',
  title: '演示 Prompt',
  content: '演示内容',
  orderKey: '1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockListFetch.mockResolvedValue({ data: { data: [] } });
  mockCreateFetch.mockResolvedValue({ data: { data: samplePrompt } });
  mockUpdateFetch.mockResolvedValue({ data: { data: samplePrompt } });
  mockDeleteFetch.mockResolvedValue({ data: { data: { ok: true } } });
});

describe('usePrompts 宿主源回归', () => {
  it('初始化时读取宿主 Prompt 列表 hook', () => {
    renderHook(() => usePrompts());

    expect(usePromptList).toHaveBeenCalledTimes(1);
  });

  it('refresh 触发宿主列表请求', async () => {
    const { result } = renderHook(() => usePrompts());

    await act(async () => {
      await result.current.refresh();
    });

    expect(mockListFetch).toHaveBeenCalledTimes(1);
  });

  it('创建保存走宿主创建接口，成功后关闭弹窗并刷新列表', async () => {
    const { result } = renderHook(() => usePrompts());

    act(() => {
      result.current.openCreate();
    });
    expect(result.current.editDialogOpen).toBe(true);

    await act(async () => {
      await result.current.save({ title: '新 Prompt', content: '新内容' });
    });

    expect(mockCreateFetch).toHaveBeenCalledWith({
      data: { title: '新 Prompt', content: '新内容' },
    });
    expect(mockUpdateFetch).not.toHaveBeenCalled();
    expect(mockListFetch).toHaveBeenCalledTimes(1);
    expect(result.current.editDialogOpen).toBe(false);
    expect(result.current.saving).toBe(false);
  });

  it('编辑保存走宿主更新接口并携带 id', async () => {
    const { result } = renderHook(() => usePrompts());

    act(() => {
      result.current.openEdit(samplePrompt);
    });

    await act(async () => {
      await result.current.save({ title: '改名', content: '改内容' });
    });

    expect(mockUpdateFetch).toHaveBeenCalledWith({
      data: { id: samplePrompt.id, title: '改名', content: '改内容' },
    });
    expect(mockCreateFetch).not.toHaveBeenCalled();
    expect(mockListFetch).toHaveBeenCalledTimes(1);
  });

  it('保存期间暴露 saving，完成后复位', async () => {
    let resolveCreate: (value: unknown) => void = () => undefined;
    mockCreateFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { result } = renderHook(() => usePrompts());

    act(() => {
      result.current.openCreate();
    });
    act(() => {
      void result.current.save({ title: '慢请求', content: '内容' });
    });

    expect(result.current.saving).toBe(true);

    await act(async () => {
      resolveCreate({ data: { data: samplePrompt } });
      await Promise.resolve();
    });

    expect(result.current.saving).toBe(false);
  });

  it('删除确认后走宿主删除接口并刷新列表', async () => {
    const { result } = renderHook(() => usePrompts());

    act(() => {
      result.current.handleDelete(samplePrompt);
    });

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    const confirmConfig = mockConfirm.mock.calls[0][0] as {
      onOk: () => Promise<void>;
    };

    await act(async () => {
      await confirmConfig.onOk();
    });

    expect(mockDeleteFetch).toHaveBeenCalledWith({
      data: { id: samplePrompt.id },
    });
    expect(mockListFetch).toHaveBeenCalledTimes(1);
  });
});
