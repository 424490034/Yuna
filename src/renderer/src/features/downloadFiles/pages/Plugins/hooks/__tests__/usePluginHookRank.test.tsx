import { act, renderHook, waitFor } from '@testing-library/react';
import type { DownloadPluginDescriptor } from '../../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginOrderSettings } from '../../../../../../../../main/utils/downloadPlugins/types';
import { usePluginHookRank } from '../usePluginHookRank';

/** 钩子排序接口 mock */
const mockSetHookRank = jest.fn();

jest.mock('../../../../../../apis/aria2/plugins', () => ({
  useSetDownloadPluginHookRank: () => [{}, mockSetHookRank],
}));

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

/** 构造排序设置 */
const createSettings = (
  order: string[],
  hookRanks: DownloadPluginOrderSettings['hookRanks'],
): DownloadPluginOrderSettings => ({
  order,
  hookRanks,
  customized: true,
});

describe('usePluginHookRank', () => {
  beforeEach(() => {
    mockSetHookRank.mockReset();
  });

  it('默认按钩子前缀后全局顺序展示启用插件', () => {
    const { result } = renderHook(() =>
      usePluginHookRank({
        plugins: PLUGINS,
        settings: createSettings(
          ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
          { beforeCreate: ['plugin.b'] },
        ),
      }),
    );

    expect(result.current.hook).toBe('beforeCreate');
    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.b', 'plugin.a'],
    );
    expect([...result.current.rankedIds]).toEqual(['plugin.b']);
  });

  it('移动后保存使用 set-hook 载荷并应用返回设置', async () => {
    mockSetHookRank.mockResolvedValueOnce({
      data: {
        settings: createSettings(
          ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
          { beforeCreate: ['plugin.a', 'plugin.b'] },
        ),
      },
    });
    const { result } = renderHook(() =>
      usePluginHookRank({
        plugins: PLUGINS,
        settings: createSettings(
          ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
          { beforeCreate: ['plugin.b'] },
        ),
      }),
    );

    act(() => {
      result.current.move('plugin.a', -1);
    });
    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.a', 'plugin.b'],
    );
    expect(result.current.dirty).toBe(true);

    await act(async () => {
      await result.current.save();
    });

    expect(mockSetHookRank).toHaveBeenCalledWith({
      data: {
        action: 'set-hook',
        hook: 'beforeCreate',
        hookOrder: ['plugin.a', 'plugin.b'],
      },
    });
    expect(result.current.saved).toBe(true);
    expect(result.current.dirty).toBe(false);
    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.a', 'plugin.b'],
    );
  });

  it('重置钩子排序后回退到全局顺序', async () => {
    mockSetHookRank.mockResolvedValueOnce({
      data: {
        settings: createSettings(
          ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
          {},
        ),
      },
    });
    const { result } = renderHook(() =>
      usePluginHookRank({
        plugins: PLUGINS,
        settings: createSettings(
          ['plugin.b', 'plugin.a', 'plugin.c', 'plugin.d'],
          { beforeCreate: ['plugin.a', 'plugin.b'] },
        ),
      }),
    );

    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.a', 'plugin.b'],
    );

    await act(async () => {
      await result.current.reset();
    });

    expect(mockSetHookRank).toHaveBeenCalledWith({
      data: {
        action: 'set-hook',
        hook: 'beforeCreate',
        hookOrder: [],
      },
    });
    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.b', 'plugin.a'],
    );
    expect(result.current.rankedIds.size).toBe(0);
  });

  it('保存失败时展示错误并结束加载', async () => {
    mockSetHookRank.mockRejectedValueOnce(new Error('boom'));
    const { result } = renderHook(() =>
      usePluginHookRank({
        plugins: PLUGINS,
        settings: createSettings(['plugin.b', 'plugin.a'], {}),
      }),
    );

    await act(async () => {
      await result.current.save();
    });

    await waitFor(() => {
      expect(result.current.error).toBe('boom');
    });
    expect(result.current.saving).toBe(false);
    expect(result.current.saved).toBe(false);
  });

  it('切换钩子后仅展示对应启用插件', () => {
    const { result } = renderHook(() =>
      usePluginHookRank({
        plugins: PLUGINS,
        settings: createSettings(['plugin.b', 'plugin.a', 'plugin.c'], {}),
      }),
    );

    act(() => {
      result.current.selectHook('afterComplete');
    });

    expect(result.current.hook).toBe('afterComplete');
    expect(result.current.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      ['plugin.c'],
    );
  });
});
