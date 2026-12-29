// info 隔离窗口模块重依赖链（消费广播函数，测试中断言广播载荷）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
  broadcastYunaSettingsChanged: jest.fn(),
}));
// info 设置变更单广播函数桩（一次 set 只发一条，携带变更域集合）
jest.mock('../settingsChangeBroadcast', () => ({
  broadcastSettingsDomainsChanged: jest.fn(),
}));
// info 隔离存量迁移重依赖链（迁移行为由 yunaProviderMigration.test.ts 覆盖）
jest.mock('../../../../aiRuntime/ide/chat/yunaProviderMigration', () => ({
  runYunaProviderMigrationOnce: jest.fn(),
}));
// info 隔离能力源扫描链（此处仅验证设置域覆盖表持久化与读取一致性）
jest.mock('../../../../aiRuntime/ide/ecosystem/capabilitySourcesScanCore', () => ({
  collectEcosystemSources: jest.fn(),
  collectHookSources: jest.fn(),
  collectMcpSources: jest.fn(),
  collectRuleSources: jest.fn(),
}));
// info 隔离自动更新器：只验证「开关从关到开」时的即时检查触发，不加载 electron-updater
jest.mock('../../../../openclaw/updater', () => ({ getAppUpdater: jest.fn() }));
// info 固定 safeStorage 可用性，验证令牌只以密文落盘（不可用时明确拒绝）
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp'),
    getVersion: () => '0.0.0-test',
    isReady: () => true,
    on: () => {},
    whenReady: () => Promise.resolve(),
  },
  safeStorage: {
    isEncryptionAvailable: jest.fn(() => true),
    encryptString: jest.fn((raw: string) => Buffer.from(`enc:${raw}`, 'utf8')),
    decryptString: jest.fn((buffer: Buffer) =>
      buffer.toString('utf8').replace(/^enc:/, ''),
    ),
  },
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, safeStorage } from 'electron';

import ideSettingsRpc from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';
import {
  settingsStore,
  settingsWorkspaceStore,
  readIdeSettingsFromDisk,
  readWorkspaceSettingsFromDisk,
  resetSettingsSnapshotCacheForTests,
} from '../settingsRpc';
import { resetSettingsDiskCacheForTests } from '../settingsDiskCache';
import { stripLeakedMockModels } from '../settingsSnapshotSanitize';
import { workspaceStore } from '../workspaceSnapshot';
import { broadcastYunaUiSettings } from '../../../../routerWin/ide/yunaAppWindow';
import { broadcastSettingsDomainsChanged } from '../settingsChangeBroadcast';
import { readCapabilitySourceOverridesFromSettings } from '../../../../aiRuntime/ide/ecosystem/capabilitySourcesService';
import { getAppUpdater } from '../../../../openclaw/updater';
import { AUTO_UPDATE_SETTINGS_VERSION } from '../../../../openclaw/updater/autoUpdateSettingsCore';

type Props = Parameters<typeof ideSettingsRpc>[0];

/** 广播 mock（jest.fn 断言用） */
const mockBroadcast = jest.mocked(broadcastYunaUiSettings);
/** 设置变更单广播 mock（jest.fn 断言用） */
const mockSettingsChanged = jest.mocked(broadcastSettingsDomainsChanged);

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

/** 读取快照中的自托管上传器令牌 */
function readBlobBrokerToken(snapshot: Record<string, unknown> | null | undefined): unknown {
  const agent = snapshot?.agent as Record<string, unknown> | undefined;
  const broker = agent?.blobBroker as Record<string, unknown> | undefined;
  const selfHosted = broker?.selfHosted as Record<string, unknown> | undefined;
  return selfHosted?.token;
}

/** 构造旧版 plain 标注令牌（模拟 safeStorage 曾不可用时的历史落盘） */
function plainToken(raw: string): string {
  return `plain:${Buffer.from(raw, 'utf8').toString('base64')}`;
}

beforeEach(() => {
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  resetSettingsSnapshotCacheForTests();
  resetSettingsDiskCacheForTests();
  mockBroadcast.mockClear();
  mockSettingsChanged.mockClear();
  jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true);
});

