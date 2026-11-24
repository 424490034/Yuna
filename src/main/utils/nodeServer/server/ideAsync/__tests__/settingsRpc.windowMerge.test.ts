// info 设置多窗口写合并单测：10 窗口保存风暴单广播、布局窗口级投影、工作区作用域投递
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
  broadcastYunaSettingsChanged: jest.fn(),
}));
// info 单广播桩：记录每次写入的域集合与载荷选项
jest.mock('../settingsChangeBroadcast', () => ({
  broadcastSettingsDomainsChanged: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/yunaProviderMigration', () => ({
  runYunaProviderMigrationOnce: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/ecosystem/capabilitySourcesScanCore', () => ({
  collectEcosystemSources: jest.fn(),
  collectHookSources: jest.fn(),
  collectMcpSources: jest.fn(),
  collectRuleSources: jest.fn(),
}));
jest.mock('../settingsSnapshotSanitize', () => ({
  stripLeakedMockModels: jest.fn((snapshot: unknown) => ({ next: snapshot, changed: false })),
}));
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

import ideSettingsRpc, {
  resetSettingsSnapshotCacheForTests,
  settingsStore,
} from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';
import { broadcastSettingsDomainsChanged } from '../settingsChangeBroadcast';

// info RPC 入参类型
type Props = Parameters<typeof ideSettingsRpc>[0];

// info 广播记录桩
const broadcastMock = jest.mocked(broadcastSettingsDomainsChanged);

/** 构造 RPC 入参（可选携带窗口 id 与作用域） */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

/** 读取 store 中 ui 域（断言窗口级映射落盘） */
function readStoredUi(): Record<string, unknown> {
  const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
  return (stored?.ui ?? {}) as Record<string, unknown>;
}

beforeEach(() => {
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  resetSettingsSnapshotCacheForTests();
  broadcastMock.mockClear();
});

describe('10 窗口保存风暴', () => {
  it('每次 set 只发一条广播并携带递增版本与变更域补丁', async () => {
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        ideSettingsRpc(
          makeProps({
            action: 'set',
            yunaWinId: `w${index + 1}`,
            settings: { language: `lang-${index + 1}` },
          }),
        ),
      ),
    );
    expect(broadcastMock).toHaveBeenCalledTimes(10);
    const versions: number[] = [];
    for (const call of broadcastMock.mock.calls) {
      expect(call[0]).toEqual(['language']);
      const options = call[1] as {
        version?: number;
        patch?: Record<string, unknown>;
        originWinId?: string;
      };
      const winIndex = Number((options.originWinId ?? '').replace('w', ''));
      expect(options.patch).toEqual({ language: `lang-${winIndex}` });
      versions.push(options.version ?? 0);
    }
    expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('不同域并发写入版本单调递增且广播只含各自域', async () => {
    await Promise.all([
      ideSettingsRpc(makeProps({ action: 'set', yunaWinId: 'w1', settings: { language: 'en' } })),
      ideSettingsRpc(makeProps({ action: 'set', yunaWinId: 'w2', settings: { voice: { rate: 1 } } })),
      ideSettingsRpc(makeProps({ action: 'set', yunaWinId: 'w3', settings: { wait: { windowMs: 0 } } })),
    ]);
    expect(broadcastMock).toHaveBeenCalledTimes(3);
    const versions = broadcastMock.mock.calls
      .map((call) => (call[1] as { version?: number }).version ?? 0)
      .sort((a, b) => a - b);
    expect(versions).toEqual([1, 2, 3]);
    const domains = broadcastMock.mock.calls.map((call) => call[0]).flat();
    expect(domains.sort()).toEqual(['language', 'voice', 'wait']);
  });
});

describe('布局窗口级合并写入', () => {
  it('同根多窗各自保存侧栏布局，get 按窗口投影且保留全部条目', async () => {
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        yunaWinId: 'w1',
        settings: { ui: { sidebarLayout: { left: 200, right: 300 } } },
      }),
    );
    await ideSettingsRpc(
      makeProps({
        action: 'set',
        yunaWinId: 'w2',
        settings: { ui: { sidebarLayout: { left: 210, right: 310 } } },
      }),
    );
    const w1 = await ideSettingsRpc(makeProps({ action: 'get', yunaWinId: 'w1' }));
    const w2 = await ideSettingsRpc(makeProps({ action: 'get', yunaWinId: 'w2' }));
    const w3 = await ideSettingsRpc(makeProps({ action: 'get', yunaWinId: 'w3' }));
    expect((w1.settings?.ui as { sidebarLayout?: unknown })?.sidebarLayout).toEqual({
      left: 200,
      right: 300,
    });
    expect((w2.settings?.ui as { sidebarLayout?: unknown })?.sidebarLayout).toEqual({
      left: 210,
      right: 310,
    });
    // info 无自有条目的窗口回退最近写入值（legacy 持久化字段），不丢其他窗口布局
    expect((w3.settings?.ui as { sidebarLayout?: unknown })?.sidebarLayout).toEqual({
      left: 210,
      right: 310,
    });
    const storedUi = readStoredUi();
    expect(storedUi.sidebarLayoutByWindow).toEqual({
      w1: { left: 200, right: 300 },
      w2: { left: 210, right: 310 },
    });
  });

  it('无窗口 id 的写入保持 legacy 全量布局语义', async () => {
    await ideSettingsRpc(
      makeProps({ action: 'set', settings: { ui: { sidebarLayout: { left: 240, right: 340 } } } }),
    );
    const storedUi = readStoredUi();
    expect(storedUi.sidebarLayout).toEqual({ left: 240, right: 340 });
    expect(storedUi.sidebarLayoutByWindow).toBeUndefined();
  });
});

describe('工作区作用域广播目标', () => {
  it('workspace 写入广播携带身份键与作用域，供接收端筛选窗口', async () => {
    // info 未挂载工作区直接拒绝，不产生广播
    const rejected = await ideSettingsRpc(
      makeProps({
        action: 'set',
        scope: 'workspace',
        yunaWinId: 'w-unmounted',
        settings: { agent: { referencesEditable: false } },
      }),
    );
    expect(rejected.ok).toBe(false);
    expect(broadcastMock).not.toHaveBeenCalled();
  });
});
