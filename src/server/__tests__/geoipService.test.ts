/**
 * @jest-environment node
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GeoIpService, type GeoIpSettings } from '../core/geoip';
import { serializeGeoIpDatabase } from '../../main/utils/aria2/geoip/parser';

/** 创建临时目录 */
const createTempDir = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'yuna-headless-geoip-'));

/** 构造 GeoIP 设置 */
const createSettings = (patch: Partial<GeoIpSettings> = {}): GeoIpSettings => ({
  enabled: true,
  source: 'custom',
  customUrl: 'https://example.com/db.csv',
  autoUpdate: false,
  autoUpdateIntervalDays: 7,
  lastUpdatedAt: 0,
  databaseVersion: '',
  allowRemoteLookup: false,
  ...patch,
});

/** 构造已加载数据库内容 */
const createDatabaseText = (countryCode = 'US'): string =>
  serializeGeoIpDatabase({
    ranges: [{ start: 134744064, end: 134744319, countryCode }],
    version: 'seed',
    source: 'custom',
    generatedAt: 1,
  });

describe('GeoIpService', () => {
  it('数据库缺失时保持未加载并返回 none', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    const service = new GeoIpService({
      dbPath,
      getSettings: () => createSettings(),
    });

    await service.start();
    const status = service.getStatus();
    expect(status.loaded).toBe(false);
    expect(status.hasDatabase).toBe(false);
    expect(status.dbPath).toBe(dbPath);
    expect(status.lastError).toContain('不存在');
    expect(service.lookup('8.8.8.8')).toEqual({
      ip: '8.8.8.8',
      countryCode: '',
      origin: 'none',
    });

    service.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('加载本地库后按 IP 命中', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    await writeFile(dbPath, createDatabaseText('US'), 'utf8');
    const service = new GeoIpService({
      dbPath,
      getSettings: () => createSettings(),
    });

    await service.start();
    expect(service.getStatus().loaded).toBe(true);
    expect(service.getStatus().entryCount).toBe(1);
    expect(service.lookup('8.8.8.8')).toEqual({
      ip: '8.8.8.8',
      countryCode: 'US',
      origin: 'local',
    });
    expect(service.lookup('9.9.9.9').origin).toBe('none');
    expect(service.lookupMany(['8.8.8.8', '9.9.9.9'])).toHaveLength(2);

    service.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('数据库损坏时回退为未加载并记录错误', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    await writeFile(dbPath, '{not-json', 'utf8');
    const service = new GeoIpService({
      dbPath,
      getSettings: () => createSettings(),
    });

    await service.start();
    const status = service.getStatus();
    expect(status.loaded).toBe(false);
    expect(status.hasDatabase).toBe(false);
    expect(status.lastError).toContain('不可用');
    expect(service.lookup('8.8.8.8').origin).toBe('none');

    await writeFile(dbPath, createDatabaseText('JP'), 'utf8');
    const reloaded = await service.reload();
    expect(reloaded.loaded).toBe(true);
    expect(service.lookup('8.8.8.8').countryCode).toBe('JP');

    service.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('更新成功后写入数据库并回写版本', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    const updateSettings = jest.fn();
    const service = new GeoIpService({
      dbPath,
      getSettings: () => createSettings(),
      updateSettings,
      now: () => 42,
      download: jest.fn().mockResolvedValue({
        text: '8.8.8.0,8.8.8.255,DE',
        version: 'v2',
        sizeBytes: 32,
      }),
    });

    await service.start();
    const status = await service.triggerUpdate();
    expect(status.loaded).toBe(true);
    expect(status.databaseVersion).toBe('v2');
    expect(service.lookup('8.8.8.8').countryCode).toBe('DE');
    expect(updateSettings).toHaveBeenCalledWith({
      lastUpdatedAt: 42,
      databaseVersion: 'v2',
    });

    service.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('更新失败时保留旧库并标记回退', async () => {
    const directory = await createTempDir();
    const dbPath = join(directory, 'geoip.json');
    await writeFile(dbPath, createDatabaseText('US'), 'utf8');
    const service = new GeoIpService({
      dbPath,
      getSettings: () => createSettings(),
      download: jest.fn().mockRejectedValue(new Error('offline')),
    });

    await service.start();
    await expect(service.triggerUpdate()).rejects.toThrow('offline');
    const status = service.getStatus();
    expect(status.fallbackActive).toBe(true);
    expect(status.lastError).toBe('offline');
    expect(service.lookup('8.8.8.8').countryCode).toBe('US');

    service.stop();
    await rm(directory, { recursive: true, force: true });
  });
});
