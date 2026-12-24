/**
 * 网页工具设置存储测试：默认值、规范化与读写。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_WEB_SETTINGS } from '../../../../shared/localLlm/web';
import { readWebSettings, writeWebSettings } from '../webSettingsStore';

describe('webSettingsStore', () => {
  it('默认值、规范化与读写', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'web-settings-'));
    try {
      expect(await readWebSettings(root)).toEqual(DEFAULT_WEB_SETTINGS);
      const saved = await writeWebSettings(root, {
        enabled: true,
        provider: 'searxng',
        searxngUrl: '  http://127.0.0.1:8888  ',
        allowLocal: true,
        braveKey: '',
      });
      expect(saved).toEqual({
        enabled: true,
        provider: 'searxng',
        searxngUrl: 'http://127.0.0.1:8888',
        allowLocal: true,
        braveKey: '',
      });
      expect(await readWebSettings(root)).toEqual(saved);
      const invalid = await writeWebSettings(root, {
        enabled: false,
        provider: 'bogus' as never,
        searxngUrl: '',
        allowLocal: false,
        braveKey: '',
      });
      expect(invalid.provider).toBe('duckduckgo');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
