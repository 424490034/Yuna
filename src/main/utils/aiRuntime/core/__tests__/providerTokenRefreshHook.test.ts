/**
 * @jest-environment node
 */
// info provider token 刷新钩子单元测试
// info 覆盖：停用 provider 在刷新前被拦截，启用 provider 正常刷新

// info mock provider 策略断言（只拦截 prov-disabled）
jest.mock('../providerPolicyCore', () => {
  const actual = jest.requireActual('../providerPolicyCore');
  return {
    ...actual,
    assertProviderEnabled: jest.fn((providerId: string) => {
      if (providerId === 'prov-disabled') {
        throw new actual.ProviderDisabledError(providerId, '维护中');
      }
    }),
  };
});

import {
  clearAccessTokenRefreshHandlers,
  refreshAccessTokenForProvider,
  registerAccessTokenRefreshHandler,
} from '../providerTokenRefreshHook';
import { ProviderDisabledError } from '../providerPolicyCore';

describe('refreshAccessTokenForProvider', () => {
  beforeEach(() => {
    clearAccessTokenRefreshHandlers();
  });

  it('停用 provider 不触发刷新实现', async () => {
    const handler = jest.fn(async () => 'fresh-token');
    registerAccessTokenRefreshHandler('*', handler);

    await expect(refreshAccessTokenForProvider('prov-disabled')).rejects.toBeInstanceOf(
      ProviderDisabledError,
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it('启用 provider 正常刷新', async () => {
    const handler = jest.fn(async () => 'fresh-token');
    registerAccessTokenRefreshHandler('*', handler);

    await expect(refreshAccessTokenForProvider('prov-enabled')).resolves.toBe('fresh-token');
    expect(handler).toHaveBeenCalledWith('prov-enabled');
  });
});
