/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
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
    expect(await store.read()).toEqual({ proxyUrl: '', trackers: [] });
  });

  it('写入后可以读回并自动创建目录', async () => {
    const store = createSettingsStore(filePath);
    await store.write({
      proxyUrl: 'socks5://127.0.0.1:1080',
      trackers: ['udp://tracker.example:6969/announce'],
    });

    expect(await store.exists()).toBe(true);
    expect(await store.read()).toEqual({
      proxyUrl: 'socks5://127.0.0.1:1080',
      trackers: ['udp://tracker.example:6969/announce'],
    });

    const raw = await fs.readFile(filePath, 'utf8');
    expect(JSON.parse(raw)).toEqual({
      proxyUrl: 'socks5://127.0.0.1:1080',
      trackers: ['udp://tracker.example:6969/announce'],
    });
  });

  it('损坏 JSON 回退到默认设置', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, '{ not-json', 'utf8');
    const store = createSettingsStore(filePath);
    expect(await store.read()).toEqual({ proxyUrl: '', trackers: [] });
  });

  it('结构非法的设置回退到默认值', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify({ proxyUrl: 1, trackers: [1] }));
    const store = createSettingsStore(filePath);
    expect(await store.read()).toEqual({ proxyUrl: '', trackers: [] });
  });

  it('POSIX 下文件权限为 0600', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const store = createSettingsStore(filePath);
    await store.write({ proxyUrl: '', trackers: [] });
    const stat = await fs.stat(filePath);
    expect(stat.mode & 0o777).toBe(0o600);
  });
});