/** 二级合并：ui 子键部分补丁不得互相清场 */
describe('ideSettingsRpc mergeSettings', () => {
  it('preserves other ui sub-keys across partial ui patches', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { ui: { colorMode: 'dark', accentColor: '#ff0000' } } }),
    );
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { ui: { sidebarLayout: { left: 200, right: 300 } } } }),
    );
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    const ui = (r.settings?.ui ?? {}) as Record<string, unknown>;
    expect(ui.colorMode).toBe('dark');
    expect(ui.accentColor).toBe('#ff0000');
    expect(ui.sidebarLayout).toEqual({ left: 200, right: 300 });
  });

  it('preserves unrelated domains when patching a single domain', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { editor: { fontSize: 16, minimap: true } } }),
    );
    await ideSettingsRpc(makeProps({ action: 'set', settings: { language: 'en' } }));
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect((r.settings?.editor as Record<string, unknown>).fontSize).toBe(16);
    expect(r.settings?.language).toBe('en');
  });

  it('merges agent domain sub-fields and keeps unspecified ones', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: { agent: { confirmWritesBeforeExecute: true, maxConsecutiveMistakes: 9 } },
      }),
    );
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { mistakeLimitEnabled: false } } }),
    );
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    const agent = (r.settings?.agent ?? {}) as Record<string, unknown>;
    expect(agent.confirmWritesBeforeExecute).toBe(true);
    expect(agent.maxConsecutiveMistakes).toBe(9);
    expect(agent.mistakeLimitEnabled).toBe(false);
  });

  it('replaces arrays and scalars instead of merging', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { toolPermissionRules: [{ behavior: 'allow' }] } } }),
    );
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { toolPermissionRules: [] } } }),
    );
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect((r.settings?.agent as Record<string, unknown>).toolPermissionRules).toEqual([]);
  });

  it('persists capability source overrides and reads them back consistently', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { capabilitySourceOverrides: { workspace: false } } } }),
    );
    expect(readCapabilitySourceOverridesFromSettings()).toEqual({ workspace: false });
  });

  it('persists wait.windowMs globally, merges sub-keys and normalizes invalid values', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { wait: { windowMs: 120_000 } } }),
    );
    const first = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect((first.settings?.wait as Record<string, unknown>).windowMs).toBe(120_000);
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { wait: { windowMs: -5 } } }),
    );
    const second = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect((second.settings?.wait as Record<string, unknown>).windowMs).toBe(0);
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { wait: { windowMs: 90_000 } } }),
    );
    const third = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect((third.settings?.wait as Record<string, unknown>).windowMs).toBe(90_000);
  });

  it('returns stored snapshot via get and null before first write', async () => {
    const empty = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(empty.settings).toBeNull();
    await ideSettingsRpc(makeProps({ action: 'set', settings: { language: 'zh-CN' } }));
    const filled = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(filled.settings?.language).toBe('zh-CN');
  });

  it('rejects invalid payloads', async () => {
    expect((await ideSettingsRpc(makeProps({ action: 'set' }))).ok).toBe(false);
    expect((await ideSettingsRpc(makeProps({ action: 'unknown' }))).ok).toBe(false);
  });

  it('encrypts self-hosted blob broker token at rest and never returns plaintext', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: {
            blobBroker: {
              selfHosted: { endpoint: 'https://upload.example', token: 'secret-token' },
            },
          },
        },
      }),
    );
    const readToken = (snapshot: Record<string, unknown> | null | undefined): unknown => {
      const agent = snapshot?.agent as Record<string, unknown> | undefined;
      const broker = agent?.blobBroker as Record<string, unknown> | undefined;
      const selfHosted = broker?.selfHosted as Record<string, unknown> | undefined;
      return selfHosted?.token;
    };
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const storedToken = readToken(stored);
    expect(typeof storedToken).toBe('string');
    expect(storedToken).not.toBe('secret-token');
    // info safeStorage 可用时必须只落密文，不得降级为明文标注
    expect(String(storedToken).startsWith('safe:')).toBe(true);
    expect(String(storedToken).startsWith('plain:')).toBe(false);
    const response = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(readToken(response.settings)).toBe(storedToken);
    expect(readToken(response.settings)).not.toBe('secret-token');
  });

  it('safeStorage 不可用时拒绝写入自托管令牌并保持原快照', async () => {
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValueOnce(false);
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          agent: {
            blobBroker: {
              selfHosted: { endpoint: 'https://upload.example', token: 'plain-token' },
            },
          },
        },
      }),
    );
    expect(response.ok).toBe(false);
    expect(response.error).toContain('safe-storage-unavailable');
    expect(settingsStore.get(StoreStorageKey.IdeYunaSettingsStore)).toBeUndefined();
  });
});

