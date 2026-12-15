/**
 * @jest-environment node
 */
// 插件客户端入口就绪门控用例：宿主接入未收敛的插件不下发客户端入口
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** cordis 激活替身（控制宿主接入在途窗口） */
const mockActivateCordisPlugin = jest.fn();
/** cordis 停用替身 */
const mockDeactivateCordisPlugin = jest.fn();

jest.mock('../cordis/cordisActivation', () => ({
  activateCordisPlugin: (...args: unknown[]) => mockActivateCordisPlugin(...args),
  deactivateCordisPlugin: (...args: unknown[]) => mockDeactivateCordisPlugin(...args),
}));

/** 依赖物化替身（隔离包管理器安装） */
jest.mock('../pluginDependencyMaterialize', () => ({
  ensurePluginDependenciesMaterializedAsync: jest.fn(async () => ({ ok: true, root: '' })),
}));

/** 窗口 id → 工作区根（测试按窗口切换工作区） */
const mockWindowRoots = new Map<string, string | null>();

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: (winId?: string) => (winId ? mockWindowRoots.get(winId) ?? null : null),
}));

jest.mock('../../../../nodeServer/server/ideAsync/workspaceWindowRoots', () => ({
  readIdeRootForWindow: (winId?: string) => (winId ? mockWindowRoots.get(winId) ?? null : null),
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
  getYunaWindowById: () => null,
}));

import pluginRpcHandler from '../../../../nodeServer/server/ideAsync/pluginRpc';
import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';
import { clearIdePluginStore, setUserPluginsRoot } from '../PluginManagerService';
import {
  awaitPluginRuntimeSettledAsync,
  clearPluginRuntimeActivations,
  getPluginActivation,
} from '../pluginRuntimeController';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 构造 RPC 入参（headers.host 必填：入口回环校验 fail-closed） */
function makeProps(body: Record<string, unknown>): Parameters<typeof pluginRpcHandler>[0] {
  return { requestBody: { body, headers: { host: '127.0.0.1:10197' } } } as unknown as Parameters<
    typeof pluginRpcHandler
  >[0];
}

