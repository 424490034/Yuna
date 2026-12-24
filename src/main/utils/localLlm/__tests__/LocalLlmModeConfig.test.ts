/**
 * 按模式覆盖设置的持久化测试。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  modeDefaultsConfigPath,
  readModeDefaultsConfig,
  writeModeDefaultsConfig,
} from '../LocalLlmModeConfig';

describe('LocalLlmModeConfig', () => {
  it('读写模型的按模式默认配置', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-mode-'));
    try {
      expect(await readModeDefaultsConfig(root)).toEqual({});
      const config = {
        'model-a': {
          coding: {
            load: { contextSize: 8192 },
            sampling: { temperature: 0.2 },
            systemPrompt: 'be concise',
          },
        },
      };
      await writeModeDefaultsConfig(root, config);
      expect(await readModeDefaultsConfig(root)).toEqual(config);
      await fs.promises.writeFile(
        modeDefaultsConfigPath(root),
        JSON.stringify({
          'model-a': { unknown: config['model-a'].coding, coding: {} },
        }),
      );
      expect(await readModeDefaultsConfig(root)).toEqual({});
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
