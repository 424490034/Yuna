/**
 * @jest-environment node
 */
// info Browser Relay 发现运行时测试：动态端点发布、读取与释放后的状态

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  readRelayDiscovery,
  resolveRelayDiscoveryPath,
  writeRelayDiscovery,
} from '../nativeHost';
import { publishRelayEndpoint, readRelayEndpoint } from '../runtime';

describe('Browser Relay 发现运行时', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-relay-runtime-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('发布后可通过读取接口拿到动态端口与令牌', async () => {
    const published = await publishRelayEndpoint({
      sharedDir: tempRoot,
      port: 54321,
      token: 'runtime-token',
    });
    const status = await readRelayEndpoint(tempRoot);
    expect(status.available).toBe(true);
    expect(status.info).toMatchObject({ port: 54321, token: 'runtime-token', pid: process.pid });
    const raw = await readRelayDiscovery({ targetPath: published.discoveryPath });
    expect(raw.ok).toBe(true);

    await published.release();
    expect(await readRelayEndpoint(tempRoot)).toMatchObject({
      available: false,
      reason: 'discovery-missing',
    });
  });

  it('发现文件属主进程退出后读取为不可用', async () => {
    await writeRelayDiscovery({
      targetPath: resolveRelayDiscoveryPath(tempRoot),
      port: 54322,
      token: 'stale-token',
      pid: process.pid,
    });
    const result = await readRelayDiscovery({
      targetPath: resolveRelayDiscoveryPath(tempRoot),
      isProcessAlive: () => false,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('discovery-owner-gone');
  });
});
