import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TrustedClientStore } from '../tokenStore';

/** 临时目录 */
let tempDir = '';
/** 存储文件 */
let filePath = '';

/**
 * 创建测试存储
 * @returns 存储实例
 */
const createStore = async (): Promise<TrustedClientStore> => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-bridge-store-'));
  filePath = path.join(tempDir, 'clients.json');
  const store = new TrustedClientStore({
    filePath,
    createId: () => 'client-1',
    createToken: () => 'token-value-1234567890123456789012345',
  });
  await store.load();
  return store;
};

describe('TrustedClientStore', () => {
  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('保存令牌摘要且不落盘明文', async () => {
    const store = await createStore();
    const issued = await store.add({
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
    });
    expect(issued.token).toBe('token-value-1234567890123456789012345');
    expect(store.findByToken(issued.token)?.id).toBe('client-1');
    const raw = await fs.readFile(filePath, 'utf8');
    expect(raw).not.toContain(issued.token);
    if (process.platform !== 'win32') {
      const stat = await fs.stat(filePath);
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });

  it('撤销后令牌失效', async () => {
    const store = await createStore();
    const issued = await store.add({
      browser: 'edge',
      extensionId: 'b'.repeat(32),
      installationId: 'install-0002',
      origin: `chrome-extension://${'b'.repeat(32)}`,
    });
    expect(await store.revoke('client-1')).toBe(true);
    expect(store.findByToken(issued.token)).toBeUndefined();
    expect(store.list()).toHaveLength(0);
  });

  it('重新加载后仍能校验令牌', async () => {
    const store = await createStore();
    const issued = await store.add({
      browser: 'firefox',
      extensionId: 'download-bridge@yuna.local',
      installationId: 'install-0003',
      origin: 'moz-extension://11111111-2222-3333-4444-555555555555',
    });
    const reloaded = new TrustedClientStore({ filePath });
    await reloaded.load();
    expect(reloaded.findByToken(issued.token)?.id).toBe('client-1');
    expect(reloaded.list()).toHaveLength(1);
  });

  it('更新最近活跃时间', async () => {
    let now = 1_000;
    const store = new TrustedClientStore({
      filePath: path.join(os.tmpdir(), `download-bridge-${Date.now()}.json`),
      now: () => now,
      createId: () => 'client-1',
      createToken: () => 'token-value-1234567890123456789012345',
    });
    await store.load();
    await store.add({
      browser: 'chromium',
      extensionId: 'a'.repeat(32),
      installationId: 'install-0001',
      origin: `chrome-extension://${'a'.repeat(32)}`,
    });
    now = 5_000;
    await store.touch('client-1');
    expect(store.list()[0].lastSeenAt).toBe(5_000);
  });
});
