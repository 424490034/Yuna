/**
 * 本地模型网关身份桥接纯函数单测
 */
import {
  collectModelIdCandidates,
  mapGatewayIdentityToIdentitySettings,
  pickGatewayIdentityForModel,
} from '../providerIdentityGatewayCore';
import type { LocalModelGatewayConfig } from '../../../../../../shared/ide/localModelGateway';

/** 构造一个最小可用的网关配置 */
function buildConfig(options: {
  enabled?: boolean;
  modelId?: string;
  providerIdentity?: string;
}): LocalModelGatewayConfig {
  const modelId = options.modelId ?? 'deepseek-v4.1-flash';
  return {
    id: 'lmg-test',
    name: 'local',
    mode: 'single',
    providers: [
      {
        providerId: 'custom-8a1a8903',
        providerLabel: '996-ai',
        priority: 1,
        models: [
          {
            modelId,
            modelLabel: modelId,
            providerIdentity: options.providerIdentity as
              | 'opencode-go'
              | 'claude-code'
              | 'codex'
              | 'default'
              | undefined,
          },
        ],
      },
    ],
    failover: { errorThreshold: 3, cooldownMs: 60000, disableProviderOnFailover: true },
    protocol: 'openai-chat',
    apiKey: 'k',
    port: 23400,
    enabled: options.enabled ?? true,
    lanEnabled: false,
    visibleHosts: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('mapGatewayIdentityToIdentitySettings', () => {
  it('把 opencode-go 映射为 opencode 预设', () => {
    expect(mapGatewayIdentityToIdentitySettings('opencode-go')).toEqual({ preset: 'opencode' });
  });

  it('claude-code/codex 原样映射', () => {
    expect(mapGatewayIdentityToIdentitySettings('claude-code')).toEqual({ preset: 'claude-code' });
    expect(mapGatewayIdentityToIdentitySettings('codex')).toEqual({ preset: 'codex' });
  });

  it('default/未知返回 undefined（沿用全局）', () => {
    expect(mapGatewayIdentityToIdentitySettings('default')).toBeUndefined();
    expect(mapGatewayIdentityToIdentitySettings(undefined)).toBeUndefined();
    expect(mapGatewayIdentityToIdentitySettings('nope')).toBeUndefined();
  });
});

describe('collectModelIdCandidates', () => {
  it('包含 requestName、displayName、完整 id 与 id 尾段', () => {
    const candidates = collectModelIdCandidates({
      id: 'ocp-8a1a8903/deepseek-v4.1-flash',
      requestName: 'deepseek-v4.1-flash',
      displayName: 'DeepSeek Flash',
    });
    expect(candidates).toContain('deepseek-v4.1-flash');
    expect(candidates).toContain('ocp-8a1a8903/deepseek-v4.1-flash');
    expect(candidates).toContain('deepseek flash');
  });
});

describe('pickGatewayIdentityForModel', () => {
  it('命中模型绑定并返回 opencode 预设', () => {
    const result = pickGatewayIdentityForModel(
      ['deepseek-v4.1-flash'],
      [buildConfig({ providerIdentity: 'opencode-go' })],
    );
    expect(result).toEqual({ preset: 'opencode' });
  });

  it('禁用网关不参与匹配', () => {
    const result = pickGatewayIdentityForModel(
      ['deepseek-v4.1-flash'],
      [buildConfig({ enabled: false, providerIdentity: 'opencode-go' })],
    );
    expect(result).toBeUndefined();
  });

  it('模型不命中返回 undefined', () => {
    const result = pickGatewayIdentityForModel(['glm-5.3'], [buildConfig({ modelId: 'deepseek-v4.1-flash' })]);
    expect(result).toBeUndefined();
  });

  it('身份为 default 时不覆盖全局', () => {
    const result = pickGatewayIdentityForModel(
      ['deepseek-v4.1-flash'],
      [buildConfig({ providerIdentity: 'default' })],
    );
    expect(result).toBeUndefined();
  });
});
