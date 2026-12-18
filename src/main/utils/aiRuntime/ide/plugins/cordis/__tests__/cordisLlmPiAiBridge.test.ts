/**
 * @jest-environment node
 */
/**
 * cordisLlmPiAiBridge 用例：IDE 账号 → 官方 llm-pi-ai 投影（凭据/section/默认模型/插件专用模型）。
 */
import {
  isIdeProjectedProviderId,
  projectIdeProvidersToCordis,
  resolvePluginModelSelection,
  resetProjectionSignature,
} from '../services/cordisLlmPiAiBridge';
import type { ProviderAccountProjection } from '../services/cordisLlmPiAiBridge';

/** ctx 桩（credentials/settings/agentDefaultModel 记录调用） */
function makeCtxStub() {
  const setCalls: Array<{ ref: string; value: string }> = [];
  const resolved = new Map<string, string | undefined>();
  const replaceCalls: Array<{ ns: string; section: object }> = [];
  const savedSelections: Array<{ provider: string; model: string }> = [];
  return {
    ctx: {
      credentials: {
        resolve: async (ref: string) => {
          const value = resolved.get(ref);
          return value === undefined ? undefined : { value };
        },
        set: async (ref: string, value: string) => {
          setCalls.push({ ref, value });
          resolved.set(ref, value);
        },
      },
      settings: {
        replace: async (ns: string, section: object) => {
          replaceCalls.push({ ns, section });
        },
      },
      agentDefaultModel: {
        currentSelection: () =>
          savedSelections.at(-1) as { provider: string; model: string } | undefined,
        saveSelection: async (next: { provider: string; model: string }) => {
          savedSelections.push(next);
        },
      },
    },
    setCalls,
    resolved,
    replaceCalls,
    savedSelections,
  };
}

/** 有效账号模板 */
const VALID_ACCOUNT: ProviderAccountProjection = {
  id: 'custom-e2emock',
  vendorId: 'custom',
  label: 'E2E Mock',
  baseUrl: 'https://api.example.com/v1',
  apiProtocol: 'openai-completions',
  model: 'mock-chat',
  customModels: ['mock-chat', 'mock-vision'],
  enabled: true,
};

/** getApiKey 桩（按账号注入 key；默认注入） */
let keyStore: Map<string, string | undefined>;

jest.mock('../../../../../openclaw/utils/secure-storage', () => ({
  getApiKey: jest.fn(async (accountId: string) => keyStore.get(accountId)),
}));
jest.mock('../../../../../openclaw/utils/openclaw-auth', () => ({
  getProviderApiKeyFromOpenClaw: jest.fn(async () => keyStore.get('__openclaw__') ?? null),
}));
jest.mock('../../../../../openclaw/utils/provider-keys', () => ({
  getOpenClawProviderKeyForType: jest.fn(
    (type: string, id: string) => `__openclaw__:${type}:${id}`,
  ),
}));

beforeEach(() => {
  keyStore = new Map([['custom-e2emock', 'sk-test-key']]);
  resetProjectionSignature();
});

