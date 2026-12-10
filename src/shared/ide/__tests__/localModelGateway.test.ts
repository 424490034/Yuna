// info 本地模型网关共享纯函数单测
import {
  buildLocalModelGatewayAddress,
  buildLocalModelGatewayBaseUrl,
  collectLocalModelGatewayModelIds,
  formatLocalModelGatewayHost,
  getLocalModelGatewayProtocolPath,
  isLocalModelGatewayFailoverStatus,
  isLocalModelGatewayProtocol,
  mapGatewayProtocolToProviderProtocol,
  normalizeLocalModelGatewayFailover,
  normalizeLocalModelGatewayMode,
  normalizeLocalModelGatewayModels,
  normalizeLocalModelGatewayProtocol,
  normalizeLocalModelGatewayProviders,
  normalizeLocalModelGatewayRequestedModel,
  pickLocalModelGatewayPort,
  formatLocalGatewayModelAddress,
  parseLocalGatewayModelAddress,
  resolveLocalGatewayProviderBinding,
  resolveDefaultGatewayProtocol,
  sortLocalModelGatewayProvidersForModel,
  type LocalModelGatewayProviderBinding,
} from '../localModelGateway';

// info 底层供应商协议到入站协议默认映射
describe('resolveDefaultGatewayProtocol', () => {
  it('maps provider protocols to inbound gateway protocols', () => {
    expect(resolveDefaultGatewayProtocol('anthropic-messages')).toBe('anthropic-messages');
    expect(resolveDefaultGatewayProtocol('openai-responses')).toBe('openai-responses');
    expect(resolveDefaultGatewayProtocol('google-gemini')).toBe('gemini');
    expect(resolveDefaultGatewayProtocol('openai-completions')).toBe('openai-chat');
  });

  it('falls back to openai chat for missing or unknown protocols', () => {
    expect(resolveDefaultGatewayProtocol(undefined)).toBe('openai-chat');
    expect(resolveDefaultGatewayProtocol(null)).toBe('openai-chat');
    expect(resolveDefaultGatewayProtocol('unknown')).toBe('openai-chat');
  });
});

// info 入站协议到底层供应商协议映射
describe('mapGatewayProtocolToProviderProtocol', () => {
  it('maps inbound protocols to provider protocols', () => {
    expect(mapGatewayProtocolToProviderProtocol('anthropic-messages')).toBe('anthropic-messages');
    expect(mapGatewayProtocolToProviderProtocol('openai-chat')).toBe('openai-completions');
    expect(mapGatewayProtocolToProviderProtocol('openai-responses')).toBe('openai-responses');
    expect(mapGatewayProtocolToProviderProtocol('gemini')).toBe('google-gemini');
  });
});

// info 入站协议暴露路径
describe('getLocalModelGatewayProtocolPath', () => {
  it('returns the protocol path for each inbound protocol', () => {
    expect(getLocalModelGatewayProtocolPath('anthropic-messages')).toBe('/v1/messages');
    expect(getLocalModelGatewayProtocolPath('openai-chat')).toBe('/v1/chat/completions');
    expect(getLocalModelGatewayProtocolPath('openai-responses')).toBe('/v1/responses');
    expect(getLocalModelGatewayProtocolPath('gemini')).toBe('/v1beta');
  });
});

// info 地址拼装
describe('buildLocalModelGatewayAddress', () => {
  it('joins base url and protocol path', () => {
    expect(buildLocalModelGatewayBaseUrl('127.0.0.1', 23400)).toBe('http://127.0.0.1:23400');
    expect(buildLocalModelGatewayAddress('192.168.1.8', 23401, 'openai-chat')).toBe(
      'http://192.168.1.8:23401/v1/chat/completions',
    );
  });

  it('brackets IPv6 hosts', () => {
    expect(formatLocalModelGatewayHost('::1')).toBe('[::1]');
    expect(buildLocalModelGatewayBaseUrl('::1', 23400)).toBe('http://[::1]:23400');
  });
});

// info 协议合法性
describe('local model gateway protocol guards', () => {
  it('accepts known protocols and normalizes unknown ones', () => {
    expect(isLocalModelGatewayProtocol('gemini')).toBe(true);
    expect(isLocalModelGatewayProtocol('nope')).toBe(false);
    expect(normalizeLocalModelGatewayProtocol('nope')).toBe('openai-chat');
  });
});

