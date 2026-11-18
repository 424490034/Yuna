import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../../i18n';
import type { DownloadPluginDescriptor } from '../../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginOrderSettings } from '../../../../../../../../main/utils/downloadPlugins/types';
import { usePluginHookRank } from '../../hooks/usePluginHookRank';
import { PluginHookRankDialog } from '../PluginHookRankDialog';

/** 钩子排序接口 mock */
const mockSetHookRank = jest.fn();

jest.mock('../../../../../../apis/aria2/plugins', () => ({
  useSetDownloadPluginHookRank: () => [{}, mockSetHookRank],
}));

beforeAll(() => {
  setCurrentLocale('en');
});

/**
 * 构造插件描述
 * @param id 插件标识
 * @param hooks 声明钩子
 * @param enabled 是否启用
 * @returns 插件描述
 */
const createPlugin = (
  id: string,
  hooks: DownloadPluginDescriptor['manifest']['hooks'],
  enabled = true,
): DownloadPluginDescriptor => ({
  manifest: {
    id,
    name: id,
    version: '1.0.0',
    description: id,
    author: 'Yuna',
    builtin: false,
    enabled: true,
    hooks,
    permissions: [],
    config: [],
  },
  enabled,
  config: {},
  configFields: [],
  logs: [],
});

/** 测试插件集合 */
const PLUGINS: DownloadPluginDescriptor[] = [
  createPlugin('plugin.a', ['beforeCreate']),
  createPlugin('plugin.b', ['beforeCreate']),
  createPlugin('plugin.c', ['afterComplete']),
  createPlugin('plugin.d', ['beforeCreate'], false),
];

/** 排序设置 */
const SETTINGS: DownloadPluginOrderSettings = {
  order: ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
  hookRanks: { beforeCreate: ['plugin.b'] },
  customized: true,
};

const onClose = jest.fn();

/** 组合真实排序控制与对话框 */
const Harness: React.FC = () => {
  const controls = usePluginHookRank({ plugins: PLUGINS, settings: SETTINGS });
  return <PluginHookRankDialog controls={controls} onClose={onClose} />;
};

describe('PluginHookRankDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetHookRank.mockResolvedValue({
      data: {
        settings: {
          order: SETTINGS.order,
          hookRanks: { beforeCreate: ['plugin.a', 'plugin.b'] },
          customized: true,
        },
      },
    });
  });

  it('展示钩子适用插件并标记回退全局顺序的插件', () => {
    render(<Harness />);

    expect(screen.getByText(t('Per-hook plugin rank'))).toBeInTheDocument();
    expect(screen.getAllByText('plugin.a').length).toBeGreaterThan(0);
    expect(screen.getAllByText('plugin.b').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('plugin.c')).toHaveLength(0);
    expect(screen.queryAllByText('plugin.d')).toHaveLength(0);
    expect(screen.getByText(t('Uses global order'))).toBeInTheDocument();
  });

  it('移动后保存发送新的钩子顺序', async () => {
    render(<Harness />);

    fireEvent.click(
      screen.getByRole('button', {
        name: `${t('Move up one')}: plugin.a`,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: t('Save') }));

    await waitFor(() => {
      expect(mockSetHookRank).toHaveBeenCalledWith({
        data: {
          action: 'set-hook',
          hook: 'beforeCreate',
          hookOrder: ['plugin.a', 'plugin.b'],
        },
      });
    });
    expect(await screen.findByText(t('Hook rank saved'))).toBeInTheDocument();
  });

  it('重置发送空顺序并回退全局顺序', async () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: t('Reset') }));

    await waitFor(() => {
      expect(mockSetHookRank).toHaveBeenCalledWith({
        data: {
          action: 'set-hook',
          hook: 'beforeCreate',
          hookOrder: [],
        },
      });
    });
  });

  it('切换钩子后展示对应插件', () => {
    render(<Harness />);

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'afterComplete' },
    });

    expect(screen.getAllByText('plugin.c').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('plugin.a')).toHaveLength(0);
  });

  it('保存失败时展示错误反馈', async () => {
    mockSetHookRank.mockRejectedValueOnce(new Error('save failed'));
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: t('Save') }));

    expect(await screen.findByText('save failed')).toBeInTheDocument();
  });
});
