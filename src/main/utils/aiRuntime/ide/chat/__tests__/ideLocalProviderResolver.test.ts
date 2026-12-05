/**
 * ideLocalProviderResolver — IDE 本地 Provider 解析纯核心测试
 *
 * 覆盖 findIdeModelEntryAndProvider（条目/provider 查找）与
 * buildIdeLocalProviderRuntimeConfig（本地 Provider 运行时配置构造）。
 */
import {
  buildIdeLocalProviderRuntimeConfig,
  findIdeModelEntryAndProvider,
  type IdeLocalModelSettingsSnapshot,
} from '../ideLocalProviderResolver';

/** 构造最小快照 */
function makeSnapshot(
  overrides: Partial<IdeLocalModelSettingsSnapshot> = {},
): IdeLocalModelSettingsSnapshot {
  return {
    defaultModel: 'default-entry',
    models: {
      providers: [],
      entries: [],
      ...(overrides.models ?? {}),
    },
    ...(overrides.defaultModel !== undefined
      ? { defaultModel: overrides.defaultModel }
      : {}),
  };
}

/** findIdeModelEntryAndProvider：条目/provider 查找 */
describe('findIdeModelEntryAndProvider', () => {
  it('returns entry+provider for explicit modelId match', () => {
    const snapshot = makeSnapshot({
      models: {
        providers: [
          {
            id: 'prov-a',
            displayName: 'Provider A',
            paradigm: 'openai',
            apiKey: 'sk-a',
          },
        ],
        entries: [
          {
            id: 'entry-b',
            providerId: 'prov-b',
            requestName: 'model-b',
          },
          {
            id: 'entry-a',
            providerId: 'prov-a',
            requestName: 'model-a',
          },
        ],
      },
    });
    const found = findIdeModelEntryAndProvider(snapshot, 'entry-a');
    expect(found).not.toBeNull();
    expect(found!.entry.id).toBe('entry-a');
    expect(found!.provider?.id).toBe('prov-a');
  });

  it('falls back to defaultModel when modelId does not match', () => {
    const snapshot = makeSnapshot({
      models: {
        providers: [{ id: 'prov-a', apiKey: 'sk-a' }],
        entries: [
          { id: 'default-entry', providerId: 'prov-a', requestName: 'm' },
        ],
      },
    });
    const found = findIdeModelEntryAndProvider(snapshot, 'unknown-model');
    expect(found?.entry.id).toBe('default-entry');
  });

  it('falls back to first entry when no defaultModel', () => {
    const snapshot = makeSnapshot({
      defaultModel: undefined,
      models: {
        providers: [{ id: 'prov-a', apiKey: 'sk-a' }],
        entries: [
          { id: 'first-entry', providerId: 'prov-a', requestName: 'm' },
        ],
      },
    });
    const found = findIdeModelEntryAndProvider(snapshot, undefined);
    expect(found?.entry.id).toBe('first-entry');
  });

  it('returns null when no entries configured', () => {
    expect(findIdeModelEntryAndProvider(makeSnapshot(), 'any')).toBeNull();
  });

  it('returns provider null when provider is missing from list', () => {
    const snapshot = makeSnapshot({
      models: {
        providers: [{ id: 'prov-other', apiKey: 'sk-a' }],
        entries: [{ id: 'entry-a', providerId: 'prov-a', requestName: 'm' }],
      },
    });
    const found = findIdeModelEntryAndProvider(snapshot, 'entry-a');
    expect(found?.entry.id).toBe('entry-a');
    expect(found?.provider).toBeNull();
  });

  it('trims modelId before matching', () => {
    const snapshot = makeSnapshot({
      models: {
        providers: [{ id: 'prov-a', apiKey: 'sk-a' }],
        entries: [{ id: 'entry-a', providerId: 'prov-a', requestName: 'm' }],
      },
    });
    expect(findIdeModelEntryAndProvider(snapshot, '  entry-a  ')?.entry.id).toBe(
      'entry-a',
    );
  });
});