/** 写入 dsh 客户端插件目录（bundle 入口 + web client 声明） */
async function writeDshPluginDir(dir: string): Promise<void> {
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

/** 读取客户端入口清单 */
async function getClientEntries(
  yunaWinId?: string,
): Promise<{ entries: Array<{ pluginName: string; installDir: string }>; workspaceRoot?: string | null }> {
  const response = await pluginRpcHandler(
    makeProps({
      action: 'plugins:getClientEntries',
      ...(yunaWinId ? { yunaWinId } : {}),
      payload: { baseUrl: 'http://127.0.0.1:15000/api' },
    }),
  );
  expect(response.ok).toBe(true);
  return {
    entries: (response.entries ?? []) as Array<{ pluginName: string; installDir: string }>,
    workspaceRoot: (response.workspaceRoot ?? null) as string | null,
  };
}

beforeEach(async () => {
  clearIdePluginStore();
  clearPluginRuntimeActivations();
  await awaitPluginRuntimeSettledAsync();
  mockActivateCordisPlugin.mockReset();
  mockActivateCordisPlugin.mockResolvedValue({ ok: true, active: true });
  mockDeactivateCordisPlugin.mockReset();
  mockDeactivateCordisPlugin.mockResolvedValue(undefined);
  (broadcastToYunaWindows as jest.Mock).mockReset();
});

afterEach(async () => {
  clearPluginRuntimeActivations();
  await awaitPluginRuntimeSettledAsync();
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('plugins:getClientEntries 宿主就绪门控', () => {
  test('宿主接入在途时不提前下发入口，收敛后广播并可获取', async () => {
    const userRoot = await createTempDir('yuna-rpc-entries-');
    setUserPluginsRoot(userRoot);
    await writeDshPluginDir(path.join(userRoot, 'demo'));

    /** 控制宿主 cordis 激活完成时机的放行函数 */
    let releaseActivation: (value: { ok: boolean; active: boolean }) => void = () => undefined;
    mockActivateCordisPlugin.mockImplementationOnce(
      () =>
        new Promise<{ ok: boolean; active: boolean }>((resolve) => {
          releaseActivation = resolve;
        }),
    );

    const pendingEntries = await getClientEntries();
    expect(pendingEntries.entries.some((entry) => entry.pluginName === 'demo')).toBe(false);

    releaseActivation({ ok: true, active: true });
    await awaitPluginRuntimeSettledAsync();
    // info 收敛通知经动态导入广播模块送达，轮询等待落地
    for (let i = 0; i < 40; i += 1) {
      if ((broadcastToYunaWindows as jest.Mock).mock.calls.length > 0) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(broadcastToYunaWindows).toHaveBeenCalledWith('yuna-shell:pluginsChanged');

    const readyEntries = await getClientEntries();
    expect(readyEntries.entries.some((entry) => entry.pluginName === 'demo')).toBe(true);
  });

  test('响应携带工作区根，切换工作区后项目插件清单互不残留', async () => {
    const userRoot = await createTempDir('yuna-rpc-entries-user-');
    setUserPluginsRoot(userRoot);
    const workspaceA = await createTempDir('yuna-rpc-ws-a-');
    const workspaceB = await createTempDir('yuna-rpc-ws-b-');
    await writeDshPluginDir(path.join(workspaceA, '.yuna', 'plugins', 'only-a'));
    await writeDshPluginDir(path.join(workspaceB, '.yuna', 'plugins', 'only-b'));
    mockWindowRoots.set('win-1', workspaceA);
    // info 首轮触发宿主激活（在途门控拦截），收敛后再次拉取可见
    await getClientEntries('win-1');
    await awaitPluginRuntimeSettledAsync();
    const entriesA = await getClientEntries('win-1');
    expect(entriesA.workspaceRoot).toBe(workspaceA);
    expect(entriesA.entries.some((entry) => entry.installDir.includes('only-a'))).toBe(true);
    expect(entriesA.entries.some((entry) => entry.installDir.includes('only-b'))).toBe(false);

    mockWindowRoots.set('win-1', workspaceB);
    await getClientEntries('win-1');
    await awaitPluginRuntimeSettledAsync();
    const entriesB = await getClientEntries('win-1');
    expect(entriesB.workspaceRoot).toBe(workspaceB);
    expect(entriesB.entries.some((entry) => entry.installDir.includes('only-b'))).toBe(true);
    expect(entriesB.entries.some((entry) => entry.installDir.includes('only-a'))).toBe(false);
  });

  test('多窗口不同工作区的项目插件激活互不停用', async () => {
    const userRoot = await createTempDir('yuna-rpc-entries-user-');
    setUserPluginsRoot(userRoot);
    const workspaceA = await createTempDir('yuna-rpc-ws-a-');
    const workspaceB = await createTempDir('yuna-rpc-ws-b-');
    const pluginA = path.join(workspaceA, '.yuna', 'plugins', 'only-a');
    const pluginB = path.join(workspaceB, '.yuna', 'plugins', 'only-b');
    await writeDshPluginDir(pluginA);
    await writeDshPluginDir(pluginB);
    mockWindowRoots.set('win-a', workspaceA);
    mockWindowRoots.set('win-b', workspaceB);

    // info 两个窗口分别激活各自工作区项目插件（首轮在途门控后二次拉取收敛）
    await getClientEntries('win-a');
    await awaitPluginRuntimeSettledAsync();
    await getClientEntries('win-a');
    await getClientEntries('win-b');
    await awaitPluginRuntimeSettledAsync();
    await getClientEntries('win-b');
    expect(getPluginActivation(pluginA)).toBeDefined();
    expect(getPluginActivation(pluginB)).toBeDefined();

    // info 窗口 A 再次同步清单时不得把窗口 B 的项目插件停用
    await getClientEntries('win-a');
    await awaitPluginRuntimeSettledAsync();
    expect(mockDeactivateCordisPlugin).not.toHaveBeenCalledWith(pluginB);
    expect(getPluginActivation(pluginA)).toBeDefined();
    expect(getPluginActivation(pluginB)).toBeDefined();
  });
});
