// providerConfigToAccount / providerAccountToConfig 的 proxyUrl 映射单元测试（专项 F）
import { describe, expect, it } from '@jest/globals';
import {
  providerConfigToAccount,
  providerAccountToConfig,
} from '../provider-store';
import type {
  ProviderAccount,
  ProviderConfig,
} from '../../../shared/providers/types';

// info 构造最小可用 ProviderConfig
function makeConfig(overrides?: Partial<ProviderConfig>): ProviderConfig {
  return {
    id: 'custom-test',
    name: 'Test Provider',
    type: 'custom',
    apiProtocol: 'openai-completions',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// info 构造最小可用 ProviderAccount
function makeAccount(overrides?: Partial<ProviderAccount>): ProviderAccount {
  return {
    id: 'custom-test',
    vendorId: 'custom',
    label: 'Test Provider',
    authMode: 'api_key',
    apiProtocol: 'openai-completions',
    enabled: true,
    isDefault: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('provider store proxyUrl 映射（专项 F）', () => {
  it('providerConfigToAccount 透传 proxyUrl', () => {
    const account = providerConfigToAccount(
      makeConfig({ proxyUrl: 'http://127.0.0.1:7890' }),
    );
    expect(account.proxyUrl).toBe('http://127.0.0.1:7890');
  });

  it('providerConfigToAccount 未配置 proxyUrl 时保持 undefined', () => {
    const account = providerConfigToAccount(makeConfig());
    expect(account.proxyUrl).toBeUndefined();
  });

  it('providerAccountToConfig 透传 proxyUrl', () => {
    const config = providerAccountToConfig(
      makeAccount({ proxyUrl: 'socks5://127.0.0.1:1080' }),
    );
    expect(config.proxyUrl).toBe('socks5://127.0.0.1:1080');
  });

  it('providerAccountToConfig 未配置 proxyUrl 时保持 undefined', () => {
    const config = providerAccountToConfig(makeAccount());
    expect(config.proxyUrl).toBeUndefined();
  });
});
