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

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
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
async function getClientEntries(): Promise<Array<{ pluginName: string; installDir: string }>> {
  const response = await pluginRpcHandler(
    makeProps({
      action: 'plugins:getClientEntries',
      payload: { baseUrl: 'http://127.0.0.1:15000/api' },
    }),
  );
  expect(response.ok).toBe(true);
  return (response.entries ?? []) as Array<{ pluginName: string; installDir: string }>;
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
    expect(pendingEntries.some((entry) => entry.pluginName === 'demo')).toBe(false);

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
    expect(readyEntries.some((entry) => entry.pluginName === 'demo')).toBe(true);
  });
});
