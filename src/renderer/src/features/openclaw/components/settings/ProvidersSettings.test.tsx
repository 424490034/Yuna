/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * ProvidersSettings 测试
 * 验证 ProviderCard 编辑模式下 model ID 输入框可编辑（主模型支持编辑，配合多模型配置）
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProvidersSettings } from './ProvidersSettings';

// info ResizeObserver polyfill（antd 使用）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

/* ------------------------------------------------------------------ */
/*  Mock 依赖                                                         */
/* ------------------------------------------------------------------ */

jest.mock('antd', () => {
  const actual = jest.requireActual('antd');
  return {
    ...actual,
    message: {
      config: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
      warning: jest.fn(),
      info: jest.fn(),
      loading: jest.fn(),
      open: jest.fn(),
    },
  };
});

jest.mock('../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
    loading: jest.fn(),
    confirm: jest.fn(),
    open: jest.fn(),
  }),
}));

jest.mock('../../stores/settings', () => {
  const mockSettingsState = { devModeUnlocked: true };
  return {
    useSettingsStore: (selector: any) => {
      if (typeof selector === 'function') {
        return selector(mockSettingsState);
      }
      return mockSettingsState;
    },
  };
});

jest.mock('../../stores/providers', () => {
  const mockState = {
    statuses: [
      {
        id: 'custom-test-1',
        vendorId: 'custom',
        name: 'Test Provider',
        type: 'custom',
        baseUrl: 'https://api.test.com',
        model: 'test-model',
        enabled: true,
        hasKey: true,
        keyMasked: 'sk-...',
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ],
    accounts: [
      {
        id: 'custom-test-1',
        vendorId: 'custom',
        label: 'Test Provider',
        authMode: 'api_key',
        baseUrl: 'https://api.test.com',
        model: 'test-model',
        enabled: true,
        isDefault: false,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ],
    vendors: [
      {
        id: 'custom',
        name: 'Custom',
        icon: 'img/icon/models/custom.svg',
        placeholder: 'API key...',
        requiresApiKey: true,
        showBaseUrl: true,
        showModelId: true,
        modelIdPlaceholder: 'your-provider/model-id',
        defaultModelId: '',
        docsUrl: 'https://docs.example.com',
        docsUrlZh: 'https://docs.example.com/zh',
        category: 'custom',
        supportedAuthModes: ['api_key'],
        defaultAuthMode: 'api_key',
        supportsMultipleAccounts: true,
      },
    ],
    defaultAccountId: null,
    loading: false,
    error: null,
    setProviderSnapshot: jest.fn(),
    setLoading: jest.fn(),
    setError: jest.fn(),
    updateProviderInList: jest.fn(),
    removeProvider: jest.fn(),
    setDefaultAccountId: jest.fn(),
    reset: jest.fn(),
  };
  return {
    useProviderStore: (selector: any) => {
      if (typeof selector === 'function') {
        return selector(mockState);
      }
      return mockState;
    },
  };
});

jest.mock('../../hooks/useProviderSnapshot', () => ({
  useProviderSnapshot: () => ({ refreshSnapshot: jest.fn() }),
}));

jest.mock('../../apis/provider', () => ({
  useProviderUpsert: () => [false, jest.fn()],
  useProviderDelete: () => [false, jest.fn()],
  useProviderValidate: () => [false, jest.fn()],
  useProviderSetDefault: () => [false, jest.fn()],
  useProviderOAuth: () => [false, jest.fn()],
}));

jest.mock('../../lib/host-events', () => ({
  subscribeHostEvent: () => jest.fn(),
}));

jest.mock('../../lib/api-client', () => ({
  invokeIpc: jest.fn(),
}));

/* ------------------------------------------------------------------ */
/*  测试用例                                                           */
/* ------------------------------------------------------------------ */

describe('ProvidersSettings - ProviderCard 编辑模式', () => {
  it('编辑模式下 model ID 输入框可编辑（主模型编辑放开）', async () => {
    render(<ProvidersSettings />);

    // info 等待组件渲染完成
    expect(screen.getByText('Test Provider')).toBeInTheDocument();

    // info 点击编辑按钮进入编辑模式
    const editButton = screen.getByTitle('编辑密钥');
    fireEvent.click(editButton);

    // info 验证模型 ID 输入框出现且可编辑
    const modelIdInput = screen.getByPlaceholderText('your-provider/model-id');
    expect(modelIdInput).toBeInTheDocument();
    expect(modelIdInput).toBeEnabled();
  });

  it('编辑模式下显示多模型配置区块且模型列表可直接编辑', async () => {
    render(<ProvidersSettings />);

    // info 等待组件渲染完成
    expect(screen.getByText('Test Provider')).toBeInTheDocument();

    // info 点击编辑按钮进入编辑模式
    const editButton = screen.getByTitle('编辑密钥');
    fireEvent.click(editButton);

    // info 验证多模型配置区块标题出现
    expect(screen.getByText('多模型配置')).toBeInTheDocument();

    // info 验证模型列表 textarea 出现且可直接编辑（无需展开折叠面板）
    const modelsTextarea = screen.getByLabelText(/模型列表/);
    expect(modelsTextarea).toBeInTheDocument();
    expect(modelsTextarea).toBeEnabled();

    // info 验证占位符文案
    expect(
      screen.getByPlaceholderText('每行一个模型 ID（可选）'),
    ).toBeInTheDocument();
  });

  it('非编辑模式下 model ID 输入框不存在（即不为 disabled）', () => {
    render(<ProvidersSettings />);

    // info 非编辑模式下，模型 ID 输入框不应出现在 DOM 中
    expect(screen.queryByPlaceholderText('your-provider/model-id')).not.toBeInTheDocument();
  });
});