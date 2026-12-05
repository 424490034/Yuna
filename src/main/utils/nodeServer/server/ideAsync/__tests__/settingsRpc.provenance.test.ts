// info settingsRpc provenance 只读动作：分层来源、路径就近覆盖、环境变量优先与已改计数
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
  broadcastYunaSettingsChanged: jest.fn(),
}));
// info 设置变更广播桩：本套件不校验广播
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

import ideSettingsRpc, { resetSettingsSnapshotCacheForTests, settingsStore } from '../settingsRpc';
import { resetSettingsDiskCacheForTests } from '../settingsDiskCache';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';
import { clearSettingsForTests } from '../../../../aiRuntime/ide/settings/settingsRegistryCore';
import { disposeAllSettingsScopedRuntimes } from '../../../../aiRuntime/ide/settings/settingsScopedService';

// info RPC 入参
type Props = Parameters<typeof ideSettingsRpc>[0];

// info 构造 RPC 请求
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

// info 工作区临时目录
let workspaceRoot = '';

// info 测试涉及环境变量声明的设置键
const ENV_KEYS = ['YUAN_HIDE_SECRETS', 'YUAN_XDEV_TOOLS'];

// info 项目设置文件路径
function projectFile(): string {
  return path.join(workspaceRoot, '.yuna', 'settings.json');
}

// info 写入项目设置文件（项目层 + 路径作用域）
async function writeProjectSettings(payload: unknown): Promise<void> {
  const file = projectFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(payload), 'utf8');
}

beforeEach(async () => {
  clearSettingsForTests();
  disposeAllSettingsScopedRuntimes();
  workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-settings-provenance-rpc-'));
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  resetSettingsSnapshotCacheForTests();
  resetSettingsDiskCacheForTests();
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: workspaceRoot,
    recents: [],
    refsByProject: {},
    untitledConfigPath: null,
    identity: 'folder:provenance-test',
  });
});

afterEach(async () => {
  disposeAllSettingsScopedRuntimes();
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  await fs.rm(workspaceRoot, { recursive: true, force: true });
});

describe('settingsRpc provenance', () => {
  it('按用户 → 项目 → 路径返回来源与已改计数', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { shellPermissionMode: 'always', workpoolMaxConcurrency: 6, hideSecrets: false },
    });
    await writeProjectSettings({
      settings: { 'agent.hideSecrets': true, 'agent.workpoolMaxConcurrency': 8 },
      pathScopes: [{ paths: ['src'], values: { 'agent.workpoolMaxConcurrency': 2 } }],
    });
    const response = await ideSettingsRpc(
      makeProps({
        action: 'provenance',
        keys: [
          'agent.shellPermissionMode',
          'agent.hideSecrets',
          'agent.workpoolMaxConcurrency',
          'agent.xdevTools',
        ],
        cwd: path.join(workspaceRoot, 'src'),
      }),
    );
    expect(response.ok).toBe(true);
    expect(response.provenance?.['agent.shellPermissionMode']).toMatchObject({
      value: 'always',
      provenance: 'user',
    });
    expect(response.provenance?.['agent.hideSecrets']).toMatchObject({
      value: true,
      provenance: 'project',
      envName: 'YUAN_HIDE_SECRETS',
      defaultValue: false,
    });
    expect(response.provenance?.['agent.workpoolMaxConcurrency']).toMatchObject({
      value: 2,
      provenance: 'path',
    });
    expect(response.provenance?.['agent.xdevTools']).toMatchObject({
      value: true,
      provenance: 'default',
      envName: 'YUAN_XDEV_TOOLS',
      defaultValue: true,
    });
    expect(response.modifiedCount).toBe(3);
  });

  it('环境变量优先于持久层', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { hideSecrets: false },
    });
    process.env.YUAN_HIDE_SECRETS = 'true';
    const response = await ideSettingsRpc(
      makeProps({ action: 'provenance', keys: ['agent.hideSecrets'] }),
    );
    expect(response.ok).toBe(true);
    expect(response.provenance?.['agent.hideSecrets']).toMatchObject({
      value: true,
      provenance: 'env',
    });
    expect(response.modifiedCount).toBe(1);
  });

  it('未注册键仍可从用户层读取来源', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { customProvenanceFlag: true },
    });
    const response = await ideSettingsRpc(
      makeProps({ action: 'provenance', keys: ['agent.customProvenanceFlag'] }),
    );
    expect(response.ok).toBe(true);
    expect(response.provenance?.['agent.customProvenanceFlag']).toMatchObject({
      value: true,
      provenance: 'user',
    });
    expect(response.modifiedCount).toBe(1);
  });

  it('凭证类设置返回来源但值脱敏', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      openAI: { apiKey: 'sk-secret' },
    });
    const response = await ideSettingsRpc(
      makeProps({ action: 'provenance', keys: ['openAI.apiKey'] }),
    );
    expect(response.ok).toBe(true);
    expect(response.provenance?.['openAI.apiKey']).toMatchObject({
      value: null,
      provenance: 'user',
    });
    expect(response.modifiedCount).toBe(1);
  });
});
