/**
 * shell:revealAbsolutePath 测试 — 绝对路径定位语义。
 *
 * 覆盖：目录走系统文件管理器 openPath 并透传打开失败、文件走 showItemInFolder、
 * 空路径与不存在返回明确错误且不自动创建目录。
 */

import './helpers/messagePortPolyfill';

// info 系统 shell 使用可观测替身：区分目录打开与文件定位调用
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp') },
  dialog: { showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
  shell: {
    openPath: jest.fn(),
    showItemInFolder: jest.fn(),
    openExternal: jest.fn(),
  },
}));
// info 窗口查找与外部工具探测与定位动作无关：替身隔离原生窗口依赖
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  getYunaWindowSurfaceById: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { shell } from 'electron';
import { shellHandlers } from '../workspaceShellRpc';
import type { WorkspaceRpcCtx } from '../workspaceRpcShared';

/** 临时根目录（每个用例独立的目录与文件样本） */
let tempRoot = '';

/** 构造调用上下文（单参数对象，定位动作不依赖工作区根） */
function buildCtx(args: unknown[]): WorkspaceRpcCtx {
  return {
    action: 'shell:revealAbsolutePath',
    args,
    yunaWinId: 'win-test',
    root: null,
    folders: [],
    winRootEntry: undefined,
    snapshot: {} as never,
  };
}

/** 调用绝对路径定位处理器 */
async function callReveal(args: unknown[]) {
  const handler = shellHandlers['shell:revealAbsolutePath'];
  if (!handler) {
    throw new Error('handler missing');
  }
  return handler(buildCtx(args)) as Promise<Record<string, unknown>>;
}

beforeEach(async () => {
  jest.clearAllMocks();
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-shell-reveal-'));
  (shell.openPath as jest.Mock).mockResolvedValue('');
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe('shell:revealAbsolutePath', () => {
  it('目录使用 openPath 打开且不调用 showItemInFolder', async () => {
    const dir = path.join(tempRoot, 'plugins');
    await fs.mkdir(dir, { recursive: true });

    const result = await callReveal([dir]);

    expect(result).toEqual({ ok: true });
    expect(shell.openPath).toHaveBeenCalledWith(dir);
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('目录 openPath 返回非空错误时显式失败', async () => {
    const dir = path.join(tempRoot, 'plugins');
    await fs.mkdir(dir, { recursive: true });
    (shell.openPath as jest.Mock).mockResolvedValue('Failed to open folder');

    const result = await callReveal([dir]);

    expect(result).toEqual({ ok: false, error: 'Failed to open folder' });
  });

  it('目录 openPath 抛异常时显式失败', async () => {
    const dir = path.join(tempRoot, 'plugins');
    await fs.mkdir(dir, { recursive: true });
    (shell.openPath as jest.Mock).mockRejectedValue(new Error('shell unavailable'));

    const result = await callReveal([dir]);

    expect(result).toEqual({ ok: false, error: 'shell unavailable' });
  });

  it('文件使用 showItemInFolder 定位且不调用 openPath', async () => {
    const file = path.join(tempRoot, 'plugin.json');
    await fs.writeFile(file, '{}');

    const result = await callReveal([file]);

    expect(result).toEqual({ ok: true });
    expect(shell.showItemInFolder).toHaveBeenCalledWith(file);
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('showItemInFolder 抛异常时显式失败', async () => {
    const file = path.join(tempRoot, 'plugin.json');
    await fs.writeFile(file, '{}');
    (shell.showItemInFolder as jest.Mock).mockImplementation(() => {
      throw new Error('reveal failed');
    });

    const result = await callReveal([file]);

    expect(result).toEqual({ ok: false, error: 'reveal failed' });
  });

  it('空路径返回 invalid-path 且不触发系统调用', async () => {
    const result = await callReveal(['   ']);

    expect(result).toEqual({ ok: false, error: 'invalid-path' });
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('路径不存在返回 path-not-found 且不创建目录也不触发系统调用', async () => {
    const missing = path.join(tempRoot, 'missing-dir');

    const result = await callReveal([missing]);

    expect(result).toEqual({ ok: false, error: 'path-not-found' });
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
    await expect(fs.stat(missing)).rejects.toThrow();
  });
});
