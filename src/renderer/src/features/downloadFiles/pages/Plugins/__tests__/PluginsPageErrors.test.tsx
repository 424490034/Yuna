import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../i18n';
import { PluginsPage } from '../index';

/** 插件样例 */
const mockPluginFixture = {
  manifest: {
    id: 'builtin.filename-template',
    name: '文件名模板',
    version: '1.0.0',
    description: '按模板生成文件名',
    author: 'Yuna',
    builtin: true,
    hooks: ['beforeCreate'],
    commands: [{ id: 'echo', title: 'Echo command' }],
    permissions: ['log', 'i18n'],
    config: [
      {
        key: 'template',
        label: '文件名模板',
        description: '模板说明',
        type: 'string',
        defaultValue: '{name}',
      },
    ],
  },
  enabled: true,
  config: { template: '{name}' },
  configFields: [
    {
      key: 'template',
      label: '文件名模板',
      description: '模板说明',
      type: 'string',
      defaultValue: '{name}',
    },
  ],
  logs: [],
};

/** 插件列表状态 */
const mockListState: {
  loading: boolean;
  error: { code: string; message: string } | null;
  data:
    | {
        plugins: Array<typeof mockPluginFixture>;
        order: {
          order: string[];
          hookRanks: Record<string, string[]>;
          customized: boolean;
        };
      }
    | undefined;
} = {
  loading: false,
  error: null,
  data: undefined,
};

/** 插件列表刷新 mock */
const mockRefetch = jest.fn(async () => undefined);
/** 市场刷新 mock */
const mockRefetchMarket = jest.fn(async () => undefined);
/** 诊断刷新 mock */
const mockRefetchDiagnostics = jest.fn(async () => undefined);
/** 导航详情 mock */
const mockOpenPluginDetail = jest.fn();
/** 消息 mock */
const mockMessage = {
  success: jest.fn(),
  error: jest.fn(),
  warning: jest.fn(),
};

jest.mock('../../../../../apis/aria2/plugins', () => ({
  useDownloadPluginsList: () => [mockListState, mockRefetch],
  useDownloadPluginMarketplace: () => [
    { loading: false, error: null, data: { items: [], warnings: [] } },
    mockRefetchMarket,
  ],
  useDownloadPluginDiagnostics: () => [
    {
      loading: false,
      error: null,
      data: {
        generatedAt: 1700000000000,
        packagesRoot: 'C:/data/download-plugins/packages',
        totals: { installed: 0, enabled: 0, loadErrors: 0 },
        plugins: [],
        nodes: [],
        edges: [],
      },
    },
    mockRefetchDiagnostics,
  ],
  useDownloadPluginMarketplaceSource: () => [
    { loading: false, data: { source: null } },
    jest.fn().mockResolvedValue(undefined),
  ],
  useSaveDownloadPluginMarketplaceSource: () => [{}, jest.fn()],
  useRefreshDownloadPluginRemoteMarketplace: () => [{}, jest.fn()],
  useDownloadPluginRemoteMarketplace: () => [
    {
      loading: false,
      data: {
        status: 'unconfigured',
        source: null,
        items: [],
        error: null,
        cached: false,
        fetchedAt: null,
      },
    },
    jest.fn().mockResolvedValue(undefined),
  ],
  useInstallDownloadPluginRemote: () => [{}, jest.fn()],
  useUpdateDownloadPluginRemote: () => [{}, jest.fn()],
  useToggleDownloadPlugin: () => [{}, jest.fn().mockResolvedValue({ data: {} })],
  useUpdateDownloadPluginConfig: () => [
    {},
    jest.fn().mockResolvedValue({ data: {} }),
  ],
  useUpdateDownloadPluginOrder: () => [
    {},
    jest.fn().mockResolvedValue({
      data: {
        settings: {
          order: ['builtin.filename-template'],
          hookRanks: {},
          customized: false,
        },
      },
    }),
  ],
  useSetDownloadPluginHookRank: () => [{}, jest.fn()],
  useDownloadPluginPermissions: () => [{}, jest.fn()],
  useUpdateDownloadPluginPermissions: () => [{}, jest.fn()],
  useInstallDownloadPlugin: () => [{}, jest.fn().mockResolvedValue({ data: {} })],
  useUpdateDownloadPlugin: () => [{}, jest.fn().mockResolvedValue({ data: {} })],
  useUninstallDownloadPlugin: () => [
    {},
    jest.fn().mockResolvedValue({ data: {} }),
  ],
  useExecuteDownloadPluginCommand: () => [{}, jest.fn()],
  useDownloadPluginLogs: () => [
    { loading: false, data: { logs: [] } },
    jest.fn().mockResolvedValue(undefined),
  ],
}));

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    pluginId: null,
    openPluginDetail: mockOpenPluginDetail,
  }),
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => mockMessage,
}));