/** 语音讨论 stt/tts apiKey：写入加密落盘、get 解密回显、旧明文迁移与不可用门禁 */
describe('ideSettingsRpc discussionVoice apiKey 加密', () => {
  /** 读取快照中的 discussionVoice 域 */
  function readVoiceDomain(snapshot: Record<string, unknown> | null | undefined): Record<string, unknown> | undefined {
    const domain = snapshot?.discussionVoice;
    return domain && typeof domain === 'object' && !Array.isArray(domain)
      ? (domain as Record<string, unknown>)
      : undefined;
  }

  it('set 加密 stt/tts apiKey 落盘且 get 解密回显明文', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          discussionVoice: {
            stt: { mode: 'online', apiKey: 'stt-secret-key' },
            tts: { mode: 'online', apiKey: 'tts-secret-key' },
          },
        },
      }),
    );
    const stored = readVoiceDomain(
      settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>,
    );
    // info 存储文件中只见密文，不见明文
    expect(JSON.stringify(stored)).not.toContain('stt-secret-key');
    expect(JSON.stringify(stored)).not.toContain('tts-secret-key');
    const sttKey = (stored?.stt as Record<string, unknown>).apiKey;
    const ttsKey = (stored?.tts as Record<string, unknown>).apiKey;
    expect(String(sttKey).startsWith('safe:')).toBe(true);
    expect(String(ttsKey).startsWith('safe:')).toBe(true);
    const response = await ideSettingsRpc(makeProps({ action: 'get' }));
    const returned = readVoiceDomain(response.settings);
    expect((returned?.stt as Record<string, unknown>).apiKey).toBe('stt-secret-key');
    expect((returned?.tts as Record<string, unknown>).apiKey).toBe('tts-secret-key');
  });

  it('get 把存量明文 apiKey 自动迁移加密并回写', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      discussionVoice: {
        stt: { mode: 'online', apiKey: 'legacy-plain-key' },
        tts: { mode: 'online', apiKey: '' },
      },
    });
    const response = await ideSettingsRpc(makeProps({ action: 'get' }));
    const stored = readVoiceDomain(
      settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>,
    );
    // info 旧明文已回写为密文
    expect(String((stored?.stt as Record<string, unknown>).apiKey).startsWith('safe:')).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('legacy-plain-key');
    // info 响应中解密回明文
    const returned = readVoiceDomain(response.settings);
    expect((returned?.stt as Record<string, unknown>).apiKey).toBe('legacy-plain-key');
    // info 空值不迁移
    expect((stored?.tts as Record<string, unknown>).apiKey).toBe('');
  });

  it('safeStorage 不可用时拒绝写入新 apiKey 且未变更时放行其他设置', async () => {
    // info 未携带 discussionVoice 域：其他设置正常保存
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const okResp = await ideSettingsRpc(
      makeProps({ action: 'set', settings: { language: 'en' } }),
    );
    expect(okResp.ok).toBe(true);
    // info 携带新 apiKey：明确拒绝，不落明文
    const denyResp = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          discussionVoice: { stt: { mode: 'online', apiKey: 'fresh-key' } },
        },
      }),
    );
    expect(denyResp.ok).toBe(false);
    expect(denyResp.error).toContain('safe-storage-unavailable');
    expect(JSON.stringify(settingsStore.get(StoreStorageKey.IdeYunaSettingsStore))).not.toContain('fresh-key');
  });

  it('guideSeen 等其余字段与 apiKey 加密互不影响', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: { discussionVoice: { guideSeen: true, tts: { apiKey: 'mixed-key' } } },
      }),
    );
    const stored = readVoiceDomain(
      settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>,
    );
    expect(stored?.guideSeen).toBe(true);
    expect(String((stored?.tts as Record<string, unknown>).apiKey).startsWith('safe:')).toBe(true);
    const response = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(
      ((readVoiceDomain(response.settings)?.tts as Record<string, unknown>).apiKey),
    ).toBe('mixed-key');
  });
});

/**
 * 历史 plain 令牌残留：safeStorage 不可用时只拒绝“确实变更且非空”的令牌写入，
 * 未变更/未携带/清空令牌时仍允许保存其他设置。
 */
