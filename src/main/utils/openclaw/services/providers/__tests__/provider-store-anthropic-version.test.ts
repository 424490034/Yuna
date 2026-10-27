// providerConfigToAccount / providerAccountToConfig 的 anthropicApiVersion 映射单元测试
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
    id: 'anthropic-test',
    name: 'Test Provider',
    type: 'anthropic',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// info 构造最小可用 ProviderAccount
function makeAccount(overrides?: Partial<ProviderAccount>): ProviderAccount {
  return {
    id: 'anthropic-test',
    vendorId: 'anthropic',
    label: 'Test Provider',
    authMode: 'api_key',
    enabled: true,
    isDefault: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('provider store anthropicApiVersion 映射', () => {
  it('providerConfigToAccount 透传 anthropicApiVersion', () => {
    const account = providerConfigToAccount(
      makeConfig({ anthropicApiVersion: '2026-10-21' }),
    );
    expect(account.anthropicApiVersion).toBe('2026-10-21');
  });

  it('providerConfigToAccount 未配置 anthropicApiVersion 时保持 undefined', () => {
    const account = providerConfigToAccount(makeConfig());
    expect(account.anthropicApiVersion).toBeUndefined();
  });

  it('providerAccountToConfig 透传 anthropicApiVersion', () => {
    const config = providerAccountToConfig(
      makeAccount({ anthropicApiVersion: '2026-10-21' }),
    );
    expect(config.anthropicApiVersion).toBe('2026-10-21');
  });

  it('providerAccountToConfig 未配置 anthropicApiVersion 时保持 undefined', () => {
    const config = providerAccountToConfig(makeAccount());
    expect(config.anthropicApiVersion).toBeUndefined();
  });
});
