/**
 * featureAgentModelResolution — Feature Agent 模型解析核心测试
 *
 * 覆盖 resolveFeatureAgentRuntimeConfig：OpenClaw 平台账户优先，
 * 未命中回退 IDE 本地 Provider（含 OAuth），身份预设无条件应用。
 */
import { getAiRuntimeCore } from '../../core/AiRuntimeCore';
import { resolveRuntimeConfigForAccount } from '../../core/resolveAIAssistantRuntimeConfig';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { ensureFreshIdeProviderToken } from '../../ide/chat/providerTokenRefreshService';
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../ide/chat/ideYunaSettingsStore';
import { resolveFeatureAgentRuntimeConfig } from '../featureAgentModelResolution';

jest.mock('../../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: jest.fn(),
}));
jest.mock('../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: jest.fn(),
}));
jest.mock('../../ide/chat/providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));

const mockResolveForAccount = resolveRuntimeConfigForAccount as jest.MockedFunction<
  typeof resolveRuntimeConfigForAccount
>;
const mockGetAiRuntimeCore = getAiRuntimeCore as jest.MockedFunction<
  typeof getAiRuntimeCore
>;
const mockEnsureFreshToken = ensureFreshIdeProviderToken as jest.MockedFunction<
  typeof ensureFreshIdeProviderToken
>;

/** OpenClaw 平台账户运行时配置样例 */
const PLATFORM_CONFIG: AIAssistantRuntimeConfig = {
  providerKey: 'ocp-openai',
  accountId: 'acct-openai',
  vendorId: 'openai',
  modelId: 'gpt-4o',
  modelRef: 'ocp-openai/gpt-4o',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'sk-openai',
  apiProtocol: 'openai-completions',
};

/** OpenClaw 默认账户运行时配置样例 */
const DEFAULT_CONFIG: AIAssistantRuntimeConfig = {
  providerKey: 'ocp-default',
  accountId: 'acct-default',
  vendorId: 'deepseek',
  modelId: 'deepseek-v3',
  modelRef: 'ocp-default/deepseek-v3',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-default',
  apiProtocol: 'openai-completions',
};

/** 写入 IDE 设置快照（providerIdentity 域 + models 段） */
function seedSnapshot(seed: {
  providerIdentity?: unknown;
  providers?: unknown[];
  entries?: unknown[];
  overrides?: Record<string, unknown>;
}): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
    ...(seed.providerIdentity !== undefined
      ? { providerIdentity: seed.providerIdentity }
      : {}),
    models: {
      providers: seed.providers ?? [],
      entries: seed.entries ?? [],
      ...(seed.overrides !== undefined
        ? { providerIdentityOverrides: seed.overrides }
        : {}),
    },
  });
}

beforeEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  mockResolveForAccount.mockReset();
  mockGetAiRuntimeCore.mockReset();
  mockEnsureFreshToken.mockReset();
});

/** 平台账户路径：resolveRuntimeConfigForAccount 命中 */
describe('resolveFeatureAgentRuntimeConfig — platform account', () => {
  it('resolves via platform account and applies ocp-<accountId> override', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'yuna-default' },
      overrides: { 'ocp-acct-openai': { preset: 'claude-code' } },
    });
    mockResolveForAccount.mockResolvedValue(PLATFORM_CONFIG);

    const result = await resolveFeatureAgentRuntimeConfig('gpt-4o');
    expect(result).not.toBeNull();
    expect(result!.config.providerKey).toBe('ocp-openai');
    expect(result!.config.modelId).toBe('gpt-4o');
    expect(result!.providerIdentity).toEqual({ preset: 'claude-code' });
    expect(result!.config.headers?.['User-Agent']).toContain('claude-cli/');
    expect(mockEnsureFreshToken).not.toHaveBeenCalled();
  });

  it('falls back to global identity when no ocp-<accountId> override exists', async () => {
    seedSnapshot({ providerIdentity: { preset: 'opencode' } });
    mockResolveForAccount.mockResolvedValue(PLATFORM_CONFIG);

    const result = await resolveFeatureAgentRuntimeConfig('gpt-4o');
    expect(result!.providerIdentity).toEqual({ preset: 'opencode' });
    expect(result!.config.headers?.['x-opencode-session']).toBeTruthy();
    // 既有账户自定义头仍在底层身份头之上
    expect(result!.config.headers).toMatchObject({
      'User-Agent': result!.config.headers!['User-Agent'],
    });
  });
});