describe('ideSettingsRpc 旧明文令牌保存门禁', () => {
  /** 预置旧版 plain 令牌快照并返回令牌原值 */
  function seedPlainToken(): string {
    const token = plainToken('old-token');
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      language: 'zh-CN',
      agent: { blobBroker: { selfHosted: { endpoint: 'https://upload.example', token } } },
    });
    return token;
  }

  /** 读取已持久化快照 */
  function storedSnapshot(): Record<string, unknown> {
    return settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>;
  }

  it('令牌未变更时 safeStorage 不可用仍可保存其他设置', async () => {
    const token = seedPlainToken();
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          language: 'en',
          agent: {
            blobBroker: {
              selfHosted: { endpoint: 'https://upload.example', token },
            },
          },
        },
      }),
    );
    expect(response.ok).toBe(true);
    const stored = storedSnapshot();
    expect(stored.language).toBe('en');
    expect(readBlobBrokerToken(stored)).toBe(token);
  });

  it('未携带令牌字段时允许保存其他设置', async () => {
    const token = seedPlainToken();
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const response = await ideSettingsRpc(
      makeProps({ action: 'set', settings: { language: 'en' } }),
    );
    expect(response.ok).toBe(true);
    const stored = storedSnapshot();
    expect(stored.language).toBe('en');
    expect(readBlobBrokerToken(stored)).toBe(token);
  });

  it('清空令牌时允许保存其他设置', async () => {
    seedPlainToken();
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          language: 'en',
          agent: { blobBroker: { selfHosted: { token: '' } } },
        },
      }),
    );
    expect(response.ok).toBe(true);
    const stored = storedSnapshot();
    expect(stored.language).toBe('en');
    expect(readBlobBrokerToken(stored)).toBe('');
  });

  it('令牌确实变更且非空时仍拒绝写入', async () => {
    const token = seedPlainToken();
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: {
          language: 'en',
          agent: { blobBroker: { selfHosted: { token: 'new-token' } } },
        },
      }),
    );
    expect(response.ok).toBe(false);
    expect(response.error).toContain('safe-storage-unavailable');
    const stored = storedSnapshot();
    expect(stored.language).toBe('zh-CN');
    expect(readBlobBrokerToken(stored)).toBe(token);
  });
});

/** 多窗口主题跟随：ui 域写入触发外观广播 */
describe('ideSettingsRpc ui broadcast', () => {
  it('broadcasts full ui domain on set for multi-window appearance sync', async () => {
    const ui = { colorMode: 'dark', themePresetId: 'cursor', accentColor: '#0169CC', uiFontPreset: 'inter' };
    await ideSettingsRpc(makeProps({ action: 'set', settings: { ui } }));
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenCalledWith(ui);
  });

  it('broadcasts ui domain even without colorMode (appearance-only patches)', async () => {
    const ui = { themePresetId: 'forest', accentColor: '#2F9E5C' };
    await ideSettingsRpc(makeProps({ action: 'set', settings: { ui } }));
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenCalledWith(ui);
  });

  it('forwards mixed ui patches to broadcast layer (layout keys filtered downstream)', async () => {
    const ui = { colorMode: 'light', layoutMode: 'agent', sidebarLayout: { left: 200 } };
    await ideSettingsRpc(makeProps({ action: 'set', settings: { ui } }));
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenCalledWith(ui);
  });

  it('forwards layout-only ui patches too (whitelist owned by broadcast layer)', async () => {
    const ui = { sidebarLayout: { left: 200, right: 300 } };
    await ideSettingsRpc(makeProps({ action: 'set', settings: { ui } }));
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenCalledWith(ui);
  });

  it('does not broadcast when set has no ui domain', async () => {
    await ideSettingsRpc(makeProps({ action: 'set', settings: { language: 'zh-CN' } }));
    expect(mockBroadcast).not.toHaveBeenCalled();
  });
});

/** 非 ui 域变更广播：一次 set 单条广播，携带完整变更域集合 */
describe('ideSettingsRpc non-ui broadcast', () => {
  it('broadcasts one message per set carrying all non-ui domains', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { referencesEditable: false }, language: 'en' } }),
    );
    expect(mockSettingsChanged).toHaveBeenCalledTimes(1);
    expect(mockSettingsChanged).toHaveBeenCalledWith(
      ['agent', 'language'],
      expect.objectContaining({
        scope: 'global',
        patch: { agent: { referencesEditable: false }, language: 'en' },
      }),
    );
  });

  it('does not emit non-ui change for ui-only patches', async () => {
    await ideSettingsRpc(makeProps({ action: 'set', settings: { ui: { colorMode: 'dark' } } }));
    expect(mockSettingsChanged).not.toHaveBeenCalled();
  });
});

/**
 * mock 泄漏清理：历史版本 settings:get 在平台环境用 mockSettings 兜底，
 * 且目录落地把当前 state 整域回写，导致 3 个示例模型/提供商被持久化进真实快照。
 */
