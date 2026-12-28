/**
 * vast.ai 机器列表测试：收藏 / 忽略互斥、增删、收藏置前与自动挑选。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RemoteOffer } from '../../../../shared/localLlm/remote';
import {
  addFavorite,
  addIgnored,
  FAVORITE_PRICE_MARGIN,
  ignoreFilePath,
  pinFavorites,
  pickWithFavorites,
  readMachines,
  removeFavorite,
  removeIgnored,
} from '../vastMachines';

// 构造优惠
function offer(id: number, machineId: number, dollarsPerHour: number): RemoteOffer {
  return {
    id,
    machineId,
    gpuName: 'RTX',
    numGpus: 1,
    gpuRamMiB: 24564,
    cpuCores: 8,
    cpuRamMiB: 32000,
    dollarsPerHour,
    dlperf: null,
    reliability: 0.99,
    inetDownMbps: 500,
    inetUpMbps: 500,
    inetDownPerGb: null,
    inetUpPerGb: null,
    cudaMaxGood: 12.8,
    geolocation: 'US',
    maxDays: null,
  };
}

describe('vastMachines', () => {
  it('收藏与忽略互斥、增删与文件往返', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vast-machines-'));
    try {
      const file = path.join(root, 'vast-machines.json');
      expect((await readMachines(file)).ignored).toEqual([]);
      const favored = await addFavorite({ machineId: 42, note: 'best', gpu: 'RTX 4090', dph: 0.4 }, file);
      expect(favored.favorites).toHaveLength(1);
      expect(favored.favorites[0]).toMatchObject({ machineId: 42, note: 'best', dph: 0.4 });
      const ignored = await addIgnored({ machineId: 42, note: 'no' }, file);
      expect(ignored.favorites).toHaveLength(0);
      expect(ignored.ignored[0]).toMatchObject({ machineId: 42, note: 'no' });
      expect((await readMachines(file)).ignored).toHaveLength(1);
      await addFavorite({ machineId: 42 }, file);
      await removeFavorite(42, file);
      const cleared = await removeIgnored(42, file);
      expect(cleared.ignored).toHaveLength(0);
      await expect(addIgnored({ machineId: 0 }, file)).rejects.toThrow('not valid');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('收藏置前并标记、自动挑选在加价范围内选最便宜收藏', () => {
    const offers = [offer(1, 10, 0.3), offer(2, 20, 0.4), offer(3, 30, 0.5)];
    const pinned = pinFavorites(offers, new Set([20]));
    expect(pinned[0].machineId).toBe(20);
    expect(pinned[0].favorite).toBe(true);
    expect(pinned[1].favorite).toBeUndefined();
    // 收藏 0.4 超出 0.3 × 1.15，仍用最低价
    expect(pickWithFavorites(offers, offers[0], new Set([20]))?.machineId).toBe(10);
    expect(pickWithFavorites(offers, offers[0], new Set([10]))?.machineId).toBe(10);
    const withinMargin = [offer(4, 40, 0.3), offer(5, 50, 0.34)];
    expect(pickWithFavorites(withinMargin, withinMargin[0], new Set([50]))?.machineId).toBe(50);
    expect(pickWithFavorites(offers, offers[0], new Set([30]))?.machineId).toBe(10);
    expect(pickWithFavorites(offers, null, new Set([20]))).toBeNull();
    expect(FAVORITE_PRICE_MARGIN).toBeCloseTo(0.15);
  });
});

describe('vastMachines 存储路径', () => {
  it('设置 YUNA_USER_DATA_DIR 时跟随当前 userData 目录', () => {
    expect(
      ignoreFilePath({ YUNA_USER_DATA_DIR: 'D:/yuna_database' }, 'win32'),
    ).toBe(path.join('D:/yuna_database', 'local-llm', 'vast-machines.json'));
  });

  it('未设置时保持既有 APPDATA 默认路径', () => {
    expect(
      ignoreFilePath({ APPDATA: 'C:/Users/demo/AppData/Roaming' }, 'win32'),
    ).toBe(
      path.join(
        'C:/Users/demo/AppData/Roaming',
        'local-llm',
        'vast-machines.json',
      ),
    );
  });
});