describe('PluginsPage 加载失败态', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListState.loading = false;
    mockListState.error = null;
    mockListState.data = undefined;
    mockRefetch.mockResolvedValue(undefined);
    mockRefetchMarket.mockResolvedValue(undefined);
    mockRefetchDiagnostics.mockResolvedValue(undefined);
  });

  it('初始加载失败时显示错误态与重试按钮', () => {
    mockListState.error = { code: 'E_PLUGIN', message: 'registry offline' };

    render(<PluginsPage />);

    expect(screen.getByText(t('Failed to load plugins'))).toBeInTheDocument();
    expect(screen.getByText('registry offline')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t('Retry') }),
    ).toBeInTheDocument();
    expect(screen.queryByText(t('No plugins'))).not.toBeInTheDocument();
  });

  it('已有数据时刷新失败保留列表并显示错误横幅', async () => {
    mockListState.data = {
      plugins: [mockPluginFixture],
      order: {
        order: ['builtin.filename-template'],
        hookRanks: {},
        customized: false,
      },
    };

    render(<PluginsPage />);
    expect(
      (await screen.findAllByText('文件名模板')).length,
    ).toBeGreaterThan(0);

    mockRefetch.mockImplementation(async () => {
      mockListState.error = {
        code: 'E_PLUGIN',
        message: 'refresh failed',
      };
      throw new Error('refresh failed');
    });

    fireEvent.click(
      screen.getByRole('button', { name: t('Refresh plugins') }),
    );

    expect(
      await screen.findByText(t('Failed to refresh plugins')),
    ).toBeInTheDocument();
    expect(screen.getAllByText('文件名模板').length).toBeGreaterThan(0);
    expect(screen.queryByText(t('Failed to load plugins'))).not.toBeInTheDocument();
  });

  it('重试成功后恢复插件列表', async () => {
    mockListState.error = { code: 'E_PLUGIN', message: 'registry offline' };
    mockRefetch.mockImplementation(async () => {
      mockListState.error = null;
      mockListState.data = {
        plugins: [mockPluginFixture],
        order: {
          order: ['builtin.filename-template'],
          hookRanks: {},
          customized: false,
        },
      };
      return undefined;
    });

    render(<PluginsPage />);
    fireEvent.click(screen.getByRole('button', { name: t('Retry') }));

    expect(
      (await screen.findAllByText('文件名模板')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(t('Failed to load plugins'))).not.toBeInTheDocument();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('重试期间禁用按钮防止重复点击', async () => {
    mockListState.error = { code: 'E_PLUGIN', message: 'registry offline' };
    let resolveRefetch: (() => void) | undefined;
    mockRefetch.mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          resolveRefetch = () => resolve(undefined);
        }),
    );

    render(<PluginsPage />);
    fireEvent.click(screen.getByRole('button', { name: t('Retry') }));

    const retryButton = screen.getByRole('button', { name: t('Retry') });
    await waitFor(() => {
      expect(retryButton).toBeDisabled();
    });

    resolveRefetch?.();
    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });
});