describe('ideSettingsRpc leaked mock models cleanup', () => {
  /** 构造被污染快照：3 个 mock 条目/提供商 + 1 条真实条目 */
  function buildPollutedSnapshot(): Record<string, unknown> {
    return {
      language: 'zh-CN',
      defaultModel: 'model-deepseek-chat',
      models: {
        providers: [
          { id: 'provider-deepseek', displayName: 'DeepSeek', paradigm: 'openai-compatible' },
          { id: 'provider-poe', displayName: 'Poe', paradigm: 'openai-compatible' },
          { id: 'provider-anthropic', displayName: 'Anthropic', paradigm: 'anthropic' },
          { id: 'custom-abc', displayName: '自建网关', paradigm: 'openai-compatible' },
        ],
        entries: [
          {
            id: 'model-deepseek-chat',
            providerId: 'provider-deepseek',
            displayName: 'DeepSeek Chat',
            requestName: 'deepseek-chat',
          },
          {
            id: 'model-poe-llama',
            providerId: 'provider-poe',
            displayName: 'Poe Llama',
            requestName: 'llama-3-70b',
          },
          {
            id: 'model-claude-sonnet',
            providerId: 'provider-anthropic',
            displayName: 'Claude Sonnet',
            requestName: 'claude-sonnet-4',
          },
          {
            id: 'entry-real-1',
            providerId: 'custom-abc',
            displayName: 'GLM',
            requestName: 'glm-5.3-flash',
          },
        ],
        enabledIds: ['model-deepseek-chat', 'model-poe-llama', 'model-claude-sonnet', 'entry-real-1'],
        thinkingByModelId: { 'model-deepseek-chat': 'high', 'entry-real-1': 'low' },
        maxContextByModelId: { 'model-poe-llama': true, 'entry-real-1': false },
        multimodalByModelId: { 'model-poe-llama': true, 'entry-real-1': true },
      },
      team: {
        builtinGlobalModelId: 'model-claude-sonnet',
        builtinExpertModelOverrides: { leader: 'model-poe-llama', frontend: 'entry-real-1' },
      },
    };
  }

  it('get strips leaked mock entries/providers/enabledIds and keeps real ones', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, buildPollutedSnapshot());
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(r.ok).toBe(true);
    const models = r.settings?.models as Record<string, unknown>;
    expect((models.entries as Array<{ id: string }>).map((e) => e.id)).toEqual(['entry-real-1']);
    expect((models.providers as Array<{ id: string }>).map((p) => p.id)).toEqual(['custom-abc']);
    expect(models.enabledIds).toEqual(['entry-real-1']);
    // info defaultModel 指向泄漏条目时回退到首个保留的启用条目
    expect(r.settings?.defaultModel).toBe('entry-real-1');
    // info 剥离结果同步回写持久化
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>;
    expect(((stored.models as Record<string, unknown>).entries as Array<{ id: string }>).map((e) => e.id)).toEqual([
      'entry-real-1',
    ]);
  });

  it('get cleans per-model maps and team model references', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, buildPollutedSnapshot());
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    const models = r.settings?.models as Record<string, unknown>;
    expect(models.thinkingByModelId).toEqual({ 'entry-real-1': 'low' });
    expect(models.maxContextByModelId).toEqual({ 'entry-real-1': false });
    expect(models.multimodalByModelId).toEqual({ 'entry-real-1': true });
    const team = r.settings?.team as Record<string, unknown>;
    expect(team.builtinGlobalModelId).toBeUndefined();
    expect(team.builtinExpertModelOverrides).toEqual({ frontend: 'entry-real-1' });
  });

  it('get keeps a mock provider still referenced by a kept entry (defensive)', async () => {
    const snapshot = buildPollutedSnapshot();
    const models = snapshot.models as Record<string, unknown>;
    // info 真实条目引用 mock 提供商 id 时保留该提供商，避免条目悬空
    (models.entries as Array<Record<string, unknown>>)[3].providerId = 'provider-anthropic';
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, snapshot);
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    const nextModels = r.settings?.models as Record<string, unknown>;
    expect((nextModels.providers as Array<{ id: string }>).map((p) => p.id)).toEqual([
      'provider-anthropic',
      'custom-abc',
    ]);
  });

  it('get leaves snapshot untouched when there is no leak', async () => {
    const clean = {
      language: 'zh-CN',
      models: { providers: [{ id: 'custom-abc' }], entries: [{ id: 'entry-real-1' }], enabledIds: ['entry-real-1'] },
    };
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, clean);
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(r.settings).toEqual(clean);
  });

  it('get returns null when nothing persisted', async () => {
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(r.settings).toBeNull();
  });

  it('set strips leaked mock models from incoming patch (re-pollution guard)', async () => {
    // info 预置被污染快照（含指向 mock 条目的 defaultModel），模拟陈旧渲染层整域回写
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, buildPollutedSnapshot());
    const polluted = buildPollutedSnapshot();
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { models: polluted.models as Record<string, unknown> } }),
    );
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>;
    const models = stored.models as Record<string, unknown>;
    expect((models.entries as Array<{ id: string }>).map((e) => e.id)).toEqual(['entry-real-1']);
    expect((models.providers as Array<{ id: string }>).map((p) => p.id)).toEqual(['custom-abc']);
    expect(models.enabledIds).toEqual(['entry-real-1']);
    expect(stored.defaultModel).toBe('entry-real-1');
  });

  it('set returns the normalized effective defaultModel', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      language: 'zh-CN',
      defaultModel: 'entry-real-1',
      models: {
        providers: [{ id: 'custom-abc' }],
        entries: [{ id: 'entry-real-1' }, { id: 'entry-real-2' }],
        enabledIds: ['entry-real-1', 'entry-real-2'],
      },
    });
    const r = await ideSettingsRpc(
      makeProps({ action: 'set', settings: { defaultModel: 'entry-real-2' } }),
    );
    expect(r.ok).toBe(true);
    expect(r.defaultModel).toBe('entry-real-2');
  });

  it('set returns normalized fallback defaultModel when submitted value is stripped', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, buildPollutedSnapshot());
    const r = await ideSettingsRpc(
      makeProps({ action: 'set', settings: { defaultModel: 'model-poe-llama' } }),
    );
    expect(r.ok).toBe(true);
    expect(r.defaultModel).toBe('entry-real-1');
  });

  it('stripLeakedMockModels resets defaultModel to empty when no kept entry remains', () => {
    const snapshot = {
      defaultModel: 'model-poe-llama',
      models: {
        providers: [{ id: 'provider-poe' }],
        entries: [{ id: 'model-poe-llama', providerId: 'provider-poe' }],
        enabledIds: ['model-poe-llama'],
      },
    };
    const { next, changed } = stripLeakedMockModels(snapshot);
    expect(changed).toBe(true);
    expect(next?.defaultModel).toBe('');
    const models = next?.models as Record<string, unknown>;
    expect(models.entries).toEqual([]);
    expect(models.providers).toEqual([]);
    expect(models.enabledIds).toEqual([]);
  });

  it('stripLeakedMockModels keeps original reference when no leak detected', () => {
    const snapshot = { language: 'zh-CN' };
    const { next, changed } = stripLeakedMockModels(snapshot);
    expect(changed).toBe(false);
    expect(next).toBe(snapshot);
  });

  it('stripLeakedMockModels resets leaked defaultModel even without models domain', () => {
    const snapshot = { defaultModel: 'model-deepseek-chat', language: 'zh-CN' };
    const { next, changed } = stripLeakedMockModels(snapshot);
    expect(changed).toBe(true);
    expect(next?.defaultModel).toBe('');
    expect(next?.models).toBeUndefined();
  });

  it('stripLeakedMockModels tolerates malformed models domain without mutation', () => {
    // info models 为非对象（字符串）时不剥离整域，也不崩溃
    const snapshot = { models: 'broken', language: 'zh-CN' };
    const { next, changed } = stripLeakedMockModels(snapshot as unknown as Record<string, unknown>);
    expect(changed).toBe(false);
    expect(next?.models).toBe('broken');
  });

  it('stripLeakedMockModels keeps non-object entries members untouched', () => {
    const snapshot = {
      models: {
        providers: [],
        entries: ['garbage', { id: 'model-poe-llama' }, { id: 'entry-real-1' }],
        enabledIds: [],
      },
    };
    const { next, changed } = stripLeakedMockModels(snapshot);
    expect(changed).toBe(true);
    const models = next?.models as Record<string, unknown>;
    // info 非对象成员保留（不误删），仅剥离泄漏条目
    expect(models.entries).toEqual(['garbage', { id: 'entry-real-1' }]);
  });

  it('stripLeakedMockModels keeps non-string enabledIds members untouched', () => {
    const snapshot = {
      models: {
        providers: [],
        entries: [{ id: 'entry-real-1' }],
        enabledIds: ['model-poe-llama', 42, null, 'entry-real-1'],
      },
    };
    const { next, changed } = stripLeakedMockModels(snapshot);
    expect(changed).toBe(true);
    const models = next?.models as Record<string, unknown>;
    // info 非字符串成员保留，仅剥离泄漏 id
    expect(models.enabledIds).toEqual([42, null, 'entry-real-1']);
  });
});

