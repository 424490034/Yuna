import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../i18n';
import { PluginsPage } from '../index';

/** 导航深链状态 */
const mockNavState: { pluginId: string | null } = { pluginId: null };
/** 打开插件详情 mock */
const mockOpenPluginDetail = jest.fn();

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    pluginId: mockNavState.pluginId,
    openPluginDetail: mockOpenPluginDetail,
  }),
}));

/** 刷新列表 mock */
const mockRefetch = jest.fn().mockResolvedValue(undefined);
/** 启用停用 mock */
const mockToggle = jest.fn().mockResolvedValue({ data: {} });
/** 插件排序 mock */
const mockUpdateOrder = jest.fn().mockResolvedValue({
  data: {
    settings: {
      order: ['builtin.rename-demo', 'builtin.filename-template'],
      hookRanks: {},
      customized: true,
    },
  },
});
/** 保存配置 mock */
const mockUpdateConfig = jest.fn().mockResolvedValue({ data: {} });
/** 日志刷新 mock */
const mockRefetchLogs = jest.fn().mockResolvedValue(undefined);
/** 安装插件 mock */
const mockInstall = jest.fn().mockResolvedValue({ data: {} });
/** 更新插件 mock */
const mockUpdatePlugin = jest.fn().mockResolvedValue({ data: {} });
/** 卸载插件 mock */
const mockUninstall = jest.fn().mockResolvedValue({ data: {} });
/** 诊断刷新 mock */
const mockExecuteCommand = jest.fn().mockResolvedValue({
  data: { result: 'ok' },
});
const mockRefetchDiagnostics = jest.fn().mockResolvedValue(undefined);
/** 市场刷新 mock */
const mockRefetchMarket = jest.fn().mockResolvedValue(undefined);

jest.mock('../../../../../apis/aria2/plugins', () => ({
  useDownloadPluginsList: () => [
    {
      loading: false,
      data: {
        plugins: [
          {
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
          },
          {
            manifest: {
              id: 'builtin.rename-demo',
              name: '重命名插件',
              version: '1.0.0',
              description: '按规则重命名下载文件',
              author: 'Yuna',
              builtin: true,
              hooks: ['afterComplete'],
              commands: [],
              permissions: ['log'],
              config: [],
            },
            enabled: true,
            config: {},
            configFields: [],
            logs: [],
          },
        ],
        order: {
          order: ['builtin.filename-template', 'builtin.rename-demo'],
          hookRanks: {},
          customized: false,
        },
      },
    },
    mockRefetch,
  ],
  useDownloadPluginMarketplace: () => [
    {
      loading: false,
      data: {
        items: [
          {
            id: 'builtin.filename-template',
            name: '文件名模板',
            version: '1.0.0',
            description: '按模板生成文件名',
            author: 'Yuna',
            packagePath: 'C:/plugins/filename-template',
            builtinInstalled: true,
            installedVersion: '1.0.0',
            updateAvailable: false,
          },
        ],
        warnings: [],
      },
    },
    mockRefetchMarket,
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
  useToggleDownloadPlugin: () => [{}, mockToggle],
  useUpdateDownloadPluginConfig: () => [{}, mockUpdateConfig],
  useUpdateDownloadPluginOrder: () => [{}, mockUpdateOrder],
  useSetDownloadPluginHookRank: () => [{}, jest.fn()],
  useDownloadPluginPermissions: () => [{}, jest.fn()],
  useUpdateDownloadPluginPermissions: () => [{}, jest.fn()],
  useInstallDownloadPlugin: () => [{}, mockInstall],
  useUpdateDownloadPlugin: () => [{}, mockUpdatePlugin],
  useUninstallDownloadPlugin: () => [{}, mockUninstall],
  useExecuteDownloadPluginCommand: () => [{}, mockExecuteCommand],
  useDownloadPluginDiagnostics: () => [
    {
      loading: false,
      data: {
        generatedAt: 1700000000000,
        packagesRoot: 'C:/data/download-plugins/packages',
        totals: { installed: 1, enabled: 1, loadErrors: 0 },
        plugins: [
          {
            id: 'builtin.filename-template',
            name: '文件名模板',
            version: '1.0.0',
            builtin: true,
            enabled: true,
            sourceType: 'builtin',
            manifestErrors: [],
            contributions: [],
            ruleCount: 0,
            recentLogs: [],
          },
        ],
        nodes: [],
        edges: [],
      },
    },
    mockRefetchDiagnostics,
  ],
  useDownloadPluginLogs: () => [
    {
      loading: false,
      data: {
        logs: [
          { id: 1, time: 1700000000000, level: 'info', message: '模板已加载' },
        ],
      },
    },
    mockRefetchLogs,
  ],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
  }),
}));

