// info yuna 模型目录适配器测试：列表映射 / 缺失字段回退 / 去重 / 写配置参数
import type { LoadedSettingsSnapshot } from '../../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { ProviderAccount } from '../../../../../openclaw/lib/providers';
import { buildYunaCodeCliSource } from '../yunaModelSource';

// info 构造宿主账户（模拟 openclaw 账户快照）
function makeHostAccount(overrides: Partial<ProviderAccount> = {}): ProviderAccount {
  return {
    id: 'acct-1',
    vendorId: 'anthropic',
    label: '宿主 Anthropic',
    authMode: 'oauth_browser',
    apiProtocol: 'anthropic-messages',
    fallbackModels: ['claude-haiku'],
    enabled: true,
    isDefault: false,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-02',
    ...overrides,
  };
}

// info 构造 yuna 设置快照（平台桥 ocp-/ocm- id）
function makeSnapshot(): LoadedSettingsSnapshot {
  return {
    models: {
      providers: [
        { id: 'ocp-acct-1', displayName: '平台 Anthropic', paradigm: 'anthropic' },
        { id: 'ocp-acct-2', displayName: '平台 DeepSeek', paradigm: 'openai-compatible' },
        { id: 'local-provider', displayName: '本地供应商', paradigm: 'openai-compatible' },
      ],
      entries: [
        {
          id: 'ocm-acct-1-claude-sonnet',
          providerId: 'ocp-acct-1',
          displayName: 'Claude Sonnet',
          requestName: 'claude-sonnet',
          contextWindowTokens: 200000,
        },
        {
          id: 'ocm-acct-2-deepseek-chat',
          providerId: 'ocp-acct-2',
          displayName: 'DeepSeek Chat',
          requestName: 'deepseek-chat',
          supportsVision: true,
        },
        {
          id: 'ocm-acct-2-deepseek-chat-duplicate',
          providerId: 'ocp-acct-2',
          displayName: '重复条目',
          requestName: 'deepseek-chat',
        },
        {
          id: 'ocm-orphan-gpt',
          providerId: 'ocp-orphan',
          displayName: '孤儿模型',
          requestName: 'gpt',
        },
        {
          id: 'model-local',
          providerId: 'local-provider',
          displayName: '本地模型',
          requestName: 'local-model',
        },
      ],
    },
  };
}

describe('buildYunaCodeCliSource 列表映射', () => {
  it('仅保留平台桥供应商，并反解为原账户 id', () => {
    const source = buildYunaCodeCliSource({ snapshot: makeSnapshot() });
    expect(source.providers.map((provider) => provider.id)).toEqual(['acct-1', 'acct-2']);
    expect(source.providers.some((provider) => provider.id.startsWith('ocp-'))).toBe(false);
  });

  it('模型 id 使用原账户 id + requestName 并去重', () => {
    const source = buildYunaCodeCliSource({ snapshot: makeSnapshot() });
    expect(source.models.map((model) => model.id)).toEqual([
      'acct-1/claude-sonnet',
      'acct-2/deepseek-chat',
    ]);
    expect(source.models.every((model) => !model.id.startsWith('ocm-'))).toBe(true);
  });

  it('空快照返回空列表', () => {
    expect(buildYunaCodeCliSource({ snapshot: null })).toEqual({ providers: [], models: [] });
  });

  it('原账户 id 保留 CodeCli 排序索引键（sortIndex 不随 yuna 前缀漂移）', () => {
    const source = buildYunaCodeCliSource({ snapshot: makeSnapshot() });
    const sortIndex: Record<string, number> = { 'acct-1': 2, 'acct-2': 1 };
    expect(source.providers.map((provider) => sortIndex[provider.id])).toEqual([2, 1]);
  });
});

describe('buildYunaCodeCliSource 缺失字段回退', () => {
  it('宿主存在时保留 authMode/vendorId/apiProtocol/fallbackModels', () => {
    const source = buildYunaCodeCliSource({
      snapshot: makeSnapshot(),
      hostAccounts: [makeHostAccount()],
    });
    const provider = source.providers.find((row) => row.id === 'acct-1');
    expect(provider).toMatchObject({
      vendorId: 'anthropic',
      authMode: 'oauth_browser',
      apiProtocol: 'anthropic-messages',
    });
    // info 宿主 fallbackModels 与 yuna 条目合并，主模型不重复进入备用列表
    expect(provider?.fallbackModels).toEqual(['claude-haiku']);
  });

  it('宿主缺失时显式回退：custom/api_key/paradigm 推导协议', () => {
    const source = buildYunaCodeCliSource({ snapshot: makeSnapshot() });
    expect(source.providers[1]).toMatchObject({
      id: 'acct-2',
      vendorId: 'custom',
      authMode: 'api_key',
      apiProtocol: 'openai-completions',
      label: '平台 DeepSeek',
      model: 'deepseek-chat',
    });
  });

  it('模型条目缺失字段由宿主模型目录补齐', () => {
    const source = buildYunaCodeCliSource({
      snapshot: makeSnapshot(),
      hostModels: [
        {
          id: 'acct-2/deepseek-chat',
          provider: 'acct-2',
          type: 'text',
          supportsReasoning: true,
        },
      ],
    });
    const model = source.models.find((row) => row.id === 'acct-2/deepseek-chat');
    expect(model).toMatchObject({
      type: 'text',
      supportsReasoning: true,
      supportsImage: true,
    });
  });
});

describe('写 CLI 配置参数来源', () => {
  it('模型 id 可直接剥离为原账户 id 与裸 requestName', () => {
    const source = buildYunaCodeCliSource({ snapshot: makeSnapshot() });
    const model = source.models[0];
    // info 写配置时 backend 期望 providerId=原账户 id、model=裸 requestName
    expect(model.providerId).toBe('acct-1');
    expect(model.id.slice(`${model.providerId}/`.length)).toBe('claude-sonnet');
  });

  it('账户 id 含连字符时仍不携带平台前缀', () => {
    const snapshot: LoadedSettingsSnapshot = {
      models: {
        providers: [{ id: 'ocp-team-acct-1', displayName: 'Team', paradigm: 'openai-compatible' }],
        entries: [
          {
            id: 'ocm-team-acct-1-gpt-4o',
            providerId: 'ocp-team-acct-1',
            displayName: 'GPT-4o',
            requestName: 'gpt-4o',
          },
        ],
      },
    };
    const source = buildYunaCodeCliSource({ snapshot });
    expect(source.providers[0].id).toBe('team-acct-1');
    expect(source.models[0]).toMatchObject({
      id: 'team-acct-1/gpt-4o',
      providerId: 'team-acct-1',
    });
  });
});