/**
 * 磁盘直读：跨 chunk 实例隔离问题的修复验证。
 *
 * 背景：打包产物中同名 store 可能被复制进多个 chunk 形成独立实例，
 * 写入方（settingsRpc）落盘后其他 chunk 的读取方（workspaceRpc 门禁等）
 * 内存缓存感知不到 → 必须支持绕过实例缓存直读磁盘。
 */
describe('readIdeSettingsFromDisk', () => {
  /** 磁盘直读专用临时 userData 目录（每个用例独立） */
  let tmpUserData = '';
  /** 原始 app.getPath spy（用例后恢复） */
  let getPathSpy: jest.SpyInstance;

  beforeEach(() => {
    getPathSpy = jest
      .spyOn(app, 'getPath')
      .mockImplementation((name: string) =>
        name === 'userData' ? tmpUserData : `/tmp-${name}`,
      );
  });

  afterEach(() => {
    getPathSpy.mockRestore();
    if (tmpUserData) {
      fs.rmSync(tmpUserData, { recursive: true, force: true });
      tmpUserData = '';
    }
  });

  it('writes via rpc then reads from disk file without instance cache', async () => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-settings-disk-'));
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { referencesEditable: true } } }),
    );
    const stored = readIdeSettingsFromDisk();
    const agent = stored?.agent as Record<string, unknown> | undefined;
    expect(agent?.referencesEditable).toBe(true);
  });

  it('returns undefined when nothing persisted (disk file absent and memory empty)', () => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-settings-disk-'));
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
    expect(readIdeSettingsFromDisk()).toBeUndefined();
  });

  it('falls back to memory instance when disk file is corrupted', () => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-settings-disk-'));
    fs.writeFileSync(path.join(tmpUserData, 'ide-yuna-settings.json'), '{broken json', 'utf-8');
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: true },
    });
    const stored = readIdeSettingsFromDisk();
    const agent = stored?.agent as Record<string, unknown> | undefined;
    expect(agent?.referencesEditable).toBe(true);
  });

  it('reflects cross-instance disk writes invisible to memory cache', () => {
    tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-settings-disk-'));
    // info 模拟另一 chunk 的独立实例直接落盘（内存实例毫无感知）
    fs.writeFileSync(
      path.join(tmpUserData, 'ide-yuna-settings.json'),
      JSON.stringify({
        [StoreStorageKey.IdeYunaSettingsStore]: { agent: { referencesEditable: true } },
      }),
      'utf-8',
    );
    expect(
      ((settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>)
        ?.agent as Record<string, unknown> | undefined)?.referencesEditable,
    ).toBeUndefined();
    const stored = readIdeSettingsFromDisk();
    const agent = stored?.agent as Record<string, unknown> | undefined;
    expect(agent?.referencesEditable).toBe(true);
  });
});

