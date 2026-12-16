/**
 * @jest-environment node
 */
// getClientEntries 响应快照缓存用例：命中复引用、文件变化重建、广播清缓存
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** cordis 激活替身 */
const mockActivateCordisPlugin = jest.fn();
/** cordis 停用替身 */
const mockDeactivateCordisPlugin = jest.fn();

jest.mock('../cordis/cordisActivation', () => ({
  activateCordisPlugin: (...args: unknown[]) => mockActivateCordisPlugin(...args),
  deactivateCordisPlugin: (...args: unknown[]) => mockDeactivateCordisPlugin(...args),
}));

jest.mock('../pluginDependencyMaterialize', () => ({
  ensurePluginDependenciesMaterializedAsync: jest.fn(async () => ({ ok: true, root: '' })),
}));

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../nodeServer/server/ideAsync/workspaceWindowRoots', () => ({
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
  getYunaWindowById: () => null,
}));

/** 宿主同步配置读取替身（按包名返回当前发布值） */
const mockGetSyncedConfig = jest.fn<unknown, [string]>();
jest.mock('../cordis/pluginClientModuleRegistry', () => ({
  getPluginClientModuleRegistry: () => ({
    getSyncedConfig: (packageName: string) => mockGetSyncedConfig(packageName),
  }),
}));

import pluginRpcHandler from '../../../../nodeServer/server/ideAsync/pluginRpc';
import { clearIdePluginStore, setUserPluginsRoot } from '../PluginManagerService';
import { awaitPluginRuntimeSettledAsync, clearPluginRuntimeActivations } from '../pluginRuntimeController';
import {
  clearClientRuntimeCacheForTest,
  getClientEntriesResponseCacheMap,
  invalidateClientEntriesResponseCache,
} from '../pluginClientRuntimeCache';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Parameters<typeof pluginRpcHandler>[0] {
  return { requestBody: { body, headers: { host: '127.0.0.1:10197' } } } as unknown as Parameters<
    typeof pluginRpcHandler
  >[0];
}

/** 写一个带客户端入口的 dsh 插件目录 */
async function writeClientPluginDir(dir: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'lib'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'demo',
      version: '1.0.0',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.0' },
      dsh: { client: { platform: 'web' } },
    }),
    'utf8',
  );
  await fs.writeFile(path.join(dir, 'lib', 'index.js'), 'export const name = "demo";\n', 'utf8');
  await fs.writeFile(path.join(dir, 'lib', 'client.js'), 'export function apply() {}\n', 'utf8');
}

/** 调用 getClientEntries 并返回响应 */
async function callGetClientEntries(): Promise<{
  ok: boolean;
  entries?: Array<{ pluginName: string; packageName?: string; entryUrl: string; config?: Record<string, unknown> }>;
  workspaceRoot?: string | null;
}> {
  return (await pluginRpcHandler(
    makeProps({
      action: 'plugins:getClientEntries',
      payload: { baseUrl: 'http://127.0.0.1:15000/api' },
    }),
  )) as {
    ok: boolean;
    entries?: Array<{ pluginName: string; packageName?: string; entryUrl: string; config?: Record<string, unknown> }>;
    workspaceRoot?: string | null;
  };
}

beforeEach(async () => {
  mockGetSyncedConfig.mockReset();
  clearClientRuntimeCacheForTest();
  clearIdePluginStore();
  clearPluginRuntimeActivations();
  await awaitPluginRuntimeSettledAsync();
  mockActivateCordisPlugin.mockReset();
  mockActivateCordisPlugin.mockResolvedValue({ ok: true, active: true });
  mockDeactivateCordisPlugin.mockReset();
  mockDeactivateCordisPlugin.mockResolvedValue(undefined);
});

