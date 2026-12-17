// 渲染层系统目录请求配置回归：使用 POST 调用系统目录接口。
import { NodeIPCServerUrl } from '../../../consts/request';

/** useRequest 替身 */
const mockUseRequest = jest.fn();

jest.mock('../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import { useSystemFolderPaths } from '../systemFolder';

describe('useSystemFolderPaths', () => {
  beforeEach(() => {
    mockUseRequest.mockReset();
    mockUseRequest.mockReturnValue([{}, jest.fn(), jest.fn()]);
  });

  it('以 POST 调用系统目录接口', () => {
    useSystemFolderPaths();
    expect(mockUseRequest).toHaveBeenCalledWith({
      url: NodeIPCServerUrl.SystemFolderPaths,
      method: 'post',
    });
  });
});
