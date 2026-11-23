/**
 * 插件钩子排序接口配置测试：手动触发并使用 set-hook 载荷。
 */
import { DOWNLOAD_PLUGIN_ROUTES } from '../../../../../main/utils/nodeServer/server/aria2/plugins/routes';

/** useRequest 替身 */
const mockUseRequest = jest.fn();

jest.mock('../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import { useSetDownloadPluginHookRank } from '../plugins';

describe('useSetDownloadPluginHookRank', () => {
  beforeEach(() => {
    mockUseRequest.mockReset();
    mockUseRequest.mockReturnValue([{}, jest.fn(), jest.fn()]);
  });

  it('使用 set-hook 动作且手动触发', () => {
    useSetDownloadPluginHookRank();

    expect(mockUseRequest).toHaveBeenCalledWith(
      {
        url: DOWNLOAD_PLUGIN_ROUTES.order,
        method: 'post',
        data: { action: 'set-hook', hook: 'beforeCreate', hookOrder: [] },
      },
      { manual: true },
    );
  });
});
