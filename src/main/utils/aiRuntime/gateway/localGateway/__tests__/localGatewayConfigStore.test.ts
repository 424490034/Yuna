// info 本地模型网关配置持久化纯逻辑单测

import type { LocalModelGatewayConfig } from '../../../../../../shared/ide/localModelGateway';
import {
  assignGatewayPorts,
  collectUsedPorts,
  normalizeStoredGatewayConfig,
} from '../localGatewayConfigStore';

// info 构造基础配置
function makeConfig(
  patch: Partial<LocalModelGatewayConfig>,
): LocalModelGatewayConfig {
  return {
    id: 'lmg-1',
    name: 'gateway',
    mode: 'single',
    providers: [
      {
        providerId: 'acc-1',
        providerLabel: 'Account',
        priority: 1,
        models: [{ modelId: 'model-1', modelLabel: 'Model' }],
      },
    ],
    failover: {
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    },
    protocol: 'openai-chat',
    lanEnabled: false,
    apiKey: 'sk-yuna-lgw-test',
    port: 23400,
    enabled: false,
    visibleHosts: ['127.0.0.1'],
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

// info 配置归一化
describe('normalizeStoredGatewayConfig', () => {
  it('rejects malformed entries', () => {
    expect(normalizeStoredGatewayConfig(null)).toBeNull();
    expect(normalizeStoredGatewayConfig({ providerId: 'a', modelId: 'b' })).toBeNull();
    expect(normalizeStoredGatewayConfig({ id: 'x' })).toBeNull();
    expect(normalizeStoredGatewayConfig({ id: 'x', providers: [] })).toBeNull();
  });

  it('migrates legacy single provider/model fields', () => {
    const config = normalizeStoredGatewayConfig({
      id: 'lmg-1',
      providerId: 'acc-1',
      providerLabel: 'Account',
      modelId: 'model-1',
      modelLabel: 'Model',
      protocol: 'nope',
      visibleHosts: ['127.0.0.1', '', '127.0.0.1', '192.168.1.8'],
    });
    expect(config).not.toBeNull();
    expect(config?.protocol).toBe('openai-chat');
    expect(config?.name).toBe('Account/Model');
    expect(config?.mode).toBe('single');
    expect(config?.providers).toEqual([
      {
        providerId: 'acc-1',
        providerLabel: 'Account',
        priority: 1,
        models: [{ modelId: 'model-1', modelLabel: 'Model' }],
      },
    ]);
    expect(config?.failover).toEqual({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    expect(config?.apiKey.startsWith('sk-yuna-lgw-')).toBe(true);
    expect(config?.visibleHosts).toEqual(['127.0.0.1', '192.168.1.8']);
    expect(config?.enabled).toBe(false);
  });

  it('normalizes multi provider configs and forces multi mode', () => {
    const config = normalizeStoredGatewayConfig({
      id: 'lmg-2',
      mode: 'single',
      providers: [
        {
          providerId: 'acc-1',
          providerLabel: 'Account',
          priority: 2,
          models: [{ modelId: 'model-1' }],
        },
        {
          providerId: 'acc-2',
          providerLabel: 'Second',
          priority: 1,
          models: [{ modelId: 'model-1' }, { modelId: 'model-2' }],
        },
      ],
      failover: { errorThreshold: 9, cooldownMs: 500, disableProviderOnFailover: false },
    });
    expect(config?.mode).toBe('multi');
    expect(config?.providers).toHaveLength(2);
    expect(config?.providers[0]).toEqual({
      providerId: 'acc-1',
      providerLabel: 'Account',
      priority: 2,
      models: [{ modelId: 'model-1', modelLabel: 'model-1' }],
    });
    expect(config?.failover).toEqual({
      errorThreshold: 9,
      cooldownMs: 1_000,
      disableProviderOnFailover: false,
    });
  });

  it('keeps valid ports and zeroes invalid ports for later allocation', () => {
    expect(
      normalizeStoredGatewayConfig({
        id: 'a',
        providerId: 'p',
        modelId: 'm',
        port: 23410,
      })?.port,
    ).toBe(23410);
    expect(
      normalizeStoredGatewayConfig({
        id: 'a',
        providerId: 'p',
        modelId: 'm',
        port: 70000,
      })?.port,
    ).toBe(0);
  });
});

// info 端口分配
describe('assignGatewayPorts', () => {
  it('keeps unique valid ports and reassigns duplicates from the base port', () => {
    const assigned = assignGatewayPorts([
      makeConfig({ id: 'a', port: 23400 }),
      makeConfig({ id: 'b', port: 23400 }),
      makeConfig({ id: 'c', port: 0 }),
    ]);
    expect(assigned.map((item) => item.port)).toEqual([23400, 23401, 23402]);
  });

  it('preserves non-conflicting higher ports', () => {
    const assigned = assignGatewayPorts([
      makeConfig({ id: 'a', port: 23405 }),
      makeConfig({ id: 'b', port: 23400 }),
    ]);
    expect(assigned.map((item) => item.port)).toEqual([23405, 23400]);
  });
});

// info 端口占用收集
describe('collectUsedPorts', () => {
  it('excludes the updated gateway from used ports', () => {
    const used = collectUsedPorts(
      [makeConfig({ id: 'a', port: 23400 }), makeConfig({ id: 'b', port: 23401 })],
      'a',
    );
    expect([...used]).toEqual([23401]);
  });
});
