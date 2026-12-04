/**
 * @jest-environment node
 */
/**
 * cordisLlmPiAiBridge 用例：IDE 账号 → 官方 llm-pi-ai 投影（凭据/section/默认模型）。
 */
import { projectIdeProvidersToCordis } from '../services/cordisLlmPiAiBridge';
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
    // info section：全量 profiles，形状对齐官方 pi-ai schema 最小集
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
});
