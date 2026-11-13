import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GeoIpManager } from '../manager';
import { serializeGeoIpDatabase } from '../parser';
import { DEFAULT_GEOIP_SETTINGS } from '../../settings';
import type { GeoIpSettings } from '../../settings/types';

/** 创建临时目录 */
const createTempDir = () => mkdtemp(join(tmpdir(), 'yuna-geoip-'));

/** 构造可变更设置 */
const createSettings = (
  patch: Partial<GeoIpSettings> = {},
): { settings: GeoIpSettings; updateSettings: jest.Mock } => {
  const settings: GeoIpSettings = {
    ...DEFAULT_GEOIP_SETTINGS,
    enabled: true,
    source: 'custom',
    customUrl: 'https://example.com/db.csv',
    ...patch,
  };
  const updateSettings = jest.fn((next: Partial<GeoIpSettings>) => {
    Object.assign(settings, next);
  });
  return { settings, updateSettings };
};

describe('GeoIpManager', () => {
  it('启动加载本地库并查询', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    await writeFile(
      dbPath,
      serializeGeoIpDatabase({
        ranges: [{ start: 134744064, end: 134744319, countryCode: 'US' }],
        version: 'seed',
        source: 'custom',
        generatedAt: 1,
      }),
      'utf8',
    );
    const { settings, updateSettings } = createSettings();
    const manager = new GeoIpManager({
      dbPath,
      getSettings: () => settings,
      updateSettings,
    });
    await manager.start();
    expect(manager.getStatus().loaded).toBe(true);
    expect(manager.lookup('8.8.8.8')).toMatchObject({
      countryCode: 'US',
      origin: 'local',
    });
    manager.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('更新失败时保留旧库并标记回退', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    await writeFile(
      dbPath,
      serializeGeoIpDatabase({
        ranges: [{ start: 134744064, end: 134744319, countryCode: 'US' }],
        version: 'seed',
        source: 'custom',
        generatedAt: 1,
      }),
      'utf8',
    );
    const { settings, updateSettings } = createSettings();
    const manager = new GeoIpManager({
      dbPath,
      getSettings: () => settings,
      updateSettings,
      download: jest.fn().mockRejectedValue(new Error('offline')),
    });
    await manager.start();
    await expect(manager.triggerUpdate()).rejects.toThrow('offline');
    const status = manager.getStatus();
    expect(status.fallbackActive).toBe(true);
    expect(status.lastError).toBe('offline');
    expect(manager.lookup('8.8.8.8').countryCode).toBe('US');
    manager.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('更新成功后写入文件并更新版本', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    const { settings, updateSettings } = createSettings();
    const manager = new GeoIpManager({
      dbPath,
      getSettings: () => settings,
      updateSettings,
      download: jest.fn().mockResolvedValue({
        text: '8.8.8.0,8.8.8.255,US',
        version: 'v2',
        sizeBytes: 32,
      }),
    });
    await manager.start();
    const status = await manager.triggerUpdate();
    expect(status.loaded).toBe(true);
    expect(status.databaseVersion).toBe('v2');
    expect(status.entryCount).toBe(1);
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ databaseVersion: 'v2' }),
    );
    manager.stop();
    await rm(directory, { recursive: true, force: true });
  });
});
