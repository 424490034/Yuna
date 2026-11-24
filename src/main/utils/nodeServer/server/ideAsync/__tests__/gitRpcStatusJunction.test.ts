/**
 * git:status 工作区根经 junction/symlink 打开时仍应返回仓库变更。
 * 回归：工作区根是联接路径、git topLevel 是真实路径时，status 变更曾因路径映射越界被全部丢弃。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// info 引入 gitRpc 前准备 undici 所需 MessagePort 全局
import './helpers/messagePortPolyfill';

jest.setTimeout(30000);

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));

import gitRpc from '../gitRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

const execFileAsync = promisify(execFile);

/** RPC 入参类型 */
type Props = Parameters<typeof gitRpc>[0];

/** 构造 git RPC 请求体 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args } },
  } as unknown as Props;
}

/** Windows 联接目录测试（其他平台跳过） */
const itOnWin32 = process.platform === 'win32' ? it : it.skip;

describe('git:status junction 工作区根', () => {
  let base = '';
  let realRoot = '';
  let linkedRoot = '';

  beforeAll(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'git-status-junction-'));
    realRoot = path.join(base, 'repo');
    linkedRoot = path.join(base, 'linked-repo');
    await fs.mkdir(realRoot, { recursive: true });
    await execFileAsync('git', ['init', '-q', '-b', 'main'], { cwd: realRoot });
    await execFileAsync('git', ['config', 'user.email', 'git-status@example.com'], {
      cwd: realRoot,
    });
    await execFileAsync('git', ['config', 'user.name', 'git-status'], { cwd: realRoot });
    await fs.writeFile(path.join(realRoot, 'a.txt'), 'initial\n', 'utf8');
    await execFileAsync('git', ['add', 'a.txt'], { cwd: realRoot });
    await execFileAsync('git', ['commit', '-q', '-m', 'init'], { cwd: realRoot });
    await fs.writeFile(path.join(realRoot, 'a.txt'), 'changed\n', 'utf8');
    // info junction 不需要管理员权限，模拟真实工作区经联接目录打开
    await fs.symlink(realRoot, linkedRoot, 'junction');
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: linkedRoot,
      recents: [linkedRoot],
      refsByProject: {},
      untitledConfigPath: null,
    });
  });

  afterAll(async () => {
    workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
    await fs.rm(base, { recursive: true, force: true, maxRetries: 3 });
  });

  itOnWin32('junction 根仍返回真实仓库的未暂存变更', async () => {
    const response = await gitRpc(makeProps('git:status', []));
    expect(response).toMatchObject({
      ok: true,
      isRepo: true,
      branch: 'main',
    });
    expect(response.changedPaths).toEqual(['a.txt']);
    expect(response.unstagedRels).toEqual(['a.txt']);
    expect(response.stagedRels).toEqual([]);
  });
});