describe('projectIdeProvidersToCordis', () => {
  it('有效账号投影：凭据写官方库 + settings replace 全量 profiles + 默认模型跟随 IDE', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT],
      defaultAccountId: 'custom-e2emock',
    });
    // info 凭据：官方 credential-ref 命名（POSIX 标识符合法化）
    expect(stub.setCalls).toEqual([{ ref: 'IDE_PROVIDER_custom_e2emock', value: 'sk-test-key' }]);
    // info section：全量 profiles，形状保持一致官方 pi-ai schema 最小集
    expect(stub.replaceCalls).toHaveLength(1);
    expect(stub.replaceCalls[0]?.ns).toBe('llm-pi-ai');
    const providers = (stub.replaceCalls[0]?.section as { providers: Record<string, unknown> }).providers;
    expect(providers['custom-e2emock']).toEqual({
      apiKeyEnv: 'IDE_PROVIDER_custom_e2emock',
      displayName: 'E2E Mock',
      api: 'openai-completions',
      baseURL: 'https://api.example.com/v1',
      headers: {},
      defaultContextWindow: 262144,
      defaultMaxTokens: 32768,
      models: [
        { id: 'mock-chat', name: 'mock-chat' },
        { id: 'mock-vision', name: 'mock-vision' },
      ],
    });
    // info 默认模型：IDE 默认账号写进官方 agentDefaultModel
    expect(stub.savedSelections).toEqual([{ provider: 'custom-e2emock', model: 'mock-chat' }]);
  });

  it('启用视觉能力的账号：模型声明 text+image 输入模态', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [{ ...VALID_ACCOUNT, enableVision: true }],
      defaultAccountId: 'custom-e2emock',
    });
    const providers = (stub.replaceCalls[0]?.section as { providers: Record<string, unknown> }).providers;
    const route = providers['custom-e2emock'] as { models: Array<{ id: string; input?: string[] }> };
    expect(route.models.find((model) => model.id === 'mock-vision')?.input).toEqual(['text', 'image']);
    expect(route.models.find((model) => model.id === 'mock-chat')?.input).toEqual(['text', 'image']);
  });

  it('按模型显式开启多模态：仅对应模型声明 text+image 输入模态', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [{ ...VALID_ACCOUNT, visionModels: ['mock-vision'] }],
      defaultAccountId: 'custom-e2emock',
    });
    const providers = (stub.replaceCalls[0]?.section as { providers: Record<string, unknown> }).providers;
    const route = providers['custom-e2emock'] as { models: Array<{ id: string; input?: string[] }> };
    expect(route.models.find((model) => model.id === 'mock-vision')?.input).toEqual([
      'text',
      'image',
    ]);
    expect(route.models.find((model) => model.id === 'mock-chat')?.input).toBeUndefined();
  });

  it('不完整账号跳过：无 key / 无端点 / 协议外 / 无模型目录都不进 profiles', async () => {
    const stub = makeCtxStub();
    keyStore.set('no-key', undefined);
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [
        VALID_ACCOUNT,
        { ...VALID_ACCOUNT, id: 'no-key' },
        { ...VALID_ACCOUNT, id: 'no-url', baseUrl: undefined },
        { ...VALID_ACCOUNT, id: 'bad-proto', apiProtocol: 'grpc' },
        { ...VALID_ACCOUNT, id: 'no-models', customModels: [] },
      ],
      defaultAccountId: 'custom-e2emock',
    });
    expect(stub.setCalls).toHaveLength(1);
    expect(stub.setCalls[0]?.ref).toBe('IDE_PROVIDER_custom_e2emock');
    const providers = (stub.replaceCalls[0]?.section as { providers: Record<string, unknown> }).providers;
    expect(Object.keys(providers)).toEqual(['custom-e2emock']);
  });

  it('投影路由来源标记：仅成功投影的账号标记为 IDE 投影，重置后清空', async () => {
    const stub = makeCtxStub();
    keyStore.set('no-key', undefined);
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT, { ...VALID_ACCOUNT, id: 'no-key' }],
    });
    expect(isIdeProjectedProviderId('custom-e2emock')).toBe(true);
    expect(isIdeProjectedProviderId('no-key')).toBe(false);
    resetProjectionSignature();
    expect(isIdeProjectedProviderId('custom-e2emock')).toBe(false);
  });

  it('凭据同值时跳过 set（幂等读减事件噪音）', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, { accounts: [VALID_ACCOUNT] });
    expect(stub.setCalls).toHaveLength(1);
    await projectIdeProvidersToCordis(stub.ctx, { accounts: [VALID_ACCOUNT] });
    // info 第二轮 resolve 命中同值：不再写
    expect(stub.setCalls).toHaveLength(1);
  });

  it('默认模型同值时跳过 saveSelection', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT],
      defaultAccountId: 'custom-e2emock',
    });
    expect(stub.savedSelections).toHaveLength(1);
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT],
      defaultAccountId: 'custom-e2emock',
    });
    expect(stub.savedSelections).toHaveLength(1);
  });

  it('服务面缺失时整体跳过不抛错', async () => {
    await expect(projectIdeProvidersToCordis({}, { accounts: [VALID_ACCOUNT] })).resolves.toBeUndefined();
    await expect(projectIdeProvidersToCordis(undefined, { accounts: [VALID_ACCOUNT] })).resolves.toBeUndefined();
  });

  it('投影签名同值时跳过 settings.replace（防高频回写重注册路由）', async () => {
    const stub = makeCtxStub();
    const input = { accounts: [VALID_ACCOUNT], defaultAccountId: 'custom-e2emock' };
    await projectIdeProvidersToCordis(stub.ctx, input);
    expect(stub.replaceCalls).toHaveLength(1);
    await projectIdeProvidersToCordis(stub.ctx, input);
    // info 签名命中同值：第二轮不再 replace（selection/saveSelection 自带同值跳过）
    expect(stub.replaceCalls).toHaveLength(1);
    const changed = { accounts: [VALID_ACCOUNT], defaultAccountId: undefined };
    await projectIdeProvidersToCordis(stub.ctx, changed);
    expect(stub.replaceCalls).toHaveLength(2);
  });
});

