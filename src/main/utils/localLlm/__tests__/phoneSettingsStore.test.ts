/**
 * 手机设置存储测试：默认生成配对码、保存与轮换。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizePhoneSettings, readPhoneSettings, writePhoneSettings } from '../phoneSettingsStore';

describe('phoneSettingsStore', () => {
  it('首次读取生成配对码并落盘，保存可轮换', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'phone-settings-'));
    try {
      const first = await readPhoneSettings(root);
      expect(first.enabled).toBe(false);
      expect(first.token.length).toBeGreaterThan(20);
      const again = await readPhoneSettings(root);
      expect(again.token).toBe(first.token);
      const rotated = await writePhoneSettings(root, { token: 'abc123', port: 99999 });
      expect(rotated.token).toBe('abc123');
      expect(rotated.port).toBe(65535);
      expect(normalizePhoneSettings({ port: 1 }).port).toBe(1024);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
