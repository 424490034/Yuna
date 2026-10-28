// info FileProcessor Hook 回归测试
// info 校验处理器列表筛选、默认处理器保存与错误/loading 状态仍走宿主 API

import { act, renderHook, waitFor } from '@testing-library/react';
import { PRESETS_FILE_PROCESSORS } from '../../../../../../../../shared/fileProcessingPresets';

// info 宿主设置默认处理器触发器
const mockSetDefault = jest.fn();
// info 设置默认处理器 loading 状态
let mockSettingDefault = false;
// info 可用处理器列表
let mockProcessors: Array<{
  id: string;
  feature: string;
  displayName: string;
  available: boolean;
  type: string;
  icon: string;
  description: string;
}> = [];
// info 可用处理器 loading 状态
let mockAvailabilityLoading = false;
// info 提示桩
const mockMessageSuccess = jest.fn();
const mockMessageError = jest.fn();

// info 隔离宿主文件处理器 API
jest.mock('../../../../../../apis/aiRuntime/fileProcessor', () => ({
  useFileProcessorSetDefault: () => [
    { loading: mockSettingDefault },
    mockSetDefault,
  ],
}));

// info 隔离偏好设置 hook，聚焦页面状态管理
jest.mock('../useFileProcessingPreferences', () => ({
  useFileProcessingPreferences: () => ({
    overrides: {},
    loadAllOverrides: jest.fn(),
    saveApiKeys: jest.fn(),
    saveCapabilityOverride: jest.fn(),
    saveOptions: jest.fn(),
    getMergedConfig: jest.fn(),
  }),
}));

// info 隔离可用处理器 hook
jest.mock('../useAvailableFileProcessors', () => ({
  useAvailableFileProcessors: () => ({
    processors: mockProcessors,
    loading: mockAvailabilityLoading,
  }),
}));

// info 隔离 antd 消息提示
jest.mock('antd', () => ({
  message: {
    success: (value: string) => mockMessageSuccess(value),
    error: (value: string) => mockMessageError(value),
  },
}));

import { useFileProcessor } from '../useFileProcessor';

beforeEach(() => {
  jest.clearAllMocks();
  mockSettingDefault = false;
  mockProcessors = [];
  mockAvailabilityLoading = false;
  mockSetDefault.mockResolvedValue({ data: { success: true } });
});

describe('useFileProcessor 宿主源回归', () => {
  it('默认展示全部预设处理器并自动选中首个', async () => {
    const { result } = renderHook(() => useFileProcessor());

    expect(result.current.filteredProcessors).toEqual(PRESETS_FILE_PROCESSORS);
    await waitFor(() => {
      expect(result.current.selectedProcessorId).toBe(
        PRESETS_FILE_PROCESSORS[0].id,
      );
    });
  });

  it('切换功能筛选后列表只保留对应能力处理器', async () => {
    const { result } = renderHook(() => useFileProcessor());

    act(() => {
      result.current.handleFeatureChange('document_to_markdown');
    });

    expect(result.current.filteredProcessors.length).toBeGreaterThan(0);
    expect(
      result.current.filteredProcessors.every((processor) =>
        processor.capabilities.some(
          (capability) => capability.feature === 'document_to_markdown',
        ),
      ),
    ).toBe(true);
    await waitFor(() => {
      expect(result.current.selectedProcessorId).toBe(
        result.current.filteredProcessors[0].id,
      );
    });
  });

  it('设置默认处理器时走宿主接口并提示成功', async () => {
    const { result } = renderHook(() => useFileProcessor());

    await act(async () => {
      await result.current.handleSetDefault('paddleocr');
    });

    expect(mockSetDefault).toHaveBeenCalledWith({
      data: { feature: 'image_to_text', processorId: 'paddleocr' },
    });
    expect(result.current.defaultProcessor).toBe('paddleocr');
    expect(mockMessageSuccess).toHaveBeenCalledWith('默认处理器已更新');
  });

  it('带功能筛选时按当前功能保存默认处理器', async () => {
    const { result } = renderHook(() => useFileProcessor());

    act(() => {
      result.current.handleFeatureChange('document_to_markdown');
    });

    await act(async () => {
      await result.current.handleSetDefault('doc2x');
    });

    expect(mockSetDefault).toHaveBeenCalledWith({
      data: { feature: 'document_to_markdown', processorId: 'doc2x' },
    });
  });

  it('设置默认失败时提示错误且不更新本地状态', async () => {
    mockSetDefault.mockRejectedValueOnce(new Error('host failed'));
    const { result } = renderHook(() => useFileProcessor());

    await act(async () => {
      await result.current.handleSetDefault('paddleocr');
    });

    expect(mockMessageError).toHaveBeenCalledWith('设置默认处理器失败');
    expect(result.current.defaultProcessor).toBe('system');
  });

  it('透传宿主设置默认请求与可用性 loading', () => {
    mockSettingDefault = true;
    mockAvailabilityLoading = true;

    const { result } = renderHook(() => useFileProcessor());

    expect(result.current.settingDefault).toBe(true);
    expect(result.current.loadingAvailability).toBe(true);
  });

  it('可用处理器返回后生成可用性映射', async () => {
    mockProcessors = [
      {
        id: 'paddleocr',
        feature: 'image_to_text',
        displayName: 'PaddleOCR',
        available: false,
        type: 'api',
        icon: '🔤',
        description: 'API 处理器',
      },
    ];

    const { result } = renderHook(() => useFileProcessor());

    await waitFor(() => {
      expect(result.current.availabilities).toEqual({ paddleocr: false });
    });
  });
});
