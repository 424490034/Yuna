/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createDefaultSettings } from '../core/settings';
import { createSettingsStore } from '../settings/settingsStore';

describe('settings store', () => {
  let root = '';
  let filePath = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-settings-'));
    filePath = path.join(root, 'data', 'server-settings.json');
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('文件不存在时返回默认设置', async () => {
    const store = createSettingsStore(filePath);
    expect(await store.exists()).toBe(false);
    expect(await store.read()).toEqual(createDefaultSettings());
  });

  it('写入后可以读回并自动创建目录', async () => {
    const store = createSettingsStore(filePath);
    const settings = {
      ...createDefaultSettings(),
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost',
      trackers: ['udp://tracker.example:6969/announce'],
    };
    await store.write(settings);

    expect(await store.exists()).toBe(true);
    expect(await store.read()).toEqual(settings);

    const raw = await fs.readFile(filePath, 'utf8');
    expect(JSON.parse(raw)).toEqual(settings);
  });

  it('损坏 JSON 回退到默认设置', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, '{ not-json', 'utf8');
    const store = createSettingsStore(filePath);
    expect(await store.read()).toEqual(createDefaultSettings());
  });

  it('结构非法的设置回退到默认值', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify({ proxyUrl: 1, trackers: [1] }));
    const store = createSettingsStore(filePath);
    expect(await store.read()).toEqual(createDefaultSettings());
  });

  it('旧版设置文件补全 Tracker 选项默认值', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(
      filePath,
      JSON.stringify({
        proxyUrl: '',
        trackers: ['udp://tracker.example:6969/announce'],
      }),
    );
    const store = createSettingsStore(filePath);
    expect(await store.read()).toMatchObject({
      trackers: ['udp://tracker.example:6969/announce'],
      blacklist: [],
      probeEnabled: true,
      autoSyncHours: 0,
      minSuccessRate: 0.5,
      notifications: {
        enabled: true,
        taskComplete: true,
        taskError: true,
        system: true,
        plugin: true,
        silent: false,
        durationSec: 5,
        silentHours: { enabled: false, start: '22:00', end: '07:00' },
        unreadPolicy: { byDefault: true, silentUnread: true },
      },
    });
  });

  it('旧版代理 URL 中的凭据读取时拆分并去除 URL 凭据', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(
      filePath,
      JSON.stringify({
        proxyUrl: 'http://user:pass@127.0.0.1:7890',
        noProxy: 'localhost',
      }),
    );
    const store = createSettingsStore(filePath);
    expect(await store.read()).toMatchObject({
      proxyUrl: 'http://127.0.0.1:7890',
      proxyUsername: 'user',
      proxyPassword: 'pass',
      noProxy: 'localhost',
    });
  });

  it('POSIX 下文件权限为 0600', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const store = createSettingsStore(filePath);
    await store.write(createDefaultSettings());
    const stat = await fs.stat(filePath);
    expect(stat.mode & 0o777).toBe(0o600);
  });
});