describe('外部插件专用模型投影（roleModels.plugin）', () => {
  it('plugin 命中可投影账号：saveSelection 指向插件模型且追加进该账号目录', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT],
      defaultAccountId: 'custom-e2emock',
      pluginModelSelection: { accountId: 'custom-e2emock', modelId: 'plugin-only-model' },
    });
    // info 缺省模型优先指向插件专用模型（requestName）
    expect(stub.savedSelections).toEqual([{ provider: 'custom-e2emock', model: 'plugin-only-model' }]);
    // info 选中模型不在账号 customModels 目录时追加，保证 saveSelection 必然有效
    const providers = (stub.replaceCalls[0]?.section as { providers: Record<string, unknown> }).providers;
    expect((providers['custom-e2emock'] as { models: Array<{ id: string }> }).models.map((m) => m.id)).toContain(
      'plugin-only-model',
    );
  });

  it('plugin 与默认账号并存时 plugin 优先', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT, { ...VALID_ACCOUNT, id: 'acct-b', label: 'B' }],
      defaultAccountId: 'acct-b',
      pluginModelSelection: { accountId: 'custom-e2emock', modelId: 'mock-chat' },
    });
    expect(stub.savedSelections).toEqual([{ provider: 'custom-e2emock', model: 'mock-chat' }]);
  });

  it('plugin 指向不可投影账号时回落默认账号链', async () => {
    const stub = makeCtxStub();
    keyStore.set('no-key', undefined);
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT, { ...VALID_ACCOUNT, id: 'no-key' }],
      defaultAccountId: 'custom-e2emock',
      pluginModelSelection: { accountId: 'no-key', modelId: 'mock-chat' },
    });
    // info no-key 账号没进投影集合 → 回落默认账号模型
    expect(stub.savedSelections).toEqual([{ provider: 'custom-e2emock', model: 'mock-chat' }]);
  });

  it('plugin 未提供时保持默认账号链行为', async () => {
    const stub = makeCtxStub();
    await projectIdeProvidersToCordis(stub.ctx, {
      accounts: [VALID_ACCOUNT],
      defaultAccountId: 'custom-e2emock',
    });
    expect(stub.savedSelections).toEqual([{ provider: 'custom-e2emock', model: 'mock-chat' }]);
  });
});

describe('resolvePluginModelSelection', () => {
  /** 构造设置快照（roleModels.plugin + models.entries/providers） */
  function makeSnapshot(entries: Array<{ id: string; providerId: string; requestName?: string }>, providers?: Array<{ id: string; migratedToAccountId?: string }>) {
    return {
      roleModels: { plugin: entries[0]?.id },
      models: { entries, providers },
    };
  }

  it('平台桥接条目（ocp- 前缀）解析出账户 id + requestName', () => {
    expect(
      resolvePluginModelSelection(makeSnapshot([{ id: 'e1', providerId: 'ocp-acct-9', requestName: 'deepseek-chat' }])),
    ).toEqual({ accountId: 'acct-9', modelId: 'deepseek-chat' });
  });

  it('迁移条目解析 migratedToAccountId', () => {
    expect(
      resolvePluginModelSelection(
        makeSnapshot(
          [{ id: 'e2', providerId: 'legacy-1', requestName: 'gpt-x' }],
          [{ id: 'legacy-1', migratedToAccountId: 'acct-7' }],
        ),
      ),
    ).toEqual({ accountId: 'acct-7', modelId: 'gpt-x' });
  });

  it('本地未迁移条目返回 null（无法投影，回落默认链）', () => {
    expect(
      resolvePluginModelSelection(
        makeSnapshot([{ id: 'e3', providerId: 'local-1', requestName: 'qwen' }], [{ id: 'local-1' }]),
      ),
    ).toBeNull();
  });

  it('未配置 / 条目缺失 / requestName 空返回 null', () => {
    expect(resolvePluginModelSelection(undefined)).toBeNull();
    expect(resolvePluginModelSelection({ roleModels: {} })).toBeNull();
    expect(resolvePluginModelSelection(makeSnapshot([{ id: 'e4', providerId: 'ocp-a', requestName: '' }]))).toBeNull();
    expect(resolvePluginModelSelection({ roleModels: { plugin: 'missing' }, models: { entries: [] } })).toBeNull();
  });
});
