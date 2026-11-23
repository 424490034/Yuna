/**
 * resolveSideCommandForSend 集成测试：普通路径文本零 IO、能力源启停门控与来源优先级。
 */

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  getYunaWindowKindById: jest.fn(() => null),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../plugins/pluginRuntimeService', () => ({
  configurePluginRuntimeProviders: jest.fn(),
  getPluginRuntimeState: jest.fn(),
  mergeAgentWithPluginRuntime: jest.fn(),
  invalidatePluginRuntimeCache: jest.fn(),
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(async () => ({ text: '' })),
}));

import fs from 'node:fs/promises';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolveSideCommandForSend } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../consts';
import { getPluginRuntimeState } from '../../plugins/pluginRuntimeService';

/** 写入 agent 域设置 */
function writeAgentSettings(patch: Record<string, unknown>): void {
  const store = getIdeYunaSettingsStore();
  const snapshot = (store.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>) ?? {};
  const agent = (snapshot.agent as Record<string, unknown>) ?? {};
  store.set(StoreStorageKey.IdeYunaSettingsStore, {
    ...snapshot,
    agent: { ...agent, ...patch },
  });
}

/** 读取目录的替身：仅项目命令目录返回指定文件，其余为空 */
function stubCommandDirs(root: string, fileName: string, body: string): {
  readdirSpy: jest.SpyInstance;
  readFileSpy: jest.SpyInstance;
} {
  const commandDir = path.join(root, '.yuna', 'commands');
  const readdirSpy = jest.spyOn(fs, 'readdir').mockImplementation((async (dirAbs: unknown) => {
    if (String(dirAbs) === commandDir) {
      return [{ name: fileName, isFile: () => true }];
    }
    return [];
  }) as never);
  const readFileSpy = jest.spyOn(fs, 'readFile').mockResolvedValue(body as never);
  return { readdirSpy, readFileSpy };
}

describe('resolveSideCommandForSend', () => {
  let workspaceRoot: string;

  beforeAll(() => {
    workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-side-command-'));
  });

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    writeAgentSettings({ commands: [], capabilitySourceOverrides: {} });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('普通路径文本不触发命令目录扫描（零 IO）', async () => {
    const readdirSpy = jest.spyOn(fs, 'readdir');
    const readFileSpy = jest.spyOn(fs, 'readFile');
    readdirSpy.mockClear();
    readFileSpy.mockClear();

    const hit = await resolveSideCommandForSend(workspaceRoot, '看下 /tmp 目录');

    expect(hit).toBeNull();
    expect(readdirSpy).not.toHaveBeenCalled();
    expect(readFileSpy).not.toHaveBeenCalled();
  });

  it('插件源禁用时插件命令不参与解析且不读取插件运行态', async () => {
    writeAgentSettings({ capabilitySourceOverrides: { plugin: false } });
    (getPluginRuntimeState as jest.Mock).mockResolvedValue({
      commands: [{ name: '插件侧问', slash: 'pask', body: '插件侧问 $ARGUMENTS', side: true }],
    });
    jest.spyOn(fs, 'readdir').mockRejectedValue(new Error('missing'));
    jest.spyOn(fs, 'readFile').mockRejectedValue(new Error('missing'));

    const hit = await resolveSideCommandForSend(workspaceRoot, '/pask x');

    expect(hit).toBeNull();
    expect(getPluginRuntimeState).not.toHaveBeenCalled();
  });

  it('用户来源禁用时设置域 side 命令不参与解析', async () => {
    writeAgentSettings({
      commands: [{ name: '用户侧问', slash: 'ask', body: '用户侧问 $ARGUMENTS', side: true }],
      capabilitySourceOverrides: { user: false },
    });
    jest.spyOn(fs, 'readdir').mockRejectedValue(new Error('missing'));
    jest.spyOn(fs, 'readFile').mockRejectedValue(new Error('missing'));

    const hit = await resolveSideCommandForSend(workspaceRoot, '/ask x');

    expect(hit).toBeNull();
  });

  it('同名 side 命令由磁盘命令优先于插件命令命中', async () => {
    stubCommandDirs(workspaceRoot, 'ask.md', '---\nside: true\n---\n磁盘侧问 $ARGUMENTS');
    (getPluginRuntimeState as jest.Mock).mockResolvedValue({
      commands: [{ name: '插件侧问', slash: 'ask', body: '插件侧问 $ARGUMENTS', side: true }],
    });

    const hit = await resolveSideCommandForSend(workspaceRoot, '/ask x');

    expect(hit).toEqual({ slash: 'ask', question: '磁盘侧问 x' });
  });
});
