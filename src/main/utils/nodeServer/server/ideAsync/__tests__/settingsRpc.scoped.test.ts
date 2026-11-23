// info 设置保存链路作用域写入：项目层与路径层落盘、解析生效与重载后仍在
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
  broadcastYunaSettingsChanged: jest.fn(),
}));
// info 设置变更单广播桩：避免依赖窗口广播链（本套件不校验广播）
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

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import ideSettingsRpc from '../settingsRpc';
import { settingsWorkspaceStore } from '../settingsRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';
import {
  clearSettingsForTests,
  lookupSetting,
  registerSetting,
  type SettingHandle,
} from '../../../../aiRuntime/ide/settings/settingsRegistryCore';
import {
  disposeAllSettingsScopedRuntimes,
  resolveScopedSettingEffect,
} from '../../../../aiRuntime/ide/settings/settingsScopedService';

// info RPC 入参
type Props = Parameters<typeof ideSettingsRpc>[0];

// info 构造 RPC 请求
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

// info 工作区临时目录
let workspaceRoot = '';

// info 工作区身份键
const IDENTITY = 'file:d:/work/scoped-demo.yuna-workspace';

// info 注册并取出设置句柄
function takeHandle(id: string): SettingHandle {
  const handle = lookupSetting(id);
  if (!handle) {
    throw new Error(`missing handle: ${id}`);
  }
  return handle;
}

// info 项目设置文件路径
function projectFile(): string {
  return path.join(workspaceRoot, '.yuna', 'settings.json');
}

beforeEach(async () => {
  clearSettingsForTests();
  disposeAllSettingsScopedRuntimes();
  workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-settings-scoped-rpc-'));
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: workspaceRoot,
    recents: [],
    refsByProject: {},
    untitledConfigPath: null,
    identity: IDENTITY,
  });
  settingsWorkspaceStore.clear();
});

afterEach(async () => {
  disposeAllSettingsScopedRuntimes();
  settingsWorkspaceStore.clear();
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(workspaceRoot, { recursive: true, force: true });
});

describe('settingsRpc scoped write', () => {
  it('项目层保存后解析生效，重载后仍在', async () => {
    registerSetting({ id: 'agent.scopedFlag', type: 'boolean', default: false });
    const handle = takeHandle('agent.scopedFlag');
    const response = await ideSettingsRpc(
      makeProps({ action: 'set', scope: 'workspace', settings: { agent: { scopedFlag: true } } }),
    );
    expect(response.ok).toBe(true);
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as {
      settings: Record<string, unknown>;
    };
    expect(raw.settings['agent.scopedFlag']).toBe(true);
    const first = await resolveScopedSettingEffect({ handle, workspaceRoot });
    expect(first).toMatchObject({ matched: true, value: true, provenance: 'project' });
    disposeAllSettingsScopedRuntimes();
    const reloaded = await resolveScopedSettingEffect({ handle, workspaceRoot });
    expect(reloaded).toMatchObject({ matched: true, value: true, provenance: 'project' });
  });

  it('路径作用域保存后仅命中目录生效', async () => {
    registerSetting({ id: 'agent.scopedFlag', type: 'boolean', default: true });
    const handle = takeHandle('agent.scopedFlag');
    const response = await ideSettingsRpc(
      makeProps({
        action: 'set',
        scope: 'workspace',
        paths: ['packages/app'],
        settings: { agent: { scopedFlag: false } },
      }),
    );
    expect(response.ok).toBe(true);
    const scoped = await resolveScopedSettingEffect({
      handle,
      workspaceRoot,
      cwd: path.join(workspaceRoot, 'packages', 'app'),
    });
    expect(scoped).toMatchObject({ matched: true, value: false, provenance: 'path' });
    const other = await resolveScopedSettingEffect({
      handle,
      workspaceRoot,
      cwd: path.join(workspaceRoot, 'packages', 'other'),
    });
    expect(other.matched).toBe(false);
  });
});
