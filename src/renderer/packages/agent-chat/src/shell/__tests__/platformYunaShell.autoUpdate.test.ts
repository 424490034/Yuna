/**
 * 平台壳自动更新路由：更新类 channel 走真实 IDE RPC，不再落到演示 mock。
 */
jest.mock('../../vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { post: jest.fn() },
}));
jest.mock('../../mock/yunaShellMock', () => ({
  createYunaShellMock: jest.fn(),
  installYunaShellMock: jest.fn(),
}));

import { axiosInstance } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import { createYunaShellMock } from '../../mock/yunaShellMock';
import { createPlatformYunaShell } from '../platformYunaShell';

const mockPost = axiosInstance.post as jest.Mock;
const mockCreateShell = createYunaShellMock as jest.Mock;
const mockInvoke = jest.fn(async () => ({ source: 'mock' }));

describe('platformYunaShell 自动更新 RPC', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockInvoke.mockClear();
    mockCreateShell.mockReturnValue({ invoke: mockInvoke });
  });

  it('检查更新调用 /ide/update/rpc 并透传结果', async () => {
    mockPost.mockResolvedValue({
      data: { ok: true, state: 'available', info: { version: '0.2.0' } },
    });
    const shell = createPlatformYunaShell();

    const result = await shell.invoke('auto-update:check');

    expect(mockPost).toHaveBeenCalledWith('/ide/update/rpc', {
      action: 'auto-update:check',
    });
    expect(result).toEqual({
      ok: true,
      state: 'available',
      info: { version: '0.2.0' },
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('更新 RPC 传输失败时诚实返回错误而不回落 mock', async () => {
    mockPost.mockRejectedValue(new Error('network down'));
    const shell = createPlatformYunaShell();

    const result = await shell.invoke('auto-update:download');

    expect(result).toEqual({
      ok: false,
      error: 'update-service-unreachable',
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('非更新 channel 保持原有 mock 委托', async () => {
    const shell = createPlatformYunaShell();

    const result = await shell.invoke('settings:get', { scope: 'global' });

    expect(result).toEqual({ source: 'mock' });
    expect(mockInvoke).toHaveBeenCalledWith('settings:get', {
      scope: 'global',
    });
    expect(mockPost).not.toHaveBeenCalled();
  });
});