// info 端口递增挑选
describe('pickLocalModelGatewayPort', () => {
  it('skips used ports from the base port', () => {
    expect(pickLocalModelGatewayPort(new Set())).toBe(23400);
    expect(pickLocalModelGatewayPort(new Set([23400, 23401]))).toBe(23402);
  });

  it('honors a custom base port', () => {
    expect(pickLocalModelGatewayPort(new Set([24000]), 24000)).toBe(24001);
  });
});

// info 模型绑定归一化
describe('normalizeLocalModelGatewayModels', () => {
  it('trims, dedupes and backfills labels', () => {
    expect(
      normalizeLocalModelGatewayModels([
        { modelId: ' glm-5 ', modelLabel: '' },
        { modelId: 'glm-5', modelLabel: '重复' },
        { modelId: 'qwen-max', modelLabel: 'Qwen Max' },
        { modelId: '' },
        null,
      ]),
    ).toEqual([
      { modelId: 'glm-5', modelLabel: 'glm-5' },
      { modelId: 'qwen-max', modelLabel: 'Qwen Max' },
    ]);
  });

  it('returns empty for non-array input', () => {
    expect(normalizeLocalModelGatewayModels(undefined)).toEqual([]);
  });
});

// info 供应商绑定归一化
describe('normalizeLocalModelGatewayProviders', () => {
  it('dedupes providers and drops providers without models', () => {
    expect(
      normalizeLocalModelGatewayProviders([
        {
          providerId: 'provider-a',
          providerLabel: 'A',
          priority: 2,
          models: [{ modelId: 'm1' }],
        },
        { providerId: 'provider-a', priority: 9, models: [{ modelId: 'm2' }] },
        { providerId: 'provider-b', models: [] },
        { providerId: 'provider-c', models: [{ modelId: 'm3' }] },
      ]),
    ).toEqual([
      { providerId: 'provider-a', providerLabel: 'A', priority: 2, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
      { providerId: 'provider-c', providerLabel: 'provider-c', priority: 2, models: [{ modelId: 'm3', modelLabel: 'm3' }] },
    ]);
  });
});

// info 降级参数归一化
describe('normalizeLocalModelGatewayFailover', () => {
  it('applies defaults when missing', () => {
    expect(normalizeLocalModelGatewayFailover(undefined)).toEqual({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
  });

  it('clamps threshold and cooldown into legal ranges', () => {
    expect(
      normalizeLocalModelGatewayFailover({
        errorThreshold: 99,
        cooldownMs: 1,
        disableProviderOnFailover: false,
      }),
    ).toEqual({
      errorThreshold: 10,
      cooldownMs: 1_000,
      disableProviderOnFailover: false,
    });
  });
});

// info 配置模式归一化
describe('normalizeLocalModelGatewayMode', () => {
  it('forces multi when providers exceed one', () => {
    expect(normalizeLocalModelGatewayMode('single', 2)).toBe('multi');
    expect(normalizeLocalModelGatewayMode('multi', 1)).toBe('multi');
    expect(normalizeLocalModelGatewayMode('single', 1)).toBe('single');
    expect(normalizeLocalModelGatewayMode(undefined, 1)).toBe('single');
  });
});

// info 允许模型收集
describe('collectLocalModelGatewayModelIds', () => {
  it('collects unique model ids across providers in declaration order', () => {
    const providers: LocalModelGatewayProviderBinding[] = [
      { providerId: 'a', providerLabel: 'A', priority: 1, models: [{ modelId: 'm1', modelLabel: 'm1' }, { modelId: 'm2', modelLabel: 'm2' }] },
      { providerId: 'b', providerLabel: 'B', priority: 2, models: [{ modelId: 'm2', modelLabel: 'm2' }, { modelId: 'm3', modelLabel: 'm3' }] },
    ];
    expect(collectLocalModelGatewayModelIds(providers)).toEqual(['m1', 'm2', 'm3']);
  });
});

// info 按模型挑选候选供应商
describe('sortLocalModelGatewayProvidersForModel', () => {
  it('filters by model and sorts by priority then declaration order', () => {
    const providers: LocalModelGatewayProviderBinding[] = [
      { providerId: 'a', providerLabel: 'A', priority: 3, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
      { providerId: 'b', providerLabel: 'B', priority: 1, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
      { providerId: 'c', providerLabel: 'C', priority: 2, models: [{ modelId: 'm2', modelLabel: 'm2' }] },
      { providerId: 'd', providerLabel: 'D', priority: 1, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
    ];
    expect(
      sortLocalModelGatewayProvidersForModel(providers, 'm1').map((item) => item.providerId),
    ).toEqual(['b', 'd', 'a']);
  });
});

// info 降级状态判定
describe('isLocalModelGatewayFailoverStatus', () => {
  it('counts 429 and 5xx only', () => {
    expect(isLocalModelGatewayFailoverStatus(429)).toBe(true);
    expect(isLocalModelGatewayFailoverStatus(500)).toBe(true);
    expect(isLocalModelGatewayFailoverStatus(503)).toBe(true);
    expect(isLocalModelGatewayFailoverStatus(400)).toBe(false);
    expect(isLocalModelGatewayFailoverStatus(404)).toBe(false);
    expect(isLocalModelGatewayFailoverStatus(200)).toBe(false);
  });
});

// info 请求模型名归一化
describe('normalizeLocalModelGatewayRequestedModel', () => {
  it('trims and strips the gemini sentinel suffix', () => {
    expect(normalizeLocalModelGatewayRequestedModel(' glm-5 ')).toBe('glm-5');
    expect(normalizeLocalModelGatewayRequestedModel('glm-5@yuan')).toBe('glm-5');
  });
});

// info 网关模型地址（providerId:modelId）
describe('gateway model address helpers', () => {
  it('formats and parses addresses round-trip', () => {
    expect(formatLocalGatewayModelAddress('provider-a', 'glm-5')).toBe('provider-a:glm-5');
    expect(parseLocalGatewayModelAddress('provider-a:glm-5')).toEqual({
      providerId: 'provider-a',
      modelId: 'glm-5',
    });
  });

  it('splits on the first colon only', () => {
    expect(parseLocalGatewayModelAddress('provider-a:model:with:colons')).toEqual({
      providerId: 'provider-a',
      modelId: 'model:with:colons',
    });
  });

  it('returns null for bare or malformed ids', () => {
    expect(parseLocalGatewayModelAddress('glm-5')).toBeNull();
    expect(parseLocalGatewayModelAddress(':glm-5')).toBeNull();
    expect(parseLocalGatewayModelAddress('provider-a:')).toBeNull();
    expect(parseLocalGatewayModelAddress('')).toBeNull();
  });

  it('rejects provider ids containing colons', () => {
    expect(() => formatLocalGatewayModelAddress('a:b', 'glm-5')).toThrow(/contains ":"/);
  });

  it('resolves the locked provider binding only for valid combinations', () => {
    const providers: LocalModelGatewayProviderBinding[] = [
      { providerId: 'a', providerLabel: 'A', priority: 1, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
      { providerId: 'b', providerLabel: 'B', priority: 2, models: [{ modelId: 'm1', modelLabel: 'm1' }] },
    ];
    expect(resolveLocalGatewayProviderBinding(providers, 'm1', 'b')?.providerId).toBe('b');
    expect(resolveLocalGatewayProviderBinding(providers, 'm1', 'ghost')).toBeNull();
    expect(resolveLocalGatewayProviderBinding(providers, 'm2', 'a')).toBeNull();
    // info 无锁定时沿用按优先级挑选首个候选的既有行为
    expect(resolveLocalGatewayProviderBinding(providers, 'm1', null)?.providerId).toBe('a');
  });
});

// info 模型绑定提供商标识与会话头填充归一化
describe('model binding identity normalization', () => {
  it('keeps known non-default identities and drops default/unknown ones', () => {
    const models = normalizeLocalModelGatewayModels([
      { modelId: 'm1', providerIdentity: 'opencode-go' },
      { modelId: 'm2', providerIdentity: 'default' },
      { modelId: 'm3', providerIdentity: 'ghost' },
      { modelId: 'm4' },
    ]);
    expect(models[0].providerIdentity).toBe('opencode-go');
    expect(models[1].providerIdentity).toBeUndefined();
    expect(models[2].providerIdentity).toBeUndefined();
    expect(models[3].providerIdentity).toBeUndefined();
  });

  it('keeps explicit identityFillSession=false only', () => {
    const models = normalizeLocalModelGatewayModels([
      { modelId: 'm1', providerIdentity: 'opencode-go', identityFillSession: false },
      { modelId: 'm2', providerIdentity: 'opencode-go', identityFillSession: true },
      { modelId: 'm3', providerIdentity: 'opencode-go' },
    ]);
    expect(models[0].identityFillSession).toBe(false);
    expect(models[1].identityFillSession).toBeUndefined();
    expect(models[2].identityFillSession).toBeUndefined();
  });
});
