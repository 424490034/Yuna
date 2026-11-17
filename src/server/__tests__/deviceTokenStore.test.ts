/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';

describe('device token store', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-device-token-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('签发后可校验并持久化', () => {
    const file = path.join(tempDir, 'tokens.json');
    const store = createDeviceTokenStore(file);
    store.load();
    const { token, record } = store.issue({ name: 'nas' });
    expect(token).toHaveLength(43);
    expect(store.verify(token)).toBe(true);
    expect(store.list()).toHaveLength(1);

    const reloaded = createDeviceTokenStore(file);
    reloaded.load();
    expect(reloaded.verify(token)).toBe(true);
    expect(reloaded.list()[0]?.id).toBe(record.id);
  });

  it('撤销后拒绝', () => {
    const store = createDeviceTokenStore(path.join(tempDir, 'tokens.json'));
    store.load();
    const { token, record } = store.issue({ name: 'cli' });
    expect(store.revoke(record.id)).toBe(true);
    expect(store.verify(token)).toBe(false);
    expect(store.revoke(record.id)).toBe(false);
  });

  it('过期令牌不可用', () => {
    const store = createDeviceTokenStore(path.join(tempDir, 'tokens.json'));
    store.load();
    const { token } = store.issue({ name: 'short', ttlMs: 1, now: Date.now() - 10 });
    expect(store.verify(token)).toBe(false);
  });
});
