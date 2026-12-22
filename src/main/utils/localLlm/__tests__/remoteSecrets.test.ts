/**
 * 远程密钥存储测试：加密保存 / 覆盖 / 清除、环境变量回退与日志抹除。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecretStore } from '../remoteSecrets';

describe('SecretStore', () => {
  it('加密保存、读取、清除并抹除日志中的密钥', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'remote-secrets-'));
    try {
      const filePath = path.join(root, 'remote-secrets.json');
      const deps = {
        available: () => true,
        encrypt: (plain: string) => Buffer.from(`enc:${plain}`),
        decrypt: (data: Buffer) => data.toString().replace(/^enc:/, ''),
        readFile: async (file: string) => {
          try {
            return await fs.promises.readFile(file, 'utf8');
          } catch {
            return null;
          }
        },
        writeFile: async (file: string, data: unknown) => {
          await fs.promises.writeFile(file, JSON.stringify(data), 'utf8');
        },
        env: {},
        homedir: root,
        join: (...parts: string[]) => path.join(...parts),
        filePath,
      };
      const store = new SecretStore(deps);
      await store.setVastKey('vast-secret-123');
      expect(await store.vastKey()).toEqual({ value: 'vast-secret-123', source: 'saved in this app' });
      expect(store.scrub('key=vast-secret-123')).toBe('key=***');
      await store.setHfToken('hf-secret-456');
      expect((await store.hfToken())?.value).toBe('hf-secret-456');
      const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8')) as Record<string, string>;
      expect(raw.vast).not.toContain('vast-secret-123');
      await store.setVastKey('');
      expect(await store.vastKey()).toBeNull();
      expect((await store.hfToken())?.value).toBe('hf-secret-456');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('无加密能力时拒绝保存', async () => {
    const store = new SecretStore({
      available: () => false,
      encrypt: () => Buffer.alloc(0),
      decrypt: () => '',
      readFile: async () => null,
      writeFile: async () => undefined,
      env: { VAST_API_KEY: 'env-key-123' },
      homedir: '/nonexistent-home',
      join: (...parts: string[]) => path.join(...parts),
      filePath: '/nonexistent-file.json',
    });
    await expect(store.setVastKey('abc')).rejects.toThrow('cannot encrypt');
    expect((await store.vastKey())?.value).toBe('env-key-123');
  });
});