/**
 * settings 分层（workspace 覆盖）：工作区身份键下的覆盖层补丁与全局设置浅合并，
 * 工作区覆盖优先；无挂载身份时 workspace 层写入直接拒绝。
 */
describe('ideSettingsRpc workspace scope', () => {
  /** 测试用工作区身份键（显式 identity 落快照） */
  const TEST_IDENTITY = 'file:d:/work/demo.yuna-workspace';

  beforeEach(() => {
    workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
    settingsWorkspaceStore.clear();
  });

  it('scope=workspace 写入后 get 合并生效（workspace 覆盖 global，其余域保留）', async () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\work\\demo',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      identity: TEST_IDENTITY,
    });
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { editor: { fontSize: 14 }, language: 'zh-CN' } }),
    );
    const setResp = await ideSettingsRpc(
      makeProps({ action: 'set', scope: 'workspace', settings: { editor: { fontSize: 18 } } }),
    );
    expect(setResp.ok).toBe(true);
    const r = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(r.settings?.language).toBe('zh-CN');
    expect((r.settings?.editor as Record<string, unknown>).fontSize).toBe(18);
  });

  it('无身份时 scope=workspace 拒绝（no-workspace）', async () => {
    const r = await ideSettingsRpc(
      makeProps({ action: 'set', scope: 'workspace', settings: { editor: { fontSize: 18 } } }),
    );
    expect(r.ok).toBe(false);
    expect(r.error).toBe('no-workspace');
  });

  it('workspace 域归一化：recentsLimit clamp 10..500 缺省 20，confirmSaveUntitled 缺省 true', () => {
    // info 无任何持久化：双字段走缺省值
    expect(readWorkspaceSettingsFromDisk()).toEqual({
      recentsLimit: 20,
      confirmSaveUntitled: true,
    });
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      workspace: { recentsLimit: 9999, confirmSaveUntitled: false },
    });
    expect(readWorkspaceSettingsFromDisk()).toEqual({
      recentsLimit: 500,
      confirmSaveUntitled: false,
    });
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      workspace: { recentsLimit: 3 },
    });
    expect(readWorkspaceSettingsFromDisk()).toEqual({
      recentsLimit: 10,
      confirmSaveUntitled: true,
    });
  });

  it('readIdeSettingsFromDisk 同步合并 workspace 覆盖层（磁盘直读兜底语义一致）', () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\work\\demo',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      identity: TEST_IDENTITY,
    });
    settingsWorkspaceStore.set(StoreStorageKey.IdeYunaSettingsWorkspaceStore, {
      [TEST_IDENTITY]: { language: 'en' },
    });
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    const stored = readIdeSettingsFromDisk();
    expect(stored?.language).toBe('en');
  });

  it('无覆盖层时 readIdeSettingsFromDisk 行为不变（返回原快照）', () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    expect(readIdeSettingsFromDisk()?.language).toBe('zh-CN');
  });

  it('workspace 层未变更旧 plain 令牌时仍可保存其他设置', async () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\work\\demo',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
      identity: TEST_IDENTITY,
    });
    const token = plainToken('old-token');
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { blobBroker: { selfHosted: { token } } },
    });
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        scope: 'workspace',
        settings: {
          editor: { fontSize: 18 },
          agent: { blobBroker: { selfHosted: { token } } },
        },
      }),
    );
    expect(response.ok).toBe(true);
  });
});