/** buildIdeLocalProviderRuntimeConfig：本地 Provider 运行时配置构造 */
describe('buildIdeLocalProviderRuntimeConfig', () => {
  const baseEntry = {
    id: 'entry-a',
    providerId: 'prov-a',
    displayName: 'Entry A',
    requestName: 'model-a',
  };

  it('returns null when provider is missing', () => {
    expect(buildIdeLocalProviderRuntimeConfig(baseEntry, null)).toBeNull();
  });

  it('returns null when apiKey is blank', () => {
    expect(
      buildIdeLocalProviderRuntimeConfig(baseEntry, {
        id: 'prov-a',
        apiKey: '   ',
      }),
    ).toBeNull();
  });

  it('returns null when requestName is blank', () => {
    expect(
      buildIdeLocalProviderRuntimeConfig(
        { ...baseEntry, requestName: '  ' },
        { id: 'prov-a', apiKey: 'sk-a' },
      ),
    ).toBeNull();
  });

  it('builds openai-completions config with whitespace-trimmed baseURL', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      displayName: 'Provider A',
      paradigm: 'openai',
      apiKey: '  sk-a  ',
      baseURL: 'https://api.example.com/v1/  ',
    });
    expect(result).not.toBeNull();
    const { config, providerId } = result!;
    expect(providerId).toBe('prov-a');
    expect(config.providerKey).toBe('prov-a');
    expect(config.accountId).toBe('entry-a');
    expect(config.modelId).toBe('model-a');
    expect(config.modelRef).toBe('prov-a/model-a');
    // info 语义与原实现一致：仅去首尾空白，保留尾部斜杠
    expect(config.baseUrl).toBe('https://api.example.com/v1/');
    expect(config.apiKey).toBe('sk-a');
    expect(config.apiProtocol).toBe('openai-completions');
    expect(config.vendorId).toBe('custom');
    expect(config.oauthAuth).toBeUndefined();
  });

  it('maps paradigm anthropic to anthropic-messages', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      paradigm: 'anthropic',
      apiKey: 'sk-a',
    });
    expect(result?.config.apiProtocol).toBe('anthropic-messages');
  });

  it('maps paradigm gemini to google-gemini', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      paradigm: 'gemini',
      apiKey: 'sk-a',
    });
    expect(result?.config.apiProtocol).toBe('google-gemini');
  });

  it('falls back to openai-completions for unknown paradigm', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      paradigm: 'unknown-vendor',
      apiKey: 'sk-a',
    });
    expect(result?.config.apiProtocol).toBe('openai-completions');
  });

  it('builds codex oauth config: responses protocol + chatgpt backend + oauthHeaders', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-codex',
      apiKey: 'tok-1',
      codexAuth: {
        accessToken: 'tok-1',
        accountId: 'acct-1',
      },
    });
    expect(result).not.toBeNull();
    const { config } = result!;
    expect(config.apiProtocol).toBe('openai-responses');
    expect(config.baseUrl).toBe('https://chatgpt.com/backend-api/codex');
    expect(config.oauthAuth).toEqual({
      provider: 'codex',
      accessToken: 'tok-1',
      accountId: 'acct-1',
    });
    // codex OAuth 客户端标识头
    expect(config.headers?.['Originator']).toBe('codex-tui');
    expect(config.headers?.['Session_id']).toBeTruthy();
    expect(config.headers?.['Chatgpt-Account-Id']).toBe('acct-1');
    expect(config.headers?.['User-Agent']).toContain('codex-tui/0.118.0');
  });

  it('builds claude oauth config with anthropic baseUrl', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-claude',
      apiKey: 'tok-2',
      oauthAuth: {
        provider: 'claude',
        accessToken: 'tok-2',
        accountId: 'acct-2',
        projectId: 'prj-2',
      },
    });
    expect(result).not.toBeNull();
    const { config } = result!;
    expect(config.apiProtocol).toBe('openai-completions');
    expect(config.baseUrl).toBe('https://api.anthropic.com/v1');
    expect(config.oauthAuth).toEqual({
      provider: 'claude',
      accessToken: 'tok-2',
      accountId: 'acct-2',
      projectId: 'prj-2',
    });
    // claude OAuth 无 codex 客户端标识头
    expect(config.headers).toBeUndefined();
  });

  it('builds antigravity oauth config with cloudcode baseUrl', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-anti',
      apiKey: 'tok-3',
      oauthAuth: {
        provider: 'antigravity',
        accessToken: 'tok-3',
      },
    });
    expect(result).not.toBeNull();
    const { config } = result!;
    expect(config.baseUrl).toBe('https://cloudcode-pa.googleapis.com');
    expect(config.oauthAuth?.provider).toBe('antigravity');
  });

  it('omits oauthAuth when oauth record lacks accessToken', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      apiKey: 'sk-a',
      oauthAuth: { provider: 'claude', accessToken: '   ' },
    });
    expect(result?.config.oauthAuth).toBeUndefined();
  });

  it('returns raw providerIdentity override when present', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      apiKey: 'sk-a',
      providerIdentity: { preset: 'claude-code' },
    });
    expect(result?.providerIdentity).toEqual({ preset: 'claude-code' });
  });

  it('omits providerIdentity when raw value is not a valid object', () => {
    const result = buildIdeLocalProviderRuntimeConfig(baseEntry, {
      id: 'prov-a',
      apiKey: 'sk-a',
      providerIdentity: 'not-an-object',
    });
    expect(result?.providerIdentity).toBeUndefined();
  });
});

describe('本地 Provider 空 API Key', () => {
  const entry = { id: 'm1', providerId: 'p1', requestName: 'qwen2.5' };

  it('回环空 Key 可构造配置并使用 local 占位', () => {
    const result = buildIdeLocalProviderRuntimeConfig(entry, {
      id: 'p1',
      baseURL: 'http://127.0.0.1:11434/v1',
      apiKey: '',
      paradigm: 'openai-compatible',
    });
    expect(result?.config.apiKey).toBe('local');
  });

  it('回环非空 Key 保留原值', () => {
    const result = buildIdeLocalProviderRuntimeConfig(entry, {
      id: 'p1',
      baseURL: 'http://localhost:1234/v1',
      apiKey: 'sk-user',
      paradigm: 'openai-compatible',
    });
    expect(result?.config.apiKey).toBe('sk-user');
  });

  it('远程空 Key 返回 null', () => {
    expect(
      buildIdeLocalProviderRuntimeConfig(entry, {
        id: 'p1',
        baseURL: 'https://api.openai.com/v1',
        apiKey: '',
        paradigm: 'openai-compatible',
      }),
    ).toBeNull();
  });

  it('缺失 baseURL 空 Key 返回 null', () => {
    expect(
      buildIdeLocalProviderRuntimeConfig(entry, {
        id: 'p1',
        apiKey: '',
        paradigm: 'openai-compatible',
      }),
    ).toBeNull();
  });

  it('findIdeModelEntryAndProvider 仍按条目定位 Provider', () => {
    const found = findIdeModelEntryAndProvider({
      models: {
        entries: [entry],
        providers: [
          { id: 'p1', baseURL: 'http://127.0.0.1:11434/v1', apiKey: '' },
        ],
      },
    });
    expect(found?.provider?.id).toBe('p1');
  });
});
