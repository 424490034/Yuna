/**
 * 占位密钥持久化测试（W1.5）
 */
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadOrCreatePlaceholderKey, PLACEHOLDER_KEY_FILE } from '../placeholderKeyCore';

describe('loadOrCreatePlaceholderKey', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'placeholder-key-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('首次创建后复用同一密钥', async () => {
    const first = await loadOrCreatePlaceholderKey(dir);
    expect(first.created).toBe(true);
    expect(first.key).toMatch(/^[0-9a-f]{64}$/);
    const second = await loadOrCreatePlaceholderKey(dir);
    expect(second.created).toBe(false);
    expect(second.key).toBe(first.key);
    expect(existsSync(path.join(dir, PLACEHOLDER_KEY_FILE))).toBe(true);
  });

  it('并发创建只产生一个赢家', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => loadOrCreatePlaceholderKey(dir)),
    );
    const keys = new Set(results.map((result) => result.key));
    expect(keys.size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
  });

  it('损坏内容视为需要重建', async () => {
    const file = path.join(dir, PLACEHOLDER_KEY_FILE);
    const fsPromises = await import('node:fs/promises');
    await fsPromises.writeFile(file, 'broken', 'utf8');
    const result = await loadOrCreatePlaceholderKey(dir);
    expect(result.key).toMatch(/^[0-9a-f]{64}$/);
  });

  it('文件权限为 0600（非 Windows）', async () => {
    const result = await loadOrCreatePlaceholderKey(dir);
    expect(result.created).toBe(true);
    if (process.platform !== 'win32') {
      const mode = statSync(path.join(dir, PLACEHOLDER_KEY_FILE)).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });
});