/** 等待设置保存触发的动态 import 微任务链落定 */
async function flushAutoUpdateTrigger(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('自动检查开关从关拨到开', () => {
  beforeEach(() => {
    jest.mocked(getAppUpdater).mockReset();
  });

  it('保存成功后立即触发一次检查', async () => {
    const checkAfterAutoUpdateEnabled = jest.fn();
    jest.mocked(getAppUpdater).mockReturnValue({
      checkAfterAutoUpdateEnabled,
    } as unknown as ReturnType<typeof getAppUpdater>);

    const response = await ideSettingsRpc(
      makeProps({ action: 'set', settings: { autoUpdate: { enabled: true } } }),
    );
    expect(response.ok).toBe(true);
    expect(
      (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>)
        .autoUpdate,
    ).toEqual({ enabled: true, schemaVersion: 2 });
    await flushAutoUpdateTrigger();
    expect(checkAfterAutoUpdateEnabled).toHaveBeenCalledTimes(1);
  });

  it('已经开启时重复保存或关闭开关都不触发即时检查', async () => {
    const checkAfterAutoUpdateEnabled = jest.fn();
    jest.mocked(getAppUpdater).mockReturnValue({
      checkAfterAutoUpdateEnabled,
    } as unknown as ReturnType<typeof getAppUpdater>);
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      autoUpdate: { enabled: true, schemaVersion: 2 },
    });

    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { autoUpdate: { enabled: true } } }),
    );
    await flushAutoUpdateTrigger();
    expect(checkAfterAutoUpdateEnabled).not.toHaveBeenCalled();

    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { autoUpdate: { enabled: false } } }),
    );
    await flushAutoUpdateTrigger();
    expect(checkAfterAutoUpdateEnabled).not.toHaveBeenCalled();
  });
});

describe('旧版自动检查开启状态的读取迁移', () => {
  it('首次 get 就把旧版 enabled=true 重置为关闭并写回结构版本', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      autoUpdate: { enabled: true, allowDifferential: true },
    });
    const response = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(response.settings?.autoUpdate).toEqual({
      enabled: false,
      allowDifferential: true,
      schemaVersion: AUTO_UPDATE_SETTINGS_VERSION,
    });
    expect(
      (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>)
        .autoUpdate,
    ).toEqual({ enabled: false, allowDifferential: true, schemaVersion: AUTO_UPDATE_SETTINGS_VERSION });
  });

  it('无旧版开启状态时不改写快照（空设置仍返回 null）', async () => {
    workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
    settingsWorkspaceStore.clear();
    const empty = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(empty.settings).toBeNull();
  });
});
