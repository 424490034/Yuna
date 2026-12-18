/**
 * @jest-environment node
 */
// info 插件 RPC 接线用例：任务式安装、进度查询、自动更新配置与检查
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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
import {
  clearIdePluginStore,
  getMarketplaceAutoUpdateMode,
  setUserPluginsRoot,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';

// info 用例临时目录集合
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

/** 写插件目录 */
async function writePluginDir(dir: string, name: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name, version, skills: ['skills'] }), 'utf-8');
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# ${name} ${version}`, 'utf-8');
}

/** 等待任务终态 */
async function waitJob(jobId: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 80; i += 1) {
    const response = await pluginRpcHandler(makeProps({ action: 'plugins:installJob', payload: { jobId } }));
    const job = response.job as Record<string, unknown> | undefined;
    if (job && job.status !== 'running') {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('install job did not settle');
}

beforeEach(() => {
  clearIdePluginStore();
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('pluginRpc PL7/PL8 接线', () => {
  test('任务式安装返回 job 并可查询到成功终态', async () => {
    const userRoot = await createTempDir('yuna-rpc-user-');
    const marketRoot = await createTempDir('yuna-rpc-mkt-');
    setUserPluginsRoot(userRoot);
    await writePluginDir(path.join(marketRoot, 'demo'), 'demo', '1.0.0');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({ name: 'rpc-market', plugins: [{ name: 'demo', source: './demo' }] }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);

    const started = await pluginRpcHandler(
      makeProps({
        action: 'plugins:startInstall',
        payload: { marketplaceName: 'rpc-market', pluginName: 'demo', scope: 'user' },
      }),
    );
    expect(started.ok).toBe(true);
    const jobId = String((started.job as { id?: string } | undefined)?.id ?? '');
    expect(jobId).not.toBe('');

    const job = await waitJob(jobId);
    expect(job.status).toBe('succeeded');
    expect(job.phase).toBe('done');

    const jobs = await pluginRpcHandler(makeProps({ action: 'plugins:listInstallJobs' }));
    expect(Array.isArray(jobs.jobs)).toBe(true);
  });

  test('自动更新配置读取/写入与检查更新通道可用', async () => {
    const state = await pluginRpcHandler(makeProps({ action: 'plugins:getAutoUpdate' }));
    expect(state).toMatchObject({ ok: true, mode: 'notify' });

    const saved = await pluginRpcHandler(
      makeProps({ action: 'plugins:setAutoUpdate', payload: { mode: 'auto' } }),
    );
    expect(saved).toEqual({ ok: true, mode: 'auto' });
    expect(getMarketplaceAutoUpdateMode()).toBe('auto');

    const invalid = await pluginRpcHandler(
      makeProps({ action: 'plugins:setAutoUpdate', payload: { mode: 'sometimes' } }),
    );
    expect(invalid).toMatchObject({ ok: false, error: 'invalid-auto-update-mode' });

    const checked = await pluginRpcHandler(makeProps({ action: 'plugins:checkUpdates' }));
    expect(checked.ok).toBe(true);
    expect(Array.isArray(checked.rows)).toBe(true);
  });

  test('取消不存在或已结束的任务返回明确错误', async () => {
    const response = await pluginRpcHandler(
      makeProps({ action: 'plugins:cancelInstall', payload: { jobId: 'missing-job' } }),
    );
    expect(response).toMatchObject({ ok: false, error: 'install-job-not-running' });
  });

  test('plugins:refresh 强制重扫清单并广播面板刷新（不触发热重载）', async () => {
    const userRoot = await createTempDir('yuna-rpc-refresh-');
    setUserPluginsRoot(userRoot);
    await writePluginDir(path.join(userRoot, 'demo'), 'demo', '1.0.0');
    (broadcastToYunaWindows as jest.Mock).mockClear();

    const response = await pluginRpcHandler(makeProps({ action: 'plugins:refresh' }));
    expect(response).toMatchObject({ ok: true, installed: 1 });
    // info 清单变更广播面板（多窗口同步），与安装完成同通道
    expect(broadcastToYunaWindows).toHaveBeenCalledWith('yuna-shell:pluginsChanged');

    // info 磁盘删除后重扫归零：存储记录自然消失
    await fs.rm(path.join(userRoot, 'demo'), { recursive: true, force: true });
    const after = await pluginRpcHandler(makeProps({ action: 'plugins:refresh' }));
    expect(after).toMatchObject({ ok: true, installed: 0 });
  });
});