describe('PluginsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNavState.pluginId = null;
  });

  it('根据导航插件标识打开指定插件详情', async () => {
    mockNavState.pluginId = 'builtin.rename-demo';
    render(<PluginsPage />);
    expect(await screen.findByText(/builtin\.rename-demo/)).toBeInTheDocument();
    expect(screen.getByText('按规则重命名下载文件')).toBeInTheDocument();
  });

  it('非法插件标识回退到插件列表', async () => {
    mockNavState.pluginId = 'missing.plugin';
    render(<PluginsPage />);
    expect(
      (await screen.findAllByText(/builtin\.filename-template/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('按模板生成文件名').length).toBeGreaterThan(0);
  });

  it('点击市场卡片打开插件详情', async () => {
    render(<PluginsPage />);
    fireEvent.click(
      await screen.findByLabelText(
        t('Open {0} details', { '0': '文件名模板' }),
      ),
    );
    expect(mockOpenPluginDetail).toHaveBeenCalledWith(
      'builtin.filename-template',
    );
  });

  it('展示插件详情、权限说明与日志', async () => {
    render(<PluginsPage />);
    expect((await screen.findAllByText('文件名模板')).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText('能力与钩子')).toBeInTheDocument();
    expect(screen.getByText('模板已加载')).toBeInTheDocument();
  });

  it('切换启用状态并调用接口', async () => {
    render(<PluginsPage />);
    const switches = await screen.findAllByRole('switch', {
      name: '启用 文件名模板',
    });
    fireEvent.click(switches[0]);
    await waitFor(() => {
      expect(mockToggle).toHaveBeenCalledWith({
        data: { id: 'builtin.filename-template', enabled: false },
      });
    });
  });

  it('保存配置并调用接口', async () => {
    render(<PluginsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(mockUpdateConfig).toHaveBeenCalledWith({
        data: {
          id: 'builtin.filename-template',
          patch: { template: '{name}' },
        },
      });
    });
  });

  it('输入路径安装外部插件', async () => {
    render(<PluginsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '安装插件' }));
    const input = await screen.findByPlaceholderText(
      '插件目录、.zip 或 .yunaext 路径',
    );
    fireEvent.change(input, { target: { value: 'C:/plugins/demo' } });
    fireEvent.click(screen.getByRole('button', { name: /确\s*认/ }));
    await waitFor(() => {
      expect(mockInstall).toHaveBeenCalledWith({
        data: {
          sourcePath: 'C:/plugins/demo',
          confirm: false,
          grants: undefined,
        },
      });
    });
  });

  it('执行插件命令并展示结果', async () => {
    render(<PluginsPage />);
    fireEvent.click(await screen.findByRole('button', { name: /运行|Run/ }));
    await waitFor(() => {
      expect(mockExecuteCommand).toHaveBeenCalledWith({
        data: {
          pluginId: 'builtin.filename-template',
          commandId: 'echo',
          payload: null,
        },
      });
    });
    expect(await screen.findByText('ok')).toBeInTheDocument();
  });

  it('刷新插件注册表、诊断与市场数据', async () => {
    render(<PluginsPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: t('Refresh plugins') }),
    );
    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalled();
      expect(mockRefetchMarket).toHaveBeenCalled();
      expect(mockRefetchDiagnostics).toHaveBeenCalled();
    });
  });

  it('调整插件顺序并调用排序接口', async () => {
    render(<PluginsPage />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: `${t('Move down one')}: 文件名模板`,
      }),
    );
    await waitFor(() => {
      expect(mockUpdateOrder).toHaveBeenCalledWith({
        data: {
          action: 'set',
          order: ['builtin.rename-demo', 'builtin.filename-template'],
        },
      });
    });
  });

  it('重置插件顺序并调用排序接口', async () => {
    render(<PluginsPage />);
    fireEvent.click(await screen.findByTitle(t('Reset plugin order')));
    await waitFor(() => {
      expect(mockUpdateOrder).toHaveBeenCalledWith({
        data: { action: 'reset' },
      });
    });
  });

  it('打开按钩子的插件排序编辑器', async () => {
    render(<PluginsPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: t('Edit hook ranks') }),
    );
    expect(
      await screen.findByText(t('Per-hook plugin rank')),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('builtin.filename-template').length,
    ).toBeGreaterThan(0);
  });

  it('搜索已安装与市场插件并过滤列表', async () => {
    render(<PluginsPage />);
    fireEvent.click((await screen.findAllByText('重命名插件'))[0]);
    const search = screen.getByPlaceholderText(
      t('Search plugins by name, id, description or tags'),
    );
    fireEvent.change(search, { target: { value: 'rename' } });
    expect(screen.getAllByText('重命名插件').length).toBeGreaterThan(0);
    expect(screen.queryByText('文件名模板')).not.toBeInTheDocument();
  });
});
