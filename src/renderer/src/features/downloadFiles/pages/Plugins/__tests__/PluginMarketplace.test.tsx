import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { setCurrentLocale, t } from '../../../i18n';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import type { RemoteMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import type { RemoteMarketplaceController } from '../hooks/useRemoteMarketplace';
import { PluginMarketplace } from '../components/PluginMarketplace';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/** 已安装插件描述 */
const INSTALLED: DownloadPluginDescriptor = {
  manifest: {
    id: 'demo.plugin',
    name: '演示插件',
    version: '1.2.0',
    description: '演示权限展示',
    author: 'Yuna',
    builtin: false,
    enabled: true,
    hooks: [],
    permissions: ['log'],
    optionalPermissions: ['http'],
    config: [],
  },
  enabled: true,
  config: {},
  configFields: [],
  logs: [],
};

/** 远程市场条目 */
const REMOTE_ITEM: RemoteMarketplaceItem = {
  id: 'demo.plugin',
  name: '演示插件',
  version: '1.3.0',
  description: '远程市场演示条目',
  author: 'Yuna',
  authorUrl: 'https://example.com/publisher',
  tags: [],
  channel: 'stable',
  marketplaceSource: 'remote',
  remoteVersion: '1.3.0',
  installed: true,
  installedVersion: '1.2.0',
  updateAvailable: false,
  signerKeyId: 'key-demo',
  compatibility: {
    compatible: true,
    reasons: [],
    hostPermissions: ['https://example.com/*'],
    hostPermissionRisk: 'medium',
    engineRange: '>=1.0.0',
  },
  advisory: { blocked: false, advisoryIds: [] },
  signerChanged: false,
  blocked: false,
  blockReasons: [],
  installable: true,
};

/** 远程市场控制器 */
const createController = (
  overrides: Partial<RemoteMarketplaceController> = {},
): RemoteMarketplaceController => ({
  result: {
    status: 'ready',
    source: { url: 'https://index.example.com/market.json', channel: 'stable' },
    items: [REMOTE_ITEM],
    error: null,
    cached: false,
    fetchedAt: 1_700_000_000_000,
  },
  loading: false,
  sourceUrl: '',
  channel: 'stable',
  setSourceUrl: jest.fn(),
  setChannel: jest.fn(),
  saving: false,
  refreshing: false,
  busyId: null,
  consent: null,
  saveSource: jest.fn(),
  refresh: jest.fn(),
  install: jest.fn(),
  update: jest.fn(),
  confirmConsent: jest.fn(),
  cancelConsent: jest.fn(),
  ...overrides,
});

/** 渲染市场 */
const renderMarketplace = (
  controller: RemoteMarketplaceController,
  onUninstallRemote = jest.fn(),
) =>
  render(
    <PluginMarketplace
      items={[]}
      warnings={[]}
      loading={false}
      busyId={null}
      onInstall={jest.fn()}
      onUpdate={jest.fn()}
      onOpenDetail={jest.fn()}
      plugins={[INSTALLED]}
      onUninstallRemote={onUninstallRemote}
      remote={controller}
    />,
  );

describe('PluginMarketplace', () => {
  it('查看远程插件详情并展示权限、签名、兼容性与发布者', () => {
    renderMarketplace(createController());
    fireEvent.click(screen.getByRole('button', { name: t('View details') }));

    expect(screen.getByText(t('Plugin details'))).toBeInTheDocument();
    expect(screen.getByText('Yuna')).toBeInTheDocument();
    expect(screen.getByText('https://example.com/*')).toBeInTheDocument();
    expect(screen.getByText('key-demo')).toBeInTheDocument();
    expect(screen.getByText('>=1.0.0')).toBeInTheDocument();
    expect(screen.getByText(/网络作用域风险/)).toBeInTheDocument();
  });

  it('刷新远程市场', () => {
    const controller = createController();
    renderMarketplace(controller);
    fireEvent.click(
      screen.getByRole('button', { name: t('Refresh remote marketplace') }),
    );
    expect(controller.refresh).toHaveBeenCalledTimes(1);
  });

  it('更新已安装的官方插件', () => {
    const onUpdate = jest.fn();
    const item: DownloadPluginMarketplaceItem = {
      id: 'market.plugin',
      name: 'Market plugin',
      version: '1.1.0',
      description: 'Market plugin description',
      author: 'Yuna',
      packagePath: 'C:/plugins/market-plugin',
      builtinInstalled: true,
      installedVersion: '1.0.0',
      updateAvailable: true,
    };
    render(
      <PluginMarketplace
        items={[item]}
        warnings={[]}
        loading={false}
        busyId={null}
        onInstall={jest.fn()}
        onUpdate={onUpdate}
        onOpenDetail={jest.fn()}
        plugins={[INSTALLED]}
        onUninstallRemote={jest.fn()}
        remote={createController()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Update') }));
    expect(onUpdate).toHaveBeenCalledWith(item);
  });

  it('确认后卸载已安装的远程插件', async () => {
    const onUninstallRemote = jest.fn().mockResolvedValue(undefined);
    renderMarketplace(createController(), onUninstallRemote);

    fireEvent.click(screen.getByRole('button', { name: t('Uninstall') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(t('Uninstall remote plugin'))).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /卸\s*载/ }));

    await waitFor(() => {
      expect(onUninstallRemote).toHaveBeenCalledWith('demo.plugin');
    });
  });
});
