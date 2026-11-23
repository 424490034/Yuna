/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Aria2RpcClient } from '../core/aria2RpcClient';
import { Aria2DownloadCore } from '../core/downloadCore';

describe('download core 全局设置闸门', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-settings-gate-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('全局设置应用期间阻塞新增任务', async () => {
    let markApplyStarted = (): void => undefined;
    let resolveApply = (): void => undefined;
    const applyStarted = new Promise<void>((resolve) => {
      markApplyStarted = resolve;
    });
    const applyFinished = new Promise<void>((resolve) => {
      resolveApply = resolve;
    });
    const addUri = jest.fn(async () => 'gid-after-settings');
    const changeGlobalOption = jest.fn(() => {
      markApplyStarted();
      return applyFinished;
    });
    const rpc = {
      addUri,
      changeGlobalOption,
    } as unknown as Aria2RpcClient;
    const core = new Aria2DownloadCore({
      rpc,
      policy: { defaultDir: root, allowedDirs: [root] },
      allowedSchemes: ['https'],
      maxTasksPerAdd: 5,
    });

    const update = core.updateSettings({
      proxyUrl: 'http://127.0.0.1:10808',
    });
    await applyStarted;

    const add = core.addTasks({
      uris: ['https://example.com/file.zip'],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(addUri).not.toHaveBeenCalled();

    resolveApply();
    await update;
    await expect(add).resolves.toEqual(['gid-after-settings']);
    expect(addUri).toHaveBeenCalledTimes(1);
  });
});
