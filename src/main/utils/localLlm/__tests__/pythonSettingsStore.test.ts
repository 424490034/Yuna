/**
 * Python 工具设置存储测试：默认值、规范化与往返。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_PYTHON_SETTINGS } from '../../../../shared/localLlm/python';
import { normalizePythonSettings, readPythonSettings, writePythonSettings } from '../pythonSettingsStore';

describe('pythonSettingsStore', () => {
  it('读取默认值并夹取超时', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'python-settings-'));
    try {
      expect(await readPythonSettings(root)).toEqual(DEFAULT_PYTHON_SETTINGS);
      const saved = await writePythonSettings(root, { enabled: true, timeoutSeconds: 9999 });
      expect(saved).toEqual({ enabled: true, timeoutSeconds: 300 });
      expect(await readPythonSettings(root)).toEqual(saved);
      expect(normalizePythonSettings({ timeoutSeconds: 1 }).timeoutSeconds).toBe(5);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