/** IDE 本地 Provider 路径：平台账户未命中时回退 */
describe('resolveFeatureAgentRuntimeConfig — local IDE provider', () => {
  const IDE_PROVIDER = {
    id: 'ide-provider',
    displayName: 'IDE Claude',
    paradigm: 'anthropic',
    apiKey: 'sk-x',
    oauthAuth: {
      provider: 'claude' as const,
      accessToken: 'tok',
      accountId: 'a1',
      projectId: 'p1',
    },
  };
  const IDE_ENTRY = {
    id: 'ide-model',
    providerId: 'ide-provider',
    displayName: 'IDE Claude Model',
    requestName: 'claude-sonnet-4-5',
  };

  it('refreshes token then builds local config with exact entry match', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'yuna-default' },
      providers: [IDE_PROVIDER],
      entries: [IDE_ENTRY],
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('ide-model');
    expect(result).not.toBeNull();
    expect(mockEnsureFreshToken).toHaveBeenCalledWith('ide-model');
    expect(result!.config.providerKey).toBe('ide-provider');
    expect(result!.config.accountId).toBe('ide-model');
    expect(result!.config.modelId).toBe('claude-sonnet-4-5');
    expect(result!.config.apiProtocol).toBe('anthropic-messages');
    expect(result!.config.baseUrl).toBe('https://api.anthropic.com/v1');
    expect(result!.config.oauthAuth).toEqual({
      provider: 'claude',
      accessToken: 'tok',
      accountId: 'a1',
      projectId: 'p1',
    });
  });

  it('uses provider.providerIdentity as the per-provider override', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'yuna-default' },
      providers: [
        {
          ...IDE_PROVIDER,
          providerIdentity: { preset: 'claude-code' },
        },
      ],
      entries: [IDE_ENTRY],
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('ide-model');
    expect(result!.providerIdentity).toEqual({ preset: 'claude-code' });
    expect(result!.config.headers?.['User-Agent']).toContain('claude-cli/');
  });

  it('uses providerIdentityOverrides[providerId] when provider has no providerIdentity', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'yuna-default' },
      providers: [IDE_PROVIDER],
      entries: [IDE_ENTRY],
      overrides: { 'ide-provider': { preset: 'codex' } },
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('ide-model');
    expect(result!.providerIdentity).toEqual({ preset: 'codex' });
    expect(result!.config.headers?.['User-Agent']).toContain('codex-tui/');
  });

  it('applies global identity when no per-provider override exists', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'opencode', streamIncludeUsage: false },
      providers: [IDE_PROVIDER],
      entries: [IDE_ENTRY],
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('ide-model');
    expect(result!.providerIdentity).toEqual({
      preset: 'opencode',
      streamIncludeUsage: false,
    });
    expect(result!.config.headers?.['x-opencode-session']).toBeTruthy();
    expect(result!.config.streamIncludeUsage).toBe(false);
  });

  it('merges identity headers beneath codex oauth account headers', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'claude-code' },
      providers: [
        {
          id: 'ide-codex',
          apiKey: 'tok',
          codexAuth: { accessToken: 'tok', accountId: 'acct' },
        },
      ],
      entries: [
        { id: 'ide-codex-model', providerId: 'ide-codex', requestName: 'gpt-5' },
      ],
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('ide-codex-model');
    // 账户/OAuth 自定义头覆盖同键身份头
    expect(result!.config.headers?.['Originator']).toBe('codex-tui');
    expect(result!.config.headers?.['User-Agent']).toContain('codex-tui/0.118.0');
    expect(result!.config.headers?.['Chatgpt-Account-Id']).toBe('acct');
    expect(result!.config.apiProtocol).toBe('openai-responses');
  });

  it('returns null when modelId is not an exact IDE entry match', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'yuna-default' },
      providers: [{ id: 'p', apiKey: 'sk' }],
      entries: [{ id: 'default-entry', providerId: 'p', requestName: 'm' }],
    });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('not-an-entry');
    expect(result).toBeNull();
  });

  it('returns null when platform and IDE local resolution both miss', async () => {
    seedSnapshot({ providerIdentity: { preset: 'yuna-default' } });
    mockResolveForAccount.mockResolvedValue(null);

    const result = await resolveFeatureAgentRuntimeConfig('unknown-model');
    expect(result).toBeNull();
  });
});

/** 默认路径：未指定 modelId 时经 AiRuntimeCore 解析默认账户 */
describe('resolveFeatureAgentRuntimeConfig — default config', () => {
  it('resolves default account and applies identity', async () => {
    seedSnapshot({
      providerIdentity: { preset: 'claude-code' },
      overrides: { 'ocp-acct-default': { preset: 'opencode' } },
    });
    mockGetAiRuntimeCore.mockReturnValue({
      resolveRuntimeConfig: jest.fn().mockResolvedValue(DEFAULT_CONFIG),
    } as unknown as ReturnType<typeof getAiRuntimeCore>);

    const result = await resolveFeatureAgentRuntimeConfig(undefined);
    expect(result).not.toBeNull();
    expect(result!.config.providerKey).toBe('ocp-default');
    expect(result!.providerIdentity).toEqual({ preset: 'opencode' });
    expect(result!.config.headers?.['x-opencode-session']).toBeTruthy();
    expect(mockResolveForAccount).not.toHaveBeenCalled();
  });

  it('falls back to global identity when no override for default account', async () => {
    seedSnapshot({ providerIdentity: { preset: 'yuna-default' } });
    mockGetAiRuntimeCore.mockReturnValue({
      resolveRuntimeConfig: jest.fn().mockResolvedValue(DEFAULT_CONFIG),
    } as unknown as ReturnType<typeof getAiRuntimeCore>);

    const result = await resolveFeatureAgentRuntimeConfig(undefined);
    expect(result!.providerIdentity).toEqual({ preset: 'yuna-default' });
    expect(result!.config.headers?.['User-Agent']).toContain('yuna-ide/');
  });
});
