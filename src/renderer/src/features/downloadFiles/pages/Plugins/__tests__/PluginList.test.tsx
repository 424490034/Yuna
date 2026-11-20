import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../i18n';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import { PluginList } from '../components/PluginList';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/** 已安装插件 */
const PLUGIN: DownloadPluginDescriptor = {
  manifest: {
    id: 'demo.plugin',
    name: '演示插件',
    version: '1.0.0',
    description: '演示插件',
    author: 'Yuna',
    builtin: false,
    enabled: true,
    hooks: [],
    permissions: [],
    config: [],
  },
  enabled: true,
  config: {},
  configFields: [],
  logs: [],
};

/** 第二个已安装插件 */
const SECOND_PLUGIN: DownloadPluginDescriptor = {
  ...PLUGIN,
  manifest: {
    ...PLUGIN.manifest,
    id: 'demo.second',
    name: '第二个插件',
  },
};

/** 官方市场更新条目 */
const UPDATE_ITEM: DownloadPluginMarketplaceItem = {
  id: 'demo.plugin',
  name: '演示插件',
  version: '1.1.0',
  description: '演示插件',
  author: 'Yuna',
  packagePath: 'C:/plugins/demo',
  builtinInstalled: false,
  installedVersion: '1.0.0',
  updateAvailable: true,
};

describe('PluginList', () => {
  it('从已安装列表触发市场更新', () => {
    const onUpdate = jest.fn();
    render(
      <PluginList
        plugins={[PLUGIN]}
        activeId="demo.plugin"
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        updates={new Map([['demo.plugin', UPDATE_ITEM]])}
        updateBusyId={null}
        onUpdate={onUpdate}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Update') }));
    expect(onUpdate).toHaveBeenCalledWith(UPDATE_ITEM);
  });

  it('列表行展示本地化版本与钩子数量', () => {
    render(
      <PluginList
        plugins={[PLUGIN]}
        activeId="demo.plugin"
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
      />,
    );
    expect(
      screen.getByText(
        t('{0} · v{1} · {2} hooks', {
          '0': t('External'),
          '1': PLUGIN.manifest.version,
          '2': PLUGIN.manifest.hooks.length,
        }),
      ),
    ).toBeInTheDocument();
  });

  it('无更新条目时不展示更新按钮', () => {
    render(
      <PluginList
        plugins={[PLUGIN]}
        activeId="demo.plugin"
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
      />,
    );
    expect(
      screen.queryByRole('button', { name: t('Update') }),
    ).not.toBeInTheDocument();
  });

  it('触发插件上移、下移与重置', () => {
    const onMove = jest.fn();
    const onResetOrder = jest.fn();
    render(
      <PluginList
        plugins={[PLUGIN, SECOND_PLUGIN]}
        activeId="demo.plugin"
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onMove={onMove}
        onResetOrder={onResetOrder}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: `${t('Move down one')}: ${PLUGIN.manifest.name}`,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: `${t('Move up one')}: ${SECOND_PLUGIN.manifest.name}`,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: t('Reset') }));
    expect(onMove).toHaveBeenNthCalledWith(1, 'demo.plugin', 1);
    expect(onMove).toHaveBeenNthCalledWith(2, 'demo.second', -1);
    expect(onResetOrder).toHaveBeenCalledTimes(1);
  });

  it('搜索生效时禁用排序并提示', () => {
    render(
      <PluginList
        plugins={[PLUGIN, SECOND_PLUGIN]}
        activeId="demo.plugin"
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onMove={jest.fn()}
        onResetOrder={jest.fn()}
        reorderDisabled
      />,
    );
    expect(
      screen.getByText(t('Clear search to reorder plugins')),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `${t('Move up one')}: ${PLUGIN.manifest.name}`,
      }),
    ).toBeDisabled();
  });

  it('展示排序保存中、已保存与错误状态', () => {
    const { rerender } = render(
      <PluginList
        plugins={[PLUGIN, SECOND_PLUGIN]}
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onMove={jest.fn()}
        onResetOrder={jest.fn()}
        orderBusy
      />,
    );
    expect(screen.getByText(t('Saving plugin order...'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('Reset') })).toBeDisabled();

    rerender(
      <PluginList
        plugins={[PLUGIN, SECOND_PLUGIN]}
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onMove={jest.fn()}
        onResetOrder={jest.fn()}
        orderSaved
      />,
    );
    expect(screen.getByText(t('Plugin order saved'))).toBeInTheDocument();

    rerender(
      <PluginList
        plugins={[PLUGIN, SECOND_PLUGIN]}
        busyId={null}
        onSelect={jest.fn()}
        onToggle={jest.fn()}
        onMove={jest.fn()}
        onResetOrder={jest.fn()}
        orderError="保存失败"
      />,
    );
    expect(screen.getByText('保存失败')).toBeInTheDocument();
  });
});
