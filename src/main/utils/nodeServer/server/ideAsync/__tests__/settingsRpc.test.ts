// info 隔离窗口模块重依赖链（仅消费 broadcastYunaUiSettings，测试中断言广播载荷）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
}));
// info 隔离存量迁移重依赖链（迁移行为由 yunaProviderMigration.test.ts 覆盖）
jest.mock('../../../../aiRuntime/ide/chat/yunaProviderMigration', () => ({
  runYunaProviderMigrationOnce: jest.fn(),
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';

import ideSettingsRpc from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';
import {
  settingsStore,
  settingsWorkspaceStore,
  readIdeSettingsFromDisk,
  readWorkspaceSettingsFromDisk,
} from '../settingsRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { broadcastYunaUiSettings } from '../../../../routerWin/ide/yunaAppWindow';

type Props = Parameters<typeof ideSettingsRpc>[0];

/** 广播 mock（jest.fn 断言用） */
const mockBroadcast = jest.mocked(broadcastYunaUiSettings);

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

beforeEach(() => {
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  mockBroadcast.mockClear();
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
});