afterEach(async () => {
  clearPluginRuntimeActivations();
  await awaitPluginRuntimeSettledAsync();
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('plugins:getClientEntries 响应快照缓存', () => {
  test('清单与入口未变时命中缓存返回同一 entries 引用', async () => {
    const userRoot = await createTempDir('yuna-entries-cache-');
    setUserPluginsRoot(userRoot);
    await writeClientPluginDir(path.join(userRoot, 'demo'));
    // info 首轮触发宿主激活
    await callGetClientEntries();
    await awaitPluginRuntimeSettledAsync();

    const first = await callGetClientEntries();
    expect(first.ok).toBe(true);
    expect(first.entries?.some((entry) => entry.pluginName === 'demo')).toBe(true);
    expect(getClientEntriesResponseCacheMap().size).toBe(1);

    const second = await callGetClientEntries();
    expect(second.ok).toBe(true);
    expect(second.entries).toBe(first.entries);
  });

  test('入口文件变化后签名失配并重建响应（rev 翻新）', async () => {
    const userRoot = await createTempDir('yuna-entries-cache-change-');
    setUserPluginsRoot(userRoot);
    const pluginDir = path.join(userRoot, 'demo');
    await writeClientPluginDir(pluginDir);
    await callGetClientEntries();
    await awaitPluginRuntimeSettledAsync();

    const first = await callGetClientEntries();
    const firstUrl = first.entries?.find((entry) => entry.pluginName === 'demo')?.entryUrl ?? '';
    expect(firstUrl).toMatch(/rev=[0-9a-f]{12}/);

    await fs.writeFile(path.join(pluginDir, 'lib', 'client.js'), 'export function apply() { /* changed */ }\n', 'utf8');
    const changed = await callGetClientEntries();
    expect(changed.entries).not.toBe(first.entries);
    const changedUrl = changed.entries?.find((entry) => entry.pluginName === 'demo')?.entryUrl ?? '';
    expect(changedUrl).not.toBe(firstUrl);
  });

  test('插件变更广播前清空响应缓存；显式失效接口同样清空', async () => {
    const userRoot = await createTempDir('yuna-entries-cache-invalidate-');
    setUserPluginsRoot(userRoot);
    await writeClientPluginDir(path.join(userRoot, 'demo'));
    await callGetClientEntries();
    await awaitPluginRuntimeSettledAsync();
    await callGetClientEntries();
    expect(getClientEntriesResponseCacheMap().size).toBeGreaterThan(0);

    // info 设置自动更新模式会触发 broadcastPluginsChanged，广播前应清空响应快照
    await pluginRpcHandler(
      makeProps({
        action: 'plugins:setAutoUpdate',
        payload: { mode: 'off' },
      }),
    );
    expect(getClientEntriesResponseCacheMap().size).toBe(0);

    await callGetClientEntries();
    expect(getClientEntriesResponseCacheMap().size).toBeGreaterThan(0);
    invalidateClientEntriesResponseCache();
    expect(getClientEntriesResponseCacheMap().size).toBe(0);
  });

  test('入口按包名携带宿主同步配置；配置更新并失效缓存后响应携带新值', async () => {
    const userRoot = await createTempDir('yuna-entries-synced-config-');
    setUserPluginsRoot(userRoot);
    await writeClientPluginDir(path.join(userRoot, 'demo'));
    mockGetSyncedConfig.mockReturnValue({ mode: 'fast' });
    await callGetClientEntries();
    await awaitPluginRuntimeSettledAsync();

    const first = await callGetClientEntries();
    expect(first.entries?.find((entry) => entry.pluginName === 'demo')?.packageName).toBe('demo');
    const firstEntry = first.entries?.find((entry) => entry.pluginName === 'demo');
    expect(firstEntry?.config).toEqual({ mode: 'fast' });
    expect(mockGetSyncedConfig).toHaveBeenCalledWith('demo');

    // info 命中缓存时共享同一响应引用
    const cached = await callGetClientEntries();
    expect(cached.entries).toBe(first.entries);

    // info 配置变化后由宿主失效响应缓存（模拟变更广播），重建响应携带新值
    mockGetSyncedConfig.mockReturnValue({ mode: 'slow' });
    invalidateClientEntriesResponseCache();
    const changed = await callGetClientEntries();
    expect(changed.entries).not.toBe(first.entries);
    expect(changed.entries?.find((entry) => entry.pluginName === 'demo')?.config).toEqual({ mode: 'slow' });
  });
});
