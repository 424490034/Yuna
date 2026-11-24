// info settings:get 缓存/单飞/版本快照单测：并发合并、实例变化失效、单次广播与域版本递增
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
  broadcastYunaSettingsChanged: jest.fn(),
}));
// info 设置变更单广播桩：断言一次 set 只发一条变更域集合
jest.mock('../settingsChangeBroadcast', () => ({
  broadcastSettingsDomainsChanged: jest.fn(),
}));
// info 存量迁移重依赖链隔离（本套件只关心 get 归一化次数与快照内容）
jest.mock('../../../../aiRuntime/ide/chat/yunaProviderMigration', () => ({
  runYunaProviderMigrationOnce: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/ecosystem/capabilitySourcesScanCore', () => ({
  collectEcosystemSources: jest.fn(),
  collectHookSources: jest.fn(),
  collectMcpSources: jest.fn(),
  collectRuleSources: jest.fn(),
}));
// info 泄漏剥离改为可计数桩：用于观测 get 归一化是否被重复执行
jest.mock('../settingsSnapshotSanitize', () => ({
  stripLeakedMockModels: jest.fn((snapshot: unknown) => ({ next: snapshot, changed: false })),
}));
// info 固定 safeStorage 可用性（令牌迁移路径保持可预测）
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
    decryptString: jest.fn((buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, '')),
  },
}));

import ideSettingsRpc, { resetSettingsSnapshotCacheForTests, settingsStore } from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';
import { stripLeakedMockModels } from '../settingsSnapshotSanitize';
import { broadcastSettingsDomainsChanged } from '../settingsChangeBroadcast';

// info RPC 入参类型
type Props = Parameters<typeof ideSettingsRpc>[0];

// info 泄漏剥离计数桩
const sanitizeMock = jest.mocked(stripLeakedMockModels);
// info 单广播断言桩
const broadcastMock = jest.mocked(broadcastSettingsDomainsChanged);

/** 构造 RPC 入参（默认无窗口 id，走全局身份） */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

beforeEach(() => {
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  resetSettingsSnapshotCacheForTests();
  sanitizeMock.mockClear();
  broadcastMock.mockClear();
});

describe('settings:get 单飞与缓存', () => {
  it('并发 get 只执行一次归一化并共享同一快照引用', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    const [first, second] = await Promise.all([
      ideSettingsRpc(makeProps({ action: 'get' })),
      ideSettingsRpc(makeProps({ action: 'get' })),
    ]);
    expect(sanitizeMock).toHaveBeenCalledTimes(1);
    expect(first.settings).toBe(second.settings);
    expect(first.settings?.language).toBe('zh-CN');
  });

  it('实例引用未变时连续 get 命中缓存不再归一化', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    await ideSettingsRpc(makeProps({ action: 'get' }));
    await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(sanitizeMock).toHaveBeenCalledTimes(1);
  });

  it('写入后快照实例变化，下一次 get 重新归一化', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(sanitizeMock).toHaveBeenCalledTimes(1);
    await ideSettingsRpc(makeProps({ action: 'set', settings: { language: 'en' } }));
    // info set 自身也会剥离一次，累计 2 次
    expect(sanitizeMock).toHaveBeenCalledTimes(2);
    const after = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(sanitizeMock).toHaveBeenCalledTimes(3);
    expect(after.settings?.language).toBe('en');
  });
});

describe('settings:set 单广播与域版本', () => {
  it('一次 set 只广播一条并携带全部非 ui 变更域', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        settings: { agent: { referencesEditable: false }, language: 'en', ui: { colorMode: 'dark' } },
      }),
    );
    expect(broadcastMock).toHaveBeenCalledTimes(1);
    expect(broadcastMock).toHaveBeenCalledWith(
      ['agent', 'language'],
      expect.objectContaining({
        version: 1,
        scope: 'global',
        patch: { agent: { referencesEditable: false }, language: 'en' },
      }),
    );
  });

  it('get 返回按域版本快照与全量版本号', async () => {
    const empty = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(empty.version).toBe(0);
    expect(empty.versions).toEqual({});
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { agent: { referencesEditable: false } } }),
    );
    await ideSettingsRpc(makeProps({ action: 'set', settings: { language: 'en' } }));
    const after = await ideSettingsRpc(makeProps({ action: 'get' }));
    expect(after.version).toBe(2);
    expect(after.versions).toMatchObject({ agent: 1, language: 1 });
  });
});
